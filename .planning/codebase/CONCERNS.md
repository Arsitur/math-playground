---
last_mapped_commit: 9234572d9a7e7cdd1aafe8f2792ecc4e62d7e5bf
last_mapped_at: 2026-12-27
---
# Codebase Concerns

**Analysis Date:** 2026-12-27

## Tech Debt

**Monolithic Core Modules (>800–1,560 Lines):**
- Issue: Several core UI, board, parser, and evaluation modules have grown into large multi-responsibility files, increasing cognitive load and merge-conflict risk.
- Files:
  - `src/lib/ui/math/typist.ts` (1,562 lines)
  - `src/lib/ui/Settings.svelte` (1,356 lines — mixes appearance, custom colors, disk auto-save, LAN QR sync, and plugin listing in one component)
  - `src/lib/math/eval/world.ts` (1,354 lines)
  - `src/lib/objects/note/editing.ts` (1,087 lines)
  - `src/lib/math/parse/grammar.ts` (1,087 lines)
  - `src/lib/board/store.svelte.ts` (956 lines)
  - `src/lib/math/eval/unfold.ts` (955 lines)
  - `src/lib/math/eval/compile.ts` (946 lines)
  - `src/lib/math/num/calculus/integral.ts` (906 lines)
  - `src/lib/math/automath.ts` (888 lines)
  - `src/lib/board/input.ts` (807 lines)
  - `src/lib/ui/math/MathLine.svelte` (801 lines)
  - `src/lib/board/persist.ts` (768 lines)
  - `src/lib/ui/actions.ts` (619 lines)
  - `src/lib/ui/diagram-import.ts` (618 lines)
- Impact: Targeted fixes (e.g., Settings UI sections, touch input rules, or paste importers) touch unrelated code paths and resist isolated unit testing.
- Fix approach: Split `src/lib/ui/Settings.svelte` into per-section components under `src/lib/ui/settings/`; extract pointer/gesture state machines from `src/lib/board/input.ts`; separate built-in importers from registry logic in `src/lib/ui/diagram-import.ts`.

**Version Drift Across Manifests:**
- Issue: App version strings are duplicated manually and have drifted out of sync.
- Files: `package.json` (`0.1.0-beta.3`), `src-tauri/Cargo.toml` (`0.1.0-beta.3`), `src/lib/plugins/registry.ts` (`APP_VERSION = '0.1.0-beta.3'`), `src-tauri/tauri.conf.json` (`0.1.2`).
- Impact: Desktop installer metadata, `GET /api/sync/info` responses, plugin compatibility checks (`api.version`), and GitHub release artifacts disagree on the running version.
- Fix approach: Derive `APP_VERSION` at build time via Vite `define` from `package.json` and add a CI check in `.github/workflows/ci.yml` asserting `package.json`, `src-tauri/Cargo.toml`, and `src-tauri/tauri.conf.json` match.

**Duplicated Filename Sanitization Logic:**
- Issue: Board filename escaping (`<name> [<id>].board.json`) is re-implemented separately in TypeScript and Rust with subtly different rules (e.g., neither checks Windows reserved device names such as `CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9`, or trailing spaces/dots).
- Files: `src/lib/board/autosave.ts` (`diskFileName`, `matchesBoardFile`), `src-tauri/src/sync_server.rs` (`safe_id`, `safe_name`), `src-tauri/src/lib.rs` (`safe_id`, `validate_filename`).
- Impact: Divergent naming rules between desktop auto-save, browser File System Access backup, and LAN sync can leave orphaned `.board.json` files or fail on Windows.
- Fix approach: Define a single canonical filename contract and cover Windows reserved names, trailing dots/spaces, and Unicode normalization in both TS and Rust unit tests.

**Marker Scan Status (`TODO`/`FIXME`/`HACK`/`XXX`):**
- Issue: No explicit `TODO`, `FIXME`, `HACK`, or `XXX` comment markers exist in `src/` or `src-tauri/src/`. (Matches for `todo` in `src/lib/board/ideas.ts:35` and `src/lib/trail/way/way.ts:51` are BFS queue variable names.)
- Files: `src/`, `src-tauri/src/`.
- Impact: Deferred limitations are tracked implicitly in comments and commit history rather than searchable markers.
- Fix approach: Keep known caveats documented in code issues or `.planning/codebase/CONCERNS.md` rather than silent assumptions.

