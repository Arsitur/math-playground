pub mod filename;
pub mod secrets;
#[cfg(desktop)]
pub mod sync_server;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
#[cfg(desktop)]
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{Manager, State};

pub const MAX_BOARD_BYTES: u64 = 50 * 1024 * 1024;
pub const TOMBSTONE_TTL_MS: f64 = 30.0 * 24.0 * 60.0 * 60.0 * 1000.0;
const TOMBSTONES_FILE: &str = ".tombstones.json";
const AUTOSAVE_DIR_CONFIG: &str = "autosave-dir.txt";

pub struct ApprovedDir(pub Mutex<PathBuf>);

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Tombstone {
    pub id: String,
    #[serde(rename = "deletedAt", alias = "deleted_at")]
    pub deleted_at: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub origin: Option<String>,
}

pub fn lock_or_recover<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

pub fn now_epoch_ms() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs_f64() * 1000.0)
        .unwrap_or(0.0)
}

fn id_lock_map() -> &'static Mutex<HashMap<String, Arc<Mutex<()>>>> {
    static MAP: OnceLock<Mutex<HashMap<String, Arc<Mutex<()>>>>> = OnceLock::new();
    MAP.get_or_init(|| Mutex::new(HashMap::new()))
}

fn lock_for_id(id: &str) -> Arc<Mutex<()>> {
    let key = filename::safe_id(id);
    let mut map = lock_or_recover(id_lock_map());
    map.entry(key)
        .or_insert_with(|| Arc::new(Mutex::new(())))
        .clone()
}

fn tombstone_lock() -> &'static Mutex<()> {
    static LOCK: OnceLock<Mutex<()>> = OnceLock::new();
    LOCK.get_or_init(|| Mutex::new(()))
}

fn unique_tmp_path(dir: &Path, base_name: &str) -> PathBuf {
    static COUNTER: AtomicU64 = AtomicU64::new(1);
    let pid = std::process::id();
    let seq = COUNTER.fetch_add(1, Ordering::Relaxed);
    let mut nonce_bytes = [0u8; 8];
    if getrandom::getrandom(&mut nonce_bytes).is_err() {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos() as u64)
            .unwrap_or(0);
        nonce_bytes = (nanos ^ seq).to_le_bytes();
    }
    let nonce: String = nonce_bytes.iter().map(|b| format!("{b:02x}")).collect();
    dir.join(format!("{base_name}.{pid}.{seq}.{nonce}.tmp"))
}

pub(crate) fn write_file_atomic(target: &Path, tmp_label: &str, content: &[u8]) -> Result<(), String> {
    let dir = target
        .parent()
        .ok_or_else(|| "Target path has no parent directory.".to_string())?;
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let tmp = unique_tmp_path(dir, tmp_label);

    let write_res = (|| -> std::io::Result<()> {
        let mut f = File::create(&tmp)?;
        f.write_all(content)?;
        f.sync_all()?;
        Ok(())
    })();
    if let Err(e) = write_res {
        let _ = fs::remove_file(&tmp);
        return Err(e.to_string());
    }

    if let Err(first_err) = fs::rename(&tmp, target) {
        // Windows fallback when destination already exists and rename cannot replace directly.
        if target.exists() {
            let _ = fs::remove_file(target);
            if let Err(second_err) = fs::rename(&tmp, target) {
                let _ = fs::remove_file(&tmp);
                return Err(second_err.to_string());
            }
        } else {
            let _ = fs::remove_file(&tmp);
            return Err(first_err.to_string());
        }
    }
    Ok(())
}

pub fn find_board_file(dir: &Path, id: &str) -> Option<PathBuf> {
    let sid = filename::safe_id(id);
    if sid.is_empty() {
        return None;
    }
    let suffix = filename::matching_suffix(&sid);
    for entry in fs::read_dir(dir).ok()?.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name.ends_with(&suffix) {
            if let Ok(meta) = entry.metadata() {
                if meta.is_file() {
                    return Some(entry.path());
                }
            }
        }
    }
    None
}

