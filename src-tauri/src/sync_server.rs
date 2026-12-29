use crate::{
    atomic_write_board, delete_board_files, filename, find_board_file, lock_or_recover,
    now_epoch_ms, read_tombstones, record_tombstone, remove_tombstone_if_older, write_file_atomic,
    MAX_BOARD_BYTES,
};
use serde::Serialize;
use serde_json::Value;
use std::collections::{HashMap, VecDeque};
use std::fs;
use std::io::{Read, Write};
use std::net::{IpAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::mpsc::{self, SyncSender};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime};
use subtle::ConstantTimeEq;
use tauri::{AppHandle, Emitter};

pub const MAX_BODY_BYTES: usize = 50 * 1024 * 1024;
pub const MAX_LIVE_BODY_BYTES: usize = 10 * 1024 * 1024;
pub const MAX_PICTURE_BYTES: usize = 25 * 1024 * 1024;
const PICTURES_DIR: &str = ".pictures";
const FIREWALL_RULE_NAME: &str = "Math Playground LAN Sync";
const MAX_HEADER_BYTES: usize = 64 * 1024;
const MAX_WORKERS: usize = 32;
const MAX_SSE_CLIENTS: usize = 16;
const MAX_LIVE_HISTORY: usize = 512;
const SSE_CHANNEL_CAPACITY: usize = 128;
const SSE_KEEPALIVE: Duration = Duration::from_secs(15);
const IO_TIMEOUT: Duration = Duration::from_secs(15);
const CONFLICT_SKEW_MS: f64 = 100.0;

