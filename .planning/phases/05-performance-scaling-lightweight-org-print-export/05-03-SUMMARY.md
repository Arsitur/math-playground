---
phase: 05-performance-scaling-lightweight-org-print-export
plan: 05-03
subsystem: ui-print-export
tags: [print, pdf, css-print, webgl-snapshot, modal]
requires: [05-01, 05-02]
provides:
  - Light-paper PDF print/export utility and `@media print` stylesheet
  - Print configuration modal (`Current view` / `Auto-tiled pages`, `A4` / `Letter`, `Landscape` / `Portrait`)
  - `board.print` command (`mod+p`) and TopLeft menu entry
affects:
  - src/lib/ui/print.ts
  - src/lib/ui/print.css
  - src/lib/ui/PrintDialog.svelte
  - src/lib/ui/shell.svelte.ts
  - src/lib/ui/actions.ts
  - src/lib/ui/TopLeft.svelte
  - src/App.svelte
  - src/app.css
  - tests/unit/ui/print.test.ts
tech-stack:
  added: []
  patterns:
    - Temporary theme dataset swap (`data-theme="paper"`) + `theme.refresh()` without mutating `localStorage`
    - Idempotent WebGL2 canvas PNG overlay snapshotting with `afterprint` + 60s safety fallback cleanup
    - Pure paper-dimension conversion and aspect-preserving page tiling capped at `MAX_PRINT_PAGES = 24`
key-files:
  created:
    - src/lib/ui/print.ts
    - src/lib/ui/print.css
    - src/lib/ui/PrintDialog.svelte
    - tests/unit/ui/print.test.ts
  modified:
    - src/lib/ui/shell.svelte.ts
    - src/lib/ui/actions.ts
    - src/lib/ui/TopLeft.svelte
    - src/App.svelte
    - src/app.css
status: complete
commits: 0
---

# Phase 05 Plan 03: Light-Paper Vector PDF Print Export Summary

Implemented clean light-paper vector PDF printing/export via `@media print`, dynamic `@page` size/orientation rules, temporary `paper` theme switching (without persisting to `localStorage`), WebGL2 `space` canvas PNG snapshotting, and a `Print / Export PDF` modal wired to `mod+p` and the board menu.

## What Was Built

1. **`src/lib/ui/print.ts`:**
   - Exported `PaperSize`, `PrintOrientation`, `PrintMode`, `PrintPageRect`, `PrintPagePlan`, `PrintOptions`, and `MAX_PRINT_PAGES = 24`.
   - `paperPixels(paper, orientation, dpi = 96)` converts `A4` (`210×297 mm`) and `Letter` (`8.5×11 in`) to rounded CSS pixels.
   - `planPrintPages(bounds, paper, orientation, marginPx = 36)` computes a tile grid covering `bounds`, handles `null`/degenerate bounds as a single uncapped page, and scales tiles uniformly (preserving paper aspect ratio) when clamping to `MAX_PRINT_PAGES`.
   - `snapshotWebGLCanvases(root?)` clones `[data-type="space"] canvas` elements into temporary `.print-webgl-snapshot` `<img>` overlays, marks snapshotted canvases with `data-print-snapshotted="true"`, skips tainted/blank canvases without throwing, and returns an idempotent cleanup function.
   - `triggerBoardPrint(opts)` injects `<style id="mp-print-page">`, switches `document.documentElement.dataset.theme` to `'paper'` with `theme.refresh()`, sets `data-printing`, `--print-w`, and `--print-h`, snapshots WebGL2 canvases, invokes `window.print()`, and restores all DOM/theme state on `afterprint` (plus a 60s safety fallback timer and `catch` cleanup).