pub fn atomic_write_board(
    dir: &Path,
    id: &str,
    filename_str: &str,
    content: &[u8],
) -> Result<PathBuf, String> {
    filename::validate_filename(filename_str)?;
    let sid = filename::safe_id(id);
    if sid.is_empty() {
        return Err("Invalid board id.".to_string());
    }
    if (content.len() as u64) > MAX_BOARD_BYTES {
        return Err("Board exceeds maximum allowed size (50 MB).".to_string());
    }

    let id_mutex = lock_for_id(&sid);
    let _guard = lock_or_recover(&id_mutex);

    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let target = dir.join(filename_str);
    write_file_atomic(&target, filename_str, content)?;

    // Clean up stale renamed files for the same board id only after the new file is safely on disk.
    let suffix = filename::matching_suffix(&sid);
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if name != filename_str && name.ends_with(&suffix) {
                let _ = fs::remove_file(entry.path());
            }
        }
    }

    Ok(target)
}

pub fn delete_board_files(dir: &Path, id: &str) -> Result<bool, String> {
    let sid = filename::safe_id(id);
    if sid.is_empty() {
        return Err("Invalid board id.".to_string());
    }
    let id_mutex = lock_for_id(&sid);
    let _guard = lock_or_recover(&id_mutex);

    if !dir.exists() {
        return Ok(false);
    }
    let suffix = filename::matching_suffix(&sid);
    let mut removed = false;
    let entries = fs::read_dir(dir).map_err(|e| e.to_string())?;
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name.ends_with(&suffix) {
            if let Ok(meta) = entry.metadata() {
                if meta.is_file() {
                    fs::remove_file(entry.path()).map_err(|e| e.to_string())?;
                    removed = true;
                }
            }
        }
    }
    Ok(removed)
}

pub fn prune_tombstones(list: Vec<Tombstone>, now_ms: f64) -> Vec<Tombstone> {
    let mut by_id: HashMap<String, Tombstone> = HashMap::new();
    for entry in list {
        let sid = filename::safe_id(&entry.id);
        if sid.is_empty() || !entry.deleted_at.is_finite() {
            continue;
        }
        if now_ms - entry.deleted_at > TOMBSTONE_TTL_MS {
            continue;
        }
        match by_id.get(&sid) {
            Some(existing) if existing.deleted_at >= entry.deleted_at => {}
            _ => {
                by_id.insert(
                    sid.clone(),
                    Tombstone {
                        id: sid,
                        deleted_at: entry.deleted_at,
                        origin: entry.origin,
                    },
                );
            }
        }
    }
    let mut out: Vec<Tombstone> = by_id.into_values().collect();
    out.sort_by(|a, b| a.id.cmp(&b.id));
    out
}

fn read_tombstones_raw(dir: &Path, now_ms: f64) -> Vec<Tombstone> {
    let path = dir.join(TOMBSTONES_FILE);
    let Ok(bytes) = fs::read(&path) else {
        return Vec::new();
    };
    let Ok(parsed) = serde_json::from_slice::<Vec<Tombstone>>(&bytes) else {
        return Vec::new();
    };
    prune_tombstones(parsed, now_ms)
}

fn write_tombstones_raw(dir: &Path, list: &[Tombstone]) -> Result<(), String> {
    let path = dir.join(TOMBSTONES_FILE);
    let json = serde_json::to_vec_pretty(list).map_err(|e| e.to_string())?;
    write_file_atomic(&path, TOMBSTONES_FILE, &json)
}

pub fn read_tombstones(dir: &Path) -> Vec<Tombstone> {
    let _guard = lock_or_recover(tombstone_lock());
    read_tombstones_raw(dir, now_epoch_ms())
}

