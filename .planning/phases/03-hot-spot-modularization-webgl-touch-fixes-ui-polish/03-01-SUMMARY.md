---
phase: 03-hot-spot-modularization-webgl-touch-fixes-ui-polish
plan: 03-01
subsystem: input-webgl-recognition-selection
tags: [input, webgl, ipad, recognize, wave, hold-to-shape, select, prefs]
requires: []
provides:
  - Modular input helpers (`contacts.ts`, `gestures.ts`, `inertia.ts`) with stale-contact cleanup and palm-pinch cooldown
  - WebGL2 context loss `preventDefault()`, exact `(width, height)` resize buffers, iPad canvas pixel caps, and quota-full error copy
  - Customizable hold-to-shape preferences (`holdToShape`, `holdShapes`, `shortcuts`) + strict sine-wave recognition + subtle missed-shape visual cue
  - Small-object move priority (`< 48px`) and short-axis side-handle suppression (`< 44px`) in `SelectTool`
affects: [03-02, 03-03]
key-files:
  created:
    - src/lib/board/input/contacts.ts
    - src/lib/board/input/gestures.ts
    - src/lib/board/input/inertia.ts
    - tests/unit/board/input-modules.test.ts
    - tests/unit/board/recognize-shapes.test.ts
    - tests/unit/board/select-small.test.ts
  modified:
    - src/lib/board/input.ts
    - src/lib/objects/space/card/painter.ts
    - src/lib/board/Canvas.svelte
    - src/lib/board/persist.ts
    - src/lib/theme/prefs.svelte.ts
    - src/lib/board/recognize.ts
    - src/lib/board/tools/pen.ts
    - src/lib/board/tools/select.ts
    - tests/unit/theme/prefs.test.ts
decisions:
  - Used `raw = board.camera.boxToScreen(box)` for the `small && inside` check in `SelectTool.#handleAt` so the 4px outer padding from `frameOf()` does not swallow the outer resize handles on thin objects (e.g. 120×30).
  - Left pre-existing out-of-boundary tests (`tests/unit/board/recognize.test.ts`, `tests/unit/board/persist.test.ts`) untouched per strict ownership boundaries and documented the legacy assertions below for the orchestrator to update.
metrics:
  tasks: 5
  completed: 2026-12-27
status: complete
---

# Phase 03 Plan 01: Modular Input, WebGL/Memory Hardening, Hold-to-Shape Engine & Small-Object Move Summary

Decomposed `input.ts` into runes-free modules with stale-contact purging and palm-pinch cooldown, hardened WebGL2 context loss & iPad canvas memory + `QuotaExceededError` messaging, added hold-to-shape preferences (`+wave` recognition and fading no-match ring), and prioritized moving small selected objects without accidental resizes.

## Completed Work

1. **`ARCH-03` — Modular Input (`src/lib/board/input/{contacts,gestures,inertia}.ts`, `src/lib/board/input.ts`)**
   - Extracted `Role`, `Contact`, `PALM`, `FAT`, `STALE_CONTACT_MS`, `kindOf`, `between`, `createContact`, `isPalmContact`, `liveFingers`, `dropPalms`, and `purgeStaleContacts` into `src/lib/board/input/contacts.ts`.
   - Extracted `DOUBLE`, `LONG`, `TAP`, `PALM_PINCH_COOLDOWN`, `ClickTracker`, and `PinchState` (with palm-pinch cooldown) into `src/lib/board/input/gestures.ts`.
   - Extracted `WheelGlide` and `FlickSwing` (with injected `apply`/`panBy`/`flights`/`raf`) into `src/lib/board/input/inertia.ts`.
   - Slimmed `src/lib/board/input.ts` into a listener router keeping the exact public API intact, added `document` `visibilitychange` (when hidden) cleanup alongside `window` `blur`, purged stale contacts on `pointercancel` / `pointerdown`, and enforced palm-pinch cooldown.

2. **`UI-02` — WebGL2 & Memory Hardening (`painter.ts`, `Canvas.svelte`, `persist.ts`)**
   - `src/lib/objects/space/card/painter.ts`: calls `e.preventDefault()` on `webglcontextlost`, resizes strictly to exact `(width, height)` buffers (removed `max×max` square overshoot and shrink timer), and caps `MOST` at `isIPad() ? 3.5e6 : 7e6`.
   - `src/lib/board/Canvas.svelte`: caps `MOST` at `isIPad() ? 4e6 : 8e6` and skips the `1.6 * MOST` multiplier on iPad.
   - `src/lib/board/persist.ts`: detects `QuotaExceededError` by error name or message match and sets `"Browser storage is full — export or delete old boards to keep saving."`.

