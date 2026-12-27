use crate::{
    atomic_write_board, delete_board_files, filename, find_board_file, lock_or_recover,
    now_epoch_ms, read_tombstones, record_tombstone, remove_tombstone_if_older, MAX_BOARD_BYTES,
};
use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::fs;
use std::io::{Read, Write};
use std::net::{IpAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;
use subtle::ConstantTimeEq;
use tauri::{AppHandle, Emitter};

pub const MAX_BODY_BYTES: usize = 50 * 1024 * 1024;
const MAX_HEADER_BYTES: usize = 64 * 1024;
const MAX_WORKERS: usize = 32;
const IO_TIMEOUT: Duration = Duration::from_secs(15);
const CONFLICT_SKEW_MS: f64 = 100.0;

#[derive(Clone, Debug, Serialize, Default)]
pub struct SyncServerInfo {
    pub running: bool,
    pub url: String,
    pub lan_ip: String,
    pub port: u16,
    pub token: String,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct SyncUpdatedEvent {
    pub id: String,
    pub op: String,
    pub changed: f64,
}

#[derive(Debug, PartialEq, Eq)]
pub enum ReadError {
    PayloadTooLarge,
    BadRequest,
    Io,
}

#[derive(Debug, Clone)]
pub struct RequestData {
    pub method: String,
    pub path: String,
    pub headers: HashMap<String, String>,
    pub body: Vec<u8>,
}

pub type RouteResponse = (String, &'static str, Vec<u8>, Option<SyncUpdatedEvent>);

#[derive(Default)]
pub struct SyncState {
    stop: Mutex<Option<Arc<AtomicBool>>>,
    info: Mutex<SyncServerInfo>,
    token: Arc<Mutex<String>>,
    dir: Mutex<Option<Arc<Mutex<PathBuf>>>>,
}

struct WorkerGuard(Arc<AtomicUsize>);

impl Drop for WorkerGuard {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::Relaxed);
    }
}

pub fn generate_token() -> Result<String, String> {
    let mut bytes = [0u8; 32];
    getrandom::getrandom(&mut bytes).map_err(|e| format!("Failed to generate pairing token: {e}"))?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

pub fn verify_token(provided: &str, expected: &str) -> bool {
    if provided.is_empty() || expected.is_empty() {
        return false;
    }
    provided.as_bytes().ct_eq(expected.as_bytes()).into()
}

fn is_virtual_interface(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    const PATTERNS: &[&str] = &[
        "docker",
        "wsl",
        "vethernet",
        "br-",
        "virbr",
        "vmnet",
        "vboxnet",
        "hyper-v",
        "tailscale",
        "zerotier",
        "hamachi",
        "tun",
        "tap",
    ];
    lower == "lo" || PATTERNS.iter().any(|p| lower.contains(p))
}

fn is_private_ipv4(ip: std::net::Ipv4Addr) -> bool {
    let octets = ip.octets();
    octets[0] == 10
        || (octets[0] == 172 && (16..=31).contains(&octets[1]))
        || (octets[0] == 192 && octets[1] == 168)
}

fn detect_lan_ip() -> String {
    if let Ok(ifas) = local_ip_address::list_afinet_netifas() {
        let mut preferred_private: Option<String> = None;
        let mut preferred_other: Option<String> = None;
        let mut fallback_virtual: Option<String> = None;

        for (name, ip) in ifas {
            let IpAddr::V4(v4) = ip else { continue };
            if v4.is_loopback() || v4.is_link_local() || v4.is_unspecified() || v4.is_multicast() {
                continue;
            }
            let ip_str = v4.to_string();
            if is_virtual_interface(&name) {
                if fallback_virtual.is_none() {
                    fallback_virtual = Some(ip_str);
                }
            } else if is_private_ipv4(v4) {
                if preferred_private.is_none() {
                    preferred_private = Some(ip_str);
                }
            } else if preferred_other.is_none() {
                preferred_other = Some(ip_str);
            }
        }

        if let Some(ip) = preferred_private.or(preferred_other).or(fallback_virtual) {
            return ip;
        }
    }

    if let Ok(IpAddr::V4(v4)) = local_ip_address::local_ip() {
        if !v4.is_loopback() && !v4.is_link_local() && !v4.is_unspecified() {
            return v4.to_string();
        }
    }
    "127.0.0.1".to_string()
}

fn content_type(path: &str) -> &'static str {
    match path
        .rsplit('.')
        .next()
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "application/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" | "webmanifest" => "application/json; charset=utf-8",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "ttf" => "font/ttf",
        "ico" => "image/x-icon",
        _ => "application/octet-stream",
    }
}