**CI & Release Gaps:**
- Issue: `.github/workflows/ci.yml` runs `npm run check`, `npm test`, `npm run build`, and `cargo check`, but does not run Playwright E2E tests (`npm run e2e`), Rust unit tests (`cargo test`), or `src-tauri` linting (`cargo clippy`).
- Files: `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `playwright.config.ts`.
- Impact: UI regressions, offline service worker issues (`tests/e2e/offline.spec.ts`), and Rust sync-server bugs can merge to `main` and reach tagged releases undetected.
- Fix approach: Add a Playwright E2E job and `cargo test --manifest-path src-tauri/Cargo.toml` to `.github/workflows/ci.yml` (at minimum on `main` pushes and release tags).

## Known Bugs

**LAN Sync Creates Duplicate Boards Instead of Updating In Place:**
- Symptoms: Pulling a board updated on the remote peer creates a new duplicate board with a fresh ID on every sync cycle instead of overwriting the matching local board; on the next poll, the duplicate is pushed back as a "new" local board.
- Files: `src/lib/board/sync.ts` (`pullFromDesktopDisk`, `syncNow`), `src/lib/board/library.ts` (`importBoards`, `store`).
- Trigger: Call `syncNow()` when a remote board has `r.changed > l.changed + 100`, or trigger `sync-updated` on desktop so `pullFromDesktopDisk(dir)` runs `importBoards()` on every `.board.json` file.
- Workaround: None. `importBoards()` sets `const cards = several ? await listBoards() : []` (skipping dedupe for single-board blobs) and `store()` always executes `const id = newId()`, ignoring the source board's ID and never updating an existing record.

**Deleted Boards Resurrect Across LAN Sync Peers:**
- Symptoms: Deleting a board on either desktop or iPad does not remove it permanently; the next `syncNow()` poll re-pulls the board from the peer that still has it.
- Files: `src/lib/board/sync.ts` (`planSyncDiff`, `syncNow`), `src-tauri/src/sync_server.rs` (`DELETE /api/sync/board/`), `src/lib/board/library.ts` (`deleteBoard`).
- Trigger: Enable LAN sync, sync a board to both devices, delete it on one device, and wait 5 seconds for the next poll.
- Workaround: Manually delete the board on every connected device and remove its `.board.json` file from the disk sync folder.

**`PUT /api/sync/board/:id` Silently Truncates Oversized Bodies:**
- Symptoms: Uploads exceeding `MAX_BODY_BYTES` (30 MiB) are truncated mid-JSON instead of rejected with HTTP `413 Payload Too Large`, resulting in confusing `400 invalid json` errors.
- Files: `src-tauri/src/sync_server.rs` (`read_request`, line 131: `.min(MAX_BODY_BYTES)`).
- Trigger: `PUT` a board file larger than 30 MiB (note: `autosave_read_all` in `src-tauri/src/lib.rs:8` allows up to 50 MiB, and `importBoards` in `src/lib/board/library.ts:8` allows up to 300 MiB).
- Workaround: None. Reject `content_length > MAX_BODY_BYTES` with `413` and align size caps across client, auto-save, and sync server.

**LAN IP Detection Fails on Offline / Isolated Networks:**
- Symptoms: On a hotspot or LAN without internet routing, QR code pairing points the iPad to `http://127.0.0.1:5180/` instead of a reachable LAN address.
- Files: `src-tauri/src/sync_server.rs` (`detect_lan_ip`, probes `8.8.8.8:80` and `1.1.1.1:80`).
- Trigger: Start Wi-Fi sync while offline or behind a network with no route to public DNS IPs.
- Workaround: Manually replace `127.0.0.1` in the iPad browser URL with the host computer's LAN IP.

**`sync-updated` Event Never Fires on `DELETE`:**
- Symptoms: Deleting a board through `DELETE /api/sync/board/:id` deletes the file on disk without emitting `sync-updated` to the desktop shell.
- Files: `src-tauri/src/sync_server.rs` (lines 263–268).
- Trigger: Issue an HTTP `DELETE` request against `/api/sync/board/<id>`.
- Workaround: None.

**Potential Concurrent Write Race on `.tmp` Files:**
- Symptoms: Simultaneous `PUT` requests for the same board ID share a single fixed temp path (`format!("{filename}.tmp")`) and perform non-atomic `remove_file` followed by `rename`.
- Files: `src-tauri/src/sync_server.rs` (lines 247–258), `src-tauri/src/lib.rs` (lines 61–70).
- Trigger: Rapid concurrent saves/PUTs for the same board from multiple tabs or devices.
- Workaround: Serialize writes per board ID with a lock and use unique temp filenames (or atomic replace).

**Silent Disk-Restore Skip When IndexedDB Is Non-Empty:**
- Symptoms: Opening the desktop app after an IndexedDB partial loss or out-of-band `.board.json` edit ignores newer disk files because `restoreIfEmpty()` exits immediately whenever `existing.length > 0`.
- Files: `src/lib/board/autosave.ts` (`restoreIfEmpty`, lines 221–233).
- Trigger: Have at least one board in IndexedDB while placing or updating `.board.json` files in the auto-save folder.
- Workaround: Clear IndexedDB or manually import `.board.json` files via the Library dialog.

## Security Considerations

