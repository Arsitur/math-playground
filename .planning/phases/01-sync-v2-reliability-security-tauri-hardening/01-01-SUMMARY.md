---
phase: 01-sync-v2-reliability-security-tauri-hardening
plan: 01-01
subsystem: board-sync-core
tags: [sync, filenames, tombstones, library, vitest]
requires: []
provides:
  - Canonical cross-platform board filename sanitizer (`src/lib/board/filename.ts`)
  - Persistent deletion tombstones with 30-day TTL pruning (`src/lib/board/tombstones.ts`)
  - ID-preserving `upsertSyncedBoard()` and `applyRemoteTombstone()` API (`src/lib/board/library.ts`)
affects:
  - Wave 2 (`01-03`) autosave and LAN sync orchestration
tech-stack:
  added: []
  patterns:
    - Runes-free plain TypeScript modules for Node Vitest compatibility
    - Atomic Vault batch writes combining board deletion with tombstone creation
key-files:
  created:
    - src/lib/board/filename.ts
    - src/lib/board/tombstones.ts
    - tests/unit/board/filename.test.ts
    - tests/unit/board/tombstones.test.ts
    - tests/unit/board/library-sync.test.ts
  modified:
    - src/lib/board/library.ts
decisions:
  - Kept `readEmbeddedId()` fallback inside `library.ts` rather than editing `exchange.ts` (outside ownership boundary), validating with `ID_SHAPE` and rejecting boards without a valid id instead of generating `newId()`.
  - Left `deleteBoard()`'s dynamic `import('./autosave')` hook intact for Wave 2 (`01-03`) compatibility.
  - Preserved newer existing tombstones in `applyRemoteTombstone()` so stale remote deletions cannot regress `deletedAt`.
metrics:
  completed: "2026-12-27"
  tasks: 4
  files: 6
  tests_passed: 37
status: complete
---

# Phase 01 Plan 01: TS Sync Core Summary

Canonical cross-platform filename sanitization matching shared Rust vectors, persistent deletion tombstones with 30-day TTL pruning, and ID-preserving `upsertSyncedBoard()` / `applyRemoteTombstone()` APIs while keeping user-facing `importBoards()` assigning fresh IDs.

## Changes Made

1. **`src/lib/board/filename.ts`** (runes-free)
   - `safeId(id)` strips characters outside ASCII `[A-Za-z0-9_-]`.
   - `safeBoardBaseName(name)` normalizes with NFC, replaces forbidden/control chars (`[\\/:*?"<>|\u0000-\u001f]`), collapses whitespace, trims leading dots and trailing dots/spaces, caps to 72 Unicode scalar chars, falls back to `'Board'`, and guards Windows reserved device stems (`CON`, `PRN`, `AUX`, `NUL`, `COM1`-`COM9`, `LPT1`-`LPT9`) by prefixing `'Board '` (re-capped to 72 scalar chars).
   - Exported `diskFileName(name, id)`, `matchesBoardFile(filename, id)`, and `extractBoardIdFromFilename(filename)`.

2. **`src/lib/board/tombstones.ts`** (runes-free)
   - Exported `Tombstone`, `TOMBSTONE_PREFIX` (`'tombstone/'`), `TOMBSTONE_TTL_MS` (30 days), `tombstoneKey(id)`, `listTombstones(v)`, `getTombstone(v, id)`, `putTombstone(v, id, deletedAt?, origin?)`, `removeTombstone(v, id)`, and `pruneTombstones(list, now?)`.
   - Filters out malformed records on reads.

3. **`src/lib/board/library.ts`**
   - Kept `importBoards()` and its `newId()` store path unchanged.
   - Updated `deleteBoard(id)` to write `tombstone/<id>` atomically inside the same `vault.write()` batch that drops `card/<id>`, `board/<id>`, log chunks, and unused pictures.
   - Added `upsertSyncedBoard(raw, opts?)` preserving exact `expectedId` (or validated embedded JSON `id`), remote `made`/`changed` timestamps, tombstone-wins vs newer-edit-resurrects logic (100ms skew tolerance), `'reject'` and `'keep-both'` conflict handling (`${name} (conflict copy)` under `newId()`), picture storage via `keepPicture()`, and `keeper.drop()` + `openBoard(id)` reload when updating the currently open board.
   - Added `applyRemoteTombstone(id, deletedAt, origin?)` skipping newer local edits (`card.changed > deletedAt + 100`), dropping board/logs/unused pictures atomically with tombstone creation (never regressing a newer existing tombstone), and safely navigating away if the open board is deleted.

4. **Unit Tests**
   - `tests/unit/board/filename.test.ts`: validates all 20 vectors from `tests/fixtures/filename-vectors.json` plus `safeId`, reserved-name length capping, `matchesBoardFile`, and `extractBoardIdFromFilename` (24 tests).
   - `tests/unit/board/tombstones.test.ts`: CRUD, malformed record filtering, and 30-day TTL boundary pruning on `MemoryVault` (4 tests).
   - `tests/unit/board/library-sync.test.ts`: ID-preserving upsert (0 duplicates across repeated pulls), embedded-id fallback & missing-id rejection, open-board reload, atomic delete tombstone + picture ref-counting, tombstone-wins vs newer-edit resurrection, `applyRemoteTombstone` (skip/delete/preserve-newer), `reject` & `keep-both` conflict modes, and `importBoards` fresh-ID behavior (9 tests).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Narrowed `UpsertOutcome` in `library-sync.test.ts` and added `board.watch` mock**
- **Found during:** Verification
- **Issue:** `pictures.ts` calls `board.watch(...)` at module load time, and `svelte-check` flagged accessing `conflictCopyId` on the unnarrowed `UpsertOutcome` union in `library-sync.test.ts`.
- **Fix:** Added `watch: vi.fn()` to the hoisted `board` mock and added a type-narrowing guard `if (kept.status !== 'updated') throw ...` in `library-sync.test.ts`.
- **Files modified:** `tests/unit/board/library-sync.test.ts`

Note: No `git commit` was run per orchestrator Wave 1 instructions.

## Verification

- `npx vitest run tests/unit/board/filename.test.ts tests/unit/board/tombstones.test.ts tests/unit/board/library-sync.test.ts`: **3 passed, 37/37 tests passed**
- `npm run check`: **0 errors, 0 warnings**

## Self-Check: PASSED
- Created files verified on disk (`src/lib/board/filename.ts`, `src/lib/board/tombstones.ts`, `tests/unit/board/filename.test.ts`, `tests/unit/board/tombstones.test.ts`, `tests/unit/board/library-sync.test.ts`).
- Modified file strictly within ownership boundary (`src/lib/board/library.ts`).
- No commits created (left for orchestrator after Wave 1).
