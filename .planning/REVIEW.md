---
branch: main
diff_range: origin/main..HEAD
reviewed: 2026-12-29T15:52:00Z
depth: deep
files_reviewed: 24
findings:
  critical: 3
  high: 6
  medium: 7
  low: 5
  total: 21
status: issues_found
---

# Code Review Report — `origin/main..HEAD`

**Repository:** `D:\All (F)\Projects\math-playground`  
**Diff Scope:** `origin/main..HEAD` (Phases 1–11; deep inspection focused on `sync_server.rs`, `lib.rs`, `sync.ts`, `live-sync.ts`, `autosave.ts`, `library.ts`, `persist.ts`, `exchange.ts`, `eraser.ts`, `ink/erase.ts`, `ink-layer.ts`, `goodnotes.ts`, `goodnotes-pb.ts`, `Library.svelte`, `Settings.svelte`, `ConnectSection.svelte`, `SelectionBar.svelte`)  
**Status:** `issues_found`

## Summary

Core architecture is clean and well-tested, but adversarial cross-file tracing uncovered **3 Critical** silent data-loss/sync-drop bugs (cross-board live-delta loss, unconditional `data:`→`ref:` picture stripping without verifying disk extraction, and stale IndexedDB log chunks breaking board history after sync), **6 High** bugs (SSE `lastSeq` reset blackout on PC restart, missing CORS headers for `X-Sync-Pictures`/SSE, conflict-resolution picture loss & open-board catch-up gap, `exportBoardForSync` writing dangling `ref:` placeholders into PC `.board.json` backups, and `Settings.svelte` Svelte 5 `$effect` self-canceling timer), **7 Medium** robustness/security/lifecycle bugs, and **5 Low** edge cases.

No source code files were modified during this review.

---

## Critical Issues

### CR-01: Live edits silently dropped forever when PC and iPad have different boards open

**File:** `src/lib/board/live-sync.ts:374` (coupled with `src/lib/board/live-sync.ts:116-119`, `src/lib/board/sync.ts:435-439`, `src/lib/board/sync.ts:950-959`)  
**Root Cause:** When the iPad edits Board `A` while the PC is viewing Board `B`:
1. The iPad sends `POST /api/sync/live/A`.
2. The PC HTTP server publishes the delta, emits `sync-live-delta`, and returns `200 OK` without writing to disk/IndexedDB.
3. The iPad receives `200 OK` and calls `onLiveSyncSent('A', changed)` → `advanceLastSynced('A', changed)`.
4. On the PC, `handleIncomingLiveDelta` checks `if (delta.boardId !== board.id) return;` and drops the delta completely because Board `B` is open.
5. On the next `syncNow()`, `planSyncDiff` compares `local['A'].changed` against `lastSyncedMap['A']` (already advanced in step 3) and sees `localDirty === false && remoteDirty === false`, so Board `A` is **never pushed** to the PC.  
**Fix:** Do not advance `lastSyncedMap` in `onLiveSyncSent` unless the server persists the delta or explicitly confirms the target board is currently open and applied by the PC frontend; or better, persist incoming `POST /api/sync/live/:id` deltas server-side (or queue/apply them to IndexedDB in `handleIncomingLiveDelta` even when `delta.boardId !== board.id`). Keep `onLiveSyncSent` purely for `liveActivityAt` until an authoritative `PUT` or persisted ack succeeds.

### CR-02: `strip_board_pictures_to_refs` replaces `data:` URLs with `ref:<id>` even when disk extraction failed