**Tauri Content Security Policy Disabled (`csp: null`):**
- Risk: Any script injection inside the desktop WebView executes with full Tauri IPC privileges, including arbitrary directory access via `autosave_*` and `sync_server_start` commands.
- Files: `src-tauri/tauri.conf.json` (lines 22–24: `"security": { "csp": null }`).
- Current mitigation: None at the CSP layer.
- Recommendations: Define a strict CSP restricting `default-src`, `script-src`, `img-src`, and `connect-src`. Note that `src/lib/math/eval/code.ts:184` uses `new Function('P', whole)` for fast numeric compilation, so either allow `'unsafe-eval'` strictly for the desktop build or replace compiled JS generation with a bytecode/VM evaluator (or `speed.on = false` fallback).

**Unrestricted `dir` Parameter on Tauri File-System Commands:**
- Risk: `autosave_write`, `autosave_delete`, `autosave_read_all`, `autosave_open_folder`, and `sync_server_start` accept an arbitrary `dir: String` path directly from the frontend without verifying it belongs to an allowlisted or user-selected directory. Combined with `csp: null`, compromised JS in the WebView can read/write/delete `.board.json` files anywhere the OS user has permission or spawn the OS file explorer on arbitrary paths.
- Files: `src-tauri/src/lib.rs` (lines 45–155).
- Current mitigation: `validate_filename()` rejects `..`, `/`, `\`, and non-`.board.json` extensions on `autosave_write`.
- Recommendations: Store the user-approved folder inside Rust-managed Tauri state (set via a Rust-side dialog command) instead of trusting arbitrary `dir` strings on every IPC call.

**LAN Sync HTTP Server Trust Boundary (No Auth, No TLS, Wildcard CORS):**
- Risk:
  - Bound to `0.0.0.0` (ports `5180`–`5195`) over unencrypted plain HTTP.
  - Zero authentication or pairing token: any device on the same Wi-Fi/LAN can list, read, overwrite (`PUT`), or delete (`DELETE`) all synced boards.
  - `Access-Control-Allow-Origin: *` on every response allows any malicious website open in a browser on the same machine or LAN to read, modify, or wipe boards via cross-origin `fetch()`.
  - `PUT /api/sync/board/:id` only verifies `json["format"] == "math-playground/board"` without running board schema validation or conflict checks.
- Files: `src-tauri/src/sync_server.rs` (`respond` line 89, `handle` lines 196–273, `start` lines 305–311).
- Current mitigation: Only active when manually enabled in Settings (persisted in `localStorage` under `math-playground:lan-sync`); `safe_id` and `safe_name` constrain filenames; static assets are served solely through Tauri's `asset_resolver()`.
- Recommendations:
  - Remove `Access-Control-Allow-Origin: *` (same-origin serving needs no CORS header, or restrict explicitly).
  - Add a random per-session pairing token embedded in the QR URL fragment/query (validated via header/cookie) with constant-time comparison.
  - Validate incoming JSON board structure before writing and require `If-Match` / `changed` timestamp checks (returning `409 Conflict` on divergence).

**Regex-Based SVG Sanitization (`sanitizeSvg`):**
- Risk: `sanitizeSvg()` uses regular expressions rather than a DOM allowlist parser. It misses:
  - Dangerous SVG/HTML elements: `<foreignObject>`, `<iframe>`, `<embed>`, `<object>`, `<animate>`, `<set>`, `<feImage>`, `<image>`, `<use>`, and `<style>` (CSS `@import` / external fetches).
  - Edge-case event handlers without leading whitespace (e.g., `<svg/onload=alert(1)>`).
  - Non-`javascript:` dangerous URI schemes (`vbscript:`, `data:text/html`), HTML-entity-encoded `&#106;avascript:`, and external resource URLs.
  - Unbounded decoded size when parsing `data:image/svg+xml;base64,...` inputs in `extractSvg()` (memory exhaustion DoS).
- Files: `src/lib/ui/diagram-import.ts` (`sanitizeSvg` lines 352–357, `extractSvg` lines 408–431, `svgToPngBlob` lines 494–518).
- Current mitigation: In built-in importers, sanitized SVGs are rasterized via `<img src="data:image/svg+xml...">` onto a `<canvas>` and saved as PNGs (browsers suppress script execution inside `<img>`-loaded SVGs), and Mermaid renders with `securityLevel: 'strict'` (line 529). However, `sanitizeSvg` is exported directly and could be passed to `{@html}` by plugins or future features.
- Recommendations: Replace regex stripping with `DOMParser` + explicit element/attribute allowlist (or DOMPurify configured for SVG), enforce a max decoded byte limit before `atob()`/`decodeURIComponent()`, and reject external `href`/`xlink:href` references.

