---
phase: 01-sync-v2-reliability-security-tauri-hardening
plan: 01-02
subsystem: rust-backend-sync-server
tags: [rust, tauri, sync-v2, security, atomic-io, tombstones, cors, auth]
requires: []
provides:
  - Canonical filename sanitization matching tests/fixtures/filename-vectors.json
  - ApprovedDir IPC state eliminating arbitrary dir path parameters
  - Per-ID serialized atomic_write_board with unique temp files and stale rename cleanup
  - Persistent .tombstones.json CRUD with 30-day TTL pruning
  - Hardened LAN HTTP sync server with CSPRNG token auth, constant-time verification, strict Origin/Host checks, 413/409/401/403 handling, 15s socket timeouts, and 32-worker cap
  - Testable pure handle_request_core & read_request with 18 passing unit tests
affects:
  - src-tauri/Cargo.toml
  - src-tauri/Cargo.lock
  - src-tauri/src/filename.rs
  - src-tauri/src/lib.rs
  - src-tauri/src/sync_server.rs
key-files:
  created:
    - src-tauri/src/filename.rs
    - .planning/phases/01-sync-v2-reliability-security-tauri-hardening/01-02-SUMMARY.md
  modified:
    - src-tauri/Cargo.toml
    - src-tauri/Cargo.lock
    - src-tauri/src/lib.rs
    - src-tauri/src/sync_server.rs
status: complete
---

# Phase 01 Plan 02: Rust Tauri Backend & LAN Sync Server Hardening Summary

Hardened the Rust desktop autosave layer and embedded LAN HTTP sync server with canonical filename sanitization, `ApprovedDir` managed IPC state, offline LAN IP discovery, constant-time 32-byte pairing token authentication, strict `Origin`/`Host` mutation checks (zero wildcard CORS), immediate `413` rejection, `409 Conflict` detection, per-ID atomic writes with unique `.tmp` files, `.tombstones.json` persistence, targeted `sync-updated` events, socket timeouts, and bounded workers.

## Dependencies Added (`src-tauri/Cargo.toml`)
- `local-ip-address = "0.6"` (resolved `0.6.15`)
- `getrandom = "0.2"` (resolved `0.2.17`, coexists cleanly alongside transitive `0.3.4`/`0.4.4`)
- `subtle = "2.6"` (resolved `2.6.1`)
- `unicode-normalization = "0.1"` (resolved `0.1.26`)

## Key Changes

### 1. `src-tauri/src/filename.rs`
- Implemented `safe_id`, `safe_board_base_name` (NFC, invalid/control char replacement, whitespace collapsing, leading `.` / trailing `.`+space trimming, 72-char scalar truncation, `"Board"` empty fallback, Windows reserved device prefixing capped at 72 chars), `disk_file_name`, `matching_suffix`, `validate_filename`, and `extract_board_id`.
- Verified against every vector in `tests/fixtures/filename-vectors.json`.

### 2. `src-tauri/src/lib.rs`
- Aligned `MAX_BOARD_BYTES` to `50 * 1024 * 1024` (50 MB).
- Added `pub struct ApprovedDir(pub Mutex<PathBuf>)` initialized during Tauri `setup()` from `app_data_dir/autosave-dir.txt` (if valid absolute creatable dir) or `document_dir()/Math Playground`.
- Added `pub fn lock_or_recover<T>(&Mutex<T>) -> MutexGuard<'_, T>` used everywhere (zero `.lock().unwrap()` in production code).
- Implemented per-ID mutex lock map + `atomic_write_board` writing unique `{filename}.{pid}.{seq}.{nonce}.tmp` files with `sync_all()` + atomic rename (Windows remove fallback) + stale renamed file cleanup *after* the new file lands.
- Implemented `Tombstone { id, deleted_at, origin }` serialized with `#[serde(rename = "deletedAt", alias = "deleted_at")]` to match TS wire shape `Tombstone { id, deletedAt, origin? }`, plus `.tombstones.json` atomic helpers (`read_tombstones`, `record_tombstone`, `remove_tombstone_if_older`, `prune_tombstones` with 30-day TTL).
- Replaced all arbitrary `dir: String` IPC parameters with `ApprovedDir` state across:
  - `autosave_default_dir` / `autosave_get_dir`
  - `autosave_choose_folder` (async command using `spawn_blocking` + `blocking_pick_folder()`, persists choice, updates `ApprovedDir` and active sync server dir)
  - `autosave_write`, `autosave_delete(id, deleted_at?)`, `autosave_read_all`, `autosave_read_one(id)`, `autosave_list_tombstones`, `autosave_open_folder`
  - `sync_server_start`, `sync_server_stop`, `sync_server_status`, `sync_server_regenerate_token`