fn origin_host_matches(origin: &str, host: &str) -> bool {
    let trimmed = origin.trim();
    let lower = trimmed.to_ascii_lowercase();
    let rest = if let Some(r) = lower.strip_prefix("http://") {
        r
    } else if let Some(r) = lower.strip_prefix("https://") {
        r
    } else {
        return false;
    };
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    !authority.is_empty() && authority.eq_ignore_ascii_case(host.trim())
}

fn check_origin_for_mutation(headers: &HashMap<String, String>) -> bool {
    let Some(origin) = headers.get("origin") else {
        return true;
    };
    let Some(host) = headers.get("host") else {
        return false;
    };
    origin_host_matches(origin, host)
}

fn respond(stream: &mut TcpStream, status: &str, ctype: &str, body: &[u8]) {
    let header = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {ctype}\r\nContent-Length: {}\r\nX-Content-Type-Options: nosniff\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(header.as_bytes());
    let _ = stream.write_all(body);
    let _ = stream.flush();
}

pub fn read_request<R: Read>(reader: &mut R) -> Result<RequestData, ReadError> {
    let mut buf = Vec::with_capacity(4096);
    let mut chunk = [0u8; 4096];
    let header_end;
    loop {
        let n = reader.read(&mut chunk).map_err(|_| ReadError::Io)?;
        if n == 0 {
            return Err(ReadError::Io);
        }
        buf.extend_from_slice(&chunk[..n]);
        if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
            header_end = pos + 4;
            break;
        }
        if buf.len() > MAX_HEADER_BYTES {
            return Err(ReadError::BadRequest);
        }
    }

    let header_str = std::str::from_utf8(&buf[..header_end]).map_err(|_| ReadError::BadRequest)?;
    let mut lines = header_str.split("\r\n");
    let request_line = lines.next().ok_or(ReadError::BadRequest)?;
    let mut parts = request_line.split_whitespace();
    let method = parts.next().ok_or(ReadError::BadRequest)?.to_ascii_uppercase();
    let raw_target = parts.next().ok_or(ReadError::BadRequest)?;
    let path = raw_target.split('?').next().unwrap_or("/").to_string();

    let mut headers = HashMap::new();
    for line in lines {
        if line.is_empty() {
            continue;
        }
        if let Some((k, v)) = line.split_once(':') {
            headers.insert(k.trim().to_ascii_lowercase(), v.trim().to_string());
        }
    }

    if let Some(te) = headers.get("transfer-encoding") {
        if te.to_ascii_lowercase().contains("chunked") {
            return Err(ReadError::BadRequest);
        }
    }

    let content_length = if let Some(cl_raw) = headers.get("content-length") {
        let cl_trimmed = cl_raw.trim();
        if cl_trimmed.is_empty() || !cl_trimmed.bytes().all(|b| b.is_ascii_digit()) {
            return Err(ReadError::BadRequest);
        }
        match cl_trimmed.parse::<usize>() {
            Ok(len) if len <= MAX_BODY_BYTES => len,
            Ok(_) => return Err(ReadError::PayloadTooLarge),
            Err(_) => return Err(ReadError::PayloadTooLarge),
        }
    } else {
        0usize
    };

    let mut body = buf[header_end..].to_vec();
    if body.len() > MAX_BODY_BYTES {
        return Err(ReadError::PayloadTooLarge);
    }
    while body.len() < content_length {
        let remaining = content_length - body.len();
        let to_read = remaining.min(chunk.len());
        let n = reader.read(&mut chunk[..to_read]).map_err(|_| ReadError::Io)?;
        if n == 0 {
            return Err(ReadError::BadRequest);
        }
        body.extend_from_slice(&chunk[..n]);
    }
    if body.len() > content_length {
        body.truncate(content_length);
    }

    Ok(RequestData {
        method,
        path,
        headers,
        body,
    })
}

