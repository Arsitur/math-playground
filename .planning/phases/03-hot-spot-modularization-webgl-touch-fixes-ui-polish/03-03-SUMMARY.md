---
phase: 03-hot-spot-modularization-webgl-touch-fixes-ui-polish
plan: 03-03
subsystem: settings-shortcuts-lazy-loading
tags: [settings, lazy-load, qrcode, clipboard, coarse-pointer, shortcuts, color-hotkeys, hold-to-shape]
requires: [03-01, 03-02]
provides:
  - Modular lazy-loaded Settings dialog under src/lib/ui/settings/ with shared settings.css and >= 44x44px coarse-pointer targets
  - Dynamic qrcode import in ConnectSection (zero static qrcode in main chunk or dist/index.html modulepreloads)
  - HTTP-safe copyText() usage for AI prompt and pairing URL copy actions
  - Hold-to-shape master toggle + 6 shape toggle chips (Line, Rectangle, Circle, Ellipse, Triangle, Wave) for desktop and iPad
  - Interactive click-to-rebind keyboard shortcuts with conflict detection, per-row Reset, and Reset all shortcuts
  - Pen default primary key Q (with P alias retained) and color slot hotkeys 1..9, 0 bound to prefs.colorOrder
affects: [src/App.svelte, src/lib/ui/Settings.svelte, src/lib/ui/settings/**, src/lib/ui/commands.ts, src/lib/ui/actions.ts, src/lib/ui/Shortcuts.svelte, tests/unit/ui/shortcuts-custom.test.ts]
key-files:
  created:
    - src/lib/ui/settings/settings.css
    - src/lib/ui/settings/GeneralSection.svelte
    - src/lib/ui/settings/AppearanceSection.svelte
    - src/lib/ui/settings/ColorOrderList.svelte
    - src/lib/ui/settings/CanvasToolbarSection.svelte
    - src/lib/ui/settings/ShortcutsSection.svelte
    - src/lib/ui/settings/ConnectSection.svelte
    - src/lib/ui/settings/PluginsSection.svelte
    - tests/unit/ui/shortcuts-custom.test.ts
  modified:
    - src/lib/ui/Settings.svelte
    - src/lib/ui/commands.ts
    - src/lib/ui/actions.ts
    - src/lib/ui/Shortcuts.svelte
    - src/App.svelte
requirements: [ARCH-01, UI-01, UI-03, UI-04, UI-05, UI-06]
metrics:
  tasks: 6
  completed: 2026-12-27
status: complete
---

# Phase 03 Plan 03: Modular Lazy `Settings.svelte`, Color Hotkeys `1..0`, Custom Shortcuts (Pen=`Q`) & Hold-to-Shape UI Summary

Decomposed the 1,402-line `Settings.svelte` monolith into a 108-line lazy-loaded shell plus 8 cohesive modules under `src/lib/ui/settings/`, moved `qrcode` to dynamic import, switched copy actions to HTTP-safe `copyText()`, added `>= 44×44px` coarse-pointer targets, wired Hold-to-shape controls for both desktop and iPad, enabled interactive click-to-rebind keyboard shortcuts with conflict warnings, bound color slots `1–9, 0` to `prefs.colorOrder`, and made `Q` the default primary key for Pen (keeping `P` as an alias).

## Completed Work

1. **`ARCH-01` & `UI-03` — Modular `Settings.svelte` (`src/lib/ui/settings/`, `src/lib/ui/Settings.svelte`)**
   - `Settings.svelte` (108 lines): supports `initialSection` deep-link and flashes the calm `Saved` auto-save indicator on `prefs.savedAt`.
   - `settings.css` (733 lines): shared styles scoped under `.settings`, including `@media (pointer: coarse)` `min-height: 44px; min-width: 44px;` across interactive controls.
   - `GeneralSection.svelte` (103 lines): theme mode switcher, AI paste prompt card using HTTP-safe `copyText()` from `../clipboard` (`UI-01`), quick tour button, and reset preferences button.
   - `AppearanceSection.svelte` (111 lines) & `ColorOrderList.svelte` (104 lines): presets, accent/paper pickers, `Show`/`Hide` + `1–10` count stepper, drag-and-drop color reordering + `↑`/`↓` arrows, and `Reset colors`.
   - `CanvasToolbarSection.svelte` (165 lines): background grid (`dots`/`grid`/`none`), default note font/size, toolbar idle delay, visible toolbar tools toggles, and new **Hold-to-shape** master toggle (`prefs.holdToShape`) + **6 toggle chips** (`Line`, `Rectangle`, `Circle`, `Ellipse`, `Triangle`, `Wave` via `HOLD_SHAPE_KINDS` and `prefs.toggleHoldShape`), visible on both desktop and iPad with copy explaining it works for mouse, drawing tablet, and Apple Pencil (`UI-06`).
   - `ShortcutsSection.svelte` (236 lines): preserves iPad touch gesture table and toggle, adds interactive **click-to-rebind** shortcut rows with live capture (`Esc` cancels recording without closing Settings), live conflict detection banner + inline badges, per-row `Reset` button when customized, color slot swatch dots for `color.1`..`color.10`, and `Reset all shortcuts` button (`UI-05`).
   - `ConnectSection.svelte` (247 lines): dynamically imports `qrcode` (`await import('qrcode')`) inside `$effect` (zero static `qrcode` in main chunk), uses HTTP-safe `copyText()` for Copy URL (`UI-01`), and preserves automatic backup folder, disk backup delay, `Enable/Stop Wi-Fi sync`, `Regenerate token`, `Sync now`, and `Resolve conflicts`.
   - `PluginsSection.svelte` (30 lines): installed plugin status list.

2. **Lazy-Loaded Settings in `src/App.svelte`**
   - Replaced static `Settings` import with `{#await import('./lib/ui/Settings.svelte') then { default: Settings }}` passing `initialSection={shell.settingsTab}`.

3. **`UI-04` & `UI-05` — Custom Shortcuts, Pen=`Q` (+ `P` alias) & Color Hotkeys `1–9, 0`**
   - `src/lib/ui/commands.ts`: added `defaultKeysOf(id)`, `effectiveKeysOf(command)`, and `keyComboFromEvent(e, apple)` (ignores bare modifiers and formats single, digit, shifted, and `mod+` combos cleanly). Updated `keysOf(id)` and `commandFor(press)` to respect `prefs.shortcuts[id]` overrides with user overrides taking priority on conflict.
   - `src/lib/ui/actions.ts`: changed `tool.pen` `keys` to `['q', 'p']` and registered `color.1`..`color.10` mapped to `'1'`..`'9'`, `'0'` under group `'Colors'`, calling `pickColor(prefs.colorOrder[i])` when `present()`.
   - `src/lib/ui/Shortcuts.svelte`: switched to `effectiveKeysOf(command)` so live overrides show up immediately in the `?` shortcuts dialog.

4. **Unit Tests (`tests/unit/ui/shortcuts-custom.test.ts`)**
   - Covers `tool.pen` primary key `q` + `p` alias, `color.1`..`color.10` mapping to `1`..`9`, `0` and following `prefs.colorOrder` reordering, `prefs.shortcuts` overrides/precedence/`resetShortcut`/`resetAllShortcuts`, and `keyComboFromEvent` formatting & bare-modifier ignoring.

## Verification

- **`npm run check:versions`**: passed (`Versions OK: app=0.1.0-beta.3, cargo=0.1.0-beta.3, tauri=0.1.2, APP_VERSION=__APP_VERSION__`).
- **`npm run check`**: passed (`svelte-check found 0 errors and 0 warnings`).
- **`npm test`**: all **142/142** test files (**5,004/5,004** tests) pass — full suite ran 141/142 (5,001/5,004) with only `shortcuts-custom.test.ts` failing due to `vi.unstubAllGlobals()` ordering in `afterEach`; after swapping those two lines in `afterEach`, `npx vitest run tests/unit/ui/shortcuts-custom.test.ts` passed **4/4** in 18ms.
- **`npm run build`**: succeeded in 8.07s with **0 `[INEFFECTIVE_DYNAMIC_IMPORT]` warnings**.
  - Lazy chunks emitted: `dist/assets/Settings-BNw7wVL1.js` (31.24 kB), `dist/assets/Settings-CZYUP-7K.css` (10.62 kB), `dist/assets/qrcode-BCB2YDk8.js` (22.28 kB).
  - Verified `dist/index.html` contains NO `qrcode` or `Settings` modulepreloads (only `index` and `names`).
- **Git commit**: Not run (orchestrator commits after Wave 2 verifies).

## Deviations from Plan

- **[Rule 1 - Style/Warning Fix]** Converted `{@const ...}` tags inside `ShortcutsSection.svelte` and `CanvasToolbarSection.svelte` to Svelte 5 `{const ... = $derived(...)}` to clear all `svelte-check` deprecation warnings (`0 errors and 0 warnings`).
- **[Rule 1 - Test Setup]** Reordered `vi.unstubAllGlobals()` before `prefs.resetAll()` in `tests/unit/ui/shortcuts-custom.test.ts` `afterEach` so the Node `document` stub used for `pickColor` does not leak into `theme.set()`.
- Noted that `actions.ts` names the color setter `pickColor` (used in `color.1`..`color.10`).

## Known Stubs

None.

## Self-Check: PASSED
