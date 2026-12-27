---
phase: 03-hot-spot-modularization-webgl-touch-fixes-ui-polish
plan: 03-02
subsystem: ui-a11y-theme
tags: [clipboard, wcag-aa, contrast, touch-targets, focus-trap, vitest]
requires: []
provides:
  - Plain-HTTP-safe copyText(text): Promise<boolean> helper in src/lib/ui/clipboard.ts
  - WCAG AA (>= 4.5:1) --ink, --muted, and --faint tokens in Night and Paper themes
  - Automated WCAG 2.1 contrast unit tests parsing src/lib/theme/tokens.css
  - Coarse-pointer 44x44px minimum touch targets on TopLeft status pills
  - Keyboard Tab/Shift+Tab focus trap and focus restoration in Dialog.svelte
affects: [src/lib/ui/clipboard.ts, src/lib/theme/tokens.css, src/lib/ui/TopLeft.svelte, src/lib/ui/Dialog.svelte, tests/unit/theme/contrast.test.ts]
key-files:
  created:
    - tests/unit/theme/contrast.test.ts
  modified:
    - src/lib/ui/clipboard.ts
    - src/lib/theme/tokens.css
    - src/lib/ui/TopLeft.svelte
    - src/lib/ui/Dialog.svelte
requirements: [UI-01, UI-03]
status: complete
completed: 2026-12-27
---

# Phase 03 Plan 02: HTTP-Safe Clipboard Helper, WCAG AA Contrast, Touch Targets & Dialog Focus Trap Summary

Exported a non-throwing plain-HTTP-safe `copyText()` helper, raised Night and Paper `--muted`/`--faint` tokens to clear WCAG AA `>= 4.5:1` across `--paper` and `--surface` (and `--raised`) with unit test enforcement, expanded coarse-pointer pill targets in `TopLeft.svelte` to `>= 44×44px`, and added `Tab`/`Shift+Tab` focus trapping with focus restoration in `Dialog.svelte`.

## Changes Made

1. **`src/lib/ui/clipboard.ts`**
   - Exported `copyText(text: string): Promise<boolean>` which tries `navigator.clipboard?.writeText(text)` and falls back to `copyByHand(text)` on missing API or rejection (such as plain-HTTP iPad LAN sessions), catching errors so it never throws.
   - Wrapped `document.execCommand('copy')` inside `copyByHand` with `try ... finally { stop.abort(); }` so temporary capture listeners are always cleaned up.
   - Reused `copyText()` inside `copyNumbers()` to avoid duplicating fallback logic while keeping existing toast behavior identical.

2. **`src/lib/theme/tokens.css`**
   - Kept `--ink` unchanged and adjusted `--muted` and `--faint` so all three clear WCAG AA `>= 4.5:1` on both `--paper` and `--surface` (and also `--raised`) with crisp hierarchy (`--ink > --muted > --faint`):
     - **Night** (`--paper: #0f1012`, `--surface: #17181b`, `--raised: #202226`):
       - `--ink: #eceae4` — **15.82:1** on `--paper`, **14.76:1** on `--surface` (13.24:1 on `--raised`)
       - `--muted: #a6a9b1` (was `#8d9097`) — **8.10:1** on `--paper`, **7.55:1** on `--surface` (6.78:1 on `--raised`)
       - `--faint: #878b93` (was `#61646c`) — **5.57:1** on `--paper`, **5.19:1** on `--surface` (4.66:1 on `--raised`)
     - **Paper** (`--paper: #ffffff`, `--surface: #ffffff`, `--raised: #f3f4f6`):
       - `--ink: #17181b` — **17.75:1** on `--paper`, **17.75:1** on `--surface` (16.13:1 on `--raised`)
       - `--muted: #52565e` (was `#5f636b`) — **7.36:1** on `--paper`, **7.36:1** on `--surface` (6.69:1 on `--raised`)
       - `--faint: #6b6f77` (was `#8a8e96`) — **5.04:1** on `--paper`, **5.04:1** on `--surface` (4.58:1 on `--raised`)

3. **`tests/unit/theme/contrast.test.ts`**
   - Reads and parses `:root[data-theme='night']` and `:root[data-theme='paper']` directly from `src/lib/theme/tokens.css`.
   - Computes exact WCAG 2.1 sRGB relative luminance (`0.04045` threshold) and `(L1 + 0.05) / (L2 + 0.05)` contrast ratio.
   - Asserts `>= 4.5` for `--ink`, `--muted`, and `--faint` against both `--paper` and `--surface` in both themes, plus strict ordering (`ink > muted > faint`).

4. **`src/lib/ui/TopLeft.svelte`**
   - Added `min-height: 44px; min-width: 44px;` for `.save-copy`, `.failed`, and `.sync-pill` inside `@media (pointer: coarse)`.

5. **`src/lib/ui/Dialog.svelte`**
   - Added `trapFocus(e: KeyboardEvent)` on `<dialog>` to cycle `Tab` / `Shift+Tab` through visible, enabled focusable controls (scoped to the innermost open `<dialog>` so nested dialogs do not interfere).
   - Captured `previouslyFocused` before `dialog.showModal()` and restored focus with `{ preventScroll: true }` on unmount if still connected to the DOM.

## Deviations from Plan

- Minor Rule 2 safeguard: added `try { ... } finally { stop.abort(); }` inside `copyByHand` so `copyText` never leaks event listeners if `document.execCommand('copy')` throws.

## Verification

- `npx vitest run tests/unit/theme/contrast.test.ts` — **16/16 tests passed** (`14ms`).
- `npm run check` (`svelte-check --tsconfig ./tsconfig.json`) — **0 errors and 0 warnings**.
- No `git commit` run (per Wave 1 orchestrator ownership instruction).

## Self-Check: PASSED

- All modified/created files are within the strict ownership boundary of Plan 03-02.
- Both requested verification commands passed cleanly.
