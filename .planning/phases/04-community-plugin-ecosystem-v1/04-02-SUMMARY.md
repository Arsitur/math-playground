---
phase: 04-community-plugin-ecosystem-v1
plan: 04-02
subsystem: docs-plugins
tags: [plugins, docs, typescript, ci, starter-templates, security]
requires: []
provides:
  - Updated plugin documentation matching Phase 04 hardened runtime and trust boundary
  - Three CI-typechecked starter templates in docs/plugins/
  - Standalone docs/plugins/tsconfig.json and CI check:plugins step
affects:
  - docs/PLUGINS.md
  - docs/plugins/
  - .github/workflows/ci.yml
tech-stack:
  added: []
  patterns:
    - Standalone tsconfig extending root tsconfig for isolated plugin template verification
    - Same-realm trust boundary documentation paired with fault-isolation contract
key-files:
  created:
    - docs/plugins/csv-table-plugin.ts
    - docs/plugins/calculus-pack-plugin.ts
    - docs/plugins/tsconfig.json
  modified:
    - docs/PLUGINS.md
    - docs/plugins/example-plugin.ts
    - .github/workflows/ci.yml
decisions:
  - Used `minAppVersion: '0.1.0-beta.1'` in `calculus-pack-plugin.ts` so it demonstrates SemVer gating cleanly against `0.1.0-beta.3`.
  - Documented exact runtime semantics after inspecting `src/lib/plugins/manifest.ts`, `types.ts`, and `registry.ts` (including `registerPlugin` returning `true` for started async setup and `compareSemverCore` behavior).
status: complete
metrics:
  tasks: 5
  completed_date: 2026-12-27
---

# Phase 04 Plan 02: Plugin Docs, 3 CI-Checked Starter Templates & Trust Boundary Summary

Updated `docs/PLUGINS.md` to reflect dynamic versioning (`api.version` / `window.MathPlayground.version`), all 44 built-in examples, strict manifest validation, async `setup(api)` + fault-isolation guarantees, local `.js`/`.mjs` loading in `Settings → Plugins`, and an explicit same-realm **Security & Trust Boundary**, plus shipped 3 strictly typechecked starter templates wired into CI via `npm run check:plugins`.

## Changes Made

1. **`docs/PLUGINS.md`**
   - Removed hardcoded `"0.1.0-beta.1"` and updated built-in example count from `42` to `44` (verified: 2 + 14 + 10 + 5 + 5 + 8 = 44 across `SHELVES`).
   - Documented strict manifest validation (`id`, `name`, `version`, optional `description`, `author`, `minAppVersion` core SemVer comparison, required `setup`).
   - Documented sync + async `setup(api)`, `registerPlugin`, `registerPluginAsync`, `setPluginEnabled`, `unregisterPlugin`, `listPlugins` (`status`, `enabled`, `error?`), mid-flight abort/rollback, post-dispose API lock (`Error('Plugin API handle is disposed.')`), and runtime `try/catch` fault isolation (`command.run`, `command.when`, `importer.match`, `importer.import`, `example.draw`).
   - Documented the local `.js`/`.mjs` loader flow in `Settings → Plugins` and added an explicit **Security & Trust Boundary** section noting trusted same-realm execution (not sandboxed) and Tauri `blob:` CSP note.
   - Linked all 3 starter templates in `docs/plugins/` and `docs/plugins/tsconfig.json`.
2. **`docs/plugins/example-plugin.ts`**
   - Kept Physics Starter Pack (`community.physics-starter`, SemVer `0.1.0`) and added `onDispose` cleanup + `default` export alongside named export so all four `PluginAPI` helpers and local-loader export conventions are shown cleanly.
3. **`docs/plugins/csv-table-plugin.ts`**
   - Added CSV → Live Table `Ctrl+V` paste importer (`community.csv-table`, priority `65`) using `parseCsvTable`, `Page`, and `getPasteHost()`, plus a `csv-table.help` command and default + named exports.
4. **`docs/plugins/calculus-pack-plugin.ts`**
   - Added Calculus Study Pack (`community.calculus-pack`, `minAppVersion: '0.1.0-beta.1'`) using `async setup(api)`, conditional `when()` command, two interactive calculus boards (`Secant to tangent`, `Quadratic area check`), and `onDispose` cleanup.
5. **`docs/plugins/tsconfig.json`**
   - Created standalone config extending `../../tsconfig.json` with `noEmit: true` and `include: ["./*.ts"]`.
6. **`.github/workflows/ci.yml`**
   - Added `- run: npm run check:plugins` immediately after `- run: npm run check` in the `web` job.

## Verification

- `npm run check:plugins` (`tsc --noEmit -p docs/plugins/tsconfig.json`) — **passed (exit code 0, 0 errors)** against the live Phase `04-01` plugin types (`src/lib/plugins/types.ts` already includes `async setup(api)` and `PluginManifest`).
- `Select-String` on `docs/PLUGINS.md` confirmed zero remaining `"0.1.0-beta.1"` or `"42 built-in"` references.
- Verified modified/created file scope stays strictly inside the plan's ownership boundary (no edits to `src/`, `src-tauri/`, `tests/`, or `package.json`, no `git commit`).

## Deviations from Plan

None - plan executed exactly as written.

## Self-Check: PASSED

- All 7 owned files exist and match plan scope.
- `npm run check:plugins` exited 0 cleanly.
- No personal email addresses or secrets introduced.