**Zero Isolation in Plugin API (`window.MathPlayground`):**
- Risk: `attachGlobalApi()` exposes `registerPlugin`, `unregisterPlugin`, `listPlugins`, `registerPasteImporter`, and `Page` globally on `window.MathPlayground` with full same-realm execution. Plugins have unrestricted access to the DOM, IndexedDB, `localStorage`, clipboard, network, and Tauri IPC (`__TAURI_INTERNALS__`).
- Files: `src/lib/plugins/registry.ts` (lines 100–109), `src/lib/plugins/types.ts`.
- Current mitigation: Synchronous throws inside `plugin.setup(api)` are caught and rolled back via registered disposers. Duplicate plugin IDs are rejected.
- Recommendations: Catch async rejections from `setup()`, wrap runtime invocations of plugin `command.run()` and `importer.import()` in `try/catch` boundaries, and document clearly in `docs/PLUGINS.md` that plugins are fully trusted local scripts (not sandboxed extensions).

**Dynamic Code Generation via `new Function`:**
- Risk: `Writer.make()` executes dynamically assembled JavaScript strings via `new Function('P', whole)` for fast expression evaluation.
- Files: `src/lib/math/eval/code.ts` (line 184).
- Current mitigation: Input strings are assembled solely from internal generated identifiers and numeric literals, never raw user text.
- Recommendations: Add a regression test verifying no user-controlled string ever reaches `Writer.make()`, and keep `speed.on` fallback working for CSP-restricted environments.

**HTML Injection Surface (`{@html}` and `innerHTML`):**
- Risk: Over 25 sites render HTML strings directly via `{@html}` or `innerHTML`.
- Files: `src/lib/ui/math/MathLine.svelte:594`, `src/lib/ui/math/ReadingView.svelte` (lines 99, 108, 124, 130), `src/lib/ui/math/SweepView.svelte` (lines 32, 51), `src/lib/ui/Palette.svelte:185`, `src/lib/ui/Examples.svelte:139`, `src/lib/ui/Settings.svelte:737` (`{@html qrSvg}`), `src/lib/ui/math/measure.svelte.ts:36`, `src/lib/objects/table/show.ts:83`, plus `Cells.svelte`, `Maps/Words.svelte`, `Net.svelte`, `Labels.svelte`, `Rows.svelte`, `Table.svelte`, `Readout.svelte`, `trail/Words.svelte`.
- Current mitigation: Math markup comes from MathLive `convertLatexToMarkup()`, and QR SVG comes from the `qrcode` package based on the local server URL or origin.
- Recommendations: Keep all `{@html}` outputs strictly bound to trusted renderers (`markup()` and `QRCode.toString()`), and avoid piping raw board/user text directly into `{@html}`.

## Performance Bottlenecks

**Ineffective Dynamic Imports & Oversized Main Bundle:**
- Problem: `dist/assets/index-*.js` is **2,563.7 KB** (2.56 MB raw JS) out of **7.2 MB** total `dist/` size (240 files: 204 `.js` totaling 5.5 MB, 28 `.woff2` totaling 0.86 MB, 7 `.woff` totaling 0.69 MB, 1 `.css` totaling 0.12 MB).
- Files:
  - `src/lib/plugins/registry.ts:1` statically imports `registerExampleShelf` from `../examples`, defeating the dynamic `import('../examples')` calls in `src/lib/examples/open.ts:18`, `src/lib/examples/user.ts:107`, `src/lib/ui/Examples.svelte:32`, and `src/lib/ui/Palette.svelte:52`. This forces all 6 built-in example decks (`start.ts`, `calculus.ts`, `algebra.ts`, `waves.ts`, `chance.ts`, `learning.ts`) into the main chunk and causes `[INEFFECTIVE_DYNAMIC_IMPORT]` bundler warnings.
  - `src/lib/board/library.ts:88` dynamically imports `./autosave`, which is already statically imported by `src/App.svelte:4`, `src/lib/board/sync.ts:1`, `src/lib/ui/actions.ts:40`, `src/lib/ui/History.svelte:9`, `src/lib/ui/Library.svelte:15`, `src/lib/ui/Settings.svelte:24`, and `src/lib/ui/TopLeft.svelte:7`.
  - `src/lib/objects/space/card/painter.ts` pulls `three` into a **538.9 KB** chunk (`dist/assets/painter-*.js`).
  - `src/lib/ui/Settings.svelte:23` statically imports `qrcode` into the main bundle even when Settings is never opened.
  - `vite.config.ts:23` raises `chunkSizeWarningLimit: 4000`, masking bundle growth.
- Improvement path:
  - Extract the plugin shelf registry (`extraShelves` + `registerExampleShelf`) into a tiny standalone module (`src/lib/examples/shelves.ts`) so `src/lib/plugins/registry.ts` stops pulling all built-in examples into `index-*.js`.
  - Replace `void import('./autosave')` in `src/lib/board/library.ts:88` with a static import (or move `removeBoardFromDisk` callback registration into `initAutoSave`).
  - Lazy-load `Settings.svelte` / `qrcode` when the dialog opens.
  - Lower `chunkSizeWarningLimit` in `vite.config.ts` to surface regressions early.