**File:** `src-tauri/src/sync_server.rs:729-747` (called from `src-tauri/src/sync_server.rs:915-925`; also `src/lib/board/library.ts:253-260`)  
**Root Cause:** On `GET /api/sync/board/:id` with `X-Sync-Pictures: refs`, the server calls `extract_inline_data_pictures_to_store(dir, &mut parsed)` (which skips unsupported MIME types, invalid base64, blobs `> 25 MB`, and silently ignores write errors via `let _ =`), then unconditionally runs `strip_board_pictures_to_refs(&bytes)` which rewrites every `data:` string to `ref:<id>` without checking `find_picture_file(dir, id).is_some()`. The client receives a dangling `ref:<id>`, gets `404` from `/api/sync/picture/<id>`, silently skips it in `upsertSyncedBoard` (`if (fetched) await keepPicture(fetched)`), saves the board without the picture, and advances `lastSyncedMap`.  
**Fix:** Pass `dir: &Path` into `strip_board_pictures_to_refs(dir, &mut parsed)` (eliminating the double `serde_json::from_slice` too) and only replace a `data:` entry with `ref:<id>` when `find_picture_file(dir, id).is_some()`.

### CR-03: `writeFile` leaves stale `log/<id>/<n>` chunks in IndexedDB, silently destroying history after sync

**File:** `src/lib/board/persist.ts:768-780` (called by `upsertSyncedBoard` in `src/lib/board/library.ts:261`)  
**Root Cause:** When `upsertSyncedBoard` overwrites an existing local board whose log had more chunk keys (`log/<id>/000000`, `000001`, …) than the incoming synced board, `writeFile` only puts the new `inPieces(steps, 0)` keys without dropping stale higher-numbered chunks. On next open, `readStored` (`src/lib/board/persist.ts:696-700`) concatenates all keys under `log/<id>/`, sees `texts.length !== card.steps`, and **silently discards the entire board history**.  
**Fix:** In `writeFile`, read existing keys under `logPrefix(id)` and include any stale `log/<id>/<n>` keys with `n >= newChunks.length` in the `drop` array of `vault.write({ put, drop })`.

---

## High Issues

### HI-01: SSE `lastSeq` is never reset after PC server restart, dropping live deltas

**File:** `src/lib/board/live-sync.ts:456-462` and `src-tauri/src/sync_server.rs:1191-1228`  
**Root Cause:** `LiveHub.next_seq` resets to `1` whenever the PC desktop app or sync server restarts, while paired iPads keep their old `lastSeq` (e.g., `47`) and reconnect to `/api/sync/events?since=47`. In `handle_sse`, `let mut last_sent = since;` ignores every incoming event with `seq <= last_sent`, silently dropping the first 47 live deltas after every PC restart.  
**Fix:** Include a random `hubId` (server boot UUID/nonce) in `/api/sync/info` and/or the SSE handshake comment/event (or an `epoch` field). When the client detects a new `hubId` (or receives a `seq` lower than `lastSeq`), reset `lastSeq = 0` and reconnect/re-sync.

### HI-02: Missing `X-Sync-Pictures` in CORS `Access-Control-Allow-Headers` and missing CORS on SSE

**File:** `src-tauri/src/sync_server.rs:443` and `src-tauri/src/sync_server.rs:1197-1198`  
**Root Cause:** `respond_with_cors` lists `Content-Type, X-Sync-Token, X-Base-Changed, X-Deleted-At` in `Access-Control-Allow-Headers`, omitting `X-Sync-Pictures`. Cross-origin Tauri WebView clients sending `GET /api/sync/board/:id` with `X-Sync-Pictures: refs` (`src/lib/board/sync.ts:980`) fail CORS preflight. Likewise, `handle_sse` never emits `Access-Control-Allow-Origin` for Tauri origins, blocking `EventSource` from cross-origin Tauri clients.  
**Fix:** Add `X-Sync-Pictures` to `Access-Control-Allow-Headers` in `respond_with_cors`, and emit `Access-Control-Allow-Origin` (plus `Vary: Origin`) when `tauri_cors_origin(&req.headers)` is `Some` in `handle_sse`.

### HI-03: `exportBoardForSync` writes `"ref:<hash>"` into PC auto-save `.board.json` files

