---
phase: 05-performance-scaling-lightweight-org-print-export
plan: 05-02
subsystem: board-library-ui
tags: [pinning, tags, backward-compatibility, search, filtering]
requires: []
provides:
  - Optional backward-compatible `pinned?: boolean` and `tags?: string[]` on `BoardFile` and `Card` (`v: 1`)
  - Sanitization helpers `sanitizeTags`, `readPinned`, `readTags` in `validate.ts` and `sanitizeTags` in `library.ts`
  - Pinned-first sorting in `listBoards()`, plus `togglePinBoard(id)` and `setBoardTags(id, tags)`
  - Minimalist tag filter strip, tag-aware fuzzy search, pin badges, tag pills, and inline tag editing in `Boards.svelte`
affects:
  - src/lib/board/types.ts
  - src/lib/board/validate.ts
  - src/lib/board/persist.ts
  - src/lib/board/library.ts
  - src/lib/ui/Boards.svelte
  - tests/unit/board/org-tags.test.ts
key-files:
  created:
    - tests/unit/board/org-tags.test.ts
  modified:
    - src/lib/board/types.ts
    - src/lib/board/validate.ts
    - src/lib/board/persist.ts
    - src/lib/board/library.ts
    - src/lib/ui/Boards.svelte
status: complete
completed: 2026-12-27
---

# Phase 05 Plan 02: Optional Backward-Compatible Board Pinning & Tags Summary

Added optional `pinned?: boolean` and `tags?: string[]` (`BoardFile.v = 1` compatible) with sanitization, metadata preservation across saves, pinned-first sorting, minimalist hidden-until-used tag filter chips, inline tag editing, and tag-aware fuzzy search.

## What Changed

- **`src/lib/board/types.ts`:** Added optional `pinned?: boolean` and `tags?: string[]` to `BoardFile` (no format version bump; legacy v1 files stay valid).
- **`src/lib/board/validate.ts`:** Added `MAX_TAGS` (12), `MAX_TAG_LENGTH` (24), `sanitizeTags()` (trim, collapse whitespace, slice to 24 chars, trim trailing space, case-insensitive dedupe, cap at 12, ignore non-strings), `readPinned()` (boolean `true` only), and `readTags()` (returns `undefined` when absent/invalid/empty).
- **`src/lib/board/persist.ts`:** Added optional `pinned?: boolean` and `tags?: string[]` to `Card` plus internal `metaFrom()` helper.
  - `Keeper` tracks `#meta` from `start()` / `open()` and spreads sanitized metadata in `#save()` (so edits on an open board never wipe `pinned`/`tags`, even though `board.file()` omits them).
  - `readWhole()` attaches sanitized `pinned`/`tags` onto the returned `BoardFile`.
  - `writeFile()` preserves existing card metadata when `file.pinned` / `file.tags` are `undefined`, and clears them when explicitly passed `false` / `[]`.
  - Note: `persist.ts` constructs `Card` inline in `#save()` and `writeFile()` (no standalone `cardOf()` helper exists in the file); both paths preserve metadata.
- **`src/lib/board/library.ts`:**
  - Exported `sanitizeTags(tags: readonly string[]): string[]`.
  - Updated `listBoards()` to sort pinned-first (`(b.pinned === true ? 1 : 0) - (a.pinned === true ? 1 : 0) || b.changed - a.changed`).
  - Exported `togglePinBoard(id)` and `setBoardTags(id, tags)` using a guarded `updateCardMeta()` helper (flushes if board is currently open, retries on mark mismatch, preserves `changed`, omits `pinned`/`tags` keys when unset/empty, notifies `keeper.tell({ k: 'listed' })`). Because `mark` is bumped, any subsequent save on an open board in the same window catches up and keeps the updated pin/tags.
- **`src/lib/ui/Boards.svelte`:**
  - Default list remains 100% flat; horizontal filter strip (`All` + unique tags with counts, `role="group"`, `aria-pressed`) renders only when `tagCounts.length > 0`.
  - Fuzzy search matches both `card.name` and `card.tags` (plus combined `name + tags`), ranking name matches slightly higher and breaking ties pinned-first then newest `changed`.
  - Added subtle quiet `Pin` badge on pinned cards and clickable tag pills under `.when` on tagged cards.
  - Added **Pin / Unpin** and **Edit tags** (inline comma-separated input, `Enter` saves, `Escape` cancels, `onblur` saves when not cancelled) to the card `...` menu.
- **`tests/unit/board/org-tags.test.ts`:** Added 15 unit tests covering validation edge cases, legacy v1 compatibility, `writeFile`/`readWhole`/`Keeper` preservation (including external meta updates while a board is dirty), `listBoards()` sorting, `togglePinBoard()`, `setBoardTags()`, open-board flush, `renameBoard()`, and `duplicateBoard()`.

## Verification

1. `npx vitest run tests/unit/board/org-tags.test.ts tests/unit/board/persist.test.ts tests/unit/board/library-sync.test.ts`
   - **Passed:** 3 test files, 50/50 tests (`org-tags.test.ts`: 15/15, `persist.test.ts`: 26/26, `library-sync.test.ts`: 9/9).
2. `npm run check` (`svelte-check --tsconfig ./tsconfig.json`)
   - **0 errors and 0 warnings** in all 05-02 files.
   - Reported 1 pre-existing/parallel error outside ownership boundary: `tests/unit/board/spatial-grid.test.ts:46:5` (missing `pressure` on `Sample`). Left untouched per strict ownership boundary.

## Deviations from Plan

- None affecting scope. `persist.ts` does not have a `cardOf()` function; metadata preservation was implemented directly in `Keeper.#save()` and `writeFile()` via the shared internal `metaFrom()` helper.
- Fixed one initial test fixture typo in `org-tags.test.ts` (`longB` diverged at char 24 instead of after char 24) and re-ran cleanly.

## Known Issues / Out of Scope

- `tests/unit/board/spatial-grid.test.ts:46:5` failed `svelte-check` (missing `pressure` property on `Sample`). Belongs to parallel plan 05-01 and was not touched.

## Self-Check: PASSED

- All modified/created files stay strictly within 05-02 ownership boundaries.
- No `git commit` was run.