**Eager Service Worker Precaching of All 240 Assets:**
- Problem: `scripts/offline/plugin.ts` generates `dist/sw.js` with every file except `.woff`, `.ttf`, and `.map` (240 files including lazy Mermaid diagram chunks and the 539 KB `three` painter chunk), fetched via `Promise.all` on install.
- Files: `scripts/offline/plugin.ts` (lines 7, 25–33), `scripts/offline/worker.js` (lines 28–37).
- Cause: All 204 `.js` chunks are treated as mandatory install-time precache assets.
- Improvement path: Split core shell precaching from runtime cache-on-demand for heavy optional chunks (Mermaid diagram renderers, `three` 3D painter), and throttle install concurrency on slow/mobile networks.

**Unindexed Linear Scans in Ink Rendering & Hit-Testing:**
- Problem: Dense ink boards degrade linearly with total stroke count during tile painting, erasing, and selection.
- Files: `src/lib/board/ink-layer.ts` (`#strokesIn` lines 215–222, `#addToTiles` lines 265–275), `src/lib/objects/ink/stroke.ts` (`some` lines 151–160, `inkNear`, `inkTouched`, `inkWithin`).
- Cause: `#strokesIn` iterates all objects in `this.board.order` for every tile batch, and `#paintTile` re-filters strokes per tile. Hit-testing (`some`) tests every polyline segment linearly without a spatial index.
- Improvement path: Maintain a lightweight grid or R-tree index keyed by `inkBounds(ink)` inside `InkLayer` and board hit-testing.

**Ink Zoom Fidelity & Coordinate Quantization:**
- Problem:
  - During active zooming, `InkLayer.#choose()` (`src/lib/board/ink-layer.ts:154`) stretches cached tiles while `0.5 < scale / sheet.scale < 2`, causing brief softness/pixelation until the gesture settles.
  - `inkFrom()` (`src/lib/objects/ink/builder.ts:127`) quantizes coordinates using `digits = Math.min(4, Math.max(1, Math.ceil(1 - Math.log10(how.unit))))` based on the zoom level when drawn. Strokes drawn while zoomed far out (`how.unit` large) permanently lose precision to 1 decimal place and look faceted when zoomed in.
  - `spineOf(ink, true)` (`src/lib/objects/ink/stroke.ts:85`) only skips alternating points when `count > 1200`, so dense scribbles with 200–1,200 points render full quadratic curves even when zoomed far out.
- Files: `src/lib/board/ink-layer.ts`, `src/lib/objects/ink/builder.ts`, `src/lib/objects/ink/stroke.ts`.
- Improvement path: Keep at least 2–3 decimal digits regardless of draw zoom in `inkFrom()`, and consider multi-LOD simplification for zoomed-out marker/pen centerlines.

**Unbounded Per-Connection Threads & Missing Timeouts in Sync Server:**
- Problem: `src-tauri/src/sync_server.rs` spawns a new OS thread per accepted TCP socket (`thread::spawn` line 339) with no read/write timeout, no connection limit, and a 60 ms polling sleep loop on `accept()`.
- Files: `src-tauri/src/sync_server.rs` (lines 331–348).
- Cause: Raw `std::net::TcpListener` HTTP parser without a thread pool or socket timeouts.
- Improvement path: Set `stream.set_read_timeout` / `set_write_timeout` (e.g., 15–30 s), bound concurrent worker threads (or switch to `tiny_http` / `axum`), and handle clean shutdown via wake-up or timeout instead of a busy sleep poll.

**Uncached Full-Folder Read on Desktop Sync Events:**
- Problem: Every `sync-updated` event invokes `pullFromDesktopDisk(dir)` which reads **every** `.board.json` file in the directory (up to 50 MiB each) into memory and runs `importBoards()` on each, even though the event payload already carries the updated board `id`.
- Files: `src/lib/board/sync.ts` (lines 98–100, 129–141), `src-tauri/src/sync_server.rs` (line 256).
- Improvement path: Add a single-board `autosave_read_one(dir, id)` command and import only the modified board ID passed in the `sync-updated` event.

**Non-LRU Compiled Function Cache Eviction:**
- Problem: `Writer.make()` clears the entire `factories` map abruptly when `factories.size > 2000` (line 185), causing a sudden recompilation stall across active formulas.
- Files: `src/lib/math/eval/code.ts` (lines 185–196).
- Improvement path: Replace full `.clear()` with simple LRU eviction (delete the oldest inserted key via `factories.keys().next().value`).

## Fragile Areas