**File:** `src-tauri/src/sync_server.rs:981-983` and `src/lib/board/library.ts:335-345`  
**Root Cause:** When an iPad pushes via `exportBoardForSync`, the JSON body contains `"ref:<hash>"` placeholders instead of embedded `data:` URLs. The PC sync server writes `text.as_bytes()` verbatim to disk as the canonical `.board.json` backup. Importing that file later via File → Import (`importBoards` in `src/lib/board/library.ts:380`) or restoring through the web-folder backend (`makeWebBackend` in `src/lib/board/autosave.ts:138`, which has no `readPicture`) silently drops every picture in the board.  
**Fix:** Keep `"ref:<hash>"` strictly as a wire format: either hydrate `ref:<hash>` back to `data:` URLs before saving `.board.json` to disk, or ensure `importBoards` / `makeWebBackend` resolve sibling `.pictures/` files and warn when any `pictureRefs` cannot be resolved.

### HI-04: `resolveConflictInPlace` omits `resolvePicture` and `X-Sync-Pictures: refs`, dropping pictures on conflicts

**File:** `src/lib/board/sync.ts:801-832` (and `src/lib/board/sync.ts:857-885` in `resolveConflict`)  
**Root Cause:** `resolveConflictInPlace` calls `GET /api/sync/board/:id` without `X-Sync-Pictures: refs` and passes `upsertSyncedBoard(remoteText, { expectedId: id })` **without** `resolvePicture: fetchRemotePicture`. Because boards pushed by `exportBoardForSync` store `"ref:<hash>"` on disk (HI-03), conflict resolution silently drops all pictures while advancing `lastSyncedMap`. The push branch also calls `exportBoard(id)` instead of `exportBoardForSync(id)` + `uploadMissingPictures`, bypassing binary dedup.  
**Fix:** Use `X-Sync-Pictures: refs` and `resolvePicture: fetchRemotePicture` in `resolveConflictInPlace` (and `resolveConflict`), and push via `exportBoardForSync` + `uploadMissingPictures`.

### HI-05: `syncNow()` skips `diff.pull` for `liveOpenBoardId` indefinitely, preventing catch-up after dropped SSE events

**File:** `src/lib/board/sync.ts:973-979`  
**Root Cause:** As long as `liveSync.connected` is `true`, `syncNow()` unconditionally skips pulling the currently open board. If the server dropped this client due to a full channel (`TrySendError::Full` in `src-tauri/src/sync_server.rs:103`) or the client fell more than `MAX_LIVE_HISTORY = 512` events behind, the open board never reconciles with the remote version until the user switches boards or reloads.  
**Fix:** Only skip `diff.pull` for `liveOpenBoardId` when `remoteChanged` is within `LIVE_QUIET_MS` of recent live activity (matching the `diff.push` heuristic) or when the SSE stream reports no sequence gap. If a gap or stale timestamp persists past `LIVE_QUIET_MS`, reconcile via `upsertSyncedBoard`.

### HI-06: Svelte 5 `$effect` self-cancels timer in `Settings.svelte`, pinning the "Saved" pill open forever

**File:** `src/lib/ui/Settings.svelte:38-47`  
**Root Cause:** Inside `$effect`, `lastSeenSave = at` mutates a `$state` variable that the same `$effect` reads. Svelte immediately schedules a re-run whose cleanup calls `clearTimeout(savedTimer)` — canceling the 1800 ms hide timer just scheduled — and the re-run skips rescheduling because `at === lastSeenSave`. After the first setting change, `"Saved"` stays visible indefinitely until Settings closes.  
**Fix:** Make `lastSeenSave` a plain non-reactive `let lastSeenSave = prefs.savedAt;` (or update it with `untrack`), and do not reset the timer inside the cleanup on unrelated re-runs:
```ts
let lastSeenSave = prefs.savedAt;
$effect(() => {
  const at = prefs.savedAt;
  if (at > 0 && at !== lastSeenSave) {
    lastSeenSave = at;
    showSaved = true;
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => (showSaved = false), 1800);
  }
});
$effect(() => () => clearTimeout(savedTimer));
```

---

## Medium Issues

### ME-01: Unauthenticated 50 MB body allocation in `read_request` before auth/route-limit checks