#[derive(Clone, Debug, Serialize, Default)]
pub struct SyncServerInfo {
    pub running: bool,
    pub url: String,
    pub lan_ip: String,
    pub port: u16,
    pub token: String,
    pub pair_code: String,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct FirewallStatus {
    pub supported: bool,
    pub allowed: bool,
    pub rule_name: String,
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
pub struct RequestHead {
    pub method: String,
    pub path: String,
    pub query: Option<String>,
    pub headers: HashMap<String, String>,
    pub content_length: usize,
}

#[derive(Debug, Clone)]
pub struct RequestData {
    pub method: String,
    pub path: String,
    pub query: Option<String>,
    pub headers: HashMap<String, String>,
    pub body: Vec<u8>,
}

pub type RouteResponse = (String, &'static str, Vec<u8>, Option<SyncUpdatedEvent>);

fn make_epoch() -> String {
    let mut bytes = [0u8; 8];
    if getrandom::getrandom(&mut bytes).is_err() {
        let nanos = SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos() as u64)
            .unwrap_or(1);
        bytes = nanos.to_le_bytes();
    }
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

pub struct LiveHub {
    epoch: String,
    next_seq: AtomicU64,
    history: Mutex<VecDeque<(u64, String)>>,
    clients: Mutex<Vec<SyncSender<(u64, String)>>>,
    active_sse: AtomicUsize,
}

impl Default for LiveHub {
    fn default() -> Self {
        Self::new()
    }
}

impl LiveHub {
    pub fn new() -> Self {
        Self {
            epoch: make_epoch(),
            next_seq: AtomicU64::new(1),
            history: Mutex::new(VecDeque::new()),
            clients: Mutex::new(Vec::new()),
            active_sse: AtomicUsize::new(0),
        }
    }

    pub fn epoch(&self) -> &str {
        &self.epoch
    }

    pub fn current_seq(&self) -> u64 {
        self.next_seq.load(Ordering::Relaxed).saturating_sub(1)
    }

    pub fn publish(&self, mut json: Value) -> (u64, String, Value) {
        let seq = self.next_seq.fetch_add(1, Ordering::Relaxed);
        let is_preview = json.get("op").and_then(|v| v.as_str()) == Some("preview");
        if let Some(obj) = json.as_object_mut() {
            obj.insert("seq".to_string(), Value::from(seq));
        }
        let text = json.to_string();
        if !is_preview {
            let mut history = lock_or_recover(&self.history);
            history.push_back((seq, text.clone()));
            while history.len() > MAX_LIVE_HISTORY {
                history.pop_front();
            }
        }
        let mut clients = lock_or_recover(&self.clients);
        clients.retain(|tx| match tx.try_send((seq, text.clone())) {
            Ok(()) => true,
            Err(mpsc::TrySendError::Full(_)) => false,
            Err(mpsc::TrySendError::Disconnected(_)) => false,
        });
        (seq, text, json)
    }

    pub fn subscribe(&self, since: u64) -> (Vec<(u64, String)>, mpsc::Receiver<(u64, String)>) {
        let (tx, rx) = mpsc::sync_channel(SSE_CHANNEL_CAPACITY);
        let replay: Vec<(u64, String)> = {
            let history = lock_or_recover(&self.history);
            let mut clients = lock_or_recover(&self.clients);
            clients.push(tx);
            history
                .iter()
                .filter(|(seq, _)| *seq > since)
                .cloned()
                .collect()
        };
        (replay, rx)
    }

    pub fn close_all(&self) {
        lock_or_recover(&self.clients).clear();
    }

    #[cfg(test)]
    pub fn history_len(&self) -> usize {
        lock_or_recover(&self.history).len()
    }
}

struct CounterGuard(Arc<LiveHub>);

impl Drop for CounterGuard {
    fn drop(&mut self) {
        self.0.active_sse.fetch_sub(1, Ordering::Relaxed);
    }
}

const PAIR_MAX_FAILS: u32 = 10;
const PAIR_WINDOW: Duration = Duration::from_secs(60);

#[derive(Default)]
pub struct PairLimiter {
    state: Mutex<Option<(Instant, u32)>>,
}

impl PairLimiter {
    fn is_limited(&self, now: Instant) -> bool {
        let guard = lock_or_recover(&self.state);
        match *guard {
            Some((start, fails)) if now.duration_since(start) < PAIR_WINDOW => {
                fails >= PAIR_MAX_FAILS
            }
            _ => false,
        }
    }

    fn record_failure(&self, now: Instant) {
        let mut guard = lock_or_recover(&self.state);
        match *guard {
            Some((start, fails)) if now.duration_since(start) < PAIR_WINDOW => {
                *guard = Some((start, fails.saturating_add(1)));
            }
            _ => {
                *guard = Some((now, 1));
            }
        }
    }

    fn reset(&self) {
        *lock_or_recover(&self.state) = None;
    }
}

pub struct SyncState {
    stop: Mutex<Option<Arc<AtomicBool>>>,
    info: Mutex<SyncServerInfo>,
    token: Arc<Mutex<String>>,
    token_path: Mutex<Option<PathBuf>>,
    dir: Mutex<Option<Arc<Mutex<PathBuf>>>>,
    live: Arc<LiveHub>,
    pair_limiter: Arc<PairLimiter>,
}

impl Default for SyncState {
    fn default() -> Self {
        Self {
            stop: Mutex::new(None),
            info: Mutex::new(SyncServerInfo::default()),
            token: Arc::new(Mutex::new(String::new())),
            token_path: Mutex::new(None),
            dir: Mutex::new(None),
            live: Arc::new(LiveHub::new()),
            pair_limiter: Arc::new(PairLimiter::default()),
        }
    }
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

fn is_valid_token_hex(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit())
}

pub fn load_or_create_token(path: &Path) -> Result<String, String> {
    if let Ok(raw) = fs::read_to_string(path) {
        let trimmed = raw.trim().to_ascii_lowercase();
        if is_valid_token_hex(&trimmed) {
            return Ok(trimmed);
        }
    }
    let token = generate_token()?;
    write_file_atomic(path, "sync-token.txt", token.as_bytes())?;
    Ok(token)
}

/// Deterministically derives a 6-digit pairing PIN from the persistent sync token.
pub fn derive_pair_code(token: &str) -> String {
    let mut hash: u64 = 0xcbf29ce484222325;
    for b in token.bytes() {
        hash ^= b as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{:06}", hash % 1_000_000)
}

pub fn handle_pair_request(
    req: &RequestData,
    expected_token: &str,
    limiter: &PairLimiter,
    now: Instant,
) -> Option<(String, &'static str, Vec<u8>)> {
    if req.path != "/api/sync/pair" || req.method != "POST" {
        return None;
    }
    if !check_origin_for_mutation(&req.headers) {
        let (s, c, b, _) = err_response("403 Forbidden", "origin mismatch");
        return Some((s, c, b));
    }
    if limiter.is_limited(now) {
        let (s, c, b, _) = err_response(
            "429 Too Many Requests",
            "Too many attempts — wait a minute and try again.",
        );
        return Some((s, c, b));
    }
    let Ok(text) = std::str::from_utf8(&req.body) else {
        let (s, c, b, _) = err_response("400 Bad Request", "invalid utf8");
        return Some((s, c, b));
    };
    let Ok(json) = serde_json::from_str::<Value>(text) else {
        let (s, c, b, _) = err_response("400 Bad Request", "invalid json");
        return Some((s, c, b));
    };
    let raw_code = json.get("code").and_then(|v| v.as_str()).unwrap_or("");
    let digits: String = raw_code
        .chars()
        .filter(|c| !c.is_whitespace() && *c != '-')
        .collect();
    let expected_code = derive_pair_code(expected_token);
    if digits.len() != 6 || !verify_token(&digits, &expected_code) {
        limiter.record_failure(now);
        let (s, c, b, _) = err_response("401 Unauthorized", "Invalid pairing code.");
        return Some((s, c, b));
    }
    limiter.reset();
    let (s, c, b, _) = json_response(
        "200 OK",
        serde_json::json!({ "ok": true, "token": expected_token }),
        None,
    );
    Some((s, c, b))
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

fn is_tauri_origin(origin: &str) -> bool {
    let lower = origin.trim().to_ascii_lowercase();
    matches!(
        lower.as_str(),
        "tauri://localhost" | "http://tauri.localhost" | "https://tauri.localhost"
    )
}

fn check_origin_for_mutation(headers: &HashMap<String, String>) -> bool {
    let Some(origin) = headers.get("origin") else {
        return true;
    };
    if is_tauri_origin(origin) {
        return true;
    }
    let Some(host) = headers.get("host") else {
        return false;
    };
    origin_host_matches(origin, host)
}

fn tauri_cors_origin(headers: &HashMap<String, String>) -> Option<&str> {
    let origin = headers.get("origin")?.trim();
    is_tauri_origin(origin).then_some(origin)
}

fn respond_with_cors(
    stream: &mut TcpStream,
    status: &str,
    ctype: &str,
    body: &[u8],
    cors_origin: Option<&str>,
) {
    let cors_headers = match cors_origin {
        Some(origin) => format!(
            "Access-Control-Allow-Origin: {origin}\r\nAccess-Control-Allow-Headers: Content-Type, X-Sync-Token, X-Base-Changed, X-Deleted-At, X-Sync-Pictures\r\nAccess-Control-Allow-Methods: GET, POST, PUT, DELETE, HEAD, OPTIONS\r\nVary: Origin\r\n"
        ),
        None => String::new(),
    };
    let header = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {ctype}\r\nContent-Length: {}\r\n{cors_headers}X-Content-Type-Options: nosniff\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(header.as_bytes());
    let _ = stream.write_all(body);
    let _ = stream.flush();
}

fn respond(stream: &mut TcpStream, status: &str, ctype: &str, body: &[u8]) {
    respond_with_cors(stream, status, ctype, body, None);
}

pub fn read_request_head<R: Read>(reader: &mut R) -> Result<(RequestHead, Vec<u8>), ReadError> {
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
    let (path, query) = match raw_target.split_once('?') {
        Some((p, q)) => (p.to_string(), Some(q.to_string())),
        None => (raw_target.to_string(), None),
    };

    let mut headers = HashMap::new();
    let mut seen_cl = false;
    for line in lines {
        if line.is_empty() {
            continue;
        }
        if let Some((k, v)) = line.split_once(':') {
            let key = k.trim().to_ascii_lowercase();
            let val = v.trim().to_string();
            if key == "content-length" {
                if seen_cl {
                    return Err(ReadError::BadRequest);
                }
                seen_cl = true;
            }
            if key == "transfer-encoding" && !val.is_empty() {
                return Err(ReadError::BadRequest);
            }
            headers.insert(key, val);
        }
    }

    let content_length = if let Some(cl_raw) = headers.get("content-length") {
        let cl_trimmed = cl_raw.trim();
        if cl_trimmed.is_empty() || !cl_trimmed.bytes().all(|b| b.is_ascii_digit()) {
            return Err(ReadError::BadRequest);
        }
        cl_trimmed
            .parse::<usize>()
            .map_err(|_| ReadError::PayloadTooLarge)?
    } else {
        0usize
    };

    let leftover = buf[header_end..].to_vec();
    Ok((
        RequestHead {
            method,
            path,
            query,
            headers,
            content_length,
        },
        leftover,
    ))
}

pub fn read_request_body<R: Read>(
    reader: &mut R,
    mut body: Vec<u8>,
    content_length: usize,
    max_bytes: usize,
) -> Result<Vec<u8>, ReadError> {
    if content_length > max_bytes || body.len() > max_bytes {
        return Err(ReadError::PayloadTooLarge);
    }
    let mut chunk = [0u8; 8192];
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
    Ok(body)
}

pub fn read_request<R: Read>(reader: &mut R) -> Result<RequestData, ReadError> {
    let (head, leftover) = read_request_head(reader)?;
    let body = read_request_body(reader, leftover, head.content_length, MAX_BODY_BYTES)?;
    Ok(RequestData {
        method: head.method,
        path: head.path,
        query: head.query,
        headers: head.headers,
        body,
    })
}

fn route_body_limit(method: &str, path: &str) -> usize {
    match method {
        "PUT" if path.starts_with("/api/sync/board/") => MAX_BODY_BYTES,
        "PUT" if path.starts_with("/api/sync/picture/") => MAX_PICTURE_BYTES,
        "POST" if path.starts_with("/api/sync/live/") => MAX_LIVE_BODY_BYTES,
        "POST" if path == "/api/sync/pair" => 4096,
        _ => 4096,
    }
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

pub fn is_valid_picture_hash(s: &str) -> bool {
    s.len() == 32 && s.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn picture_ext_for_mime(mime: &str) -> Option<&'static str> {
    let base = mime.split(';').next().unwrap_or("").trim().to_ascii_lowercase();
    match base.as_str() {
        "image/png" => Some("png"),
        "image/jpeg" | "image/jpg" => Some("jpg"),
        "image/webp" => Some("webp"),
        "image/gif" => Some("gif"),
        "image/avif" => Some("avif"),
        _ => None,
    }
}

fn picture_mime_for_ext(ext: &str) -> Option<&'static str> {
    match ext.to_ascii_lowercase().as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "webp" => Some("image/webp"),
        "gif" => Some("image/gif"),
        "avif" => Some("image/avif"),
        _ => None,
    }
}

fn find_picture_file(dir: &Path, hash: &str) -> Option<(PathBuf, &'static str)> {
    if !is_valid_picture_hash(hash) {
        return None;
    }
    let pic_dir = dir.join(PICTURES_DIR);
    for ext in ["png", "jpg", "webp", "gif", "avif"] {
        let candidate = pic_dir.join(format!("{hash}.{ext}"));
        if let Ok(meta) = fs::metadata(&candidate) {
            if meta.is_file() && meta.len() <= MAX_PICTURE_BYTES as u64 {
                if let Some(mime) = picture_mime_for_ext(ext) {
                    return Some((candidate, mime));
                }
            }
        }
    }
    None
}

pub fn read_picture_bytes(dir: &Path, hash: &str) -> Option<(String, Vec<u8>)> {
    let (path, mime) = find_picture_file(dir, hash)?;
    let bytes = fs::read(path).ok()?;
    Some((mime.to_string(), bytes))
}

pub fn write_picture_bytes(
    dir: &Path,
    hash: &str,
    mime: &str,
    bytes: &[u8],
) -> Result<(), &'static str> {
    if !is_valid_picture_hash(hash) {
        return Err("bad picture hash");
    }
    if bytes.len() > MAX_PICTURE_BYTES {
        return Err("picture too large");
    }
    let ext = picture_ext_for_mime(mime).ok_or("unsupported media type")?;
    let pic_dir = dir.join(PICTURES_DIR);
    let target = pic_dir.join(format!("{hash}.{ext}"));
    write_file_atomic(&target, &format!("{hash}.{ext}"), bytes).map_err(|_| "write failed")
}

fn decode_base64_simple(input: &str) -> Option<Vec<u8>> {
    fn val(b: u8) -> Option<u8> {
        match b {
            b'A'..=b'Z' => Some(b - b'A'),
            b'a'..=b'z' => Some(b - b'a' + 26),
            b'0'..=b'9' => Some(b - b'0' + 52),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    }
    let clean: Vec<u8> = input
        .bytes()
        .filter(|b| !b.is_ascii_whitespace())
        .collect();
    if clean.is_empty() || clean.len() % 4 != 0 {
        return None;
    }
    let mut out = Vec::with_capacity((clean.len() / 4) * 3);
    for chunk in clean.chunks_exact(4) {
        let a = val(chunk[0])?;
        let b = val(chunk[1])?;
        out.push((a << 2) | (b >> 4));
        if chunk[2] != b'=' {
            let c = val(chunk[2])?;
            out.push(((b & 0x0f) << 4) | (c >> 2));
            if chunk[3] != b'=' {
                let d = val(chunk[3])?;
                out.push(((c & 0x03) << 6) | d);
            }
        } else if chunk[3] != b'=' {
            return None;
        }
    }
    Some(out)
}

fn strip_board_pictures_to_refs(dir: &Path, bytes: &[u8]) -> Option<Vec<u8>> {
    let mut json = serde_json::from_slice::<Value>(bytes).ok()?;
    let pics = json.get_mut("pictures").and_then(|v| v.as_object_mut())?;
    let mut changed = false;
    for (id, val) in pics.iter_mut() {
        if !is_valid_picture_hash(id) {
            continue;
        }
        if let Some(s) = val.as_str() {
            if s.starts_with("data:") && find_picture_file(dir, id).is_some() {
                *val = Value::String(format!("ref:{id}"));
                changed = true;
            }
        }
    }
    if changed {
        serde_json::to_vec(&json).ok()
    } else {
        None
    }
}

fn extract_inline_data_pictures_to_store(dir: &Path, json: &mut Value) {
    let Some(pics) = json.get_mut("pictures").and_then(|v| v.as_object_mut()) else {
        return;
    };
    let max_b64_len = (MAX_PICTURE_BYTES / 3 + 2) * 4;
    for (id, val) in pics.iter() {
        if !is_valid_picture_hash(id) {
            continue;
        }
        let Some(addr) = val.as_str() else {
            continue;
        };
        let Some(rest) = addr.strip_prefix("data:") else {
            continue;
        };
        let Some((meta, b64)) = rest.split_once(";base64,") else {
            continue;
        };
        if b64.len() > max_b64_len {
            continue;
        }
        if picture_ext_for_mime(meta).is_none() {
            continue;
        }
        if find_picture_file(dir, id).is_some() {
            continue;
        }
        if let Some(raw) = decode_base64_simple(b64) {
            if raw.len() <= MAX_PICTURE_BYTES {
                let _ = write_picture_bytes(dir, id, meta, &raw);
            }
        }
    }
}

pub fn handle_request_core(
    req: &RequestData,
    dir: &Path,
    expected_token: &str,
) -> Option<RouteResponse> {
    if req.method == "OPTIONS" {
        return if !check_origin_for_mutation(&req.headers) {
            Some(err_response("403 Forbidden", "origin mismatch"))
        } else if tauri_cors_origin(&req.headers).is_some() {
            Some(("204 No Content".to_string(), "text/plain", b"".to_vec(), None))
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
            "authRequired": true,
            "binaryPictures": true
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

    if let Some(hash_raw) = req.path.strip_prefix("/api/sync/picture/") {
        let hash = hash_raw.trim().to_ascii_lowercase();
        if !is_valid_picture_hash(&hash) || hash != hash_raw {
            return Some(err_response("400 Bad Request", "bad picture hash"));
        }
        return match req.method.as_str() {
            "HEAD" => {
                if let Some((_path, mime)) = find_picture_file(dir, &hash) {
                    Some(("200 OK".to_string(), mime, b"".to_vec(), None))
                } else {
                    Some(err_response("404 Not Found", "not found"))
                }
            }
            "GET" => {
                if let Some((path, mime)) = find_picture_file(dir, &hash) {
                    if let Ok(bytes) = fs::read(path) {
                        return Some(("200 OK".to_string(), mime, bytes, None));
                    }
                }
                Some(err_response("404 Not Found", "not found"))
            }
            "PUT" => {
                if req.body.len() > MAX_PICTURE_BYTES {
                    return Some(err_response("413 Payload Too Large", "picture too large"));
                }
                let mime = req
                    .headers
                    .get("content-type")
                    .map(|s| s.as_str())
                    .unwrap_or("");
                if picture_ext_for_mime(mime).is_none() {
                    return Some(err_response(
                        "415 Unsupported Media Type",
                        "unsupported media type",
                    ));
                }
                match write_picture_bytes(dir, &hash, mime, &req.body) {
                    Ok(()) => Some(json_response(
                        "200 OK",
                        serde_json::json!({ "ok": true, "hash": hash }),
                        None,
                    )),
                    Err("picture too large") => {
                        Some(err_response("413 Payload Too Large", "picture too large"))
                    }
                    Err("unsupported media type") => Some(err_response(
                        "415 Unsupported Media Type",
                        "unsupported media type",
                    )),
                    Err(_) => Some(err_response("500 Internal Server Error", "write failed")),
                }
            }
            _ => Some((
                "405 Method Not Allowed".to_string(),
                "text/plain",
                b"".to_vec(),
                None,
            )),
        };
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
                                let wants_refs = req
                                    .headers
                                    .get("x-sync-pictures")
                                    .map(|v| v.trim().eq_ignore_ascii_case("refs"))
                                    .unwrap_or(false);
                                if wants_refs {
                                    if let Ok(mut parsed) = serde_json::from_slice::<Value>(&bytes) {
                                        extract_inline_data_pictures_to_store(dir, &mut parsed);
                                    }
                                    if let Some(slim) = strip_board_pictures_to_refs(dir, &bytes) {
                                        return Some((
                                            "200 OK".to_string(),
                                            "application/json",
                                            slim,
                                            None,
                                        ));
                                    }
                                }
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
                let Ok(mut json) = serde_json::from_str::<Value>(text) else {
                    return Some(err_response("400 Bad Request", "invalid json"));
                };
                if json.get("format").and_then(|v| v.as_str()) != Some("math-playground/board") {
                    return Some(err_response("400 Bad Request", "not a board"));
                }
                if !json.get("objects").map(|v| v.is_array()).unwrap_or(false) {
                    return Some(err_response("400 Bad Request", "missing objects array"));
                }
                extract_inline_data_pictures_to_store(dir, &mut json);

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

fn query_param(query: Option<&str>, key: &str) -> Option<String> {
    let q = query?;
    for pair in q.split('&') {
        if pair.is_empty() {
            continue;
        }
        let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
        if k == key {
            return Some(percent_decode(v));
        }
    }
    None
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2])) {
                out.push((hi << 4) | lo);
                i += 3;
                continue;
            }
        } else if bytes[i] == b'+' {
            out.push(b' ');
            i += 1;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn validate_live_payload(text: &str) -> Result<Value, &'static str> {
    let mut json = serde_json::from_str::<Value>(text).map_err(|_| "invalid json")?;
    let Some(obj) = json.as_object_mut() else {
        return Err("expected json object");
    };
    let op = obj.get("op").and_then(|v| v.as_str()).unwrap_or("");
    if !matches!(op, "patch" | "name" | "preview") {
        return Err("invalid live op");
    }
    Ok(json)
}

pub fn handle_live_post(
    req: &RequestData,
    live: &LiveHub,
    expected_token: &str,
) -> Option<(String, &'static str, Vec<u8>, Option<Value>)> {
    if req.method != "POST" {
        return None;
    }
    let id_raw = req.path.strip_prefix("/api/sync/live/")?;
    if !check_origin_for_mutation(&req.headers) {
        let (s, c, b, _) = err_response("403 Forbidden", "origin mismatch");
        return Some((s, c, b, None));
    }
    let provided_token = req
        .headers
        .get("x-sync-token")
        .map(|s| s.as_str())
        .unwrap_or("");
    if !verify_token(provided_token, expected_token) {
        let (s, c, b, _) = err_response("401 Unauthorized", "unauthorized");
        return Some((s, c, b, None));
    }
    let id = filename::safe_id(id_raw);
    if id.is_empty() || id != id_raw {
        let (s, c, b, _) = err_response("400 Bad Request", "bad id");
        return Some((s, c, b, None));
    }
    if req.body.len() > MAX_LIVE_BODY_BYTES {
        let (s, c, b, _) = err_response("413 Payload Too Large", "payload too large");
        return Some((s, c, b, None));
    }
    let Ok(text) = std::str::from_utf8(&req.body) else {
        let (s, c, b, _) = err_response("400 Bad Request", "invalid utf8");
        return Some((s, c, b, None));
    };
    let mut json = match validate_live_payload(text) {
        Ok(v) => v,
        Err(msg) => {
            let (s, c, b, _) = err_response("400 Bad Request", msg);
            return Some((s, c, b, None));
        }
    };
    if let Some(obj) = json.as_object_mut() {
        obj.insert("boardId".to_string(), Value::String(id));
    }
    let (seq, _, published) = live.publish(json);
    let (s, c, b, _) = json_response(
        "200 OK",
        serde_json::json!({ "ok": true, "seq": seq }),
        None,
    );
    Some((s, c, b, Some(published)))
}

fn check_sse_auth(req: &RequestData, expected_token: &str) -> bool {
    let header_token = req.headers.get("x-sync-token").map(|s| s.as_str());
    let query_tok = query_param(req.query.as_deref(), "token");
    let provided = header_token
        .filter(|s| !s.is_empty())
        .or(query_tok.as_deref())
        .unwrap_or("");
    verify_token(provided, expected_token)
}

fn handle_sse(
    stream: &mut TcpStream,
    req: &RequestData,
    live: &Arc<LiveHub>,
    expected_token: &str,
    stop: &Arc<AtomicBool>,
    cors_origin: Option<&str>,
) {
    if !check_sse_auth(req, expected_token) {
        return respond_with_cors(
            stream,
            "401 Unauthorized",
            "application/json",
            br#"{"error":"unauthorized"}"#,
            cors_origin,
        );
    }
    let prev = live.active_sse.fetch_add(1, Ordering::Relaxed);
    if prev >= MAX_SSE_CLIENTS {
        live.active_sse.fetch_sub(1, Ordering::Relaxed);
        return respond_with_cors(
            stream,
            "503 Service Unavailable",
            "application/json",
            br#"{"error":"too many live clients"}"#,
            cors_origin,
        );
    }
    let _guard = CounterGuard(live.clone());

    let raw_since = query_param(req.query.as_deref(), "since")
        .and_then(|s| s.trim().parse::<u64>().ok())
        .unwrap_or(0);
    let current = live.current_seq();
    let since = if raw_since > current { 0 } else { raw_since };

    let _ = stream.set_nodelay(true);
    let _ = stream.set_write_timeout(Some(Duration::from_secs(5)));

    let cors_line = match cors_origin {
        Some(origin) => format!("Access-Control-Allow-Origin: {origin}\r\nVary: Origin\r\n"),
        None => String::new(),
    };
    let hello = serde_json::json!({ "epoch": live.epoch(), "seq": current }).to_string();
    let header = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream; charset=utf-8\r\nCache-Control: no-cache\r\nConnection: keep-alive\r\n{cors_line}X-Accel-Buffering: no\r\nX-Content-Type-Options: nosniff\r\n\r\n: connected\n\nevent: hello\ndata: {hello}\n\n"
    );
    if stream.write_all(header.as_bytes()).is_err() || stream.flush().is_err() {
        return;
    }

    let (replay, rx) = live.subscribe(since);
    let mut last_sent = since;
    for (seq, data) in replay {
        if stop.load(Ordering::Relaxed) {
            return;
        }
        let frame = format!("id: {seq}\nevent: delta\ndata: {data}\n\n");
        if stream.write_all(frame.as_bytes()).is_err() || stream.flush().is_err() {
            return;
        }
        last_sent = seq;
    }

    while !stop.load(Ordering::Relaxed) {
        match rx.recv_timeout(SSE_KEEPALIVE) {
            Ok((seq, data)) => {
                if seq <= last_sent {
                    continue;
                }
                let frame = format!("id: {seq}\nevent: delta\ndata: {data}\n\n");
                if stream.write_all(frame.as_bytes()).is_err() || stream.flush().is_err() {
                    break;
                }
                last_sent = seq;
            }
            Err(mpsc::RecvTimeoutError::Timeout) => {
                if stream.write_all(b": ping\n\n").is_err() || stream.flush().is_err() {
                    break;
                }
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }
    }
}

pub fn broadcast_live(state: &SyncState, payload: &str) -> Result<u64, String> {
    let json = validate_live_payload(payload).map_err(|e| e.to_string())?;
    let (seq, _, _) = state.live.publish(json);
    Ok(seq)
}

fn handle(
    stream: &mut TcpStream,
    app: &AppHandle,
    dir: &Arc<Mutex<PathBuf>>,
    token: &Arc<Mutex<String>>,
    live: &Arc<LiveHub>,
    pair_limiter: &Arc<PairLimiter>,
    stop: &Arc<AtomicBool>,
    worker_guard: WorkerGuard,
) {
    let (head, leftover) = match read_request_head(stream) {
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

    let token_snapshot = lock_or_recover(token).clone();
    let cors_origin: Option<String> = tauri_cors_origin(&head.headers).map(str::to_string);

    if head.path == "/api/sync/events" && head.method == "GET" {
        let req = RequestData {
            method: head.method,
            path: head.path,
            query: head.query,
            headers: head.headers,
            body: Vec::new(),
        };
        drop(worker_guard);
        handle_sse(
            stream,
            &req,
            live,
            &token_snapshot,
            stop,
            cors_origin.as_deref(),
        );
        return;
    }

    // Check origin & auth BEFORE allocating or reading any large request body.
    if head.path.starts_with("/api/sync/") && head.method != "OPTIONS" {
        let is_public_info = head.path == "/api/sync/info" && head.method == "GET";
        let is_pair = head.path == "/api/sync/pair" && head.method == "POST";
        if matches!(head.method.as_str(), "PUT" | "DELETE" | "POST")
            && !check_origin_for_mutation(&head.headers)
        {
            return respond_with_cors(
                stream,
                "403 Forbidden",
                "application/json",
                br#"{"error":"origin mismatch"}"#,
                cors_origin.as_deref(),
            );
        }
        if is_pair && pair_limiter.is_limited(Instant::now()) {
            return respond_with_cors(
                stream,
                "429 Too Many Requests",
                "application/json",
                br#"{"error":"Too many attempts - wait a minute and try again."}"#,
                cors_origin.as_deref(),
            );
        }
        if !is_public_info && !is_pair {
            let provided = head
                .headers
                .get("x-sync-token")
                .map(|s| s.as_str())
                .unwrap_or("");
            if !verify_token(provided, &token_snapshot) {
                return respond_with_cors(
                    stream,
                    "401 Unauthorized",
                    "application/json",
                    br#"{"error":"unauthorized"}"#,
                    cors_origin.as_deref(),
                );
            }
        }
    }

    let max_body = route_body_limit(&head.method, &head.path);
    let body = match read_request_body(stream, leftover, head.content_length, max_body) {
        Ok(b) => b,
        Err(ReadError::PayloadTooLarge) => {
            return respond_with_cors(
                stream,
                "413 Payload Too Large",
                "application/json",
                br#"{"error":"payload too large"}"#,
                cors_origin.as_deref(),
            );
        }
        Err(ReadError::BadRequest) => {
            return respond_with_cors(
                stream,
                "400 Bad Request",
                "application/json",
                br#"{"error":"bad request"}"#,
                cors_origin.as_deref(),
            );
        }
        Err(ReadError::Io) => return,
    };

    let req = RequestData {
        method: head.method,
        path: head.path,
        query: head.query,
        headers: head.headers,
        body,
    };

    if let Some((status, ctype, body)) =
        handle_pair_request(&req, &token_snapshot, pair_limiter, Instant::now())
    {
        return respond_with_cors(stream, &status, ctype, &body, cors_origin.as_deref());
    }

    if let Some((status, ctype, body, published)) = handle_live_post(&req, live, &token_snapshot) {
        if let Some(val) = published {
            let _ = app.emit("sync-live-delta", &val);
        }
        return respond_with_cors(stream, &status, ctype, &body, cors_origin.as_deref());
    }

    let dir_snapshot = lock_or_recover(dir).clone();

    if let Some((status, ctype, body, event)) =
        handle_request_core(&req, &dir_snapshot, &token_snapshot)
    {
        if let Some(ev) = event {
            let _ = app.emit("sync-updated", ev);
        }
        return respond_with_cors(stream, &status, ctype, &body, cors_origin.as_deref());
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

pub fn start(
    app: AppHandle,
    state: &SyncState,
    dir_path: PathBuf,
    token_file: PathBuf,
) -> Result<SyncServerInfo, String> {
    if let Some(old_stop) = lock_or_recover(&state.stop).take() {
        old_stop.store(true, Ordering::Relaxed);
        state.live.close_all();
        thread::sleep(Duration::from_millis(80));
    }

    let token = {
        let mut guard = lock_or_recover(&state.token);
        if guard.is_empty() {
            *guard = load_or_create_token(&token_file)?;
        }
        guard.clone()
    };
    *lock_or_recover(&state.token_path) = Some(token_file);
    let pair_code = derive_pair_code(&token);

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
    let shared_live = state.live.clone();
    let shared_limiter = state.pair_limiter.clone();
    let active_workers = Arc::new(AtomicUsize::new(0));

    let url = format_sync_url(&lan_ip, port, &token);
    let info = SyncServerInfo {
        running: true,
        url,
        lan_ip,
        port,
        token,
        pair_code,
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
                    let live_c = shared_live.clone();
                    let limiter_c = shared_limiter.clone();
                    let stop_c = stop_thread.clone();
                    let guard = WorkerGuard(active_workers.clone());
                    thread::spawn(move || {
                        handle(
                            &mut stream,
                            &app_c,
                            &dir_c,
                            &token_c,
                            &live_c,
                            &limiter_c,
                            &stop_c,
                            guard,
                        );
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
    state.live.close_all();
    *lock_or_recover(&state.dir) = None;
    let existing_token = lock_or_recover(&state.token).clone();
    let existing_code = if existing_token.is_empty() {
        String::new()
    } else {
        derive_pair_code(&existing_token)
    };
    *lock_or_recover(&state.info) = SyncServerInfo {
        token: existing_token,
        pair_code: existing_code,
        ..SyncServerInfo::default()
    };
}

pub fn check_firewall_status() -> FirewallStatus {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        use std::process::Command;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let sys_root = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".to_string());
        let ps_exe = format!(r"{sys_root}\System32\WindowsPowerShell\v1.0\powershell.exe");
        let script = r#"
$allowed = $false
$named = Get-NetFirewallRule -DisplayName 'Math Playground LAN Sync' -Direction Inbound -Action Allow -Enabled True -ErrorAction SilentlyContinue
if ($named) { $allowed = $true }
if (-not $allowed) {
  $rules = Get-NetFirewallRule -Direction Inbound -Action Allow -Enabled True -ErrorAction SilentlyContinue
  foreach ($r in $rules) {
    $pf = $r | Get-NetFirewallPortFilter -ErrorAction SilentlyContinue
    if ($pf -and $pf.Protocol -eq 'TCP') {
      foreach ($p in @($pf.LocalPort)) {
        if ($p -eq '5180' -or $p -eq '5180-5195') { $allowed = $true; break }
        if ($p -match '^(\d+)-(\d+)$' -and [int]$matches[1] -le 5180 -and [int]$matches[2] -ge 5180) { $allowed = $true; break }
      }
    }
    if ($allowed) { break }
  }
}
if ($allowed) { Write-Output 'ALLOWED' } else { Write-Output 'BLOCKED' }
"#;
        let out = Command::new(&ps_exe)
            .args(["-NoProfile", "-NonInteractive", "-Command", script])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
        let allowed = out
            .map(|o| String::from_utf8_lossy(&o.stdout).trim() == "ALLOWED")
            .unwrap_or(false);
        return FirewallStatus {
            supported: true,
            allowed,
            rule_name: FIREWALL_RULE_NAME.to_string(),
        };
    }
    #[cfg(not(target_os = "windows"))]
    {
        FirewallStatus {
            supported: false,
            allowed: true,
            rule_name: String::new(),
        }
    }
}

pub fn allow_firewall_access() -> Result<FirewallStatus, String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        use std::process::Command;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let sys_root = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".to_string());
        let ps_exe = format!(r"{sys_root}\System32\WindowsPowerShell\v1.0\powershell.exe");
        let netsh_exe = format!(r"{sys_root}\System32\netsh.exe");
        let script = format!(
            "Start-Process '{}' -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList 'advfirewall firewall add rule name=\"Math Playground LAN Sync\" dir=in action=allow protocol=TCP localport=5180-5195 profile=private'",
            netsh_exe.replace('\'', "''")
        );
        let res = Command::new(&ps_exe)
            .args(["-NoProfile", "-NonInteractive", "-Command", &script])
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map_err(|e| format!("Failed to launch firewall prompt: {e}"))?;
        let status = check_firewall_status();
        if status.allowed {
            Ok(status)
        } else if !res.success() {
            Err("Windows Firewall prompt was cancelled or denied.".to_string())
        } else {
            Err("Windows Firewall rule was not detected after applying.".to_string())
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        Ok(FirewallStatus {
            supported: false,
            allowed: true,
            rule_name: String::new(),
        })
    }
}

pub fn status(state: &SyncState) -> SyncServerInfo {
    lock_or_recover(&state.info).clone()
}

pub fn regenerate_token(state: &SyncState) -> Result<SyncServerInfo, String> {
    let new_token = generate_token()?;
    if let Some(path) = lock_or_recover(&state.token_path).clone() {
        write_file_atomic(&path, "sync-token.txt", new_token.as_bytes())?;
    }
    let new_code = derive_pair_code(&new_token);
    *lock_or_recover(&state.token) = new_token.clone();
    let mut info = lock_or_recover(&state.info);
    info.token = new_token.clone();
    info.pair_code = new_code;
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
            query: None,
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
    fn picture_routes_validate_store_and_strip_board_refs() {
        let dir = make_temp_dir("pictures");
        let token = generate_token().unwrap();
        let valid_hash = "0123456789abcdef0123456789abcdef";

        // Reject bad hash / path traversal
        let bad_hash = req_with_headers(
            "PUT",
            "/api/sync/picture/../evil",
            &[("X-Sync-Token", &token), ("Content-Type", "image/png")],
            b"png",
        );
        assert_eq!(
            handle_request_core(&bad_hash, &dir, &token).unwrap().0,
            "400 Bad Request"
        );

        // Reject unsupported media type (SVG)
        let bad_mime = req_with_headers(
            "PUT",
            &format!("/api/sync/picture/{valid_hash}"),
            &[("X-Sync-Token", &token), ("Content-Type", "image/svg+xml")],
            b"<svg/>",
        );
        assert_eq!(
            handle_request_core(&bad_mime, &dir, &token).unwrap().0,
            "415 Unsupported Media Type"
        );

        // Reject cross-origin PUT
        let bad_origin = req_with_headers(
            "PUT",
            &format!("/api/sync/picture/{valid_hash}"),
            &[
                ("Host", "192.168.1.10:5180"),
                ("Origin", "http://evil.example"),
                ("X-Sync-Token", &token),
                ("Content-Type", "image/png"),
            ],
            b"bytes",
        );
        assert_eq!(
            handle_request_core(&bad_origin, &dir, &token).unwrap().0,
            "403 Forbidden"
        );

        // HEAD before upload returns 404
        let head_miss = req_with_headers(
            "HEAD",
            &format!("/api/sync/picture/{valid_hash}"),
            &[("X-Sync-Token", &token)],
            &[],
        );
        assert_eq!(
            handle_request_core(&head_miss, &dir, &token).unwrap().0,
            "404 Not Found"
        );

        // PUT valid PNG succeeds, HEAD & GET return 200 with exact bytes & MIME
        let payload = b"\x89PNG\r\n\x1a\nhello";
        let put_ok = req_with_headers(
            "PUT",
            &format!("/api/sync/picture/{valid_hash}"),
            &[("X-Sync-Token", &token), ("Content-Type", "image/png")],
            payload,
        );
        assert_eq!(
            handle_request_core(&put_ok, &dir, &token).unwrap().0,
            "200 OK"
        );

        let head_hit = req_with_headers(
            "HEAD",
            &format!("/api/sync/picture/{valid_hash}"),
            &[("X-Sync-Token", &token)],
            &[],
        );
        let (st_h, ct_h, _, _) = handle_request_core(&head_hit, &dir, &token).unwrap();
        assert_eq!(st_h, "200 OK");
        assert_eq!(ct_h, "image/png");

        let get_hit = req_with_headers(
            "GET",
            &format!("/api/sync/picture/{valid_hash}"),
            &[("X-Sync-Token", &token)],
            &[],
        );
        let (st_g, ct_g, body_g, _) = handle_request_core(&get_hit, &dir, &token).unwrap();
        assert_eq!(st_g, "200 OK");
        assert_eq!(ct_g, "image/png");
        assert_eq!(body_g, payload);

        // GET board with X-Sync-Pictures: refs strips data: URLs to ref:<hash>
        let inline_board = serde_json::json!({
            "format": "math-playground/board",
            "v": 1,
            "id": "bp1",
            "name": "Pic Board",
            "changed": 1000.0,
            "pictures": {
                (valid_hash): "data:image/png;base64,iVBORw0KGgo="
            },
            "objects": []
        })
        .to_string()
        .into_bytes();
        let put_b = req_with_headers(
            "PUT",
            "/api/sync/board/bp1",
            &[("X-Sync-Token", &token)],
            &inline_board,
        );
        assert_eq!(
            handle_request_core(&put_b, &dir, &token).unwrap().0,
            "200 OK"
        );

        let get_refs = req_with_headers(
            "GET",
            "/api/sync/board/bp1",
            &[("X-Sync-Token", &token), ("X-Sync-Pictures", "refs")],
            &[],
        );
        let (st_r, _, body_r, _) = handle_request_core(&get_refs, &dir, &token).unwrap();
        assert_eq!(st_r, "200 OK");
        let parsed: Value = serde_json::from_slice(&body_r).unwrap();
        assert_eq!(parsed["pictures"][valid_hash], format!("ref:{valid_hash}"));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn duplicate_content_length_and_route_body_cap_rejected() {
        let dup = b"PUT /api/sync/board/b1 HTTP/1.1\r\nHost: 127.0.0.1:5180\r\nContent-Length: 2\r\nContent-Length: 5\r\n\r\nhi";
        let mut cursor = Cursor::new(&dup[..]);
        assert_eq!(read_request_head(&mut cursor).unwrap_err(), ReadError::BadRequest);

        let te = b"PUT /api/sync/board/b1 HTTP/1.1\r\nHost: 127.0.0.1:5180\r\nTransfer-Encoding: gzip\r\n\r\n";
        let mut te_cursor = Cursor::new(&te[..]);
        assert_eq!(read_request_head(&mut te_cursor).unwrap_err(), ReadError::BadRequest);

        assert_eq!(route_body_limit("POST", "/api/sync/pair"), 4096);
        assert_eq!(route_body_limit("POST", "/api/sync/live/b1"), MAX_LIVE_BODY_BYTES);
        assert_eq!(route_body_limit("PUT", "/api/sync/picture/abc"), MAX_PICTURE_BYTES);
        assert_eq!(route_body_limit("PUT", "/api/sync/board/b1"), MAX_BODY_BYTES);

        let oversized_pair = Cursor::new(Vec::<u8>::new());
        let mut cur = oversized_pair;
        assert_eq!(
            read_request_body(&mut cur, Vec::new(), 8192, route_body_limit("POST", "/api/sync/pair")).unwrap_err(),
            ReadError::PayloadTooLarge
        );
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
            token: initial_token.clone(),
            pair_code: derive_pair_code(&initial_token),
        };
        let old = status(&state);
        let updated = regenerate_token(&state).unwrap();
        assert_ne!(old.token, updated.token);
        assert_eq!(updated.pair_code, derive_pair_code(&updated.token));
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

    #[test]
    fn live_post_validates_publishes_and_skips_preview_history() {
        let live = LiveHub::new();
        let token = generate_token().unwrap();
        let (_replay, rx) = live.subscribe(0);

        let missing_tok = req_with_headers("POST", "/api/sync/live/b1", &[], br#"{"op":"patch"}"#);
        assert_eq!(
            handle_live_post(&missing_tok, &live, &token).unwrap().0,
            "401 Unauthorized"
        );

        let bad_origin = req_with_headers(
            "POST",
            "/api/sync/live/b1",
            &[
                ("Host", "192.168.1.10:5180"),
                ("Origin", "http://evil.example"),
                ("X-Sync-Token", &token),
            ],
            br#"{"op":"patch"}"#,
        );
        assert_eq!(
            handle_live_post(&bad_origin, &live, &token).unwrap().0,
            "403 Forbidden"
        );

        let bad_id = req_with_headers(
            "POST",
            "/api/sync/live/../bad",
            &[("X-Sync-Token", &token)],
            br#"{"op":"patch"}"#,
        );
        assert_eq!(
            handle_live_post(&bad_id, &live, &token).unwrap().0,
            "400 Bad Request"
        );

        let bad_op = req_with_headers(
            "POST",
            "/api/sync/live/b1",
            &[("X-Sync-Token", &token)],
            br#"{"op":"drop"}"#,
        );
        assert_eq!(
            handle_live_post(&bad_op, &live, &token).unwrap().0,
            "400 Bad Request"
        );

        let patch_req = req_with_headers(
            "POST",
            "/api/sync/live/b1",
            &[("X-Sync-Token", &token)],
            br#"{"op":"patch","sender":"ipad","upsert":[]}"#,
        );
        let (st1, _, body1, pub1) = handle_live_post(&patch_req, &live, &token).unwrap();
        assert_eq!(st1, "200 OK");
        let j1: Value = serde_json::from_slice(&body1).unwrap();
        assert_eq!(j1["seq"], 1);
        assert_eq!(pub1.unwrap()["boardId"], "b1");
        assert_eq!(live.history_len(), 1);
        let (rseq1, _) = rx.recv_timeout(Duration::from_millis(200)).unwrap();
        assert_eq!(rseq1, 1);

        let preview_req = req_with_headers(
            "POST",
            "/api/sync/live/b1",
            &[("X-Sync-Token", &token)],
            br#"{"op":"preview","sender":"ipad","ink":null}"#,
        );
        let (st2, _, body2, _) = handle_live_post(&preview_req, &live, &token).unwrap();
        assert_eq!(st2, "200 OK");
        let j2: Value = serde_json::from_slice(&body2).unwrap();
        assert_eq!(j2["seq"], 2);
        // Ephemeral preview frames must NOT bloat the replay history ring buffer.
        assert_eq!(live.history_len(), 1);
        let (rseq2, _) = rx.recv_timeout(Duration::from_millis(200)).unwrap();
        assert_eq!(rseq2, 2);

        let (replayed, _) = live.subscribe(0);
        assert_eq!(replayed.len(), 1);
        assert_eq!(replayed[0].0, 1);
        let (replayed_after, _) = live.subscribe(1);
        assert!(replayed_after.is_empty());
    }

    #[test]
    fn sse_query_auth_and_percent_decode() {
        let token = generate_token().unwrap();
        let req = RequestData {
            method: "GET".to_string(),
            path: "/api/sync/events".to_string(),
            query: Some(format!("token={token}&since=12")),
            headers: HashMap::new(),
            body: Vec::new(),
        };
        assert!(check_sse_auth(&req, &token));
        assert_eq!(query_param(req.query.as_deref(), "since").as_deref(), Some("12"));

        let bad = RequestData {
            query: Some("token=wrong".to_string()),
            ..req.clone()
        };
        assert!(!check_sse_auth(&bad, &token));

        assert_eq!(percent_decode("abc%20123+x"), "abc 123 x");
    }

    #[test]
    fn persistent_token_and_pair_code_endpoint() {
        let dir = make_temp_dir("pair_code");
        let token_file = dir.join("sync-token.txt");
        let t1 = load_or_create_token(&token_file).unwrap();
        let t2 = load_or_create_token(&token_file).unwrap();
        assert_eq!(t1, t2, "token must persist across restarts");

        let code = derive_pair_code(&t1);
        assert_eq!(code.len(), 6);
        assert!(code.bytes().all(|b| b.is_ascii_digit()));

        let limiter = PairLimiter::default();
        let now = Instant::now();

        // Reject cross-origin
        let evil = req_with_headers(
            "POST",
            "/api/sync/pair",
            &[("Host", "192.0.2.10:5180"), ("Origin", "http://evil.example")],
            format!(r#"{{"code":"{code}"}}"#).as_bytes(),
        );
        assert_eq!(
            handle_pair_request(&evil, &t1, &limiter, now).unwrap().0,
            "403 Forbidden"
        );

        // Accept formatted code with space
        let spaced = format!("{} {}", &code[..3], &code[3..]);
        let ok = req_with_headers(
            "POST",
            "/api/sync/pair",
            &[],
            format!(r#"{{"code":"{spaced}"}}"#).as_bytes(),
        );
        let (st, _, body) = handle_pair_request(&ok, &t1, &limiter, now).unwrap();
        assert_eq!(st, "200 OK");
        let json: Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(json["token"], t1);

        // Wrong code returns 401 and triggers 429 rate limit after 10 failures
        let wrong_code = if code == "000000" { "111111" } else { "000000" };
        let bad_req = req_with_headers(
            "POST",
            "/api/sync/pair",
            &[],
            format!(r#"{{"code":"{wrong_code}"}}"#).as_bytes(),
        );
        for _ in 0..PAIR_MAX_FAILS {
            assert_eq!(
                handle_pair_request(&bad_req, &t1, &limiter, now).unwrap().0,
                "401 Unauthorized"
            );
        }
        assert_eq!(
            handle_pair_request(&ok, &t1, &limiter, now).unwrap().0,
            "429 Too Many Requests"
        );

        let _ = fs::remove_dir_all(&dir);
    }
}