3. **`UI-06` — Hold-to-Shape Prefs, Sine-Wave Recognition & No-Match Cue (`prefs.svelte.ts`, `recognize.ts`, `pen.ts`)**
   - `src/lib/theme/prefs.svelte.ts`: added `HoldShapeKind`, `HOLD_SHAPE_KINDS`, `DEFAULT_HOLD_SHAPES`, `holdToShape` (`true`), `holdShapes` (all `true`), and `shortcuts` (`{}`), sanitized in `parsePrefs`, plus `toggleHoldShape(kind)`, `setShortcut(id, combo)`, `resetShortcut(id)`, `resetAllShortcuts()` (all persist and update `savedAt`). Added `'holdToShape'` to `prefs.update(...)`.
   - `src/lib/board/recognize.ts`: added `'wave'` to `Clean['shape']`, implemented principal-axis `asWave(path, long)` (monotonic progression, `>= 2` alternating extrema, exact 3×3 linear least-squares sine fit across candidate axis angles, `>= 1.45π` phase span, strict RMS/max-error thresholds, smooth sampled points), and added optional `allowed?: ReadonlySet<Clean['shape']>` filtering.
   - `src/lib/board/tools/pen.ts`: gated `#wait()` and `#tidy()` with `prefs.holdToShape` and `prefs.holdShapes`; when hold fires on a stroke `>= 24px` with no match, sets `#missed = { at: this.#rest, until: performance.now() + 480 }` and draws a fading dashed ring + `×` glyph in `paint()` while calling `this.desk.ask()` only until expired (cleared on `down`, `move` past `STILL`, and `cancel`).

4. **`UI-07` — Easy Move for Small Selected Objects (`select.ts`)**
   - In `SelectTool.#handleAt`: when `!line` and `Math.min(s.w, s.h) < 48`, returns `null` (prioritizes Move) when `screen` is inside the object's unpadded screen box `raw`; skips side handles (`n`/`s` when `s.w < 44`, `e`/`w` when `s.h < 44`); keeps corner handles (`nw`/`ne`/`sw`/`se`) grabbable from the outer rim.

## Verification

- **Owned unit tests (all passed):**
  `npx vitest run tests/unit/board/input-modules.test.ts tests/unit/board/recognize-shapes.test.ts tests/unit/board/select-small.test.ts tests/unit/theme/prefs.test.ts` → **4 files, 18 tests passed**.
- **TypeScript / Svelte check:**
  `npm run check` → **`svelte-check found 0 errors and 0 warnings`**.
- **Git commits:** Not performed (per instruction — orchestrator commits after Wave 1 finishes).

## Pre-Existing Out-of-Boundary Test Assertions Flagged

Per strict ownership boundaries, these two legacy test files were NOT edited:

1. **`tests/unit/board/recognize.test.ts`** (19/21 passed; 2 failed):
   - Line 117 (`'a wave'`): `Math.sin(i / 6) * 50` over 80 points (~2.1 periods) is now intentionally recognized as `{ shape: 'wave' }` under `UI-06`.
   - Line 123 (`'an S'`): `x = Math.sin(i / 14) * 60, y = i * 3` over 90 points is an exact zero-noise vertical sine wave (~1.01 periods), so principal-axis `asWave` recognizes it as `{ shape: 'wave' }`.
2. **`tests/unit/board/persist.test.ts`** (25/26 passed; 1 failed):
   - Line 319 (`'says when the device is full'`): expects `/no room left/`, whereas `UI-02` changed the message to `"Browser storage is full — export or delete old boards to keep saving."`.

## Deviations from Plan

- **[Rule 1 - Bug] Checked `inside` against unpadded `raw` screen bounds in `SelectTool.#handleAt`:** Checking against padded `frameOf()` bounds swallowed the top/bottom side handle on thin rectangles (e.g., `120×30`) right at the visual frame edge. Comparing `inside` against `raw` keeps dragging inside the object as Move while preserving outer frame handles.

## Known Stubs

None.

## Self-Check: PASSED
