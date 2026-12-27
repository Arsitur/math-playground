---
phase: 04-community-plugin-ecosystem-v1
plan: 04-01
subsystem: plugins
tags: [plugins, manifest, semver, fault-isolation, async-rollback, csp, local-loader]
requires: []
provides:
  - Strict plugin manifest validation (`validatePluginManifest`, `compareSemverCore`)
  - Hardened plugin registry with async `setup()`, mid-flight abort, locked disposed API handles, and runtime callback `try/catch` isolation
  - Reactive `pluginsRev` (`Cell<number>`) backing `listPlugins()`
  - Local `.js`/`.mjs` plugin file loader with explicit trust gating and `blob:` CSP allowance
affects:
  - src/lib/plugins
  - src-tauri/tauri.conf.json
  - tests/unit/plugins
tech-stack:
  added: []
  patterns:
    - Runes-free reactivity via `Cell<number>` from `src/lib/board/cell.ts`
    - Generation-token async lifecycle guarding against mid-flight abort/disable/unregister races
    - Fault-isolated wrapper closures for plugin commands, paste importers, and example shelves
key-files:
  created:
    - src/lib/plugins/manifest.ts
    - src/lib/plugins/loader.ts
    - tests/unit/plugins/manifest.test.ts
  modified:
    - src/lib/plugins/types.ts
    - src/lib/plugins/registry.ts
    - src-tauri/tauri.conf.json
    - tests/unit/plugins/registry.test.ts
decisions:
  - Compare only `major.minor.patch` core versions when evaluating `minAppVersion <= appVersion` so e.g. `0.1.0 <= 0.1.0-beta.3` passes and `0.2.0 > 0.1.0-beta.3` rejects cleanly.
  - Keep `registerPlugin()` returning sync `boolean` (`true` for sync enable or initiated async load) and provide `registerPluginAsync()` awaiting settlement and returning `true` only when status reaches `enabled`.
  - Reject invalid manifests before adding to `entries` or invoking `setup()` so malformed plugins never pollute registries.
  - Always read local plugin files into a `Blob` with `type: 'text/javascript'` before `URL.createObjectURL` + `import(/* @vite-ignore */ url)` and revoke in `finally`.
metrics:
  duration: ~2m
  completed: 2026-12-27
status: complete
---

# Phase 04 Plan 01: Hardened Plugin Runtime, Manifest Validator & Local File Loader Summary

Strict manifest validation (`PLUG-01`), generation-guarded async `setup()` with rollback/mid-flight abort and locked API handles plus runtime `try/catch` fault isolation (`PLUG-02`), and a trust-gated local `.js`/`.mjs` blob-URL loader with matching Tauri CSP allowance.

## Completed Changes

1. **`src/lib/plugins/manifest.ts`**
   - Added `PluginManifest`, `ManifestValidationResult`, `compareSemverCore()`, and `validatePluginManifest(candidate, appVersion?)`.
   - Enforces `id` (`/^[a-z0-9][a-z0-9._-]{1,63}$/`), non-empty `name` (`<= 80`, trimmed), strict SemVer `version`, optional `description` (`<= 240`), optional `author` (`<= 80`), optional strict SemVer `minAppVersion` gated against `appVersion` core (`major.minor.patch`), and `typeof setup === 'function'`.
2. **`src/lib/plugins/types.ts`**
   - Extended `MathPlaygroundPlugin` and `PluginRecord` from `PluginManifest`.
   - Updated `setup(api: PluginAPI): void | Promise<void>`.
   - Added `PluginStatus = 'enabled' | 'disabled' | 'loading' | 'error'` alongside existing `enabled: boolean` and `error?: string`.
3. **`src/lib/plugins/registry.ts`**
   - Added runes-free `pluginsRev = new Cell(0)` read by `listPlugins()` and bumped on every state transition.
   - Validated manifests before invoking `setup(api)`; invalid manifests return `false` with `console.warn` and zero registry pollution.
   - Locked disposed `PluginAPI` handles so post-dispose/rollback/disable calls throw `Error('Plugin API handle is disposed.')`.
   - Added per-activation generation token for async `setup(api)` supporting mid-flight abort on `setPluginEnabled(id, false)` and `unregisterPlugin(id)`, rolling back disposers immediately and preventing unhandled promise rejections.
   - Wrapped `command.run`, `command.when` (`false` on throw), `importer.match` (`false` on throw), `importer.import` (`false` on throw), and `example.draw` in `try/catch` fault isolation.
   - Exported `registerPlugin`, `registerPluginAsync`, `setPluginEnabled`, `unregisterPlugin`, `listPlugins`, `resetPluginsForTests`, and updated `attachGlobalApi()`.
4. **`src/lib/plugins/loader.ts`**
   - Added `TRUST_KEY = 'math-playground:plugins-trusted'`, `MAX_PLUGIN_FILE_BYTES = 2 * 1024 * 1024`, `ALLOWED_PLUGIN_EXTENSIONS = ['.js', '.mjs']`.
   - Exported `hasAcceptedPluginTrust()`, `acceptPluginTrust()`, `extractPluginExport(mod)`, and `loadPluginFromFile(file)` using `URL.createObjectURL(blob)` + `import(/* @vite-ignore */ url)` with `URL.revokeObjectURL(url)` in `finally`.
5. **`src-tauri/tauri.conf.json`**
   - Added `blob:` to `script-src` only (`"version": "0.1.2"` untouched).
6. **Tests**
   - `tests/unit/plugins/manifest.test.ts`: 8 tests covering SemVer core comparison, valid/optional metadata, non-object/missing `setup`, `id` regex bounds, `name` bounds, strict SemVer, `description`/`author` limits, and `minAppVersion` prerelease gating.
   - `tests/unit/plugins/registry.test.ts`: 8 tests covering full registration/cleanup, invalid manifest rejection, sync rollback + disposed API lock, enable/disable toggle + old handle lock, async success/rejection with zero unhandled rejections, mid-flight abort on disable/unregister, runtime callback fault isolation, and export extraction + `attachGlobalApi()`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed `Page` import path in `tests/unit/plugins/registry.test.ts`**
- **Found during:** Verification (`vitest`)
- **Issue:** Initial test imported `Page` from `../../../src/lib/examples`, which does not re-export the `Page` constructor.
- **Fix:** Imported `Page` from `../../../src/lib/examples/page`.
- **Files modified:** `tests/unit/plugins/registry.test.ts`

## Verification Results

- `npx vitest run tests/unit/plugins/manifest.test.ts tests/unit/plugins/registry.test.ts`: **2/2 files passed, 16/16 tests passed**.
- `npm run check` (`svelte-check --tsconfig ./tsconfig.json`): **0 errors, 0 warnings**.
- `git commit`: intentionally skipped per orchestrator Wave 1 instruction.

## Self-Check: PASSED
- All owned files exist and match the ownership boundary.
- No edits made to `docs/`, `src/lib/ui/settings/`, `.github/`, or `package.json`.
- `src-tauri/tauri.conf.json` retains `"version": "0.1.2"`.
