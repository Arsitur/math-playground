---
phase: 02-security-bundle-splitting-version-hygiene-ci-expansion
plan: 02-02
subsystem: security-build-offline-versioning
tags: [csp, eval-fallback, rolldown, code-splitting, service-worker, version-hygiene]
requires: []
provides:
  - explicit Tauri CSP with graceful eval fallback (`speed.on = false`)
  - zero `[INEFFECTIVE_DYNAMIC_IMPORT]` Vite warnings
  - isolated `three`, `qrcode`, `examples`, and lazy `mermaid` chunks
  - throttled (`CONCURRENCY = 6`) core-only `sw.js` precaching with runtime asset caching
  - single-source `APP_VERSION` derived from `package.json` and `scripts/check-versions.mjs`
affects:
  - src-tauri/tauri.conf.json
  - src/lib/math/eval/
  - src/lib/examples/
  - src/lib/board/
  - src/lib/plugins/registry.ts
  - vite.config.ts
  - scripts/offline/
tech-stack:
  added: []
  patterns:
    - Rolldown `output.codeSplitting` with `includeDependenciesRecursively: false`
    - Module-graph BFS exclusion of strictly lazy Mermaid chunks from install precache
    - Hook-based decoupling (`onBoardDeleted`, `shelves.ts`) to break static/dynamic cycles
key-files:
  created:
    - src/lib/examples/shelves.ts
    - scripts/check-versions.mjs
    - tests/unit/eval/csp-fallback.test.ts
    - tests/unit/scripts/offline-plugin.test.ts
  modified:
    - src-tauri/tauri.conf.json
    - src/lib/math/eval/code.ts
    - src/lib/math/eval/compile.ts
    - src/lib/plugins/registry.ts
    - src/lib/examples/index.ts
    - src/lib/examples/user.ts
    - src/lib/board/library.ts
    - src/lib/board/autosave.ts
    - src/vite-env.d.ts
    - vite.config.ts
    - vitest.config.ts
    - scripts/offline/plugin.ts
    - scripts/offline/worker.js
decisions:
  - Kept `src-tauri/tauri.conf.json` version strictly at `0.1.2` for monotonic WiX MSI compatibility.
  - Set `includeDependenciesRecursively: false` on Rolldown `codeSplitting` so `dompurify` stays in the core bundle instead of being pulled into `mermaid-*.js`.
  - Used a graph-based BFS (`collectLazyMermaidChunks`) in `scripts/offline/plugin.ts` so only chunks strictly reachable through lazy Mermaid imports are excluded from `sw.js` install precaching while `examples`, `painter`/`three`, and `qrcode` stay offline-ready.
  - Kept `src/lib/math/eval/gather.ts` unchanged after inspection because line 479 already passes `((out: Float64Array) => void) | undefined` directly to `spread()`, which falls back cleanly when `fill` is `undefined`.
metrics:
  completed: "2026-12-27"
status: complete
commits: 0
notes: "Per orchestrator instruction, no git commit was run; orchestrator commits after Wave 1 finishes."
---

# Phase 02 Plan 02: Tauri CSP, Bundle Splitting, Core-Only SW Precache & Version Hygiene Summary

Explicit Tauri CSP with graceful `new Function` fallback, zero `[INEFFECTIVE_DYNAMIC_IMPORT]` warnings, isolated Rolldown chunks (`three`, `qrcode`, `examples`, lazy `mermaid`), throttled core-only `sw.js` precaching (`239` → `45` files), and build-time `APP_VERSION` with monotonic version verification.

## Tasks Completed

1. **`SEC-02` — Explicit Tauri CSP + Eval Fallback**
   - Updated `src-tauri/tauri.conf.json` `app.security.csp` to the explicit policy while keeping `"version": "0.1.2"` untouched.
   - Exported `probeEvalAllowed()` in `src/lib/math/eval/code.ts`, wrapped `new Function('P', whole)` in `try/catch`, flipped `speed.on = false` and `this.numeric.ok = false` on failure, and updated `build()`/`filler()` return types to allow `undefined`.
   - Updated callers in `src/lib/math/eval/compile.ts` (`done`, `keep`, `along`, `proc`) to handle `undefined` by falling back cleanly to `code.run`. Verified `src/lib/math/eval/gather.ts:479` already tolerates `undefined` via `spread()`.
   - Added `tests/unit/eval/csp-fallback.test.ts` covering `speed.on = false` and stubbed `globalThis.Function` throwing `EvalError`.

2. **`PERF-01` — Eliminated `[INEFFECTIVE_DYNAMIC_IMPORT]` Warnings**
   - Extracted `src/lib/examples/shelves.ts` (`Shelf`, `registerExampleShelf`, `onShelvesChange`, `getExtraShelves`, `notifyShelves`) with zero imports of example decks.
   - Updated `src/lib/examples/index.ts`, `src/lib/examples/user.ts`, and `src/lib/plugins/registry.ts` to import shelf registration from `shelves.ts` and `type Example` from `page.ts`.
   - Replaced `void import('./autosave').then(...)` in `src/lib/board/library.ts` with `onBoardDeleted(handler)` and registered `removeBoardFromDisk` inside `initAutoSave()` in `src/lib/board/autosave.ts`.

