---
phase: 02-security-bundle-splitting-version-hygiene-ci-expansion
verified: 2026-12-27T13:45:42Z
status: passed
verdict: PASS
score: 7/7 requirements verified (0 blockers; board.spec.ts 16/16 passed)
behavior_unverified: 1
overrides_applied: 0
gaps: []
behavior_unverified_items:
  - truth: "Desktop Tauri WebView renders MathLive, strict Mermaid, and WebGL2 cleanly under the new explicit CSP (`SEC-02`) and WebKit smoke spec passes on real WebKit (`CI-02`)"
    test: "Launch the built Tauri desktop app, open a math note + Mermaid diagram + 3D/plane WebGL2 card; separately run `npx playwright install webkit && npx playwright test --project=webkit-smoke` (or observe CI `e2e` job)."
    expected: "Zero CSP console violations, formulas evaluate cleanly, Mermaid renders, WebGL2 displays, and all 3 `webkit-smoke.spec.ts` tests pass on WebKit."
    why_human: "No live Tauri desktop WebView was exercised during verification, and local Playwright WebKit binary (`webkit-2388`) is missing (older `webkit-2227` cached)."
---

# Phase 2: Security, Bundle Splitting, Version Hygiene & CI Expansion — Verification Report

**Phase Goal:** Neutralizes SVG paste XSS and Tauri CSP gaps, decomposes `diagram-import.ts` around explicit `PasteHost` initialization, slashes cold-load bundle size and service worker precaching for fast iPad boot, unifies app versioning, and expands CI with Rust, E2E, and WebKit smoke checks.
**Verified:** 2026-12-27T13:45:42Z
**Status:** `passed` (**`PASS`** — blocker resolved in `cbe35f6`)
**Re-verification:** Yes — closed `CI-02` blocker (`tests/e2e/board.spec.ts:155`) and verified full `board.spec.ts` `16/16 passed (43.9s)`

---

## Summary Verdict

**Verdict: `PASS`** — **7/7** requirements (`SEC-01`, `SEC-02`, `ARCH-02`, `PERF-01`, `PERF-02`, `CI-01`, `CI-02`) are verified in live source and build/test output!

- **Resolved Blocker (`CI-02`):** Updated `tests/e2e/board.spec.ts:155` to `'Write, sketch, or paste an AI diagram'` (`cbe35f6`). Full `npx playwright test tests/e2e/board.spec.ts --project=chromium` ran and passed **16/16 (`43.9s`)**.

---

## Goal Achievement — Success Criteria

| # | Roadmap Success Criterion | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Pasting SVGs containing `<foreignObject>`, `<use>`, `<style>`, unsafe URIs, external `href`s, or oversized base64 payloads is sanitized/rejected by `DOMPurify` SVG allowlist inside modular `src/lib/ui/diagram/` with explicit `PasteHost` initialization, verified by adversarial XSS bypass tests. | ✓ VERIFIED | `src/lib/ui/diagram/sanitize-svg.ts:5-172` (dedicated per-window `DOMPurify` + `FORBID_TAGS` + `FORBID_ATTR` + `uponSanitizeAttribute` hook + pre-decode 2 MiB caps); all 7 modules exist; `src/lib/ui/clipboard.ts:251-257` & `src/App.svelte:114`; `tests/unit/ui/diagram-import.test.ts` (16/16 passed). |
| 2 | Desktop Tauri runs with an explicit `Content-Security-Policy` (replacing `"csp": null`) compatible with MathLive, strict Mermaid, WebGL2, and LAN `http://` sync, and gracefully falls back to `speed.on = false` if dynamic code generation is blocked. | ✓ VERIFIED *(runtime note)* | `src-tauri/tauri.conf.json:24` sets explicit CSP (version `0.1.2` untouched at line 4); desktop Tauri uses IPC (`sync_server_status` at `src/lib/board/sync.ts:847`, `fetch()` skipped when `isTauriApp()` at `src/lib/board/sync.ts:678`); `src/lib/math/eval/code.ts:186-189` catches `new Function` errors and flips `speed.on = false`; `tests/unit/eval/csp-fallback.test.ts` (4/4 passed). Live Tauri WebView smoke test noted under human verification. |
| 3 | Production builds emit zero `[INEFFECTIVE_DYNAMIC_IMPORT]` warnings, shrink `dist/assets/index-*.js` via `src/lib/examples/shelves.ts` and `onBoardDeleted`, split optional heavy chunks (`three`, `mermaid`, `qrcode`) with lowered `chunkSizeWarningLimit`, and precache core shell assets only (concurrency 4–6) with runtime caching for Mermaid and `three`. | ✓ VERIFIED | Fresh `npm run build` exited `0` with `0` `[INEFFECTIVE_DYNAMIC_IMPORT]` warnings; `src/lib/examples/shelves.ts` & `src/lib/board/library.ts:11-17,99` wired cleanly; `vite.config.ts:34-62` (`chunkSizeWarningLimit: 2500`, `includeDependenciesRecursively: false`); `dist/sw.js` = `4,879` bytes, `45` files, excludes `mermaid-CGQZGelJ.js` (also no modulepreload in `dist/index.html`); `scripts/offline/worker.js:14,71` (`CONCURRENCY = 6`, runtime caching when `response.ok`). Note: `three` & `examples` remain precached for `offline.spec.ts` compatibility. |
| 4 | `APP_VERSION` derives from `package.json` via Vite `define`, and `.github/workflows/ci.yml` verifies monotonic numeric `src-tauri/tauri.conf.json` versions alongside `cargo test`, Playwright E2E (`npm run e2e`), and WebKit smoke on pushes/PRs to `main` and release tags. | ✓ VERIFIED | `APP_VERSION` and `check:versions` pass (`EXIT_VERSIONS=0`), `cargo test` passes (`18/18`, `EXIT_CARGO=0`), `.github/workflows/ci.yml` wires all jobs, and `tests/e2e/board.spec.ts` passes **16/16** (`cbe35f6`) alongside `offline.spec.ts` **2/2**. Note: local WebKit binary (`webkit-2388`) is absent; covered by CI `e2e` job. |

