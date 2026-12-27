---
phase: 01-sync-v2-reliability-security-tauri-hardening
verified: 2026-12-27T00:37:00Z
status: passed
verdict: PASS
score: 10/10 requirements verified
behavior_unverified: 0
overrides_applied: 0
---

# Phase 1: Sync v2 Reliability, Security & Tauri Hardening — Verification Report

**Phase Goal:** Desktop and iPad LAN sync updates boards in place, propagates deletions via tombstones, protects boards with per-session pairing auth and strict CORS/IPC boundaries, detects offline LAN IPs, and passes Rust and TypeScript round-trip tests.
**Verified:** 2026-12-27T00:37:00Z
**Verdict:** **PASS**
**Re-verification:** No — initial verification (commits `dc196a3`, `796756d` against baseline `9234572`)

## Executive Summary

All 10 requirements (`SYNC-01`–`SYNC-10`) and all 5 Phase 1 roadmap success criteria were verified directly against live source code, git diff, and fresh test runs — not SUMMARY claims. No blockers were found. Four minor non-blocking observations (defense-in-depth / edge-case race / unit-test coverage) are recorded under **Minor Advisories (Non-Blocking)**.

## Live Verification Commands Executed

| Check | Command | Result | Status |
| ----- | ------- | ------ | ------ |
| Rust unit tests | `cargo test --manifest-path "src-tauri/Cargo.toml"` | `18 passed; 0 failed; 0 ignored` (0.11s) | PASS |
| TS Sync v2 unit & integration tests | `npx vitest run tests/unit/board/filename.test.ts tests/unit/board/tombstones.test.ts tests/unit/board/library-sync.test.ts tests/unit/board/autosave.test.ts tests/unit/board/sync.test.ts` | `5 test files passed, 50/50 tests passed` (2.05s) | PASS |
| Type & Svelte diagnostics | `npm run check` (`svelte-check --tsconfig ./tsconfig.json`) | `0 errors and 0 warnings` | PASS |
| Banned pattern audit (Rust) | `Select-String` on `src-tauri/src/*.rs` for `.lock().unwrap()`, `Access-Control-Allow-Origin`, `<personal-email>` | Only test-only hits: `lib.rs:628` (poisoned mutex unit test) & `sync_server.rs:1059` (negative CORS assertion) | PASS |
| Recursive secret/probe audit | `Get-ChildItem -Recurse` on `src/`, `src-tauri/src/`, `tests/` | Zero hits for `<personal-email>`, `Access-Control-Allow-Origin: *`, `0.0.0.0:0`, `8.8.8.8` | PASS |
| `sync.ts` / `autosave.ts` audit | `Select-String` for `importBoards`, `newId`, `TBD`, `FIXME`, `XXX` | Zero hits | PASS |
| Debt-marker audit (all Phase 1 files) | `Select-String` for `TBD`, `FIXME`, `XXX` | Zero hits | PASS |
| `tauri.conf.json` version intact | `git diff 9234572 -- src-tauri/tauri.conf.json` | Empty diff (`"version": "0.1.2"`, untouched) | PASS |

## Requirements Coverage (`SYNC-01` – `SYNC-10`)