**Custom Hand-Rolled HTTP/1.1 Parser in `sync_server.rs`:**
- Files: `src-tauri/src/sync_server.rs` (`read_request` lines 99–145, `handle` lines 196–295).
- Why fragile: Does not support `Transfer-Encoding: chunked`, URL percent-decoding for asset paths, case-sensitive edge cases, or HTTP keep-alive; silently ignores invalid `Content-Length` headers (treats as `0`). Mutex locks use `.unwrap()` (lines 302, 328, 329, 352, 355, 359), so a single panic while holding a lock poisons state permanently.
- Safe modification: Add socket timeouts and proper error handling before extending endpoints; prefer adopting a maintained embedded HTTP crate (`tiny_http`, `axum`, or `rouille`) over expanding the custom parser.
- Test coverage: Zero Rust unit tests exist in `src-tauri/`.

**LAN Sync Polling Lifecycle:**
- Files: `src/lib/board/sync.ts` (`initLanSync` lines 213–214).
- Why fragile: `setInterval(() => void syncNow(), 5000)` never pauses when `document.hidden` is true, has no exponential backoff when the desktop server disconnects or sleeps, and exports no teardown function.
- Safe modification: Gate polling on `document.visibilityState === 'visible'` and back off on repeated network errors.
- Test coverage: Only `planSyncDiff()` is unit-tested (`tests/unit/board/sync.test.ts`).

**iPad / Safari / WebKit Platform Limitations:**
- Files: `src/lib/board/Canvas.svelte` (lines 24–28), `src/lib/objects/space/card/painter.ts` (line 28), `src/lib/board/autosave.ts` (lines 46–49), `src/lib/board/input.ts` (lines 122–160, 358–360, 615), `src/lib/board/pictures.ts` (line 16), `src/lib/ui/clipboard.ts` (lines 40, 54, 304).
- Why fragile:
  - **Canvas & WebGL memory caps:** `Canvas.svelte` allocates up to `MOST = 8e6` px (~32 MB RGBA) per object canvas and `painter.ts` allows up to `MOST = 7e6` px per 3D `space` card; WebKit on iPadOS enforces tight aggregate canvas memory limits and limits active WebGL contexts (~8–16), silently blanking canvases when exceeded.
  - **No File System Access API:** `supportsWebFolder()` checks `showDirectoryPicker`, which is unsupported in Safari / iPadOS (and Firefox), leaving iPad users on browser-only IndexedDB unless paired with a desktop LAN server.
  - **Plain HTTP secure-context restrictions:** Because LAN sync runs over `http://`, `crypto.randomUUID`, Web Crypto hashing, and `navigator.clipboard.writeText()` are unavailable on iPad; the codebase maintains custom fallbacks (`src/lib/board/ids.ts`, `src/lib/board/hash.ts`, `src/lib/ui/clipboard.ts`), and any new browser API relying on secure contexts will silently fail on iPad.
  - **Touch / Apple Pencil heuristics:** `src/lib/board/input.ts` handles Safari-only `gesturestart`/`gesturechange` events, `getCoalescedEvents`/`getPredictedEvents` optional chaining, and iPadOS stylus detection (`isIPad()`).
  - **No WebKit E2E coverage:** `playwright.config.ts` tests default Chromium only; Safari/iPadOS quirks are not exercised in automated tests.
- Safe modification: Verify any canvas allocation, clipboard, crypto, or pointer-event change on Safari/WebKit over plain HTTP before shipping.

**Cross-Module Coupling Through `importBoards()` & `activeHost`:**
- Files: `src/lib/ui/diagram-import.ts` (`activeHost` singleton, line 139), `src/lib/board/library.ts` (`importBoards`), `src/lib/board/sync.ts`.
- Why fragile: `diagram-import.ts` stores a module-level mutable `activeHost` pointer set once by `clipboard.ts`, so calling `tryImportDiagram()` before clipboard initialization silently returns `false`. Similarly, `sync.ts` reuses `library.ts`'s user-facing `importBoards()` instead of a dedicated sync upsert API.
- Safe modification: Pass `PasteHost` explicitly or initialize deterministically at app mount; separate sync upsert logic from user file import.

## Scaling Limits

**Board & Object Counts:**
- Current capacity: `src/lib/board/validate.ts` allows up to `MOST = 100,000` objects per board, `300,000` numbers (`100,000` points) per ink stroke, `500` rows per plane/space/maps/table/cells, and `400,000` neural net weights.
- Limit: `Mounter.update()` (`src/lib/board/mounter.ts:138`) and `InkLayer.#strokesIn()` (`src/lib/board/ink-layer.ts:217`) iterate all board objects linearly on pan/zoom/tile repaint. Performance degrades noticeably once thousands of ink strokes or hundreds of cards coexist on one board.
- Scaling path: Add a spatial index (R-tree or uniform grid) for object culling and ink tile queries.