pub fn record_tombstone(
    dir: &Path,
    id: &str,
    deleted_at: f64,
    origin: Option<String>,
) -> Result<Tombstone, String> {
    let sid = filename::safe_id(id);
    if sid.is_empty() {
        return Err("Invalid board id.".to_string());
    }
    let ts = if deleted_at.is_finite() {
        deleted_at
    } else {
        now_epoch_ms()
    };
    let _guard = lock_or_recover(tombstone_lock());
    let now_ms = now_epoch_ms();
    let mut list = read_tombstones_raw(dir, now_ms);
    list.push(Tombstone {
        id: sid.clone(),
        deleted_at: ts,
        origin,
    });
    let pruned = prune_tombstones(list, now_ms.max(ts));
    write_tombstones_raw(dir, &pruned)?;
    Ok(pruned
        .into_iter()
        .find(|t| t.id == sid)
        .unwrap_or(Tombstone {
            id: sid,
            deleted_at: ts,
            origin: None,
        }))
}

pub fn remove_tombstone_if_older(
    dir: &Path,
    id: &str,
    board_changed: f64,
) -> Result<bool, String> {
    let sid = filename::safe_id(id);
    if sid.is_empty() || !board_changed.is_finite() {
        return Ok(false);
    }
    let _guard = lock_or_recover(tombstone_lock());
    let list = read_tombstones_raw(dir, now_epoch_ms());
    let before = list.len();
    let filtered: Vec<Tombstone> = list
        .into_iter()
        .filter(|t| !(t.id == sid && board_changed > t.deleted_at))
        .collect();
    if filtered.len() != before {
        write_tombstones_raw(dir, &filtered)?;
        return Ok(true);
    }
    Ok(false)
}

fn config_file_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let data_dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    Ok(data_dir.join(AUTOSAVE_DIR_CONFIG))
}

fn resolve_initial_autosave_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    if let Ok(cfg) = config_file_path(app) {
        if let Ok(raw) = fs::read_to_string(&cfg) {
            let candidate = PathBuf::from(raw.trim());
            if candidate.is_absolute() && fs::create_dir_all(&candidate).is_ok() {
                return Ok(candidate);
            }
        }
    }
    let base = app
        .path()
        .document_dir()
        .or_else(|_| app.path().app_data_dir())
        .map_err(|e| e.to_string())?;
    let dir = base.join("Math Playground");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn persist_autosave_dir(app: &tauri::AppHandle, dir: &Path) -> Result<(), String> {
    let cfg = config_file_path(app)?;
    write_file_atomic(&cfg, AUTOSAVE_DIR_CONFIG, dir.to_string_lossy().as_bytes())
}

fn approved_dir_path(state: &ApprovedDir) -> PathBuf {
    lock_or_recover(&state.0).clone()
}

#[tauri::command]
fn autosave_default_dir(state: State<'_, ApprovedDir>) -> Result<String, String> {
    let dir = approved_dir_path(&state);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.to_string_lossy().to_string())
}

#[tauri::command]
fn autosave_get_dir(state: State<'_, ApprovedDir>) -> Result<String, String> {
    autosave_default_dir(state)
}

async fn pick_and_persist_autosave_dir(
    app: &tauri::AppHandle,
    state: &State<'_, ApprovedDir>,
) -> Result<Option<PathBuf>, String> {
    use tauri_plugin_dialog::DialogExt;

    let app_for_dialog = app.clone();
    let picked = tauri::async_runtime::spawn_blocking(move || {
        app_for_dialog.dialog().file().blocking_pick_folder()
    })
    .await
    .map_err(|e| e.to_string())?;

    let Some(file_path) = picked else {
        return Ok(None);
    };
    let path = file_path.into_path().map_err(|e| e.to_string())?;
    if !path.is_absolute() {
        return Err("Selected folder must be an absolute path.".to_string());
    }
    fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    persist_autosave_dir(app, &path)?;
    *lock_or_recover(&state.0) = path.clone();
    Ok(Some(path))
}

