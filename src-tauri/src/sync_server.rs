use serde::Serialize;
use serde_json::Value;
use std::fs;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream, UdpSocket};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use tauri::{AppHandle, Emitter};

const MAX_BODY_BYTES: usize = 30 * 1024 * 1024;

#[derive(Clone, Serialize, Default)]
pub struct SyncServerInfo {
    pub running: bool,
    pub url: String,
    pub lan_ip: String,
    pub port: u16,
}

#[derive(Default)]
pub struct SyncState {
    stop: Mutex<Option<Arc<AtomicBool>>>,
    info: Mutex<SyncServerInfo>,
}

fn detect_lan_ip() -> String {
    for target in ["8.8.8.8:80", "1.1.1.1:80"] {
        if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
            if sock.connect(target).is_ok() {
                if let Ok(addr) = sock.local_addr() {
                    let ip = addr.ip().to_string();
                    if ip != "127.0.0.1" && ip != "0.0.0.0" {
                        return ip;
                    }
                }
            }
        }
    }
    "127.0.0.1".to_string()
}

fn safe_id(id: &str) -> String {
    id.chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .collect()
}

fn safe_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| match c {
            '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => ' ',
            c if (c as u32) < 32 => ' ',
            _ => c,
        })
        .collect();
    let trimmed = cleaned
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .trim_start_matches('.')
        .chars()
        .take(72)
        .collect::<String>();
    if trimmed.is_empty() {
        "Board".to_string()
    } else {
        trimmed
    }
}

fn content_type(path: &str) -> &'static str {
    match path.rsplit('.').next().unwrap_or("").to_ascii_lowercase().as_str() {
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

fn respond(stream: &mut TcpStream, status: &str, ctype: &str, body: &[u8]) {
    let header = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {ctype}\r\nContent-Length: {}\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, PUT, DELETE, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(header.as_bytes());
    let _ = stream.write_all(body);
    let _ = stream.flush();
}

fn read_request(stream: &mut TcpStream) -> Option<(String, String, Vec<u8>)> {
    let mut buf = Vec::with_capacity(4096);
    let mut chunk = [0u8; 4096];
    let header_end;
    loop {
        let n = stream.read(&mut chunk).ok()?;
        if n == 0 {
            return None;
        }
        buf.extend_from_slice(&chunk[..n]);
        if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
            header_end = pos + 4;
            break;
        }
        if buf.len() > 64 * 1024 {
            return None;
        }
    }
    let header_str = String::from_utf8_lossy(&buf[..header_end]).to_string();
    let mut lines = header_str.lines();
    let request_line = lines.next()?;
    let mut parts = request_line.split_whitespace();
    let method = parts.next()?.to_string();
    let raw_path = parts.next()?.split('?').next().unwrap_or("/").to_string();

    let mut content_length = 0usize;
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            if k.trim().eq_ignore_ascii_case("content-length") {
                content_length = v.trim().parse::<usize>().unwrap_or(0).min(MAX_BODY_BYTES);
            }
        }
    }

    let mut body = buf[header_end..].to_vec();
    while body.len() < content_length {
        let n = stream.read(&mut chunk).ok()?;
        if n == 0 {
            break;
        }
        body.extend_from_slice(&chunk[..n]);
        if body.len() > MAX_BODY_BYTES {
            return None;
        }
    }
    body.truncate(content_length);
    Some((method, raw_path, body))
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
        let Ok(text) = fs::read_to_string(entry.path()) else {
            continue;
        };
        let Ok(json) = serde_json::from_str::<Value>(&text) else {
            continue;
        };
        // Extract `[id]` from `<name> [<id>].board.json`
        let id = name
            .rsplit('[')
            .next()
            .and_then(|s| s.strip_suffix("].board.json"))
            .unwrap_or("")
            .to_string();
        if id.is_empty() {
            continue;
        }
        let title = json.get("name").and_then(|v| v.as_str()).unwrap_or("Untitled");
        let changed = json.get("changed").and_then(|v| v.as_f64()).unwrap_or(0.0);
        out.push(serde_json::json!({
            "id": id,
            "name": title,
            "changed": changed
        }));
    }
    out
}

fn find_board_file(dir: &Path, id: &str) -> Option<PathBuf> {
    let suffix = format!("[{}].board.json", safe_id(id));
    for entry in fs::read_dir(dir).ok()?.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name.ends_with(&suffix) {
            return Some(entry.path());
        }
    }
    None
}