fn list_board_meta(dir: &Path) -> Vec<Value> {
    let mut out = Vec::new();
    let Ok(entries) = fs::read_dir(dir) else {
        return out;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if !name.ends_with(".board.json") {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if !meta.is_file() || meta.len() > MAX_BOARD_BYTES {
            continue;
        }
        let Some(id) = filename::extract_board_id(&name) else {
            continue;
        };
        let Ok(text) = fs::read_to_string(entry.path()) else {
            continue;
        };
        let Ok(json) = serde_json::from_str::<Value>(&text) else {
            continue;
        };
        let title = json
            .get("name")
            .and_then(|v| v.as_str())
            .unwrap_or("Untitled");
        let changed = json.get("changed").and_then(|v| v.as_f64()).unwrap_or(0.0);
        out.push(serde_json::json!({
            "id": id,
            "name": title,
            "changed": changed
        }));
    }
    out
}

fn json_response(status: &str, value: Value, event: Option<SyncUpdatedEvent>) -> RouteResponse {
    (
        status.to_string(),
        "application/json",
        value.to_string().into_bytes(),
        event,
    )
}

fn err_response(status: &str, msg: &str) -> RouteResponse {
    json_response(status, serde_json::json!({ "error": msg }), None)
}

fn parse_base_changed_header(headers: &HashMap<String, String>) -> Option<f64> {
    let raw = headers
        .get("x-base-changed")
        .or_else(|| headers.get("if-match"))?;
    let trimmed = raw.trim().trim_matches('"');
    let parsed = trimmed.parse::<f64>().ok()?;
    parsed.is_finite().then_some(parsed)
}

fn read_existing_board_meta(path: &Path) -> Option<(f64, String)> {
    let text = fs::read_to_string(path).ok()?;
    let json = serde_json::from_str::<Value>(&text).ok()?;
    let changed = json.get("changed").and_then(|v| v.as_f64()).unwrap_or(0.0);
    let name = json
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or("Untitled")
        .to_string();
    Some((changed, name))
}

pub fn handle_request_core(
    req: &RequestData,
    dir: &Path,
    expected_token: &str,
) -> Option<RouteResponse> {
    if req.method == "OPTIONS" {
        return if !check_origin_for_mutation(&req.headers) {
            Some(err_response("403 Forbidden", "origin mismatch"))
        } else {
            Some(("405 Method Not Allowed".to_string(), "text/plain", b"".to_vec(), None))
        };
    }

    if !req.path.starts_with("/api/sync/") {
        return None;
    }

    // Public discovery endpoint: no board count, no secrets.
    if req.path == "/api/sync/info" && req.method == "GET" {
        let payload = serde_json::json!({
            "ok": true,
            "app": "math-playground",
            "version": env!("CARGO_PKG_VERSION"),
            "authRequired": true
        });
        return Some(json_response("200 OK", payload, None));
    }

    // Enforce Origin == Host for mutating requests when Origin is present.
    if matches!(req.method.as_str(), "PUT" | "DELETE") && !check_origin_for_mutation(&req.headers) {
        return Some(err_response("403 Forbidden", "origin mismatch"));
    }

    // Constant-time pairing token authentication on all other /api/sync/* routes.
    let provided_token = req
        .headers
        .get("x-sync-token")
        .map(|s| s.as_str())
        .unwrap_or("");
    if !verify_token(provided_token, expected_token) {
        return Some(err_response("401 Unauthorized", "unauthorized"));
    }

    if req.path == "/api/sync/boards" && req.method == "GET" {
        let boards = list_board_meta(dir);
        let tombstones = read_tombstones(dir);
        return Some(json_response(
            "200 OK",
            serde_json::json!({
                "boards": boards,
                "tombstones": tombstones
            }),
            None,
        ));
    }

    if let Some(id_raw) = req.path.strip_prefix("/api/sync/board/") {
        let id = filename::safe_id(id_raw);
        if id.is_empty() || id != id_raw {
            return Some(err_response("400 Bad Request", "bad id"));
        }

        return match req.method.as_str() {
            "GET" => {
                if let Some(file) = find_board_file(dir, &id) {
                    if let Ok(meta) = fs::metadata(&file) {
                        if meta.is_file() && meta.len() <= MAX_BOARD_BYTES {
                            if let Ok(bytes) = fs::read(file) {
                                return Some(("200 OK".to_string(), "application/json", bytes, None));
                            }
                        }
                    }
                }
                Some(err_response("404 Not Found", "not found"))
            }
            "PUT" => {
                if req.body.len() > MAX_BODY_BYTES {
                    return Some(err_response("413 Payload Too Large", "payload too large"));
                }
                let Ok(text) = std::str::from_utf8(&req.body) else {
                    return Some(err_response("400 Bad Request", "invalid utf8"));
                };
                let Ok(json) = serde_json::from_str::<Value>(text) else {
                    return Some(err_response("400 Bad Request", "invalid json"));
                };
                if json.get("format").and_then(|v| v.as_str()) != Some("math-playground/board") {
                    return Some(err_response("400 Bad Request", "not a board"));
                }
                if !json.get("objects").map(|v| v.is_array()).unwrap_or(false) {
                    return Some(err_response("400 Bad Request", "missing objects array"));
                }

                let incoming_changed = json
                    .get("changed")
                    .and_then(|v| v.as_f64())
                    .filter(|v| v.is_finite())
                    .unwrap_or_else(now_epoch_ms);

                if let Some(base_changed) = parse_base_changed_header(&req.headers) {
                    if let Some(existing_path) = find_board_file(dir, &id) {
                        if let Some((existing_changed, existing_name)) =
                            read_existing_board_meta(&existing_path)
                        {
                            if (existing_changed - base_changed).abs() > CONFLICT_SKEW_MS
                                && (existing_changed - incoming_changed).abs() > f64::EPSILON
                            {
                                return Some(json_response(
                                    "409 Conflict",
                                    serde_json::json!({
                                        "error": "conflict",
                                        "remoteChanged": existing_changed,
                                        "remoteName": existing_name
                                    }),
                                    None,
                                ));
                            }
                        }
                    }
                }

                let title = json
                    .get("name")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Untitled");
                let target_name = filename::disk_file_name(title, &id);
                if atomic_write_board(dir, &id, &target_name, text.as_bytes()).is_err() {
                    return Some(err_response("500 Internal Server Error", "write failed"));
                }
                let _ = remove_tombstone_if_older(dir, &id, incoming_changed);
                let event = SyncUpdatedEvent {
                    id: id.clone(),
                    op: "put".to_string(),
                    changed: incoming_changed,
                };
                Some(json_response(
                    "200 OK",
                    serde_json::json!({
                        "ok": true,
                        "id": id,
                        "changed": incoming_changed
                    }),
                    Some(event),
                ))
            }
            "DELETE" => {
                let deleted_at = req
                    .headers
                    .get("x-deleted-at")
                    .and_then(|s| s.trim().parse::<f64>().ok())
                    .filter(|v| v.is_finite())
                    .unwrap_or_else(now_epoch_ms);
                if delete_board_files(dir, &id).is_err() {
                    return Some(err_response("500 Internal Server Error", "delete failed"));
                }
                if record_tombstone(dir, &id, deleted_at, Some("sync".to_string())).is_err() {
                    return Some(err_response(
                        "500 Internal Server Error",
                        "tombstone write failed",
                    ));
                }
                let event = SyncUpdatedEvent {
                    id,
                    op: "delete".to_string(),
                    changed: deleted_at,
                };
                Some(json_response(
                    "200 OK",
                    serde_json::json!({ "ok": true }),
                    Some(event),
                ))
            }
            _ => Some((
                "405 Method Not Allowed".to_string(),
                "text/plain",
                b"".to_vec(),
                None,
            )),
        };
    }

    Some(err_response("404 Not Found", "not found"))
}

fn handle(
    stream: &mut TcpStream,
    app: &AppHandle,
    dir: &Arc<Mutex<PathBuf>>,
    token: &Arc<Mutex<String>>,
) {
    let req = match read_request(stream) {
        Ok(r) => r,
        Err(ReadError::PayloadTooLarge) => {
            return respond(
                stream,
                "413 Payload Too Large",
                "application/json",
                br#"{"error":"payload too large"}"#,
            );
        }
        Err(ReadError::BadRequest) => {
            return respond(
                stream,
                "400 Bad Request",
                "application/json",
                br#"{"error":"bad request"}"#,
            );
        }
        Err(ReadError::Io) => return,
    };

    let dir_snapshot = lock_or_recover(dir).clone();
    let token_snapshot = lock_or_recover(token).clone();

    if let Some((status, ctype, body, event)) =
        handle_request_core(&req, &dir_snapshot, &token_snapshot)
    {
        if let Some(ev) = event {
            let _ = app.emit("sync-updated", ev);
        }
        return respond(stream, &status, ctype, &body);
    }

    // Serve bundled frontend assets so iPad needs zero external server.
    if req.method != "GET" && req.method != "HEAD" {
        return respond(stream, "405 Method Not Allowed", "text/plain", b"");
    }
    let asset_path = {
        let trimmed = req.path.trim_start_matches('/');
        if trimmed.is_empty() {
            "index.html"
        } else {
            trimmed
        }
    };
    let resolver = app.asset_resolver();
    if let Some(asset) = resolver.get(asset_path.to_string()) {
        return respond(stream, "200 OK", content_type(asset_path), &asset.bytes);
    }
    if let Some(index) = resolver.get("index.html".to_string()) {
        return respond(stream, "200 OK", "text/html; charset=utf-8", &index.bytes);
    }
    respond(stream, "404 Not Found", "text/plain", b"Not found")
}

fn format_sync_url(lan_ip: &str, port: u16, token: &str) -> String {
    format!("http://{lan_ip}:{port}/#sync={token}")
}

pub fn update_dir(state: &SyncState, new_dir: &Path) {
    if let Some(shared_dir) = lock_or_recover(&state.dir).clone() {
        *lock_or_recover(&shared_dir) = new_dir.to_path_buf();
    }
}

pub fn start(app: AppHandle, state: &SyncState, dir_path: PathBuf) -> Result<SyncServerInfo, String> {
    if let Some(old_stop) = lock_or_recover(&state.stop).take() {
        old_stop.store(true, Ordering::Relaxed);
    }

    let token = {
        let mut guard = lock_or_recover(&state.token);
        if guard.is_empty() {
            *guard = generate_token()?;
        }
        guard.clone()
    };

    let lan_ip = detect_lan_ip();
    let mut bound = None;
    for port in 5180u16..=5195u16 {
        if let Ok(listener) = TcpListener::bind(("0.0.0.0", port)) {
            bound = Some((listener, port));
            break;
        }
    }
    let (listener, port) =
        bound.ok_or_else(|| "Could not find a free port (5180–5195).".to_string())?;
    let _ = listener.set_nonblocking(true);

    let stop = Arc::new(AtomicBool::new(false));
    let stop_thread = stop.clone();
    let _ = fs::create_dir_all(&dir_path);
    let shared_dir = Arc::new(Mutex::new(dir_path));
    let shared_token = state.token.clone();
    let active_workers = Arc::new(AtomicUsize::new(0));

    let url = format_sync_url(&lan_ip, port, &token);
    let info = SyncServerInfo {
        running: true,
        url,
        lan_ip,
        port,
        token,
    };

    *lock_or_recover(&state.stop) = Some(stop);
    *lock_or_recover(&state.dir) = Some(shared_dir.clone());
    *lock_or_recover(&state.info) = info.clone();

    thread::spawn(move || {
        while !stop_thread.load(Ordering::Relaxed) {
            match listener.accept() {
                Ok((mut stream, _)) => {
                    let prev = active_workers.fetch_add(1, Ordering::Relaxed);
                    if prev >= MAX_WORKERS {
                        active_workers.fetch_sub(1, Ordering::Relaxed);
                        let _ = stream.set_write_timeout(Some(Duration::from_secs(5)));
                        respond(
                            &mut stream,
                            "503 Service Unavailable",
                            "application/json",
                            br#"{"error":"server busy"}"#,
                        );
                        continue;
                    }
                    let _ = stream.set_nonblocking(false);
                    let _ = stream.set_read_timeout(Some(IO_TIMEOUT));
                    let _ = stream.set_write_timeout(Some(IO_TIMEOUT));
                    let app_c = app.clone();
                    let dir_c = shared_dir.clone();
                    let token_c = shared_token.clone();
                    let guard = WorkerGuard(active_workers.clone());
                    thread::spawn(move || {
                        let _guard = guard;
                        handle(&mut stream, &app_c, &dir_c, &token_c);
                    });
                }
                Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    thread::sleep(Duration::from_millis(60));
                }
                Err(_) => break,
            }
        }
    });

    Ok(info)
}