**File:** `src-tauri/src/sync_server.rs:460-540`  
**Root Cause:** `read_request` allocates and reads up to `MAX_BODY_BYTES` (50 MB) for any HTTP request before checking `X-Sync-Token`, `Origin`, or smaller per-route limits (`MAX_LIVE_BODY_BYTES` = 10 MB, `MAX_PICTURE_BYTES` = 25 MB, `/api/sync/pair` < 1 KB). Up to `MAX_WORKERS = 32` concurrent unauthenticated requests can exhaust ~1.6 GB RAM.  
**Fix:** Parse headers first, authenticate/check `Origin` and apply per-route body size limits before reading the request body (or cap bodies on unauthenticated/pairing routes to a small limit like 4 KB).

### ME-02: GoodNotes zip-bomb size check trusts central directory `originalSize` before inflation

**File:** `src/lib/import/goodnotes.ts:95-134`  
**Root Cause:** Inside `fflate.unzipSync`'s `filter` callback, only `file.originalSize` (attacker-controlled zip header metadata) is checked against `MAX_UNZIPPED_BYTES` (250 MB). `actualTotal` is checked only *after* `unzipSync` has already decompressed every entry into RAM. A crafted zip reporting `originalSize = 0` bypasses the cap and triggers browser/WebView OOM.  
**Fix:** Use streaming `fflate.Unzip` (`UnzipInflate`) and abort decompression immediately once the running sum of emitted chunk byte lengths exceeds `MAX_UNZIPPED_BYTES`.

### ME-03: `removeBoardFromDisk` does not cancel pending debounced `syncBoardToDisk` timer

**File:** `src/lib/board/autosave.ts:326-349`  
**Root Cause:** Deleting a board within `prefs.diskSyncDelayMs` (default 3 s) of an edit removes it from disk but leaves its timer in `pendingTimers`. When the timer fires, `queuedSync` calls `exportBoard(id)`, throws `'This board is not there any more.'`, and sets `diskSync.status = 'error'`.  
**Fix:** Clear and delete `pendingTimers.get(id)` at the start of `removeBoardFromDisk(id)` (and optionally skip `exportBoard` silently if the board no longer exists in `queuedSync`).

### ME-04: `upsertSyncedBoard` advances `lastSyncedMap` even when `resolvePicture` fails

**File:** `src/lib/board/library.ts:254-260` and `src/lib/board/sync.ts:986-995`  
**Root Cause:** If `resolvePicture(hash)` returns `null` (401 auth expiry, network timeout, or transient error), `upsertSyncedBoard` still returns `{ status: 'updated' }` and `syncNow()` marks `lastSyncedMap.set(id, remoteChanged)` — never retrying the missing picture until the board is edited again.  
**Fix:** Check `authExpired` after `resolvePicture`, track any unresolved picture hashes in `UpsertOutcome` (e.g. `missingPictures: string[]`), and avoid advancing `lastSyncedMap` when picture fetches failed.

### ME-05: `sync_server::start()` restarts without closing live clients or waiting for port `5180`

**File:** `src-tauri/src/sync_server.rs:1344-1365`  
**Root Cause:** Calling `start()` while a previous server is running sets `old_stop = true`, does not call `state.live.close_all()`, and immediately attempts to bind `5180..=5195` while the old accept thread may still be sleeping for up to 60 ms. The new server silently jumps to port `5181`, breaking paired iPad URLs and Home Screen apps.  
**Fix:** Call `state.live.close_all()` and join the previous accept thread handle before binding `5180..=5195` (storing `JoinHandle<()>` in `SyncState`).

### ME-06: `connectToLanUrl` overwrites stored `remoteOrigin` and `token` before verifying `/api/sync/info`

**File:** `src/lib/board/sync.ts:1132-1155`  
**Root Cause:** `writeRemoteOrigin(origin)` and `writeSessionToken(token)` execute before probing `/api/sync/info`. A typo, unreachable host, or wrong URL permanently clobbers the device's previously working pairing in `localStorage`/`sessionStorage`.  
**Fix:** Probe `${origin}/api/sync/info` directly first, and call `writeRemoteOrigin(origin)` / `writeSessionToken(token)` only after receiving `{ ok: true, app: 'math-playground' }`.

