---
phase: 05-performance-scaling-lightweight-org-print-export
plan: 05-01
subsystem: board-performance
tags: [spatial-grid, ink, precision, lru-cache, scaling]
status: complete
requirements: [SCALE-01, SCALE-02, SCALE-03]
key-files:
  created:
    - src/lib/board/spatial-grid.ts
    - tests/unit/board/spatial-grid.test.ts
    - tests/unit/objects/ink-precision.test.ts
    - tests/unit/eval/lru-cache.test.ts
  modified:
    - src/lib/board/store.svelte.ts
    - src/lib/board/ink-layer.ts
    - src/lib/board/mounter.ts
    - src/lib/board/tools/eraser.ts
    - src/lib/board/tools/select.ts
    - src/lib/objects/ink/builder.ts
    - src/lib/math/eval/code.ts
completed: 2026-12-27
---

# Phase 05 Plan 01: Spatial Grid Indexing, Ink Coordinate Precision & LRU Formula Cache Summary

Implemented O(1)-bucket `SpatialGrid(256)` indexing with z-order preservation across ink rendering, mounting, selection, and erasing (`SCALE-01`), raised `inkFrom()` coordinate precision floor to 3 decimal digits (`SCALE-02`), and replaced abrupt cache clearing in `Writer.make()` with O(1) ES `Map` LRU eviction (`SCALE-03`).

## Changes Made

### SCALE-01 — Spatial Grid Indexing & Z-Order Preservation
- **`src/lib/board/spatial-grid.ts`** (new, pure runes-free TS):
  - `SpatialGrid(cellSize = 256, maxCellsPerItem = 64)` with `insert`, `update`, `remove`, `clear`, `query(region): Set<string>`, and `size`.
  - Oversized items (`> maxCellsPerItem` cells) and non-finite/negative boxes live in an `overflow` bucket so large objects remain queryable without flooding cell buckets.
  - Same-cell updates avoid re-bucketing; empty cell buckets are pruned on remove.
  - Huge zoomed-out queries spanning more cells than stored entries fall back to scanning entries directly with `overlaps()`.
- **`src/lib/board/store.svelte.ts`**:
  - Added `readonly spatial = new SpatialGrid(256)` and `orderIndex(id: string): number` (lazy dirty-flagged `Map<string, number>`).
  - Synced `spatial` in `open()` and `#put()` (`inkBounds(o)` for `ink`, box for all other non-thread objects; `thread` removed/excluded).
  - Routed all 8 `#order.set(...)` mutations (`arrange`, `travel`, `become`, `open`, `#make`, `#drop`, `#putBack`, `#replay`) through `#setOrder()` so `orderIndex()` never goes stale.
- **`src/lib/board/ink-layer.ts`**: Updated `#strokesIn(region)` to query `board.spatial.query(region)` and sort matches by `board.orderIndex(a.id) - board.orderIndex(b.id)`.
- **`src/lib/board/mounter.ts`**: Updated `update()` to query `board.spatial.query(wide)` and explicitly retain `board.inside` when non-null.
- **`src/lib/board/tools/select.ts`**: Added `#inRegion(region)` backed by `board.spatial.query(region)` sorted by `board.orderIndex`. Wired into `under()` (with `reach + 16` pad to keep thick shape borders reachable) and `region` drag (`within`). Removed unused `inOrder` import.
- **`src/lib/board/tools/eraser.ts`**: Wired `#erase()` to query `board.spatial.query(grow(boxBetween(from, to), reach))` and sort removed IDs by `board.orderIndex`.
- **`src/lib/board/hit.ts`**: Left unmodified — pure `pick`/`within` already preserve z-order given back-to-front candidates.

### SCALE-02 — Ink Coordinate Precision
- **`src/lib/objects/ink/builder.ts`**: Changed `inkFrom()` precision floor from `Math.max(1, ...)` to `Math.max(3, ...)` so zoomed-out strokes retain at least 3 decimal digits (still scaling up to 4 digits when zoomed far in).

### SCALE-03 — O(1) LRU Formula Factory Cache
- **`src/lib/math/eval/code.ts`** (pure, zero DOM/Svelte):
  - Exported `MAX_FACTORIES = 2000`, `factoryCacheSize()`, and `clearFactoryCacheForTests()`.
  - Replaced `if (factories.size > 2000) factories.clear()` with ES `Map` LRU: hits promote via `delete` + `set`; inserts at `factories.size >= MAX_FACTORIES` evict only `factories.keys().next().value`.

## Tests Added & Verification
- `tests/unit/board/spatial-grid.test.ts` (5 tests): insert/update/remove/clear, overflow + huge query fallback, 10,000-stroke linear-scan parity & z-order, `BoardStore` sync across `open`/`add`/`update`/`remove`/`arrange`/`undo`/`redo`/`travel` + thread exclusion, and `SelectTool`/`EraserTool` integration.
- `tests/unit/objects/ink-precision.test.ts` (3 tests): zoomed-out (`unit = 10`, `100`), default (`unit = 1`), and zoomed-in (`unit = 0.001`) precision bounds.
- `tests/unit/eval/lru-cache.test.ts` (3 tests): cap at `MAX_FACTORIES`, hit promotion preventing eviction of hot entry while evicting oldest unused entry, and cache reset helper.

### Verification Results
- `npx vitest run tests/unit/board/spatial-grid.test.ts tests/unit/objects/ink-precision.test.ts tests/unit/eval/lru-cache.test.ts tests/unit/board/store.test.ts tests/unit/board/mounter.test.ts tests/unit/board/ink.test.ts tests/unit/board/hit.test.ts tests/unit/board/select-small.test.ts tests/unit/objects/ink-fidelity.test.ts tests/unit/eval/fast.test.ts tests/unit/eval/csp-fallback.test.ts`: 119/120 passed initially (1 test expectation bug in `spatial-grid.test.ts` where `above` at `(10,10)` overlapped `(5,5)` within mouse reach; fixed to place `above` at `(30,30)`).
- Re-run `npx vitest run tests/unit/board/spatial-grid.test.ts tests/unit/objects/ink-precision.test.ts tests/unit/eval/lru-cache.test.ts`: **3/3 files, 11/11 tests passed** (1.38s).
- `npm run check`: initial run flagged 1 missing `pressure` field on `Sample` in `tests/unit/board/spatial-grid.test.ts` (0 source errors/warnings). Fixed and re-ran:
  - `npx vitest run tests/unit/board/spatial-grid.test.ts`: **5/5 passed** (1.21s).
  - `npm run check`: **`svelte-check found 0 errors and 0 warnings`**.

## Deviations from Plan
- **None in source requirements.** `src/lib/board/hit.ts` did not require changes since `pick()` and `within()` already handle pre-sorted back-to-front arrays cleanly.
- No `git commit` was run per orchestrator instructions.
- Unrelated working tree changes belong to the parallel 05-02 plan and were left untouched.

## Self-Check: PASSED
- All created/modified files strictly within Plan 05-01 ownership boundary.
- All unit tests and `npm run check` (0 errors, 0 warnings) passed after final edit.