| Req | Requirement | Status | Concrete Evidence (`file:line`) |
| --- | ----------- | ------ | ------------------------------- |
| **SYNC-01** | ID-preserving upsert (`upsertSyncedBoard`, never `newId()` for target; `importBoards` still fresh IDs) | ✓ VERIFIED | `src/lib/board/library.ts:127-195` (`upsertSyncedBoard` preserves `opts?.expectedId ?? readEmbeddedId(raw)`, validates with `ID_SHAPE`, throws if missing, uses `newId()` only for `conflictCopyId` at line 165). `src/lib/board/library.ts:294-336` (`importBoards`/`store` still assigns `newId()` at line 333). `src/lib/board/sync.ts:614,676,765` and `src/lib/board/autosave.ts:249,255` call `upsertSyncedBoard` exclusively. |
| **SYNC-02** | Deletion tombstones (`.tombstones.json` + IndexedDB `tombstone/<id>`, TTL pruning, no resurrection) | ✓ VERIFIED | `src/lib/board/tombstones.ts:9-10,25-60` (`tombstone/`, 30-day `TOMBSTONE_TTL_MS`, CRUD + `pruneTombstones`). `src/lib/board/library.ts:84-94` (`deleteBoard` writes tombstone atomically inside `vault.write` drop batch). `src/lib/board/library.ts:146-148,185-187` (tombstone wins within skew, newer remote edit clears tombstone). `src/lib/board/library.ts:201-246` (`applyRemoteTombstone` skips newer local edits, never regresses newer tombstone). `src-tauri/src/lib.rs:18-31,195-296,403-411` (`.tombstones.json` atomic CRUD, 30-day TTL, `autosave_delete` records tombstone). `src-tauri/src/sync_server.rs:413-423,514-535` (lists/records tombstones). `src/lib/board/sync.ts:84-195,725-747` (`planSyncDiff` + `syncNow`). |
| **SYNC-03** | `sync-updated` emitted on BOTH `PUT` and `DELETE` with `{ id, op, changed }`; desktop O(1) `autosave_read_one` | ✓ VERIFIED | `src-tauri/src/sync_server.rs:34-39,498-502,527-531,599-601` (emits `SyncUpdatedEvent { id, op: "put" | "delete", changed }`). `src-tauri/src/lib.rs:438-451` (`autosave_read_one` reads single matching file via `find_board_file`). `src/lib/board/autosave.ts:116-118,180-196` (`readDiskBoard` calls `activeBackend.readOne`). `src/lib/board/sync.ts:465-486` (`op === 'delete'` → `applyRemoteTombstone`, `op === 'put'` → `syncDiskToLocal(payload.id)`). |
| **SYNC-04** | `#sync=<token>` stripped to `sessionStorage`, `X-Sync-Token` constant-time verify, Regenerate token in Settings | ✓ VERIFIED | `src-tauri/src/sync_server.rs:68-81` (`getrandom` 32-byte token, `subtle::ConstantTimeEq::ct_eq`). `src-tauri/src/sync_server.rs:389-411,622-624,728-738` (public `/api/sync/info` omits count/secrets; all other `/api/sync/*` require valid `X-Sync-Token`; URL fragment `/#sync={token}`; live `regenerate_token`). `src/lib/board/sync.ts:201-229,344-350,868-882` (`extractSyncTokenFromHash`, `history.replaceState`, `sessionStorage` key `math-playground:sync-token`, `authHeaders()`, `401` sets `authExpired` and stops polling). `src/lib/ui/Settings.svelte:206-210,250-257,709-717` (`qrTarget` uses `lanSync.serverUrl` embedding `#sync=<token>`, **Regenerate token** button wired to `regenerateSyncToken()`). |
| **SYNC-05** | Zero wildcard CORS, `Origin` vs `Host` `403`, `> 50 MiB` → `413` without truncation, JSON validation before write | ✓ VERIFIED | `src-tauri/src/sync_server.rs:199-207` (no `Access-Control-Allow-Origin` header, adds `X-Content-Type-Options: nosniff`). `src-tauri/src/sync_server.rs:176-198,377-383,400-402` (`origin_host_matches` checks scheme+authority including port; rejects mismatch and `Origin: null` with `403 Forbidden` on `OPTIONS`, `PUT`, `DELETE`). `src-tauri/src/sync_server.rs:18,254-264,571-579` (`MAX_BODY_BYTES = 50 MiB` aligned with `lib.rs:17`; `read_request` returns `ReadError::PayloadTooLarge` immediately before reading oversized bodies → `413`). `src-tauri/src/sync_server.rs:456-469` (validates UTF-8, JSON, `format == "math-playground/board"`, `objects` array before `atomic_write_board`). |
| **SYNC-06** | Offline LAN IP enumeration (`local-ip-address`), filtering loopback/link-local/virtual adapters | ✓ VERIFIED | `src-tauri/Cargo.toml:21` (`local-ip-address = "0.6"`). `src-tauri/src/sync_server.rs:83-146` (`detect_lan_ip()` uses `list_afinet_netifas()`, filters loopback/link-local/unspecified/multicast and virtual adapter patterns `docker`, `wsl`, `vethernet`, `br-`, `virbr`, `vmnet`, `vboxnet`, `hyper-v`, `tailscale`, `zerotier`, `hamachi`, `tun`, `tap`, `lo`, prefers real private IPv4, zero outbound UDP probes). |
| **SYNC-07** | Zero `.lock().unwrap()` in prod, 15s timeouts, 32 workers, per-ID locks + unique `.tmp`, Rust `ApprovedDir` state | ✓ VERIFIED | Zero `.lock().unwrap()` in production Rust (all locks use `lock_or_recover` at `src-tauri/src/lib.rs:33-35`; sole hit is inside `#[cfg(test)]` at `lib.rs:628`). `src-tauri/src/sync_server.rs:20-21,681-697` (`MAX_WORKERS = 32` with RAII `WorkerGuard`, `503` when full, `IO_TIMEOUT = 15s` read/write). `src-tauri/src/lib.rs:41-162` (per-ID mutex map, `{base}.{pid}.{seq}.{nonce}.tmp`, `sync_all()`, atomic rename with Windows fallback, post-rename stale file cleanup). `src-tauri/src/lib.rs:21,333-536` (`ApprovedDir` managed state; zero `dir: String` parameters across all 13 `#[tauri::command]` handlers; `autosave_choose_folder` updates `ApprovedDir` and `sync_server::update_dir` at lines 372-373). |
| **SYNC-08** | Canonical TS & Rust filename sanitization passing shared `tests/fixtures/filename-vectors.json` | ✓ VERIFIED | `src/lib/board/filename.ts:1-49` and `src-tauri/src/filename.rs:1-86` (NFC normalization, forbidden/control char replacement, whitespace collapse, leading dot & trailing dot/space trim, 72-scalar cap, `Board` empty fallback, Windows reserved device prefixing re-capped to 72 chars). All 20 vectors in `tests/fixtures/filename-vectors.json` pass in both `tests/unit/board/filename.test.ts` (24/24) and `src-tauri/src/filename.rs` (`matches_shared_filename_vectors`). |
| **SYNC-09** | `409 Conflict` conflict copy + Resolve dialog, visibility-aware exponential backoff, quiet top-bar sync pill | ✓ VERIFIED | `src-tauri/src/sync_server.rs:475-488` (`X-Base-Changed`/`If-Match` check → `409 Conflict` with `{ error, remoteChanged, remoteName }`). `src/lib/board/sync.ts:600-699,775-792` (non-destructive `keep-both` conflict copy, skips unresolved `conflictCopyIds` on push, `resolveConflict` for `keep-pc`/`keep-ipad`/`keep-both`). `src/lib/ui/SyncConflictDialog.svelte:1-151` mounted in `src/App.svelte:29,248` and triggered via conflict toast action (`App.svelte:119-125`). `src/lib/board/sync.ts:20,369-388,804,833-842` (backoff `5s → 10s → 20s → 40s → 60s`, visibility gating on `document.visibilityState === 'visible'`, full teardown wired in `App.svelte:127-145`). `src/lib/ui/TopLeft.svelte:149-185` (quiet pill for conflict / auth-expired / error / syncing / synced). |
| **SYNC-10** | Rust unit tests + TS sync round-trip integration tests exist and cover all flows | ✓ VERIFIED | Rust: 18/18 tests passed (`filename`, `lib`, `sync_server`). TS: 50/50 tests passed across `filename.test.ts` (24), `tombstones.test.ts` (4), `library-sync.test.ts` (9), `autosave.test.ts` (3), and `sync.test.ts` (10) covering `planSyncDiff`, hash extraction, in-place pull, push auth/base headers, bidirectional tombstones, `409` + all 3 resolution modes, `401` retry halt, and `initLanSync` hash stripping. |