pub fn stop(state: &SyncState) {
    if let Some(flag) = lock_or_recover(&state.stop).take() {
        flag.store(true, Ordering::Relaxed);
    }
    *lock_or_recover(&state.dir) = None;
    let existing_token = lock_or_recover(&state.token).clone();
    *lock_or_recover(&state.info) = SyncServerInfo {
        token: existing_token,
        ..SyncServerInfo::default()
    };
}

pub fn status(state: &SyncState) -> SyncServerInfo {
    lock_or_recover(&state.info).clone()
}

pub fn regenerate_token(state: &SyncState) -> Result<SyncServerInfo, String> {
    let new_token = generate_token()?;
    *lock_or_recover(&state.token) = new_token.clone();
    let mut info = lock_or_recover(&state.info);
    info.token = new_token.clone();
    if info.running {
        info.url = format_sync_url(&info.lan_ip, info.port, &new_token);
    }
    Ok(info.clone())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn make_temp_dir(label: &str) -> PathBuf {
        let mut nonce = [0u8; 6];
        let _ = getrandom::getrandom(&mut nonce);
        let suffix: String = nonce.iter().map(|b| format!("{b:02x}")).collect();
        let dir = std::env::temp_dir().join(format!(
            "math_pg_sync_test_{label}_{}_{suffix}",
            std::process::id()
        ));
        fs::create_dir_all(&dir).expect("create temp test dir");
        dir
    }

    fn req_with_headers(
        method: &str,
        path: &str,
        headers: &[(&str, &str)],
        body: &[u8],
    ) -> RequestData {
        let mut map = HashMap::new();
        for (k, v) in headers {
            map.insert(k.to_ascii_lowercase(), v.to_string());
        }
        RequestData {
            method: method.to_string(),
            path: path.to_string(),
            headers: map,
            body: body.to_vec(),
        }
    }

    fn sample_board(id: &str, name: &str, changed: f64) -> Vec<u8> {
        serde_json::json!({
            "format": "math-playground/board",
            "id": id,
            "name": name,
            "changed": changed,
            "objects": []
        })
        .to_string()
        .into_bytes()
    }

    #[test]
    fn token_generation_and_constant_time_verification() {
        let t1 = generate_token().unwrap();
        let t2 = generate_token().unwrap();
        assert_eq!(t1.len(), 64);
        assert!(t1.chars().all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase()));
        assert_ne!(t1, t2);
        assert!(verify_token(&t1, &t1));
        assert!(!verify_token(&t1, &t2));
        assert!(!verify_token("", &t1));
        assert!(!verify_token(&t1, ""));
    }

    #[test]
    fn read_request_rejects_oversized_content_length_without_truncating() {
        let oversized = MAX_BODY_BYTES + 1;
        let raw = format!(
            "PUT /api/sync/board/abc HTTP/1.1\r\nHost: 127.0.0.1:5180\r\nContent-Length: {oversized}\r\n\r\n"
        );
        let mut cursor = Cursor::new(raw.into_bytes());
        assert_eq!(read_request(&mut cursor).unwrap_err(), ReadError::PayloadTooLarge);
    }

    #[test]
    fn read_request_parses_headers_and_body() {
        let raw = b"PUT /api/sync/board/b1?foo=bar HTTP/1.1\r\nHost: 192.168.1.5:5180\r\nX-Sync-Token: secret\r\nContent-Length: 5\r\n\r\nhello";
        let mut cursor = Cursor::new(&raw[..]);
        let req = read_request(&mut cursor).unwrap();
        assert_eq!(req.method, "PUT");
        assert_eq!(req.path, "/api/sync/board/b1");
        assert_eq!(req.headers.get("x-sync-token").map(String::as_str), Some("secret"));
        assert_eq!(req.body, b"hello");
    }

    #[test]
    fn info_endpoint_is_public_and_omits_board_count() {
        let dir = make_temp_dir("info");
        let token = generate_token().unwrap();
        let req = req_with_headers("GET", "/api/sync/info", &[], &[]);
        let (status, ctype, body, ev) = handle_request_core(&req, &dir, &token).unwrap();
        assert_eq!(status, "200 OK");
        assert_eq!(ctype, "application/json");
        assert!(ev.is_none());
        let json: Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(json["ok"], true);
        assert_eq!(json["app"], "math-playground");
        assert_eq!(json["authRequired"], true);
        assert!(json.get("count").is_none(), "must not leak board count");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn protected_routes_require_valid_token() {
        let dir = make_temp_dir("auth");
        let token = generate_token().unwrap();

        let missing = req_with_headers("GET", "/api/sync/boards", &[], &[]);
        assert_eq!(
            handle_request_core(&missing, &dir, &token).unwrap().0,
            "401 Unauthorized"
        );

        let wrong = req_with_headers("GET", "/api/sync/boards", &[("X-Sync-Token", "bad")], &[]);
        assert_eq!(
            handle_request_core(&wrong, &dir, &token).unwrap().0,
            "401 Unauthorized"
        );

        let valid = req_with_headers("GET", "/api/sync/boards", &[("X-Sync-Token", &token)], &[]);
        assert_eq!(
            handle_request_core(&valid, &dir, &token).unwrap().0,
            "200 OK"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn cross_origin_mutations_are_rejected_with_403() {
        let dir = make_temp_dir("origin");
        let token = generate_token().unwrap();
        let body = sample_board("b1", "Notes", 1000.0);

        let evil_put = req_with_headers(
            "PUT",
            "/api/sync/board/b1",
            &[
                ("Host", "192.168.1.10:5180"),
                ("Origin", "http://evil.example"),
                ("X-Sync-Token", &token),
            ],
            &body,
        );
        assert_eq!(
            handle_request_core(&evil_put, &dir, &token).unwrap().0,
            "403 Forbidden"
        );

        let port_mismatch = req_with_headers(
            "DELETE",
            "/api/sync/board/b1",
            &[
                ("Host", "192.168.1.10:5180"),
                ("Origin", "http://192.168.1.10:9999"),
                ("X-Sync-Token", &token),
            ],
            &[],
        );
        assert_eq!(
            handle_request_core(&port_mismatch, &dir, &token).unwrap().0,
            "403 Forbidden"
        );

        let evil_options = req_with_headers(
            "OPTIONS",
            "/api/sync/board/b1",
            &[
                ("Host", "192.168.1.10:5180"),
                ("Origin", "http://evil.example"),
            ],
            &[],
        );
        assert_eq!(
            handle_request_core(&evil_options, &dir, &token).unwrap().0,
            "403 Forbidden"
        );

        let same_origin = req_with_headers(
            "PUT",
            "/api/sync/board/b1",
            &[
                ("Host", "192.168.1.10:5180"),
                ("Origin", "http://192.168.1.10:5180"),
                ("X-Sync-Token", &token),
            ],
            &body,
        );
        assert_eq!(
            handle_request_core(&same_origin, &dir, &token).unwrap().0,
            "200 OK"
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn put_validates_payload_handles_409_conflict_and_delete_emits_tombstone() {
        let dir = make_temp_dir("roundtrip");
        let token = generate_token().unwrap();

        // Reject bad JSON / missing format / missing objects array
        let bad_json = req_with_headers("PUT", "/api/sync/board/b1", &[("X-Sync-Token", &token)], b"{oops");
        assert_eq!(
            handle_request_core(&bad_json, &dir, &token).unwrap().0,
            "400 Bad Request"
        );

        let bad_format = req_with_headers(
            "PUT",
            "/api/sync/board/b1",
            &[("X-Sync-Token", &token)],
            br#"{"format":"other","objects":[]}"#,
        );
        assert_eq!(
            handle_request_core(&bad_format, &dir, &token).unwrap().0,
            "400 Bad Request"
        );

        let missing_objects = req_with_headers(
            "PUT",
            "/api/sync/board/b1",
            &[("X-Sync-Token", &token)],
            br#"{"format":"math-playground/board"}"#,
        );
        assert_eq!(
            handle_request_core(&missing_objects, &dir, &token).unwrap().0,
            "400 Bad Request"
        );

        // Initial PUT succeeds and emits put event
        let now = now_epoch_ms();
        let t_init = (now - 5000.0).round();
        let t_base_stale = (now - 6000.0).round();
        let t_conflict = (now - 4500.0).round();
        let t_update = (now - 4000.0).round();
        let t_delete = (now - 3000.0).round();
        let t_resurrect = (now - 2000.0).round();
        let t_base_stale_s = t_base_stale.to_string();
        let t_init_s = t_init.to_string();
        let t_delete_s = t_delete.to_string();

        let put1 = req_with_headers(
            "PUT",
            "/api/sync/board/b1",
            &[("X-Sync-Token", &token)],
            &sample_board("b1", "Calc", t_init),
        );
        let (st1, _, _, ev1) = handle_request_core(&put1, &dir, &token).unwrap();
        assert_eq!(st1, "200 OK");
        assert_eq!(
            ev1,
            Some(SyncUpdatedEvent {
                id: "b1".into(),
                op: "put".into(),
                changed: t_init
            })
        );

        // Conflict when X-Base-Changed differs >100ms from on-disk changed
        let conflict_put = req_with_headers(
            "PUT",
            "/api/sync/board/b1",
            &[("X-Sync-Token", &token), ("X-Base-Changed", &t_base_stale_s)],
            &sample_board("b1", "Calc iPad", t_conflict),
        );
        let (st_c, _, body_c, ev_c) = handle_request_core(&conflict_put, &dir, &token).unwrap();
        assert_eq!(st_c, "409 Conflict");
        assert!(ev_c.is_none());
        let json_c: Value = serde_json::from_slice(&body_c).unwrap();
        assert_eq!(json_c["error"], "conflict");
        assert_eq!(json_c["remoteChanged"], t_init);
        assert_eq!(json_c["remoteName"], "Calc");

        // Matching X-Base-Changed succeeds
        let ok_update = req_with_headers(
            "PUT",
            "/api/sync/board/b1",
            &[("X-Sync-Token", &token), ("X-Base-Changed", &t_init_s)],
            &sample_board("b1", "Calc v2", t_update),
        );
        assert_eq!(
            handle_request_core(&ok_update, &dir, &token).unwrap().0,
            "200 OK"
        );

        // DELETE removes file, writes tombstone, emits delete event
        let del = req_with_headers(
            "DELETE",
            "/api/sync/board/b1",
            &[("X-Sync-Token", &token), ("X-Deleted-At", &t_delete_s)],
            &[],
        );
        let (st_d, _, _, ev_d) = handle_request_core(&del, &dir, &token).unwrap();
        assert_eq!(st_d, "200 OK");
        assert_eq!(
            ev_d,
            Some(SyncUpdatedEvent {
                id: "b1".into(),
                op: "delete".into(),
                changed: t_delete
            })
        );
        assert!(find_board_file(&dir, "b1").is_none());

        // GET /api/sync/boards returns { boards: [], tombstones: [...] }
        let list = req_with_headers("GET", "/api/sync/boards", &[("X-Sync-Token", &token)], &[]);
        let (st_l, _, body_l, _) = handle_request_core(&list, &dir, &token).unwrap();
        assert_eq!(st_l, "200 OK");
        let json_l: Value = serde_json::from_slice(&body_l).unwrap();
        assert_eq!(json_l["boards"].as_array().unwrap().len(), 0);
        assert_eq!(json_l["tombstones"].as_array().unwrap().len(), 1);
        assert_eq!(json_l["tombstones"][0]["id"], "b1");
        assert_eq!(json_l["tombstones"][0]["deletedAt"], t_delete);

        // Newer PUT clears tombstone
        let resurrect = req_with_headers(
            "PUT",
            "/api/sync/board/b1",
            &[("X-Sync-Token", &token)],
            &sample_board("b1", "Calc Reborn", t_resurrect),
        );
        assert_eq!(
            handle_request_core(&resurrect, &dir, &token).unwrap().0,
            "200 OK"
        );
        assert!(read_tombstones(&dir).is_empty());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn no_wildcard_cors_header_in_source() {
        let src = include_str!("sync_server.rs");
        let needle = ["Access-Control-Allow-Origin", ": *"].concat();
        assert!(!src.contains(&needle));
    }

    #[test]
    fn regenerate_token_updates_state_and_url() {
        let state = SyncState::default();
        let initial_token = generate_token().unwrap();
        *lock_or_recover(&state.token) = initial_token.clone();
        *lock_or_recover(&state.info) = SyncServerInfo {
            running: true,
            url: format_sync_url("192.168.1.42", 5180, &initial_token),
            lan_ip: "192.168.1.42".into(),
            port: 5180,
            token: initial_token,
        };
        let old = status(&state);
        let updated = regenerate_token(&state).unwrap();
        assert_ne!(old.token, updated.token);
        assert_eq!(
            updated.url,
            format!("http://192.168.1.42:5180/#sync={}", updated.token)
        );
    }

    #[test]
    fn reject_path_traversal_board_id() {
        let dir = make_temp_dir("traversal");
        let token = generate_token().unwrap();
        let req = req_with_headers(
            "GET",
            "/api/sync/board/../secret",
            &[("X-Sync-Token", &token)],
            &[],
        );
        assert_eq!(
            handle_request_core(&req, &dir, &token).unwrap().0,
            "400 Bad Request"
        );
        let _ = fs::remove_dir_all(&dir);
    }
}