#[cfg(desktop)]
#[tauri::command]
async fn autosave_choose_folder(
    app: tauri::AppHandle,
    state: State<'_, ApprovedDir>,
    sync_state: State<'_, sync_server::SyncState>,
) -> Result<Option<String>, String> {
    let Some(path) = pick_and_persist_autosave_dir(&app, &state).await? else {
        return Ok(None);
    };
    sync_server::update_dir(&sync_state, &path);
    Ok(Some(path.to_string_lossy().to_string()))
}

#[cfg(not(desktop))]
#[tauri::command]
async fn autosave_choose_folder(
    app: tauri::AppHandle,
    state: State<'_, ApprovedDir>,
) -> Result<Option<String>, String> {
    let Some(path) = pick_and_persist_autosave_dir(&app, &state).await? else {
        return Ok(None);
    };
    Ok(Some(path.to_string_lossy().to_string()))
}

#[tauri::command]
fn autosave_write(
    state: State<'_, ApprovedDir>,
    id: String,
    filename: String,
    content: String,
) -> Result<String, String> {
    let folder = approved_dir_path(&state);
    let target = atomic_write_board(&folder, &id, &filename, content.as_bytes())?;
    if let Ok(json) = serde_json::from_str::<Value>(&content) {
        if let Some(changed) = json.get("changed").and_then(|v| v.as_f64()) {
            let _ = remove_tombstone_if_older(&folder, &id, changed);
        }
    }
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
fn autosave_delete(
    state: State<'_, ApprovedDir>,
    id: String,
    deleted_at: Option<f64>,
) -> Result<(), String> {
    let folder = approved_dir_path(&state);
    let _ = delete_board_files(&folder, &id)?;
    let ts = deleted_at.unwrap_or_else(now_epoch_ms);
    let _ = record_tombstone(&folder, &id, ts, Some("desktop".to_string()))?;
    Ok(())
}

#[tauri::command]
fn autosave_read_all(state: State<'_, ApprovedDir>) -> Result<Vec<String>, String> {
    let folder = approved_dir_path(&state);
    if !folder.exists() {
        return Ok(vec![]);
    }
    let mut boards = Vec::new();
    let entries = fs::read_dir(&folder).map_err(|e| e.to_string())?;
    for entry in entries.flatten() {
        let path = entry.path();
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
        if let Ok(content) = fs::read_to_string(&path) {
            boards.push(content);
        }
    }
    Ok(boards)
}

#[tauri::command]
fn autosave_read_one(state: State<'_, ApprovedDir>, id: String) -> Result<Option<String>, String> {
    let folder = approved_dir_path(&state);
    if !folder.exists() {
        return Ok(None);
    }
    let Some(path) = find_board_file(&folder, &id) else {
        return Ok(None);
    };
    let meta = fs::metadata(&path).map_err(|e| e.to_string())?;
    if !meta.is_file() || meta.len() > MAX_BOARD_BYTES {
        return Ok(None);
    }
    let content = fs::read_to_string(&path).map_err(|e| e.to_string())?;
    Ok(Some(content))
}

#[tauri::command]
fn autosave_list_tombstones(state: State<'_, ApprovedDir>) -> Result<Vec<Tombstone>, String> {
    let folder = approved_dir_path(&state);
    Ok(read_tombstones(&folder))
}

#[cfg(desktop)]
#[tauri::command]
fn autosave_open_folder(state: State<'_, ApprovedDir>) -> Result<(), String> {
    let folder = approved_dir_path(&state);
    fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    #[cfg(target_os = "windows")]
    let mut cmd = {
        let mut c = Command::new("explorer");
        c.arg(&folder);
        c
    };
    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut c = Command::new("open");
        c.arg(&folder);
        c
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut cmd = {
        let mut c = Command::new("xdg-open");
        c.arg(&folder);
        c
    };
    cmd.spawn().map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(desktop)]
#[tauri::command]
fn sync_server_start(
    app: tauri::AppHandle,
    dir_state: State<'_, ApprovedDir>,
    sync_state: State<'_, sync_server::SyncState>,
) -> Result<sync_server::SyncServerInfo, String> {
    let dir = approved_dir_path(&dir_state);
    let token_file = app
        .path()
        .app_local_data_dir()
        .map(|d| d.join("sync-token.txt"))
        .unwrap_or_else(|_| dir.join(".sync-token.txt"));
    sync_server::start(app, &sync_state, dir, token_file)
}

#[cfg(desktop)]
#[tauri::command]
fn sync_server_stop(sync_state: State<'_, sync_server::SyncState>) {
    sync_server::stop(&sync_state);
}

#[cfg(desktop)]
#[tauri::command]
fn sync_server_status(sync_state: State<'_, sync_server::SyncState>) -> sync_server::SyncServerInfo {
    sync_server::status(&sync_state)
}

#[cfg(desktop)]
#[tauri::command]
fn sync_server_regenerate_token(
    sync_state: State<'_, sync_server::SyncState>,
) -> Result<sync_server::SyncServerInfo, String> {
    sync_server::regenerate_token(&sync_state)
}

#[cfg(desktop)]
#[tauri::command]
fn sync_live_broadcast(
    sync_state: State<'_, sync_server::SyncState>,
    payload: String,
) -> Result<u64, String> {
    sync_server::broadcast_live(&sync_state, &payload)
}

#[cfg(desktop)]
#[tauri::command]
fn sync_firewall_status() -> sync_server::FirewallStatus {
    sync_server::check_firewall_status()
}

#[cfg(desktop)]
#[tauri::command]
fn sync_firewall_allow() -> Result<sync_server::FirewallStatus, String> {
    sync_server::allow_firewall_access()
}

#[cfg(desktop)]
#[tauri::command]
fn autosave_read_picture(
    state: State<'_, ApprovedDir>,
    hash: String,
) -> Result<Option<(String, Vec<u8>)>, String> {
    let folder = approved_dir_path(&state);
    Ok(sync_server::read_picture_bytes(&folder, &hash))
}

#[cfg(desktop)]
#[tauri::command]
fn autosave_write_picture(
    state: State<'_, ApprovedDir>,
    hash: String,
    mime: String,
    bytes: Vec<u8>,
) -> Result<(), String> {
    let folder = approved_dir_path(&state);
    sync_server::write_picture_bytes(&folder, &hash, &mime, &bytes).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let initial_dir = resolve_initial_autosave_dir(app.handle())?;
            app.manage(ApprovedDir(Mutex::new(initial_dir)));
            Ok(())
        });

    #[cfg(desktop)]
    let builder = builder
        .manage(sync_server::SyncState::default())
        .invoke_handler(tauri::generate_handler![
            autosave_default_dir,
            autosave_get_dir,
            autosave_choose_folder,
            autosave_write,
            autosave_delete,
            autosave_read_all,
            autosave_read_one,
            autosave_list_tombstones,
            autosave_open_folder,
            sync_server_start,
            sync_server_stop,
            sync_server_status,
            sync_server_regenerate_token,
            sync_live_broadcast,
            sync_firewall_status,
            sync_firewall_allow,
            autosave_read_picture,
            autosave_write_picture,
            secrets::secret_set,
            secrets::secret_get,
            secrets::secret_delete,
            secrets::secret_has
        ]);

    #[cfg(not(desktop))]
    let builder = builder.invoke_handler(tauri::generate_handler![
        autosave_default_dir,
        autosave_get_dir,
        autosave_choose_folder,
        autosave_write,
        autosave_delete,
        autosave_read_all,
        autosave_read_one,
        autosave_list_tombstones,
        secrets::secret_set,
        secrets::secret_get,
        secrets::secret_delete,
        secrets::secret_has
    ]);

    builder
        .run(tauri::generate_context!())
        .expect("error while running Math Playground");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::thread;

    fn make_temp_dir(label: &str) -> PathBuf {
        let mut nonce = [0u8; 6];
        let _ = getrandom::getrandom(&mut nonce);
        let suffix: String = nonce.iter().map(|b| format!("{b:02x}")).collect();
        let dir = std::env::temp_dir().join(format!("math_pg_test_{label}_{}_{suffix}", std::process::id()));
        fs::create_dir_all(&dir).expect("create temp test dir");
        dir
    }

    #[test]
    fn atomic_write_replaces_and_cleans_renamed_stale_files() {
        let dir = make_temp_dir("atomic_rename");
        let old_name = filename::disk_file_name("Old Title", "b1");
        let new_name = filename::disk_file_name("New Title", "b1");

        let p1 = atomic_write_board(&dir, "b1", &old_name, br#"{"v":1}"#).unwrap();
        assert!(p1.exists());

        let p2 = atomic_write_board(&dir, "b1", &new_name, br#"{"v":2}"#).unwrap();
        assert!(p2.exists());
        assert!(!p1.exists(), "old renamed board file should be removed");
        assert_eq!(fs::read_to_string(&p2).unwrap(), r#"{"v":2}"#);

        // No leftover .tmp files
        let entries: Vec<_> = fs::read_dir(&dir).unwrap().flatten().collect();
        assert_eq!(entries.len(), 1);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn concurrent_atomic_writes_leave_valid_json_and_no_tmp() {
        let dir = make_temp_dir("concurrent");
        let mut handles = Vec::new();
        for i in 0..16 {
            let d = dir.clone();
            handles.push(thread::spawn(move || {
                let name = filename::disk_file_name("Shared", "same-id");
                let body = format!(r#"{{"format":"math-playground/board","name":"Shared","changed":{i},"objects":[]}}"#);
                atomic_write_board(&d, "same-id", &name, body.as_bytes()).unwrap();
            }));
        }
        for h in handles {
            h.join().unwrap();
        }
        let entries: Vec<_> = fs::read_dir(&dir).unwrap().flatten().collect();
        assert_eq!(entries.len(), 1, "expected exactly one board file and zero tmp files");
        let content = fs::read_to_string(entries[0].path()).unwrap();
        let parsed: Value = serde_json::from_str(&content).expect("final file must be valid JSON");
        assert_eq!(parsed["format"], "math-playground/board");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn tombstones_record_dedup_remove_if_older_and_prune() {
        let dir = make_temp_dir("tombstones");
        let now = now_epoch_ms().round();

        // Record older and newer tombstones for b1
        record_tombstone(&dir, "b1", now - 5000.0, Some("desktop".into())).unwrap();
        record_tombstone(&dir, "b1", now - 2000.0, Some("sync".into())).unwrap();
        // Record expired tombstone (>30 days)
        record_tombstone(&dir, "old", now - TOMBSTONE_TTL_MS - 10_000.0, None).unwrap();

        let list = read_tombstones(&dir);
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].id, "b1");
        assert_eq!(list[0].deleted_at, now - 2000.0);

        // Older board change must NOT clear tombstone
        assert!(!remove_tombstone_if_older(&dir, "b1", now - 3000.0).unwrap());
        assert_eq!(read_tombstones(&dir).len(), 1);

        // Newer board change clears tombstone
        assert!(remove_tombstone_if_older(&dir, "b1", now - 1000.0).unwrap());
        assert!(read_tombstones(&dir).is_empty());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn lock_or_recover_handles_poisoned_mutex() {
        let m = Arc::new(Mutex::new(42));
        let m_clone = m.clone();
        let _ = thread::spawn(move || {
            let mut g = m_clone.lock().unwrap();
            *g = 99;
            panic!("intentional poison");
        })
        .join();
        assert!(m.is_poisoned());
        let val = *lock_or_recover(&m);
        assert_eq!(val, 99);
    }
}