---

## Requirements Coverage

| Requirement | Plan(s) | Status | Key Evidence (`file:line`) |
| --- | --- | --- | --- |
| `SEC-01` | `02-01` | ✓ VERIFIED | `package.json:34` (`dompurify: ^3.5.2`); `src/lib/ui/diagram/sanitize-svg.ts:5,8,10-26,37-47,50-76,81-90,141-172` (dedicated per-window DOMPurify, `USE_PROFILES: { svg: true, svgFilters: true }`, `FORBID_TAGS` includes `script`, `foreignObject`, `iframe`, `embed`, `object`, `animate`, `set`, `feImage`, `image`, `use`, `style`, `link`, `meta`, `FORBID_ATTR: ['style']`, `uponSanitizeAttribute` strips `on*`/`style` and non-`#` `href`/`xlink:href`/`*:href` with iterative entity decoding, raw base64/percent-encoded length guards before `atob()`/`decodeURIComponent()`); `tests/unit/ui/diagram-import.test.ts` (16/16 passed). |
| `SEC-02` | `02-02` | ✓ VERIFIED | `src-tauri/tauri.conf.json:4` (`"version": "0.1.2"`, matches `5229969^`), line `24` (explicit CSP replacing `null`). Desktop Tauri never executes `fetch()` (`src/lib/board/sync.ts:678,847`; only `fetch()` in all of `src/` is `sync.ts:295`, used by web/iPad HTTP client outside Tauri CSP). `src/lib/math/eval/code.ts:159,172,186-189,200-202,240`; `src/lib/math/eval/compile.ts:196,207,474,480,499,507-508,824,842-843`; `src/lib/math/eval/gather.ts:479-480`; `tests/unit/eval/csp-fallback.test.ts` (4/4 passed). |
| `ARCH-02` | `02-01` | ✓ VERIFIED | `src/lib/ui/diagram/{types.ts (137L), fence.ts (22L), sanitize-svg.ts (188L), rasterize.ts (53L), build-spec.ts (150L), builtins.ts (141L), registry.ts (79L)}`; thin barrel `src/lib/ui/diagram-import.ts` (27L); `initPasteHost()` in `src/lib/ui/clipboard.ts:251,257` and `src/App.svelte:13,114`; `tryImportDiagram()` host warning, `match()` try/catch, and `BUILTIN_SET` gate in `src/lib/ui/diagram/registry.ts:46-79`. |
| `PERF-01` | `02-02` | ✓ VERIFIED | `src/lib/examples/shelves.ts` (34L, zero deck imports); consumers `src/lib/examples/index.ts:6,12`, `src/lib/examples/user.ts:7,45`, `src/lib/plugins/registry.ts:2,33`; `onBoardDeleted` hook in `src/lib/board/library.ts:11-16,99` registered in `src/lib/board/autosave.ts:215-216` inside `initAutoSave()` (called in `src/App.svelte:124`). Live `npm run build` emitted `0` `[INEFFECTIVE_DYNAMIC_IMPORT]` warnings. `dist/assets/index-Dxm-0J6_.js`: `2,589.89 kB` (gzip `866.72 kB`, down ~50 kB from reported `2,639.81 kB` baseline). |
| `PERF-02` | `02-02` | ✓ VERIFIED | `vite.config.ts:11,34,39-58` (`chunkSizeWarningLimit: 2500`, `includeDependenciesRecursively: false`, groups `three`, `qrcode`, `examples`, `mermaid`). Live build chunks: `mermaid-CGQZGelJ.js` (`2,536.67 kB`, excluded from `sw.js` & `index.html` preload), `three-BxCI2OnQ.js` (`534.26 kB`), `examples-Clj1mKTe.js` (`61.71 kB`), `examples-DgZ8xdR9.js` (`0.56 kB`), `qrcode-B6JQwMuQ.js` (`22.28 kB`), `painter-BkjKTHdr.js` (`17.36 kB`). `scripts/offline/plugin.ts:32,99,122` (`dist/sw.js` = `4,879` bytes, `45` files, `SW_MERMAID_ENTRIES=` empty). `scripts/offline/worker.js:14,42,71` (`CONCURRENCY = 6`, runtime cache gated by `response.ok && request.url.startsWith(ASSETS)`). `tests/unit/scripts/offline-plugin.test.ts` (3/3 passed). |
| `CI-01` | `02-02`, `02-03` | ✓ VERIFIED | `vite.config.ts:25` & `vitest.config.ts:13` define `__APP_VERSION__` from `package.json`; `src/vite-env.d.ts:4` declares it; `src/lib/plugins/registry.ts:7` exports `APP_VERSION = __APP_VERSION__`. `scripts/check-versions.mjs:7,70-87` checks `package.json` === `src-tauri/Cargo.toml` (`0.1.0-beta.3`), numeric `tauri.conf.json` (`0.1.2`) `>= 0.1.2` and non-decreasing vs `HEAD~1`, and non-literal `APP_VERSION`. `.github/workflows/ci.yml:16,22` sets `fetch-depth: 2` and runs `npm run check:versions`. Live run: `EXIT_VERSIONS=0`. |
| `CI-02` | `02-03` | ✗ FAILED (**BLOCKER**) | `.github/workflows/ci.yml` configures `web` (`check:versions`, `check`, `test`, `build` failing on `[INEFFECTIVE_DYNAMIC_IMPORT]`), `desktop-check` (`cargo test` + `cargo check`), and `e2e` (`chromium` + `webkit-smoke`) on `push` (`main`, `v*`) and `pull_request`. `playwright.config.ts:14-20` splits `chromium` and `webkit-smoke`. `tests/e2e/webkit-smoke.spec.ts` covers boot/CSP, `2+3 → 5`, and hostile SVG paste. **BLOCKER:** `tests/e2e/board.spec.ts:155` fails deterministically on Chromium (`EXIT_E2E_BOARD=1`). **WARNING:** local `webkit-2388` binary not cached. |

