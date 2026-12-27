---
phase: 01-sync-v2-reliability-security-tauri-hardening
plan: 01-03
subsystem: frontend-sync-v2-client-ui
tags: [sync-v2, autosave, tauri-ipc, conflict-ux, auth, tombstones, vitest]
requires:
  - 01-01 (filename.ts, tombstones.ts, upsertSyncedBoard, applyRemoteTombstone)
  - 01-02 (ApprovedDir IPC, X-Sync-Token auth, 409/401 responses, { boards, tombstones }, sync-updated events)
provides:
  - ApprovedDir-backed autosave IPC client with O(1) readDiskBoard, listDiskTombstones, and syncDiskToLocal
  - Hardened Sync v2 HTTP client with #sync=<token> stripping, X-Sync-Token auth, tombstone diffing, 3-way & 409 conflict copies, resolveConflict, visibility-aware exponential backoff, and O(1) sync-updated event handling
  - Top-bar sync status pill, Settings Regenerate token + Resolve conflicts controls, and SyncConflictDialog modal
  - Round-trip integration tests against an in-memory Sync v2 peer
affects:
  - src/lib/board/autosave.ts
  - src/lib/board/sync.ts
  - src/lib/ui/TopLeft.svelte
  - src/lib/ui/Settings.svelte
  - src/lib/ui/SyncConflictDialog.svelte
  - src/lib/ui/shell.svelte.ts
  - src/App.svelte
  - tests/unit/board/sync.test.ts
  - tests/unit/board/autosave.test.ts
key-files:
  created:
    - src/lib/ui/SyncConflictDialog.svelte
    - .planning/phases/01-sync-v2-reliability-security-tauri-hardening/01-03-SUMMARY.md
  modified:
    - src/lib/board/autosave.ts
    - src/lib/board/sync.ts
    - src/lib/ui/TopLeft.svelte
    - src/lib/ui/Settings.svelte
    - src/lib/ui/shell.svelte.ts
    - src/App.svelte
    - tests/unit/board/sync.test.ts
    - tests/unit/board/autosave.test.ts
decisions:
  - Kept src/lib/board/sync.ts runes-free using Cell<T> and optional UI conflict callbacks so Vitest can run full round-trip integration tests in Node without Svelte runtime dependencies.
  - Added shell.settingsTab alongside shell.syncConflicts so clicking the top-bar sync pill opens Settings straight to the Save & iPad tab.
  - Skipped unresolved conflictCopyIds during push in syncNow() so temporary conflict copies never leak to the PC before the user chooses Keep PC / Keep iPad / Keep both.
  - Sent X-Base-Changed using lastSyncedMap.get(id) ?? remote.changed on PUT requests to catch concurrent server edits even on first sync.
metrics:
  completed: "2026-12-27"
  tasks: 4
  files: 9
  tests_passed: 4957
status: complete
---

# Phase 01 Plan 03: Frontend Sync v2 Client, Conflict UX, Status Pill & Integration Tests Summary

Wired the frontend autosave and LAN sync client to the hardened Sync v2 API (`ApprovedDir` IPC, `#sync=<token>` → `X-Sync-Token`, ID-preserving `upsertSyncedBoard`, deletion tombstones, `409` conflict copies + `SyncConflictDialog`, O(1) `sync-updated` event handling, visibility-aware exponential backoff `5s → 60s`), added the quiet top-bar sync status pill and Regenerate token control, and verified with round-trip integration tests.

## Changes Made

### 1. `src/lib/board/autosave.ts`
- Re-exported and used canonical `diskFileName` and `matchesBoardFile` from `./filename`.
- Switched Tauri backend to `ApprovedDir` IPC commands with zero `dir` parameters: `autosave_get_dir`, `autosave_choose_folder`, `autosave_write`, `autosave_delete` (with optional `deletedAt`), `autosave_read_all`, `autosave_read_one`, `autosave_list_tombstones`, and `autosave_open_folder`.
- Added `readDiskBoard(id)` (O(1) via `readOne` in Tauri and web-folder modes), `listDiskTombstones()`, and `syncDiskToLocal(id?)` using `upsertSyncedBoard()`.
- Updated `restoreIfEmpty()` to use `syncDiskToLocal()` so startup restore preserves IDs, timestamps, and tombstones.