**File & Sync Payload Sizes:**
- Current capacity: Three mismatched limits exist: `sync_server.rs` (`30 MiB`), `src-tauri/src/lib.rs` (`50 MiB`), and `src/lib/board/library.ts` (`300 MiB`). `pictures.ts` rejects individual images over `60 MiB`.
- Limit: Embedded base64 data URIs inside `.board.json` inflate picture sizes by ~33%, causing boards with several large photos to exceed the 30 MiB sync cap while still saving locally.
- Scaling path: Align limits across client/desktop/sync and move binary pictures out of monolithic JSON into content-addressed blob endpoints (`/api/sync/picture/<hash>`).

**Export / Sync Memory Usage:**
- Current capacity: `sync_server.rs` reads the full request body into a contiguous `Vec<u8>` (up to 30 MiB), converts to `String`, and parses into `serde_json::Value`, temporarily consuming ~3–4× body size per concurrent upload.
- Limit: Several parallel large `PUT`s can spike desktop RAM by hundreds of megabytes.
- Scaling path: Enforce upload concurrency limits and stream directly to a temp file before parsing metadata.

## Dependencies at Risk

**`mermaid` (`^13.0.0`) & Large Dynamic Graph:**
- Risk: `mermaid` pulls in a large tree of sub-chunks across `dist/assets/` (contributing to the 204 `.js` files precached by `sw.js`). Runtime rendering requires a live DOM/SVG engine and must stay pinned with `securityLevel: 'strict'`.
- Files: `package.json`, `src/lib/ui/diagram-import.ts` (line 524).
- Impact: Slow offline service worker installation on mobile devices and heavy maintenance burden across major Mermaid versions.
- Migration plan: Exclude Mermaid chunks from eager install-time SW precaching and cache them lazily on first Mermaid paste.

**`svelte` (`^5.63.0`), `vite` (`^8.4.5`), `vitest` (`^5.1.2`), `typescript` (`^6.0.3`), `three` (`^0.188.0`), `@playwright/test` (`1.65.0`):**
- Risk: Repository tracks very recent major versions (including Vite 8 / Rolldown bundler config `rolldownOptions` in `vite.config.ts:24` and TypeScript 6). Ecosystem plugins (`svelte-check`, `@sveltejs/vite-plugin-svelte`) and bundler warnings need close monitoring on upgrades.
- Files: `package.json`, `vite.config.ts`, `tsconfig.json`.
- Impact: Breaking changes in minor updates or incompatibilities with browser tooling.
- Migration plan: Keep exact lockfile (`package-lock.json`) committed and run full CI checks (including E2E) on dependency bumps.

**`document.execCommand('copy')` Fallback (Deprecated API):**
- Risk: Used in `src/lib/ui/clipboard.ts` (lines 32, 66) because `navigator.clipboard.writeText()` requires HTTPS and fails over plain HTTP LAN sync.
- Files: `src/lib/ui/clipboard.ts`.
- Impact: Future browser deprecations could break copy/cut/paste on HTTP-served iPad sessions.
- Migration plan: Pair with optional self-signed/local HTTPS pairing mode or keep verified via Safari/WebKit testing.

## Missing Critical Features

**Safe Bidirectional Sync Merge & Tombstones:**
- Problem: No in-place board update on pull, no deletion tombstones, and no conflict UI when both devices edit the same board offline.
- Blocks: Reliable day-to-day desktop ↔ iPad workflows without duplicate boards or resurrected deletions.

**Authenticated Encrypted LAN Pairing:**
- Problem: LAN sync lacks session tokens, CORS restrictions, and transport encryption.
- Blocks: Safe use on shared university/cafe/office Wi-Fi networks.

**Cross-Browser Disk Backup Fallback:**
- Problem: Auto-save to a local folder only works in Tauri desktop or Chromium (`showDirectoryPicker`); iPad Safari and Firefox have no automated external backup path.
- Blocks: Automatic safety nets against browser IndexedDB eviction on iPadOS.

## Test Coverage Gaps

**Rust Backend (`src-tauri/src/`):**
- What's not tested: Zero unit or integration tests cover `sync_server.rs` (`safe_id`, `safe_name`, `read_request`, `list_board_meta`, `find_board_file`, `handle` REST routes, oversize body handling) or `lib.rs` (`validate_filename`, `autosave_write`, `autosave_delete`, `autosave_read_all`).
- Files: `src-tauri/src/sync_server.rs`, `src-tauri/src/lib.rs`.
- Risk: Security regressions, truncation bugs, race conditions, and Windows filename errors go undetected.
- Priority: **High**

**LAN Sync End-to-End Flow:**
- What's not tested: Only the pure `planSyncDiff()` helper is tested. `syncNow()`, `pullFromDesktopDisk()`, `initLanSync()`, and interaction with `importBoards()` have no tests — allowing the duplicate-board bug to ship unnoticed.
- Files: `src/lib/board/sync.ts`, `tests/unit/board/sync.test.ts`, `src/lib/board/library.ts`.
- Risk: Data duplication, resurrected deletions, and broken offline recovery.
- Priority: **High**