### 3. `src-tauri/src/sync_server.rs`
- Aligned `MAX_BODY_BYTES` to `50 * 1024 * 1024`, added `MAX_WORKERS = 32` with RAII `WorkerGuard` returning `503 Service Unavailable` when full, and 15-second read/write socket timeouts.
- Replaced outbound UDP probe with offline `local_ip_address::list_afinet_netifas()` filtering loopback, link-local, unspecified, multicast, and virtual adapter names (preferring real private IPv4), with `local_ip()` and `127.0.0.1` fallbacks.
- Generated 32-byte random pairing tokens via `getrandom::getrandom` (64 lowercase hex chars), stored in `SyncState`, included in `SyncServerInfo.token` and URL fragment `http://{lan_ip}:{port}/#sync={token}`. `regenerate_token` updates live state immediately without restarting the listener.
- Enforced constant-time `X-Sync-Token` verification via `subtle::ConstantTimeEq` on all `/api/sync/*` endpoints except `GET /api/sync/info` (returns `{ ok: true, app: "math-playground", version, authRequired: true }` with no board count or secrets).
- Removed wildcard `Access-Control-Allow-Origin: *` completely; added `X-Content-Type-Options: nosniff`; enforced case-insensitive `Origin` vs `Host` (including port) on `PUT`/`DELETE`/`OPTIONS` (`403 Forbidden` on mismatch).
- `read_request<R: Read>` immediately returns `Err(ReadError::PayloadTooLarge)` (`413 Payload Too Large`) whenever `Content-Length > MAX_BODY_BYTES` instead of truncating.
- `GET /api/sync/boards` returns `{ "boards": [...], "tombstones": [...] }`.
- `PUT /api/sync/board/:id` validates strict id, UTF-8, JSON, `format == "math-playground/board"`, `objects` array; checks `X-Base-Changed` / `If-Match` returning `409 Conflict` with `{ error, remoteChanged, remoteName }` when `|existing_changed - base| > 100ms` and timestamps differ; writes via `atomic_write_board`; clears older tombstones; emits `SyncUpdatedEvent { id, op: "put", changed }`.
- `DELETE /api/sync/board/:id` removes matching board file, records tombstone (honoring optional `X-Deleted-At` header), and emits `SyncUpdatedEvent { id, op: "delete", changed: deleted_at }`.
- Extracted `handle_request_core` and generic `read_request` for direct unit testing.

## Wire Contracts for Plan 01-03
- `SyncServerInfo`: `{ running: bool, url: string, lan_ip: string, port: number, token: string }` (URL has `#sync=<token>` fragment).
- `sync-updated` event payload: `{ id: string, op: "put" | "delete", changed: number }`.
- `Tombstone`: `{ id: string, deletedAt: number, origin?: string }`.
- `GET /api/sync/info`: `{ ok: true, app: "math-playground", version: string, authRequired: true }`.
- `GET /api/sync/boards`: `{ boards: Array<{ id, name, changed }>, tombstones: Tombstone[] }`.
- `PUT /api/sync/board/:id` headers: `X-Sync-Token` (required), `X-Base-Changed` or `If-Match` (optional). Returns `409 { error: "conflict", remoteChanged, remoteName }` on conflict.
- `DELETE /api/sync/board/:id` headers: `X-Sync-Token` (required), `X-Deleted-At` (optional).

## Deviations / Notes
- `Tombstone.deleted_at` uses `#[serde(rename = "deletedAt", alias = "deleted_at")]` so JSON matches the TS `Tombstone` interface in Plan 01-01 while preserving Rust field naming and accepting both casings on input.
- Added `sync_server::update_dir` helper called by `autosave_choose_folder` so changing the autosave folder updates a running sync server immediately without needing a restart.
- Caught and fixed two test-only issues during first `cargo test` run:
  1. `regenerate_token_updates_state_and_url` held two temporary `MutexGuard`s on `state.token` in the same expression (self-deadlock); bound token snapshot to a local variable first.
  2. `put_validates_payload_handles_409_conflict_and_delete_emits_tombstone` used hardcoded epoch `4000.0` (1970) which was correctly pruned by the 30-day TTL; switched test timestamps to `now_epoch_ms() - offset`.
- No git commits performed (deferred to orchestrator per instructions).
- `src/`, `tests/unit/`, and `src-tauri/tauri.conf.json` were not modified.

## Verification
- `cargo test --manifest-path src-tauri/Cargo.toml` — **18 passed; 0 failed; 0 ignored** (0.13s, 0 warnings).
- `cargo check --manifest-path src-tauri/Cargo.toml` — **Finished cleanly** (0 warnings).
- Audit of `src-tauri/src/*.rs` confirmed zero `.lock().unwrap()` in production code and zero `Access-Control-Allow-Origin: *` headers.

## Self-Check: PASSED