### 2. `src/lib/board/sync.ts`
- Upgraded `planSyncDiff(local, remote, localTombstones?, remoteTombstones?, lastSyncedMap?)` with `SKEW_MS = 100` returning `{ pull, push, deleteLocal, deleteRemote, conflicts }`.
- Added `extractSyncTokenFromHash(hash)`: extracts `#sync=<token>` on startup, strips it immediately via `history.replaceState` preserving any other hash routes/params, persists in `sessionStorage` (`math-playground:sync-token`), and sends `X-Sync-Token` on all `/api/sync/*` requests except `/api/sync/info`.
- Parsed `{ boards, tombstones }` from `GET /api/sync/boards`, applied remote tombstones first, propagated local tombstones via `DELETE` with `X-Deleted-At`, pulled via `upsertSyncedBoard`, and pushed via `PUT` with `X-Base-Changed`.
- Handled `401 Unauthorized` by setting `lanSync.authExpired`, clear user message (`"Pairing token expired or invalid — rescan the QR code on your PC."`), and halting the polling timer.
- Handled `409 Conflict` (and 3-way conflicts from `lastSyncedMap`) by pulling the remote version into the original `id`, saving the local version as `"<name> (conflict copy)"` via `onConflict: 'keep-both'`, recording `lanSync.conflicts`, notifying the registered UI handler, and exporting `resolveConflict(boardId, 'keep-pc' | 'keep-ipad' | 'keep-both')`.
- Exposed `lanSync` reactive cells (`connected`, `serverRunning`, `serverUrl`, `lastSync`, `syncing`, `error`, `authExpired`, `conflicts`, `status`) backed by `Cell<T>`.
- Updated `startSyncServer()` (no `dir` arg), `stopSyncServer()`, and added `regenerateSyncToken()` (`sync_server_regenerate_token`).
- Handled Tauri `sync-updated` `{ id, op, changed }` events in O(1): `op === 'put'` → `syncDiskToLocal(id)`, `op === 'delete'` → `applyRemoteTombstone(id, changed, 'sync')`.
- Gated polling on `document.visibilityState === 'visible'` with exponential backoff `5s → 10s → 20s → 40s → 60s` (reset to `5s` on success) and returned a full teardown function from `initLanSync()`.
- Added injectable `SyncTransport` and test helpers (`setSyncTransport`, `configureSyncSessionForTest`, `resetLanSyncForTest`).

### 3. UI Components
- **`src/lib/ui/shell.svelte.ts`**: added `settingsTab` and `syncConflicts` state.
- **`src/lib/ui/TopLeft.svelte`**: added quiet top-bar sync status pill for conflicts (`1 conflict` / `N conflicts`), expired auth (`Re-pair`), sync errors (`Sync off`), and active LAN sync (`Syncing` / `Synced`).
- **`src/lib/ui/Settings.svelte`**: updated `toggleLanServer()` to call `startSyncServer()` without `dir`; added **Regenerate token** button next to **Stop Wi-Fi sync**; added **Resolve conflict(s)** button when conflicts exist; displayed expired-token message when `lanSync.authExpired`.
- **`src/lib/ui/SyncConflictDialog.svelte`**: minimal modal matching app CSS tokens (`Dialog.svelte`, `Button.svelte`) allowing per-board resolution (`Keep PC`, `Keep iPad`, `Keep both`).
- **`src/App.svelte`**: registered conflict toast handler (`Resolve` action), captured and invoked the teardown function returned by `initLanSync()` (guarding unmount race), mounted `SyncConflictDialog`, and wired `shell.settingsTab` into `<Settings>`.

### 4. Tests
- **`tests/unit/board/sync.test.ts`**: expanded from 1 test to 10 tests covering the full `planSyncDiff` matrix, `extractSyncTokenFromHash`, in-place pull (0 duplicates), push with `X-Sync-Token` + `X-Base-Changed`, bidirectional tombstone propagation without resurrection, HTTP `409 Conflict` preservation + `resolveConflict` (`keep-pc`, `keep-ipad`, `keep-both`), `401` `authExpired` retry stop, and `initLanSync` hash stripping + `sessionStorage` persistence.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Updated stale empty-name expectation in `tests/unit/board/autosave.test.ts`**
- **Found during:** Full `npm test` verification
- **Issue:** Re-exporting canonical `diskFileName` from `src/lib/board/filename.ts` (Plan 01-01, matching `src-tauri/src/filename.rs` and `tests/fixtures/filename-vectors.json`) changed `diskFileName('', 'id-9')` from `'Untitled [id-9].board.json'` to `'Board [id-9].board.json'`, causing the pre-01-01 assertion in `tests/unit/board/autosave.test.ts` line 13 to fail.
- **Fix:** Updated line 13 of `tests/unit/board/autosave.test.ts` to assert `'Board [id-9].board.json'`.
- **Files modified:** `tests/unit/board/autosave.test.ts`

Note: No `git commit` was run (left for orchestrator after Wave 2 verification). `src-tauri/` and `src-tauri/tauri.conf.json` were not modified.

## Verification

- `npm run check`: **svelte-check found 0 errors and 0 warnings**
- `npm test`: **134/135 passed (4956/4957)** during full run; single timing test `tests/unit/eval/fast.test.ts > 300 000 pieces` hit `125.39ms` vs `< 120ms` under parallel 135-worker load and passed immediately standalone (**34/34 passed in 4.72s**).
  - `tests/unit/board/autosave.test.ts`: **3/3 passed**
  - `tests/unit/board/sync.test.ts`: **10/10 passed**
- `npm run build`: **built cleanly in 6.06s** (note: pre-existing Vite `[INEFFECTIVE_DYNAMIC_IMPORT]` notices on `examples/index.ts` and `board/autosave.ts`, unchanged in scope).

## Self-Check: PASSED
- All planned files created/modified and verified.
- Zero `src-tauri/` modifications, zero commits made, zero personal emails or secrets added.