2. **`src/lib/ui/print.css`** (imported at top of `src/app.css`):
   - Forces crisp white `#ffffff` background, dark `#17181b` ink, `color-scheme: light`, and `print-color-adjust: exact`.
   - Hides floating chrome (`.floating`, `header.bar`, `.toolbar`, `dialog`, `dialog::backdrop`, `.toast`, `.toasts`, `.tooltip`, `.tip`, `.lost-hint`, `.lost`, `.empty-hint`, `.menu`, `[data-no-print]`, and `.desk > :not(.board)`).
   - Swaps snapshotted `[data-type="space"] canvas[data-print-snapshotted="true"]` for `.print-webgl-snapshot` overlays and defines clean `break-after: page` rules for `.print-page`.

3. **`src/lib/ui/PrintDialog.svelte`:**
   - Reuses `Dialog.svelte`, `Segmented.svelte`, and `Button.svelte`.
   - Controls for Mode (`Current view` / `Auto-tiled pages`), Paper (`A4` / `Letter`), and Orientation (`Landscape` / `Portrait`).
   - Shows live page count preview (e.g., `2 pages (2×1)`) and a subtle note when `plan.capped` is true.
   - Closes the dialog and flushes via `tick()` before calling `triggerBoardPrint(...)`.

4. **Wiring:**
   - Added `printing = $state(false)` to `src/lib/ui/shell.svelte.ts`.
   - Registered `board.print` (`mod+p`, group `Board`, label `Print / Export PDF`, icon `Printer`) in `src/lib/ui/actions.ts`.
   - Added `item('board.print')` right after `item('board.export')` in `src/lib/ui/TopLeft.svelte`.
   - Mounted `<PrintDialog>` in `src/App.svelte` when `shell.printing` is true.

5. **Unit Tests (`tests/unit/ui/print.test.ts`):**
   - 13 tests covering `paperPixels`, `planPrintPages` (null/degenerate bounds, single page, 2×2 tiling, A4 vs Letter, portrait vs landscape, 24-page cap), `snapshotWebGLCanvases` (overlay + idempotent cleanup, tainted/blank canvas safety), and `triggerBoardPrint` (theme/style/snapshot/print/`afterprint` lifecycle, fallback timer cleanup, and error restoration).

## Deviations from Plan

- **No commits created:** Per orchestrator ownership rules, changes were left uncommitted for the caller to review and commit (`commits: 0`).
- **Auto-tiled DOM pagination note:** `planPrintPages` computes the full capped tile plan and `print.css` provides `.print-page` pagination styles, while `triggerBoardPrint` prints the active board viewport without cloning `.board .world` because screen-space ink/marker canvases sit outside `.world` (`src/lib/board/` is outside this plan's ownership boundary).
- **Additional print chrome selector:** Included `.desk > :not(.board)` in `print.css` so bare-element floating hints (such as `EmptyHint.svelte`) are hidden without editing unrelated UI components.

## Verification

- `npm run check:versions` — passed (`app=0.1.0-beta.3, cargo=0.1.0-beta.3, tauri=0.1.2, APP_VERSION=__APP_VERSION__`)
- `npm run check:plugins` — passed (0 errors)
- `npm run check` (`svelte-check`) — **0 errors, 0 warnings**
- `npm test` (`vitest run`) — **149/149 test files passed, 5063/5063 tests passed** (42.83s), including `tests/unit/ui/print.test.ts` (13/13)
- `npm run build` (`vite build`) — succeeded in 5.21s with **0 `[INEFFECTIVE_DYNAMIC_IMPORT]` warnings**

## Self-Check: PASSED
- Created files exist: `src/lib/ui/print.ts`, `src/lib/ui/print.css`, `src/lib/ui/PrintDialog.svelte`, `tests/unit/ui/print.test.ts`
- Modified files match ownership boundary: `src/lib/ui/shell.svelte.ts`, `src/lib/ui/actions.ts`, `src/lib/ui/TopLeft.svelte`, `src/App.svelte`, `src/app.css`
- No files touched in `src-tauri/`, `src/lib/board/`, `src/lib/math/`, `src/lib/plugins/`, or `package.json`
