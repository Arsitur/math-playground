---
phase: 04-community-plugin-ecosystem-v1
plan: 04-03
subsystem: ui-settings
tags: [plugins, settings-ui, trust-gate, local-loader, svelte5, tests]
requires:
  - 04-01
  - 04-02
provides:
  - Reactive `Settings → Plugins` management UI with status badges, enable/disable `Switch`, remove action, and error details
  - One-time trust-warning-gated local `.js` / `.mjs` plugin file loader
  - Unit tests for local plugin loader trust persistence, export extraction, and file validation
affects:
  - src/lib/ui/settings
  - tests/unit/plugins
tech-stack:
  added: []
  patterns:
    - Reactive subscription via `pluginsRev.get()` inside `$derived.by()` before `listPlugins()`
    - Hidden `<input type="file" accept=".js,.mjs,text/javascript">` reset via `input.value = ''` after selection
    - Touch-friendly `44px × 44px` minimum target sizing on `@media (pointer: coarse)` including `[role='switch']`
key-files:
  created:
    - tests/unit/plugins/loader.test.ts
  modified:
    - src/lib/ui/settings/PluginsSection.svelte
    - src/lib/ui/settings/settings.css
decisions:
  - Bound `Switch` `on` to `p.enabled || p.status === 'loading'` so users can cancel a mid-flight async plugin load cleanly by toggling it off.
  - Reset `input.value = ''` immediately upon file selection so re-loading the same `.js` / `.mjs` file after edits always triggers `onchange`.
  - Added `.settings [role='switch']` to the existing `@media (pointer: coarse)` rule so switch controls meet the 44px × 44px touch target floor alongside buttons.
  - Stubbed `localStorage` cleanly in `tests/unit/plugins/loader.test.ts` to match Vitest's `node` environment without adding dependencies.
metrics:
  duration: ~3m
  completed: 2026-12-27
status: complete
---

# Phase 04 Plan 03: `Settings → Plugins` Management UI, Trust Warning & Loader Tests Summary

Upgraded `Settings → Plugins` with reactive enable/disable toggles (`Switch`), status badges (`Enabled` / `Disabled` / `Loading` / `Error`), remove action, error details, and a one-time trust-warning-gated local `.js` / `.mjs` plugin file loader backed by unit tests.

## Completed Changes

1. **`src/lib/ui/settings/PluginsSection.svelte`**
   - Subscribed reactively via `pluginsRev.get()` inside `$derived.by()` before calling `listPlugins()`.
   - Rendered each plugin card with `name`, `v{version}`, optional `author` and `description`, status badge (`Enabled` / `Disabled` / `Loading` / `Error`), inline error detail if present, enable/disable `Switch` calling `setPluginEnabled(p.id, next)` (with problem toast on failure), and **Remove** button calling `unregisterPlugin(p.id)` with toast feedback.
   - Added **Load local plugin (`.js` / `.mjs`)** section:
     - When `!hasAcceptedPluginTrust()`, shows an explicit one-time trust warning (`role="alert"`) explaining that local plugins run in the same JavaScript realm with full access to boards, storage, and clipboard (not sandboxed), plus **"I understand — enable local plugin loader"** button calling `acceptPluginTrust()`.
     - Once accepted, shows **Load plugin file** button triggering a hidden `<input type="file" accept=".js,.mjs,text/javascript">` that calls `loadPluginFromFile(file)` with success/error toast feedback and resets `input.value = ''` so the same file can be re-loaded.
2. **`src/lib/ui/settings/settings.css`**
   - Styled `.plugin-list`, `.plugin-card`, `.plugin-meta`, `.plugin-title-row`, `.plugin-author`, `.plugin-desc`, `.plugin-actions`, `.plugin-switch [role='switch']`, `.plugin-remove-btn`, `.plugin-trust-warning`, `.plugin-trust-head`, `.plugin-trust-btn`, and badge variants (`.badge.ok`, `.badge.off`, `.badge.loading`).
   - Added `.settings [role='switch']` to `@media (pointer: coarse)` so all interactive controls enforce `min-height: 44px; min-width: 44px;`.
3. **`tests/unit/plugins/loader.test.ts`**
   - Added 6 tests covering `hasAcceptedPluginTrust` / `acceptPluginTrust` persistence, graceful fallback when `localStorage` throws, `extractPluginExport` (default export, named `plugin` export, named manifest + `setup`, and invalid exports), unsupported extension rejection (`.txt`, `.html`), and empty/oversized file rejection without creating blob URLs.

## Deviations from Plan

None - plan executed cleanly within ownership boundaries.

## Verification Results

- `npm run check:versions`: **PASSED** (`Versions OK: app=0.1.0-beta.3, cargo=0.1.0-beta.3, tauri=0.1.2, APP_VERSION=__APP_VERSION__`)
- `npm run check` (`svelte-check --tsconfig ./tsconfig.json`): **PASSED** (`0 errors and 0 warnings`)
- `npm run check:plugins` (`tsc --noEmit -p docs/plugins/tsconfig.json`): **PASSED** (`0 errors`)
- `npm test` (`vitest run`): **PASSED** (`144 passed (144)` files, `5024 passed (5024)` tests; `loader.test.ts`: 6/6)
- `npm run build` (`vite build`): **PASSED** (`built in 5.09s`, `0` `[INEFFECTIVE_DYNAMIC_IMPORT]` warnings)
- `git commit`: intentionally skipped per orchestrator Wave 2 instruction.

## Self-Check: PASSED

- Only owned files were created/modified:
  - `src/lib/ui/settings/PluginsSection.svelte`
  - `src/lib/ui/settings/settings.css`
  - `tests/unit/plugins/loader.test.ts`
  - `.planning/phases/04-community-plugin-ecosystem-v1/04-03-SUMMARY.md`
- No edits made to `src-tauri/`, `src/lib/plugins/`, `docs/`, or `package.json`.
- No personal email addresses or secrets added.