### ME-07: Global `PairLimiter` enables LAN pairing DoS; Windows firewall helper ignores Public profile

**File:** `src-tauri/src/sync_server.rs:153-184`, `src-tauri/src/sync_server.rs:1447-1510`  
**Root Cause:**
1. `PairLimiter` tracks a single global counter instead of keying by peer `IpAddr`, so 10 failed attempts from any device block legitimate pairing for 60 seconds.
2. `allow_firewall_access` adds the rule with `profile=private`, while `check_firewall_status` only checks rule existence and hardcoded port `5180` (ignoring `-Profile` and the actually-bound port `5180–5195`). On Windows Wi-Fi networks marked Public, the UI reports success while iPads remain blocked.  
**Fix:** Key `PairLimiter` by client IP (from `stream.peer_addr()`), check the active network profile (or add rule for Private/Domain and warn if active interface is Public), and pass the actually-bound port into `check_firewall_status`.

---

## Low Issues

### LO-01: `PUT /api/sync/board/:id` extracts inline pictures before the `409 Conflict` check

**File:** `src-tauri/src/sync_server.rs:951-978`  
**Root Cause:** `extract_inline_data_pictures_to_store` writes `.pictures/<hash>.<ext>` files to disk even when the `PUT` is immediately rejected with `409 Conflict`.  
**Fix:** Move `extract_inline_data_pictures_to_store` below the `409 Conflict` check right before `atomic_write_board`.

### LO-02: `SelectionBar.svelte` displays `"NaN"` on invalid custom text size input

**File:** `src/lib/ui/SelectionBar.svelte:259-263` (`clampNoteSize` in `src/lib/ui/actions.ts:183-184`)  
**Root Cause:** Clearing or entering non-numeric text sets `n = NaN`; `Math.round(clampNoteSize(NaN))` returns `NaN` and writes `"NaN"` into the `<input>`.  
**Fix:** Reset `e.currentTarget.value = size === null ? '' : String(Math.round(size))` when `!Number.isFinite(n) || n <= 0`.

### LO-03: `InkLayer` ring-1 tile prefetch bypasses frame budget and has redundant branch

**File:** `src/lib/board/ink-layer.ts:188-197`  
**Root Cause:** Offscreen prefetch calls `this.#paintChunk(tile, side, Infinity)`, synchronously painting all strokes in a dense neighbor tile in one frame (possible jank on large boards). Also `if (!tile.ready) this.again(); else this.again();` calls `this.again()` identically in both branches.  
**Fix:** Paint prefetch tiles with `CHUNK` instead of `Infinity` and collapse the redundant `if/else` to a single `this.again()`.

### LO-04: `InkLayer.#coolDown` timer is not cleared on `Surface.destroy()`

**File:** `src/lib/board/ink-layer.ts:372-373` and `src/lib/board/surface.ts:103-108`  
**Root Cause:** `InkLayer` has no `destroy()` method, leaving `#timer` alive briefly after unmount. (`Surface.destroy()` sets `#frame = -1` so no rAF is scheduled, but clearing the timeout avoids dangling closures.)  
**Fix:** Add `destroy(): void { clearTimeout(this.#timer); this.#timer = undefined; }` to `InkLayer` and call it from `Surface.destroy()`.

### LO-05: `derive_pair_code` uses FNV-1a instead of HMAC/SHA-256

**File:** `src-tauri/src/sync_server.rs:230-239`  
**Root Cause:** The 6-digit pairing PIN is derived via non-cryptographic FNV-1a hash of the persistent token. (Low practical risk on LAN given rate limiting.)  
**Fix:** Replace FNV-1a with a keyed/standard hash (e.g., SHA-256 or HMAC-SHA256) or store a random 6-digit PIN generated with `getrandom` alongside the token.

---

_Reviewed: 2026-12-29T15:52:00Z_  
_Reviewer: Code Review Subagent_  
_Depth: deep_