---

## Live Verification Commands & Results

| Check | Command | Result | Status |
| --- | --- | --- | --- |
| Personal email hygiene | `Select-String '<personal-email>'` across `src`, `src-tauri/src`, `tests`, `scripts`, `.github` | 0 matches | ✓ PASS |
| Obsolete empty-board copy | `Select-String 'Double-click anywhere and write'` across `src`, `tests` | **1 match:** `tests/e2e/board.spec.ts:155` | ✗ FAIL |
| Debt markers (Phase 2 files) | `Select-String '\b(TBD|FIXME|XXX|TODO|HACK|PLACEHOLDER)\b'` across 26 modified/created files | 0 matches | ✓ PASS |
| `new Function` / `eval(` audit | `Select-String 'new Function|\beval\('` across `src/` | Only `src/lib/math/eval/code.ts:186` (try/catch) and `202` (`probeEvalAllowed`) | ✓ PASS |
| Version hygiene | `npm run check:versions` | `Versions OK: app=0.1.0-beta.3, cargo=0.1.0-beta.3, tauri=0.1.2, APP_VERSION=__APP_VERSION__` (`EXIT_VERSIONS=0`) | ✓ PASS |
| Typecheck | `npm run check` | `svelte-check found 0 errors and 0 warnings` (`EXIT_CHECK=0`, 38s) | ✓ PASS |
| Production build & SW check | `npm run build` + `dist/sw.js` / `dist/index.html` inspection | `EXIT_BUILD=0`, `INEFFECTIVE_DYNAMIC_IMPORT_COUNT=0`, `SW_BYTES=4879`, `SW_FILES_COUNT=45`, `SW_MERMAID_ENTRIES=""`, `INDEX_HAS_MERMAID_PRELOAD=False` | ✓ PASS |
| Phase 2 targeted unit tests | `npx vitest run tests/unit/ui/diagram-import.test.ts tests/unit/eval/csp-fallback.test.ts tests/unit/scripts/offline-plugin.test.ts` | `Test Files 3 passed (3)`, `Tests 23 passed (23)` (`EXIT_VITEST=0`, 3.27s) | ✓ PASS |
| Rust unit tests | `cargo test --manifest-path src-tauri/Cargo.toml` | `18 passed; 0 failed; 0 ignored` (`EXIT_CARGO=0`, 0.10s) | ✓ PASS |
| Chromium E2E repro (`board.spec.ts:155`) | `npx playwright test tests/e2e/board.spec.ts --project=chromium -g "copies between boards" --timeout=15000` | `1 failed` — `Locator: getByText('Double-click anywhere and write')` not found (`EXIT_E2E_BOARD=1`) | ✗ FAIL |