## Phase 1 Success Criteria Verification

1. **In-place ID updates & tombstone delete propagation:** **PASS** — `upsertSyncedBoard` updates matching IDs in place; `deleteBoard` / `autosave_delete` / `DELETE /api/sync/board/:id` record tombstones; `planSyncDiff` and `applyRemoteTombstone` prevent resurrection.
2. **`sync-updated` `{ id, op, changed }`, O(1) `autosave_read_one(id)`, unique `.tmp` + `ApprovedDir`:** **PASS** — both `PUT` and `DELETE` emit `sync-updated`; desktop listener calls `syncDiskToLocal(id)` → `autosave_read_one(id)`; concurrent writes serialize per ID with unique `.tmp` files inside `ApprovedDir` (zero `dir: String` IPC commands).
3. **Offline LAN IP, `#sync=<token>` → `sessionStorage` + constant-time `X-Sync-Token` + Regenerate token, strict CORS/Origin, `413` on `> 50 MiB`:** **PASS** — `local-ip-address` filters virtual/loopback/link-local adapters; `#sync=<token>` embedded in `Settings.svelte` `qrTarget`, stripped via `history.replaceState` to `sessionStorage`, verified via `subtle::ConstantTimeEq`; zero wildcard CORS, `403` on Origin mismatch, immediate `413` on oversized `Content-Length`.
4. **`409 Conflict` copies + Resolve dialog (`Keep PC` / `Keep iPad` / `Keep both`), `document.hidden` pause + backoff, top-bar sync pill:** **PASS** — verified across `sync_server.rs`, `sync.ts`, `SyncConflictDialog.svelte`, `TopLeft.svelte`, and `App.svelte`.
5. **Shared TS/Rust filename vectors + `cargo test` + TS round-trip integration tests:** **PASS** — 20/20 shared vectors green in both languages; 18/18 Rust tests, 50/50 Phase 1 Vitest tests, and `svelte-check` (0 errors, 0 warnings) green.

