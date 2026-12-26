mod sync_server;

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{Manager, State};

const MAX_BOARD_BYTES: u64 = 50 * 1024 * 1024;

fn safe_id(id: &str) -> String {
    id.chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .collect()
}

fn validate_filename(name: &str) -> Result<(), String> {
    if name.is_empty()
        || name.contains("..")
        || name.contains('/')
        || name.contains('\\')
        || !name.ends_with(".board.json")
    {
        return Err("Invalid board filename.".to_string());
    }
    Ok(())
}

fn matching_suffix(id: &str) -> String {
    format!("[{}].board.json", safe_id(id))
}

#[tauri::command]
fn autosave_default_dir(app: tauri::AppHandle) -> Result<String, String> {
    let base = app
        .path()
        .document_dir()
        .or_else(|_| app.path().app_data_dir())
        .map_err(|e| e.to_string())?;
    let dir = base.join("Math Playground");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.to_string_lossy().to_string())
}

#[tauri::command]
fn autosave_write(dir: String, id: String, filename: String, content: String) -> Result<String, String> {
    validate_filename(&filename)?;
    let folder = PathBuf::from(&dir);
    fs::create_dir_all(&folder).map_err(|e| e.to_string())?;

    // Clean up stale files for the same board id after a rename.
    let suffix = matching_suffix(&id);
    if let Ok(entries) = fs::read_dir(&folder) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if name != filename && name.ends_with(&suffix) {
                let _ = fs::remove_file(entry.path());
            }
        }
    }

    let target = folder.join(&filename);
    let tmp = folder.join(format!("{filename}.tmp"));
    fs::write(&tmp, content.as_bytes()).map_err(|e| e.to_string())?;
    if target.exists() {
        let _ = fs::remove_file(&target);
    }
    fs::rename(&tmp, &target).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        e.to_string()
    })?;
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
fn autosave_delete(dir: String, id: String) -> Result<(), String> {
    let folder = Path::new(&dir);
    if !folder.exists() {
        return Ok(());
    }
    let suffix = matching_suffix(&id);
    if let Ok(entries) = fs::read_dir(folder) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if name.ends_with(&suffix) {
                let _ = fs::remove_file(entry.path());
            }
        }
    }
    Ok(())
}

#[tauri::command]
fn autosave_read_all(dir: String) -> Result<Vec<String>, String> {
    let folder = Path::new(&dir);
    if !folder.exists() {
        return Ok(vec![]);
    }
    let mut boards = Vec::new();
    let entries = fs::read_dir(folder).map_err(|e| e.to_string())?;
    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if !name.ends_with(".board.json") {
            continue;
        }
        let Ok(meta) = entry.metadata() else { continue };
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
fn autosave_open_folder(dir: String) -> Result<(), String> {
    let folder = Path::new(&dir);
    fs::create_dir_all(folder).map_err(|e| e.to_string())?;
    #[cfg(target_os = "windows")]
    let mut cmd = {
        let mut c = Command::new("explorer");
        c.arg(folder);
        c
    };
    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut c = Command::new("open");
        c.arg(folder);
        c
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut cmd = {
        let mut c = Command::new("xdg-open");
        c.arg(folder);
        c
    };
    cmd.spawn().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn sync_server_start(
    app: tauri::AppHandle,
    state: State<'_, sync_server::SyncState>,
    dir: String,
) -> Result<sync_server::SyncServerInfo, String> {
    sync_server::start(app, &state, dir)
}

#[tauri::command]
fn sync_server_stop(state: State<'_, sync_server::SyncState>) {
    sync_server::stop(&state);
}

#[tauri::command]
fn sync_server_status(state: State<'_, sync_server::SyncState>) -> sync_server::SyncServerInfo {
    sync_server::status(&state)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(sync_server::SyncState::default())
        .invoke_handler(tauri::generate_handler![
            autosave_default_dir,
            autosave_write,
            autosave_delete,
            autosave_read_all,
            autosave_open_folder,
            sync_server_start,
            sync_server_stop,
            sync_server_status
        ])
        .run(tauri::generate_context!())
        .expect("error while running Math Playground");
}