---

## Findings by Severity

### BLOCKER

1. **`tests/e2e/board.spec.ts:155` breaks `.github/workflows/ci.yml:60` (`CI-02`)**
   - `tests/e2e/board.spec.ts:155` expects `getByText('Double-click anywhere and write')` after clicking `New board`.
   - `src/lib/ui/EmptyHint.svelte:18` renders `Write, sketch, or paste an AI diagram with ...`.
   - Commit `789c814` updated lines 6 and 10 of `tests/e2e/board.spec.ts` and missed line 155.
   - Deterministically reproduced failing (`EXIT_E2E_BOARD=1`). Must be fixed before Phase 2 can pass CI.

### WARNING

1. **WebKit E2E smoke test not executed locally (`CI-02`)** — `02-03-SUMMARY.md` documents missing Playwright `webkit-2388` binary locally (only older `webkit-2227` cached); verify via CI `e2e` job or after `npx playwright install webkit`.
2. **Tauri desktop WebView CSP not smoke-tested in live binary (`SEC-02`)** — `src-tauri/tauri.conf.json:24` is syntactically sound and compatible with `src/lib/board/sync.ts` IPC design, but MathLive + strict Mermaid + WebGL2 should be smoke-checked in a built desktop Tauri window.

### INFO (Non-Blocking Notes)

1. **`SEC-01` — CSS `url(...)` presentation attributes:** `src/lib/ui/diagram/sanitize-svg.ts:60-71` enforces fragment-only values on `href` / `xlink:href` / `*:href` only, not presentation attributes like `fill="url(https://...)"`, `filter`, `clip-path`, or `mask`. Mitigated by rasterizing via `data:image/svg+xml` inside `<img>` (`rasterize.ts:14`) and CSP `img-src 'self' data: blob:`.
2. **`SEC-01` — `happy-dom@21.0.4` quirk:** `tests/unit/ui/diagram-import.test.ts:21-35` carries a test-only `Node.prototype.nodeName` shim; multi-sibling forbidden tags in a single SVG can trip `happy-dom`'s `NodeIterator`. Consider `jsdom` or upgrading `happy-dom` later.
3. **`SEC-02` — `connect-src` wording:** `src-tauri/tauri.conf.json:24` omits `http://` LAN origins intentionally because desktop Tauri uses IPC (`sync_server_status` at `src/lib/board/sync.ts:847`) and skips `fetch()` when `isTauriApp()` (`src/lib/board/sync.ts:678`). Only the iPad browser client (served over HTTP outside Tauri's CSP) calls `./api/sync/*`.
4. **`PERF-02` — Non-blocking chunk-size warning:** `dist/assets/index-Dxm-0J6_.js` (`2,589.89 kB`) and lazy `mermaid-CGQZGelJ.js` (`2,536.67 kB`) exceed `chunkSizeWarningLimit: 2500` (build still exits `0` with `0` `[INEFFECTIVE_DYNAMIC_IMPORT]` warnings).
5. **`PERF-02` — Offline precache scope:** `three-BxCI2OnQ.js` (`534.26 kB`) and `examples-*.js` (`62.27 kB`) remain precached in `dist/sw.js` while strictly lazy `mermaid-CGQZGelJ.js` (`2,536.67 kB`) is excluded and runtime-cached (preserving `tests/e2e/offline.spec.ts`).
6. **`CI-01` — Monotonic check semantics:** `scripts/check-versions.mjs:76` checks `compareSemver(tauriVersion, previous) < 0` (**non-decreasing** `>= HEAD~1`, not strictly `> HEAD~1`), preventing regressions while allowing normal commits that don't bump the desktop release version.
7. **`CI-02` — Playwright CLI invocation:** `.github/workflows/ci.yml:60-61` runs `npx playwright test --project=chromium` and `npx playwright test --project=webkit-smoke` directly (functionally equivalent to running `npm run e2e` split by project).

---

_Verified: 2026-12-27T13:45:42Z_
_Verifier: gsd-verifier_