3. **`PERF-02` — Chunk Splitting & Core-Only SW Precaching**
   - Exposed `__APP_VERSION__` from `package.json` in `vite.config.ts` and `vitest.config.ts`; declared it in `src/vite-env.d.ts`.
   - Configured Vite 8 / Rolldown `build.rolldownOptions.output.codeSplitting` with `includeDependenciesRecursively: false` and groups for `three`, `qrcode`, `examples`, and `mermaid` (excluding `dompurify`), and lowered `chunkSizeWarningLimit` from `4000` to `2500`.
   - Updated `scripts/offline/plugin.ts` with exported `collectLazyMermaidChunks()` / `isLazyChunk()` so only strictly lazy Mermaid chunks are omitted from `sw.js` install precaching.
   - Updated `scripts/offline/worker.js` to throttle install precaching with `CONCURRENCY = 6` and cache fetched `ASSETS` responses at runtime only when `response.ok`.
   - Added `tests/unit/scripts/offline-plugin.test.ts`.

4. **`CI-01` — Single-Source `APP_VERSION` & Monotonic Version Check**
   - Updated `src/lib/plugins/registry.ts` to `export const APP_VERSION = __APP_VERSION__;`.
   - Created `scripts/check-versions.mjs` verifying `package.json` === `src-tauri/Cargo.toml`, strictly numeric `src-tauri/tauri.conf.json` version `>= 0.1.2` (and monotonic vs `HEAD~1` when available), and non-hardcoded `APP_VERSION`.

## Measured Build Metrics (Before → After)

| Metric | Before | After |
| --- | --- | --- |
| `[INEFFECTIVE_DYNAMIC_IMPORT]` warnings | `2` | `0` |
| `dist/assets/index-*.js` | `2,639.81 kB` (gzip `882.59 kB`) | `2,589.89 kB` (gzip `866.72 kB`) |
| `dist/sw.js` size | `9.94 kB` | `4.87 kB` |
| `sw.js` precached `FILES` count | `239` | `45` |
| `mermaid` chunk precached / modulepreloaded | Yes (mixed across `dist-*.js`) | No (`mermaid-CGQZGelJ.js`, `2,536.67 kB` excluded) |
| `examples` / `painter` / `three` / `qrcode` precached | Yes | Yes (`examples-Clj1mKTe.js` `61.71 kB`, `painter-BkjKTHdr.js` `17.36 kB`, `three-BxCI2OnQ.js` `534.26 kB`, `qrcode-B6JQwMuQ.js` `22.28 kB`) |

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Prevented Rolldown from pulling `dompurify` into `mermaid` chunk**
- **Found during:** Verification `npm run build` + `sw.js` inspection
- **Issue:** Rolldown's default `includeDependenciesRecursively: true` pulled a shared module (`dompurify`) into `mermaid-C5KY5T5e.js`, causing `index-*.js` to statically import `mermaid-*.js` and forcing `sw.js` to keep it precached.
- **Fix:** Set `includeDependenciesRecursively: false` on `build.rolldownOptions.output.codeSplitting` in `vite.config.ts`. After rebuilding, `index.html` no longer modulepreloads `mermaid`, and `sw.js` excludes strictly `mermaid-CGQZGelJ.js` (`has mermaid: false`).

## Verification Results

- `npm run check:versions`: PASS (`Versions OK: app=0.1.0-beta.3, cargo=0.1.0-beta.3, tauri=0.1.2, APP_VERSION=__APP_VERSION__`)
- `npm run check`: PASS (`svelte-check found 0 errors and 0 warnings`)
- `npm run build`: PASS (`built in 5.44s`, 0 `[INEFFECTIVE_DYNAMIC_IMPORT]` warnings; non-blocking Vite chunk-size warning remains for `index-Dxm-0J6_.js` at `2,589.89 kB` and lazy `mermaid-CGQZGelJ.js` at `2,536.67 kB` above `2500 kB`)
- `npx vitest run tests/unit/eval/csp-fallback.test.ts tests/unit/scripts/offline-plugin.test.ts`: PASS (`2 passed (2)`, `7 passed (7)`)
- `cargo check --manifest-path src-tauri/Cargo.toml`: PASS (`Finished dev profile in 41.40s`)

## Self-Check: PASSED

- All created/edited files are within Plan 02-02 ownership boundaries.
- `src-tauri/tauri.conf.json` keeps `"version": "0.1.2"` unchanged.
- No `git commit` was executed (left for orchestrator after Wave 1).