**SVG Sanitizer Bypass & Rasterization Edge Cases:**
- What's not tested: `tests/unit/ui/diagram-import.test.ts` tests only basic `<script>`, `onload=`, `onclick=`, and quoted `javascript:`. It does not test `<foreignObject>`, `<use>`, `<style>@import`, `data:text/html`, unquoted/slash-separated event handlers, entity-encoded URIs, or oversized base64 SVG payloads.
- Files: `src/lib/ui/diagram-import.ts`, `tests/unit/ui/diagram-import.test.ts`.
- Risk: XSS/SSRF risk if `sanitizeSvg()` output is ever rendered directly into DOM or by plugins.
- Priority: **High**

**Core Board Interaction & Persistence Modules:**
- What's not tested: 25 files in `src/lib/board/` have no matching unit test file (including `input.ts`, `ink-layer.ts`, `library.ts`, `pictures.ts`, `merge.ts`, `ideas.ts`, `vault.ts`, `codec.ts`, `hash.ts`, `ids.ts`, `past.ts`, `changes.ts`, `paper.ts`, `surface.ts`).
- Files: `src/lib/board/`.
- Risk: Subtle regressions in board import/export dedupe, picture garbage collection, ink tile invalidation, and touch/Apple Pencil gesture handling.
- Priority: **Medium**

**UI Components & Actions:**
- What's not tested: Only 2 unit test files exist under `tests/unit/ui/` (`diagram-import.test.ts`, `keys-platform.test.ts`). Complex modules like `Settings.svelte`, `actions.ts`, `clipboard.ts`, `Palette.svelte`, and `typist.ts` (1,562 lines) lack dedicated unit coverage.
- Files: `src/lib/ui/`, `tests/unit/ui/`.
- Risk: Broken keyboard shortcuts, clipboard edge cases over HTTP, and UI state regressions.
- Priority: **Medium**

**WebKit / iPadOS Browser Matrix:**
- What's not tested: `playwright.config.ts` executes the 12 E2E specs only against default Chromium; there is no WebKit project or touch/HTTP non-secure-context suite.
- Files: `playwright.config.ts`, `tests/e2e/`.
- Risk: Safari/iPadOS canvas memory failures, clipboard/crypto HTTP fallbacks, and Apple Pencil input regressions ship without CI detection.
- Priority: **Medium**

## Prioritized Remediation Recommendations

1. **P0 — Fix LAN Sync Duplication & Deletions:** Replace `importBoards()` calls in `src/lib/board/sync.ts` with an ID-preserving upsert helper in `src/lib/board/library.ts`, add deletion tombstones, pass the changed `id` through `sync-updated` to avoid full-folder reloads, and add integration tests covering pull/push/delete round-trips.
2. **P0 — Harden LAN Sync Server & Tauri IPC Boundaries:** Remove `Access-Control-Allow-Origin: *`, add per-session pairing-token auth, enforce socket timeouts and bounded worker threads, return `413` instead of truncating oversized payloads, validate board schemas on `PUT`, eliminate `.lock().unwrap()`, lock `dir` in Rust state, and define a strict CSP in `src-tauri/tauri.conf.json`.
3. **P1 — Replace Regex SVG Sanitizer:** Swap `sanitizeSvg()` in `src/lib/ui/diagram-import.ts` for a `DOMParser` allowlist sanitizer (or DOMPurify), cap decoded `data:image/svg+xml` length, and add bypass tests to `tests/unit/ui/diagram-import.test.ts`.
4. **P1 — Fix Bundle Splitting & Eager SW Precaching:** Extract `registerExampleShelf` out of `src/lib/examples/index.ts` so `src/lib/plugins/registry.ts` no longer pulls all built-in examples into `index-*.js`; remove the ineffective `import('./autosave')` in `src/lib/board/library.ts:88`; lazy-load `qrcode`/`Settings.svelte`; lower `chunkSizeWarningLimit`; and stop eagerly precaching optional Mermaid/`three` chunks in `scripts/offline/plugin.ts`.
5. **P1 — Align Versions & Expand CI:** Unify version source across `package.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, and `src/lib/plugins/registry.ts`; add `cargo test`, Rust unit tests for `sync_server.rs`/`lib.rs`, and a Playwright E2E + WebKit smoke job to `.github/workflows/ci.yml`.
6. **P2 — Improve Ink Scalability & Zoom Fidelity:** Add a spatial index to `InkLayer` and `stroke.ts` hit-testing, preserve >=2–3 coordinate decimals in `inkFrom()` regardless of draw zoom, and switch `Writer.make()` cache eviction to LRU.
7. **P2 — Decompose Largest Modules:** Break up `Settings.svelte` (1,356 lines), `typist.ts` (1,562 lines), `input.ts` (807 lines), and `diagram-import.ts` (618 lines), and add explicit trust-boundary documentation for `window.MathPlayground` plugins.

---

*Concerns audit: 2026-12-27*