fn handle(stream: &mut TcpStream, app: &AppHandle, dir: &Path) {
    let Some((method, path, body)) = read_request(stream) else {
        return;
    };
    if method == "OPTIONS" {
        return respond(stream, "204 No Content", "text/plain", b"");
    }

    if path == "/api/sync/info" && method == "GET" {
        let count = list_board_meta(dir).len();
        let payload = serde_json::json!({
            "ok": true,
            "app": "math-playground",
            "version": env!("CARGO_PKG_VERSION"),
            "count": count
        });
        return respond(stream, "200 OK", "application/json", payload.to_string().as_bytes());
    }

    if path == "/api/sync/boards" && method == "GET" {
        let list = list_board_meta(dir);
        let body = serde_json::to_string(&list).unwrap_or_else(|_| "[]".to_string());
        return respond(stream, "200 OK", "application/json", body.as_bytes());
    }

    if let Some(id_raw) = path.strip_prefix("/api/sync/board/") {
        let id = safe_id(id_raw);
        if id.is_empty() {
            return respond(stream, "400 Bad Request", "application/json", br#"{"error":"bad id"}"#);
        }
        match method.as_str() {
            "GET" => {
                if let Some(file) = find_board_file(dir, &id) {
                    if let Ok(bytes) = fs::read(file) {
                        return respond(stream, "200 OK", "application/json", &bytes);
                    }
                }
                return respond(stream, "404 Not Found", "application/json", br#"{"error":"not found"}"#);
            }
            "PUT" => {
                let Ok(text) = String::from_utf8(body) else {
                    return respond(stream, "400 Bad Request", "application/json", br#"{"error":"invalid utf8"}"#);
                };
                let Ok(json) = serde_json::from_str::<Value>(&text) else {
                    return respond(stream, "400 Bad Request", "application/json", br#"{"error":"invalid json"}"#);
                };
                if json.get("format").and_then(|v| v.as_str()) != Some("math-playground/board") {
                    return respond(stream, "400 Bad Request", "application/json", br#"{"error":"not a board"}"#);
                }
                let title = safe_name(json.get("name").and_then(|v| v.as_str()).unwrap_or("Untitled"));
                let filename = format!("{title} [{id}].board.json");
                let _ = fs::create_dir_all(dir);
                if let Some(old) = find_board_file(dir, &id) {
                    if old.file_name().and_then(|n| n.to_str()) != Some(&filename) {
                        let _ = fs::remove_file(old);
                    }
                }
                let target = dir.join(&filename);
                let tmp = dir.join(format!("{filename}.tmp"));
                if fs::write(&tmp, text.as_bytes()).is_ok() {
                    if target.exists() {
                        let _ = fs::remove_file(&target);
                    }
                    if fs::rename(&tmp, &target).is_ok() {
                        let _ = app.emit("sync-updated", id);
                        return respond(stream, "200 OK", "application/json", br#"{"ok":true}"#);
                    }
                    let _ = fs::remove_file(&tmp);
                }
                return respond(stream, "500 Internal Server Error", "application/json", br#"{"error":"write failed"}"#);
            }
            "DELETE" => {
                if let Some(file) = find_board_file(dir, &id) {
                    let _ = fs::remove_file(file);
                }
                return respond(stream, "200 OK", "application/json", br#"{"ok":true}"#);
            }
            _ => {
                return respond(stream, "405 Method Not Allowed", "text/plain", b"");
            }
        }
    }

    // Serve bundled frontend assets so iPad needs zero external server.
    let asset_path = {
        let trimmed = path.trim_start_matches('/');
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

pub fn start(app: AppHandle, state: &SyncState, dir: String) -> Result<SyncServerInfo, String> {
    if let Some(old_stop) = state.stop.lock().unwrap().take() {
        old_stop.store(true, Ordering::Relaxed);
    }
    let lan_ip = detect_lan_ip();
    let mut bound = None;
    for port in 5180u16..=5195u16 {
        if let Ok(listener) = TcpListener::bind(("0.0.0.0", port)) {
            bound = Some((listener, port));
            break;
        }
    }
    let (listener, port) = bound.ok_or_else(|| "Could not find a free port (5180–5195).".to_string())?;
    let _ = listener.set_nonblocking(true);

    let stop = Arc::new(AtomicBool::new(false));
    let stop_thread = stop.clone();
    let dir_path = PathBuf::from(&dir);
    let _ = fs::create_dir_all(&dir_path);
    let url = format!("http://{lan_ip}:{port}/");
    let info = SyncServerInfo {
        running: true,
        url,
        lan_ip,
        port,
    };

    *state.stop.lock().unwrap() = Some(stop);
    *state.info.lock().unwrap() = info.clone();

    thread::spawn(move || {
        while !stop_thread.load(Ordering::Relaxed) {
            match listener.accept() {
                Ok((mut stream, _)) => {
                    let _ = stream.set_nonblocking(false);
                    let app_c = app.clone();
                    let dir_c = dir_path.clone();
                    thread::spawn(move || handle(&mut stream, &app_c, &dir_c));
                }
                Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    thread::sleep(std::time::Duration::from_millis(60));
                }
                Err(_) => break,
            }
        }
    });

    Ok(info)
}

pub fn stop(state: &SyncState) {
    if let Some(flag) = state.stop.lock().unwrap().take() {
        flag.store(true, Ordering::Relaxed);
    }
    *state.info.lock().unwrap() = SyncServerInfo::default();
}

pub fn status(state: &SyncState) -> SyncServerInfo {
    state.info.lock().unwrap().clone()
}