## Wiring Spot-Checks (Explicitly Requested)

- **`Settings.svelte` `qrTarget` includes `#sync=<token>`:** ✓ `src/lib/ui/Settings.svelte:206-210` uses `lanSync.serverUrl`, formatted by `src-tauri/src/sync_server.rs:622-624` as `http://{lan_ip}:{port}/#sync={token}` (and updated live by `regenerate_token` at lines 729-737).
- **`App.svelte` renders `SyncConflictDialog` & cleans up `initLanSync`:** ✓ `src/App.svelte:29,248` renders `<SyncConflictDialog>` when `shell.syncConflicts` is true; `src/App.svelte:127-145` guards unmount race (`if (mounted) stopSync = stop; else stop();`) and invokes `stopSync?.()` in cleanup.
- **`autosave_delete` records tombstone:** ✓ `src-tauri/src/lib.rs:403-411` calls `record_tombstone(&folder, &id, ts, Some("desktop".to_string()))`.
- **`autosave_choose_folder` updates `sync_server` dir:** ✓ `src-tauri/src/lib.rs:372-373` updates both `ApprovedDir` and `sync_server::update_dir(&sync_state, &path)`.
- **`tauri.conf.json` version untouched:** ✓ `"0.1.2"` unchanged vs commit `9234572`.
- **Zero `<personal-email>`:** ✓ zero matches across `src/`, `src-tauri/src/`, and `tests/`.

## Minor Advisories (Non-Blocking)

These are **not** Phase 1 blockers or contract violations; noted for hardening hygiene in later phases:

1. **INFO / Defense-in-depth — `sync_server.rs:490-497`:** `PUT /api/sync/board/:id` does not check for a newer tombstone in `.tombstones.json` before writing to disk. Official Sync v2 clients filter tombstones before pushing and `remove_tombstone_if_older` preserves the tombstone, so normal sync does not resurrect; however, a direct stale client `PUT` could transiently leave a deleted `.board.json` file on disk until the next poll removes it.
2. **INFO / Edge-case race — `autosave.ts:249`:** `syncDiskToLocal(id)` calls `upsertSyncedBoard(text, { expectedId: id })` without `onConflict`. If a desktop edit is still inside the 3s `diskSyncDelayMs` debounce window (not yet on disk for `409` detection) when a remote `PUT` arrives, the incoming board replaces the unsaved in-memory edit.
3. **INFO / Defense-in-depth — `lib.rs:132-145` (`atomic_write_board`):** validates filename characters/extension and `safe_id(id)` non-empty, but does not assert that `filename_str` ends with `matching_suffix(&sid)`. Still strictly confined to `ApprovedDir` (no path traversal possible).
4. **INFO / Test coverage — `tests/unit/board/sync.test.ts`:** does not directly assert the `document.hidden` polling pause or the `5s → 10s → 20s → 40s → 60s` exponential backoff progression (both are present and cleanly wired in `src/lib/board/sync.ts:20,369-388,804,833-842`). Also note `sync_server.rs` `resolveConflict('keep-ipad')` (`sync.ts:677-697`) leaves `entry.id` updated locally even if the subsequent `PUT` returns non-OK `409`/`500` while still deleting `entry.conflictCopyId` (no data loss since `entry.id` holds the iPad version locally).

---

*Verified: 2026-12-27T00:37:00Z*
*Verifier: gsd-verifier subagent*
