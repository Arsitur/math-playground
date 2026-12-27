# Project Research Summary

**Project:** Math Playground (`v0.1.0-beta.3`, commit `9234572`)  
**Domain:** Local-first infinite reactive math whiteboard (Svelte 5 + Vite 8 + Tauri 2 + iPadOS WebKit + LAN HTTP sync + plugin ecosystem)  
**Researched:** 2026-12-27  
**Confidence:** HIGH

## Executive Summary

Math Playground already ships an unusually deep, clean core at `v0.1.0-beta.3`: 11 live reactive object kinds plus `thread`, a pure-TS math/CAS/neural-net engine (`src/lib/math/`), 44 built-in examples in ephemeral `sandbox` mode, tiled ink rendering, Apple Pencil palm-rejected gestures, a fault-isolated `window.MathPlayground` plugin hook, and a Tauri 2 desktop wrapper with an embedded Rust LAN HTTP server. Reaching `v1.0` is **not** about inventing new object types or chasing cloud SaaS complexity — it is about hardening data trust, security, offline/iPad ergonomics, and modular architecture around the local-first promise already in production.

Across all four research tracks, the strongest strategic recommendation is **surgical hardening on the existing zero-bloat stack**. Keep Svelte 5, TypeScript 6, Vite 8 (Rolldown), Tauri 2, the single shared `THREE.WebGLRenderer`, pure `Cell<T>` board modules, and the raw `std::net::TcpListener` HTTP server rather than churning frameworks or introducing heavy dependencies (`axum`, `vite-plugin-pwa`, `tesseract.js`, `tone`, or extra WebGL contexts). Add only targeted, high-leverage crates/packages where rolling your own is risky: `local-ip-address`, `getrandom`, and `subtle` in Rust for offline IP discovery and constant-time pairing auth, plus `dompurify` (~11.9 KB gzip) for safe SVG sanitization. Everything else — tombstones, ID-preserving upsert, spatial hashing, LRU eviction, `@media print` PDF export, WebGL2 complex domain coloring, Web Audio `PeriodicWave` sonification, and the zero-key Lasso → AI snapshot handoff — builds directly on existing repo primitives.

The highest-severity risks sit in **LAN sync data integrity and local/desktop security**, followed closely by **iPadOS WebKit memory/storage limits** and **bundle/version hygiene**. Today, sync pulls create duplicate boards via `importBoards()`, deletions resurrect on the next 5-second poll, bodies > 30 MiB are silently truncated, wildcard CORS and missing pairing auth expose boards on shared Wi-Fi, Tauri runs with `csp: null` and unrestricted `dir` IPC, `sanitizeSvg()` uses bypassable regex stripping, and `painter.ts` omits `event.preventDefault()` on `webglcontextlost`. Addressing these P0/P1 defects before layering Lasso AI, plugins, or native iPadOS scaffolding gives v1.0 a rock-solid, trustworthy foundation while keeping installers tiny and offline boot fast on iPad.

## Key Findings

### Stack Strategy (`STACK.md`)

Do not churn the existing core stack (`svelte ^5.63.0`, `typescript ^6.0.3`, `vite ^8.4.5`, `tauri 2`, `three ^0.188.0`, `mathlive ^0.111.4`, `prosemirror`, `perfect-freehand ^1.2.3`, `mermaid ^13.0.0`, `qrcode ^1.5.4`, `idb-keyval ^6.3.0`, `vitest ^5.1.2`, `playwright 1.65.0`). Make only surgical additions:

- **Rust LAN server (`src-tauri/Cargo.toml`):** Keep zero-dep `std::net::TcpListener` (only 5 API routes + static assets) hardened with socket timeouts, bounded workers, lock-poison recovery, and `413`/`409` responses. Add **`local-ip-address` `0.6.13`** (reliable offline NIC enumeration, filtering loopback/link-local/WSL/Docker), **`getrandom` `0.4.4`** + **`subtle` `2.6.1`** (CSPRNG pairing token + constant-time compare). Avoid `tiny_http` (stalled upstream) and `axum` (overkill until WebSockets or binary blob streaming land).
- **SVG sanitization:** Recommend **`dompurify`** (~11.9 KB gzip, SVG profile + forbidden tags + `#`-only `href` hook + decoded byte cap) over regex stripping and over a custom `DOMParser` walker (viable zero-dep fallback, but harder to defend against mXSS/namespace quirks).
- **Bundle splitting & SW:** Use **Vite 8 / Rolldown `build.rolldownOptions.output.codeSplitting.groups`** and extend the existing 104-line `scripts/offline/plugin.ts` + `worker.js` with core-only precache + concurrency limit (4–6) + runtime caching for Mermaid/`three`. Do **not** adopt `vite-plugin-pwa`/Workbox.
- **Study outputs (zero new core deps):** Use native **CSS `@media print` + `window.print()`** (vector strokes, selectable math, zero bloat; keep lazy `jspdf` + `svg2pdf.js` ~380 KB gz only as an optional fallback if direct download is needed; skip `pdf-lib` for SVG trees). Reuse the **single shared `THREE.WebGLRenderer`** (`painter.ts`) with a GLSL3 `RawShaderMaterial` for complex domain coloring. Use native **Web Audio API (`PeriodicWave`)** instead of Tone.js.
- **Handwriting Lasso → AI:** Default to **zero-cost offscreen PNG snapshot + copy-prompt card** feeding the existing `Ctrl+V` importer. Optionally add a ~2 KB pluggable REST adapter for BYO-key vision APIs or local **Ollama/LM Studio**. **Do NOT bundle `tesseract.js`** (~9–10 MB WASM/data, poor handwriting & 2D math accuracy).
- **Native iPadOS (later track):** Custom ~60-line Swift Tauri 2 plugin attaching `UIPencilInteraction` to `WKWebView` + `UIFileSharingEnabled` / `LSSupportsOpeningDocumentsInPlace` in `Info.plist` (Files app export for free before iCloud entitlements).
- **Version hygiene:** Derive `APP_VERSION` from `package.json` via Vite `define`; keep `src-tauri/tauri.conf.json` strictly numeric and **monotonically increasing** (never downgrade `0.1.2` → `0.1.0`) because WiX MSI rejects prerelease suffixes like `-beta.3`.

### Feature Strategy (`FEATURES.md`)

Getting to `v1.0` prioritizes trust, polish, and workflow completion over adding new canvas object kinds.

**Must have (Table Stakes for v1.0):**
- **PC ↔ iPad Sync UX:** ID-preserving upsert, deletion tombstones, per-session QR pairing token + regenerate control + CORS lock, offline LAN IP discovery, subtle top-bar sync status pill, visibility-aware exponential-backoff polling, manual **Resolve conflict** choice modal (Keep PC / Keep iPad / Keep both), and plain-HTTP pairing hints.
- **`impeccable` UI Polish Bar:** Raise `--faint` text contrast from failing `3.00–3.29:1` to WCAG AA `>= 4.5:1` (or reserve strictly for decorative glyphs), expand all `@media (pointer: coarse)` targets in `Settings.svelte` and `TopLeft.svelte` pills to `>= 44×44px`, tighten keyboard navigation/focus trapping, and support deep-linking straight to Settings sections from status pills/toasts.
- **Community Plugin Ecosystem v1:** Strict manifest schema + validation, async `setup()` rejection rollback + runtime `try/catch` around `command.run`/`when`/`importer.match`/`import`, enable/disable & remove UI in `Settings → Plugins`, explicit local loader UI with one-time trust warning, updated `docs/PLUGINS.md` (currently stale at `0.1.0-beta.1` / `42` examples) + 3 starter templates.
- **Handwriting Lasso → AI Diagram v1:** Freehand Lasso selection tool, tight light-paper PNG snapshot preview modal with target format picker (`math-playground/diagram` / `LaTeX` / `Mermaid`), zero-key **Copy image + prompt** flow, and Undo-safe **place beside** behavior (never destroy raw handwriting).
- **Lightweight Board Organization:** Flat grid by default, optional `pinned?: boolean` boards, optional `tags?: string[]` (filter bar hidden until >= 1 board has a tag), and tag-aware fuzzy search — all `BoardFile.v = 1` backward-compatible.
- **Printable PDF Worksheet Export:** Light-paper `@media print` mode (Current view / auto-tiled A4/Letter pages) hiding floating chrome and snapshotting WebGL cards right before print.

**Should have (Differentiators — v1.0 bonus or v1.1):**
- Pluggable BYO-key / local Ollama vision converter on top of Lasso snapshot (plus direct LaTeX → live `note` insertion).
- GPU complex domain coloring mode reusing `painter.ts` + 2–3 showcase examples.
- Opt-in Web Audio **Listen (`▶`)** button for Fourier/wave rows (lighting up `waves.ts` examples).
- Apple Pencil hover preview ring on `over` canvas.
- Plugin hook for contextual `SelectionBar` / Lasso actions, plus Settings fuzzy search bar.
- Native iPadOS app extras (Files/AirDrop `.board.json` Open-In, `UIPencilInteraction` double-tap, iCloud Drive backup folder).
- Optional SSE push updates to replace 5s polling and per-board "Local only" sync opt-out.

**Defer / Anti-Features (Explicitly Out of Scope):**
- SaaS cloud relay, accounts, subscriptions, or mandatory AI API keys / telemetry.
- Real-time Google-Docs-style CRDT multiplayer.
- Hosted plugin marketplace, auto-executing remote plugin URLs, or WASM/iframe plugin sandboxes.
- Bundling 500 MB+ local OCR models or `tesseract.js`.
- Deep nested folders, Notion-style workspaces, full `pdf.js` annotation editor, or DAW audio suites.
- Spawning extra WebGL contexts per complex-plane card.

### Architecture Approach (`ARCHITECTURE.md`)

All designs preserve five non-negotiable codebase invariants: single immutable `BoardStore` (`BoardFile.v = 1` + `MIGRATIONS`), runes-free `Cell<T>` inside plain `.ts` engine classes (Node-testable in Vitest), pure DOM-free `src/lib/math/`, single shared `THREE.WebGLRenderer` (`painter.ts`), and plain-HTTP iPad compatibility.

**Major components & modularization targets:**
1. **Sync v2 pipeline (`sync.ts`, `library.ts`, `tombstones.ts`, `sync_server.rs`, `lib.rs`):** Decouple sync ingestion (`upsertSyncedBoard`, never calling `importBoards()`) from user imports. Add `.tombstones.json` + IndexedDB `tombstone/<id>` records, `SyncUpdatedEvent { id, op, changed }` emitted on both `PUT` and `DELETE`, O(1) `autosave_read_one(id)`, Rust-owned `ApprovedDir` state (removing arbitrary `dir: String` from IPC commands), per-ID write mutex + unique `.tmp` filename, and `409 Conflict` handling with non-destructive conflict copies.
   - *Canonical pairing auth decision (reconciling `STACK.md` & `ARCHITECTURE.md`):* Embed the random token in the QR **URL fragment** (`#sync=<token>`), strip immediately into `sessionStorage`, and send via a custom header (`X-Sync-Token`) checked in constant time — immune to referer leaks, log leaks, and cross-origin CSRF.
2. **Hot-spot modularization (one PR/plan per split):**
   - `Settings.svelte` (1,356 lines) → `src/lib/ui/settings/` (`settings.css` + 7 focused section components), lazy-loaded from `App.svelte` with `qrcode` dynamically imported inside `ConnectSection.svelte`.
   - `diagram-import.ts` (618 lines) → `src/lib/ui/diagram/` (`types.ts`, `fence.ts`, `sanitize-svg.ts`, `rasterize.ts`, `build-spec.ts`, `builtins.ts`, `registry.ts`) behind a thin compatibility barrel.
   - `input.ts` (807 lines) → `src/lib/board/input/` (`contacts.ts`, `gestures.ts`, `inertia.ts`) keeping `input.ts` as a ~300-line listener router.
   - Bundle-split unblockers: extract `src/lib/examples/shelves.ts` (stops `plugins/registry.ts` from pulling all 44 examples into `index-*.js`) and replace `void import('./autosave')` in `library.ts:88` with an `onBoardDeleted` hook registered by `initAutoSave()`.
3. **Hardened Plugin v1 (`src/lib/plugins/`):** Add pure `manifest.ts` validator, async `setup()` lifecycle with mid-flight abort/rollback, locked post-dispose `api`, runtime `try/catch` wrappers on all plugin callbacks, and `pluginsRev` (`Cell<number>`) reactivity. Document explicitly that plugins are **trusted same-realm scripts**, not sandboxed extensions.
4. **Spatial Index & Math/Ink Runtime (`spatial-grid.ts`, `ink-layer.ts`, `builder.ts`, `code.ts`):** Pure ~130-line uniform hash `SpatialGrid(256)` with `overflow` bucket for oversized objects, wired into `InkLayer`, `hit.ts`, `EraserTool`, and `Mounter` (preserving z-order via sparse index map). Raise `inkFrom()` coordinate precision floor to `>= 3` decimal digits (keep `pts` lossless; simplify only cached `roughSpines`). Replace `factories.clear()` in `Writer.make()` with an O(1) ES `Map` LRU cap (`MAX_FACTORIES = 2000`).
5. **Lasso → AI Pipeline (`src/lib/ui/ai/`):** Offscreen crop bounded to `MAX_CROP_EDGE = 2048` px reusing `paintInk()`, pluggable `SketchConverter` registry (`clipboard-prompt` default + opt-in `byo-key` / `local`), routing all output straight through `tryImportDiagram()` inside a single undoable `Gesture` guarded by `board.id === homeBoardId`.

### Critical Pitfalls (`PITFALLS.md`)

1. **LAN sync duplicate loop & resurrected deletions (#1, #2, #9):** Calling `importBoards()` mints a new ID and overwrites `changed: Date.now()` on every single-board pull; missing tombstones resurrect deletes on the next 5s poll; `100 ms` clock-skew tolerance lets a faster clock silently clobber newer edits. *Prevention:* Dedicated `upsertSyncedBoard()` + tombstones + `If-Match`/`changed` `409` conflict copies + `sync-updated` on `DELETE` + full round-trip integration tests.
2. **LAN HTTP & Tauri desktop security exposure (#3, #4, #5):** `Access-Control-Allow-Origin: *`, zero auth, `csp: null`, arbitrary `dir: String` IPC, regex `sanitizeSvg()`, and same-realm plugins create a full escalation path from pasted SVG or rogue website to desktop filesystem compromise. *Prevention:* Drop wildcard CORS, require `X-Sync-Token` + `Origin == Host`, move autosave path to Rust `ApprovedDir`, set explicit CSP (gracefully falling back to `speed.on = false` if `new Function` is blocked by CSP), switch `sanitizeSvg()` to `dompurify` + byte cap, and keep `{@html}` strictly off raw/AI/plugin strings.
3. **Silent > 30 MiB truncation & size-cap drift (#6, #18):** `read_request` clamps `Content-Length` with `.min(MAX_BODY_BYTES)` returning bogus `400 invalid json`; 4 modules hardcode incompatible caps (30 / 50 / 60 / 300 MiB). *Prevention:* Return `413` immediately (align `sync_server.rs` & `lib.rs` at 50 MiB); long-term, move pictures out of monolithic base64 `.board.json` to `/api/sync/picture/<hash>` before enabling multi-page PDF import.
4. **iPadOS WebKit canvas memory & unrecoverable WebGL loss (#7, #14, #15):** `painter.ts:112` omits `event.preventDefault()` on `webglcontextlost` (permanently killing all 3D cards after backgrounding); `#makeRoom()` expands to `max(w) × max(h)` square buffers; `Canvas.svelte:68` multiplies `MOST = 8e6` by `1.6` (12.8M px); Safari purges regular-tab IndexedDB after 7 days; dropped `pointercancel` leaves ghost contacts. *Prevention:* Add `preventDefault()`, exact `(w, h)` resize, tighter iPad `MOST` cap, Home Screen PWA guidance (on stable HTTPS, not volatile DHCP LAN IPs), `QuotaExceededError` handling, and stale-contact cleanup + WebKit E2E smoke tests.
5. **Cross-platform packaging & missed plain-HTTP traps (#8, #10, #11, #12, #13, #19, #20):** WiX MSI rejects `-beta.3`; `Settings.svelte:135,222` call `navigator.clipboard.writeText()` directly (broken on HTTP iPads); `CON`/`NUL` reserved names aren't checked and TS/Rust sanitize paths differently; `lib.rs` runs `xdg-open` under `#[cfg(all(unix, not(target_os = "macos")))]` (breaks on iOS); BYO API keys in `localStorage` leak to same-realm plugins. *Prevention:* Single `package.json` version source + monotonic MSI rule, route all clipboard calls through `src/lib/ui/clipboard.ts`, unify NFC + reserved-name filename rules with shared test vectors, gate desktop Rust commands with `#[cfg(desktop)]`, and store desktop BYO keys in OS keychain (session memory default on web).

## Implications for Roadmap

Suggested **7-phase sequence** grouping the P0/P1 trust core (**MVP-to-v1.0 Core**) cleanly ahead of optional P2 differentiators and Apple-signing-gated native iPadOS work:

### Phase 1: Sync v2 Reliability, Security & Tauri Hardening (P0 — Core Slice)
**Rationale:** Fixes active data-loss bugs (duplicate loops, resurrected deletes, silent truncation) and critical LAN/IPC security flaws before any new feature writes or syncs more data.  
**Delivers:** `tombstones.ts` + `upsertSyncedBoard()` + `autosave_read_one` + `SyncUpdatedEvent` on `PUT`/`DELETE`; `ApprovedDir` Rust state + `autosave_choose_folder`; `local-ip-address` offline IP detection; `getrandom`/`subtle` pairing token (`#sync=<token>` → `X-Sync-Token`), strict CORS/Origin lock, `413` (50 MiB aligned), `409 Conflict` with keep-both copy UX, socket timeouts, worker cap, lock-poison recovery, unique `.tmp` + per-ID mutex; canonical filename sanitization (NFC + Windows reserved names) shared by TS & Rust; visibility-aware backoff polling + top-bar sync status pill; Rust `cargo test` + full sync round-trip integration tests.  
**Addresses:** Sync UX table stakes (upsert, tombstones, pairing token, regenerate button, offline IP, status pill, conflict modal, plain-HTTP helper).  
**Avoids:** Pitfalls #1, #2, #3, #4 (IPC side), #6, #9, #10, #12, #22, #23, #24.

### Phase 2: Security, Bundle Splitting, Version Hygiene & CI Expansion (P1 — Core Slice)
**Rationale:** Eliminates remaining XSS/CSP gaps, slashes cold-load bundle size for iPad Wi-Fi, stops version drift, and adds automated safety nets (`cargo test`, Playwright E2E, WebKit smoke) before refactoring large UI modules.  
**Delivers:** `diagram-import.ts` → `src/lib/ui/diagram/` with `dompurify` SVG allowlist + decoded byte cap + adversarial XSS tests; explicit Tauri CSP with `speed.on = false` fallback for `new Function`; `package.json` → Vite `define` `APP_VERSION` + CI monotonic WiX MSI check; `src/lib/examples/shelves.ts` split + `library.ts` `onBoardDeleted` hook (kills `[INEFFECTIVE_DYNAMIC_IMPORT]`); Rolldown `codeSplitting.groups` + lowered `chunkSizeWarningLimit`; core-only SW precache (concurrency 4–6) + runtime cache for Mermaid/`three`; CI expansion (`cargo test`, Playwright E2E, WebKit smoke).  
**Addresses:** Fast iPad boot, safe AI/SVG paste pipeline, build/release integrity.  
**Avoids:** Pitfalls #4 (CSP vs `new Function`), #5, #8, #16, #17, #21.

### Phase 3: Hot-Spot Modularization, WebGL/Touch Fixes & `impeccable` Polish (P1 — Core Slice)
**Rationale:** Decomposes `Settings.svelte` (1,356 lines) and `input.ts` (807 lines) while applying concrete UI audit fixes and fixing iPad WebKit stability bugs, creating clean surfaces for Plugins v1 and Lasso AI.  
**Delivers:** `Settings.svelte` → `src/lib/ui/settings/` (lazy-loaded, dynamic `qrcode`, fixed HTTP-safe clipboard calls at lines 135/222, deep-link tab jumps); `input.ts` → `src/lib/board/input/` (`contacts.ts`, `gestures.ts`, `inertia.ts`) + stale-contact cleanup on `pointercancel`/`blur`/`visibilitychange` + palm-pinch cooldown; `painter.ts` `event.preventDefault()` on `webglcontextlost` + exact `(w, h)` resize + tighter iPad `MOST` budget + `QuotaExceededError` toast; `impeccable` audit fixes (`--faint` AA contrast >= 4.5:1, `>= 44×44px` coarse-pointer targets in `Settings.svelte` & `TopLeft.svelte`, keyboard nav/focus traps).  
**Addresses:** All `impeccable` UI polish table stakes, plain-HTTP copy parity, reliable iPad 3D/touch UX.  
**Avoids:** Pitfalls #7, #11, #14, #15.

### Phase 4: Community Plugin Ecosystem v1 (P1 — Core Slice)
**Rationale:** Builds directly on Phase 2's single-source `APP_VERSION` / `shelves.ts` and Phase 3's modular `PluginsSection.svelte` to make community plugins safe, toggleable, and documented for v1.0.  
**Delivers:** `src/lib/plugins/manifest.ts` strict schema validator; async `setup()` rejection rollback + mid-flight abort + post-dispose `api` lock; runtime `try/catch` isolation around `command.run`, `command.when`, `importer.match`, `importer.import`, `example.draw`; explicit `PasteHost` initialization; `Settings → Plugins` enable/disable `Switch`, remove button, local loader UI with one-time trust warning; updated `docs/PLUGINS.md` (dynamic version, 44 examples, explicit same-realm trust boundary) + 3 starter templates + CI typecheck for example plugin.  
**Addresses:** Plugin Ecosystem v1 table stakes (+ optional `SelectionBar` plugin action hook).  
**Avoids:** Pitfalls #5 (plugin trust clarity), #20.

### Phase 5: Performance Scaling, Lightweight Org & Print Export (P1/P2 — v1.0 Polish Slice)
**Rationale:** Independent, low-risk quality upgrades that finish the core v1.0 study experience without touching external signing or AI providers.  
**Delivers:** Pure `SpatialGrid(256)` (`src/lib/board/spatial-grid.ts`) wired into `InkLayer`, `hit.ts`, `EraserTool`, `Mounter` (preserving z-order); `inkFrom()` precision floor `>= 3` digits (lossless `pts`); `Writer.make()` ES `Map` LRU (`MAX_FACTORIES = 2000`); optional `pinned?: boolean` + `tags?: string[]` (`BoardFile.v = 1` compatible, hidden filter bar when unused, tag-aware fuzzy search); light-paper `@media print` / tiled PDF worksheet export with pre-print WebGL snapshot.  
**Addresses:** Optional board organization + Printable PDF worksheet export table stakes + 10k-stroke responsiveness.  
**Avoids:** Pitfalls #18 (bounded/sequential page export, no full-board canvas), #25.

### Phase 6: Handwriting Lasso → AI Diagram Pipeline (P2 — Post-Core / v1.0 Bonus)
**Rationale:** Depends on Phase 2's safe `src/lib/ui/diagram/` + `dompurify` pipeline and Phase 3's modular `input/` + `Settings` surfaces. Ships usable zero-key value immediately; BYO-key/local adapters are strictly opt-in.  
**Delivers:** Freehand `LassoTool` registered in `src/lib/board/tools/`; `MAX_CROP_EDGE = 2048` offscreen PNG cropper reusing `paintInk()` (light-paper forced for OCR); preview modal with target format picker (`math-playground/diagram` / `LaTeX` / `Mermaid`); default zero-key `clipboard-prompt` converter (with HTTP-safe iPad handoff modal); Undo-safe beside placement inside single `Gesture`; optional opt-in `byo-key` / local Ollama adapters (desktop OS keychain, web session-memory default, `AbortController` + cancel + `board.id === home` guard).  
**Addresses:** Handwriting Lasso → AI Diagram v1 table stakes + optional direct LaTeX / BYO-key differentiators.  
**Avoids:** Pitfalls #5 (untrusted AI output), #11 (HTTP clipboard), #19 (privacy, key theft, stale-board insertion).

### Phase 7: Study Intuition Lenses & Native iPadOS Groundwork (P2 — Optional / Separate Signing Track)
**Rationale:** Keeps high-value differentiators and Apple-Developer-account-gated iOS builds from blocking the core `v1.0` web/desktop release.  
**Delivers (independent sub-tracks):**
- *7A — Study Lenses (zero deps, web + desktop):* GLSL3 `RawShaderMaterial` complex domain coloring inside shared `painter.ts` (+ 2–3 showcase examples); opt-in Web Audio `PeriodicWave` Fourier/wave **Listen (`▶`)** button with safety gain limiter; Apple Pencil hover preview ring.
- *7B — Native iPadOS App Groundwork (requires macOS + Xcode + signing):* Gate desktop Rust commands (`xdg-open`, `sync_server_*`, `autosave_open_folder`) with `#[cfg(desktop)]`; `tauri ios init` + `Info.plist` (`NSLocalNetworkUsageDescription`, `UIFileSharingEnabled`, `LSSupportsOpeningDocumentsInPlace`, `.board.json` UTI); ~60-line Swift `UIPencilInteraction` double-tap/squeeze plugin; iCloud Drive entitlement & backup folder integration.  
**Addresses:** GPU domain coloring, Web Audio sonification, native iPadOS UX expectations.  
**Avoids:** Pitfalls #7 (reuses shared `painter.ts`), #13 (`#[cfg(desktop)]`, signing, plist), #14 (Files/iCloud backup).

### Phase Ordering Rationale

- **Phases 1–5 form the recommended v1.0 release bar:** data integrity, security, offline bundle speed, iPad touch/WebGL reliability, WCAG/touch polish, hardened plugins, 10k-stroke scaling, flat+optional organization, and vector PDF print export — zero Apple signing or AI API dependencies.
- **Phase 6 layers cleanly onto Phase 2 + 3:** Lasso AI produces untrusted diagram/SVG/LaTeX output, so `dompurify` + modular `diagram/` + HTTP-safe clipboard + modular `Settings` must exist first.
- **Phase 7 is decoupled by external gates:** GPU domain coloring and Web Audio are pure bonus polish; native iPadOS is gated by macOS/Xcode/Apple Developer signing and should never hold up desktop/web v1.0.

### Research Flags

- **Needs deeper research / spike during planning:**
  - **Phase 1 (Conflict UX + `local-ip-address` multi-NIC behavior):** Confirm exact multi-adapter UI (Wi-Fi vs Ethernet vs WSL/Docker/Tailscale) on Windows 11 and whether `If-Match`/`changed` needs a per-board monotonic counter (`mark`) instead of wall-clock `changed` for skewed RTC devices.
  - **Phase 2 (Tauri CSP + MathLive / Mermaid / WebGL compatibility):** Test the exact `Content-Security-Policy` directive against MathLive fonts/audio, Mermaid strict SVG rendering, `data:`/`blob:` images, and LAN `http://` sync fetches.
  - **Phase 6 (BYO-key vision storage & prompt format):** Validate desktop OS keychain crate choice (`keyring` vs `tauri-plugin-stronghold`) and prompt accuracy across 2–3 vision models for `math-playground/diagram` JSON.
  - **Phase 7B (Tauri 2 iOS + iCloud ubiquity):** Verify maintenance status of `tauri-plugin-icloud-container` vs writing a minimal in-house Swift `NSFileCoordinator` bridge, plus exact `UIPencilInteraction` iPadOS 17.5+ squeeze API availability.
- **Standard patterns (can skip `--research-phase`):**
  - **Phase 3:** Component splitting, `event.preventDefault()`, WCAG contrast & `44px` coarse-pointer CSS rules are well-specified directly from repo audit.
  - **Phase 4:** Manifest validation, async rollback, `try/catch` wrapping, and `docs/PLUGINS.md` updates follow standard TS lifecycle patterns.
  - **Phase 5:** `SpatialGrid(256)`, `digits >= 3`, ES `Map` LRU, optional `Card` fields, and `@media print` stylesheet are fully specified.
  - **Phase 7A:** Extending existing `painter.ts` GLSL3 `RawShaderMaterial` and native Web Audio `PeriodicWave` use well-documented APIs.

## Confidence Assessment

| Area | Confidence | Notes |
|------|------------|-------|
| Stack | HIGH | Baseline verified directly in `package.json`/`Cargo.toml`; crates (`local-ip-address`, `getrandom`, `subtle`) and JS sizes (`dompurify`, `jspdf`, `svg2pdf.js`) checked against registries; Rolldown `codeSplitting` verified for Vite 8. |
| Features | HIGH | All gaps tied to live files & measured contrast (`tokens.css`); clear separation between Table Stakes, Differentiators, and Anti-Features aligned with `PROJECT.md`. |
| Architecture | HIGH | Every module boundary, line number, bug root cause, and non-negotiable invariant (`Cell<T>`, pure `math/`, shared `painter.ts`, `BoardFile.v = 1`) verified directly in source. |
| Pitfalls | HIGH | 25 repo-grounded pitfalls cross-checked against actual code; platform limits (WiX MSI numeric versions, WebKit 7-day ITP eviction, WebGL context caps) confirmed via official docs. |

**Overall confidence:** HIGH

### Gaps to Address

- **Long-term binary blob sync (> 50 MiB boards):** Moving images out of base64 `.board.json` to `/api/sync/picture/<hash>` is deferred beyond Phase 1, so very large image-heavy boards will hit the aligned `413` cap until that follow-up lands (and before any future PDF *import* feature).
- **Real hardware iPadOS QA:** CI currently runs Chromium only; WebKit Playwright smoke tests help in Phase 2, but real Apple Pencil palm/hover/Scribble/Jetsam memory testing still requires an actual iPad pass.
- **Tauri macOS code signing / notarization:** `.github/workflows/release.yml` currently builds unsigned universal macOS bundles; document `xattr -cr` workaround until Apple Developer ID secrets are provisioned (same account unlocks Phase 7B iOS).
- **`jspdf` + `svg2pdf.js` vs `@media print` in Tauri WebView:** Verify WebGL canvas pre-print PNG snapshotting and `window.print()` fidelity on Windows WebView2 and macOS/iPadOS WKWebView during Phase 5 before deciding whether lazy `jspdf` fallback is needed.
- **Unused ProseMirror deps:** Confirm whether `prosemirror-history` (`^1.5.3`) and `prosemirror-inputrules` (`^1.7.0`) are genuinely unused before removing them in Phase 2.

## Open Questions & Decisions

1. **SVG sanitizer dependency vs zero-dep walker:** Approve adding `dompurify` (~11.9 KB gz, recommended) or stay strictly zero-new-JS-deps with a `DOMParser` allowlist walker?
2. **Version numbering for next release:** Because `src-tauri/tauri.conf.json` is already `0.1.2` (numeric MSI), confirm the monotonic mapping (e.g., next beta = `0.1.3` numeric while `package.json` = `0.1.0-beta.4`, OR bump both to `0.2.0` / `1.0.0-rc.1` → `0.9.x` / `1.0.0`).
3. **Sync conflict default when editing offline:** In Phase 1, should automatic sync create a `"<name> (conflict copy)"` immediately on `409` (zero data loss, zero blocking modal) and *optionally* let users pick/clean up in a Resolve dialog, or block on the modal first?
4. **Desktop BYO-key storage (Phase 6):** Use `keyring` crate (OS credential vault) or `tauri-plugin-stronghold` — and keep web strictly session-memory by default?
5. **v1.0 release boundary vs native iPadOS:** Confirm shipping **v1.0** on Web/PWA + Windows/macOS/Linux Desktop + LAN-paired iPad (Phases 1–5, optionally 6 & 7A) while tracking **Phase 7B (Native iPadOS App Store)** as its own post-v1.0 milestone once Xcode/Apple Developer signing is ready.

## Sources

### Research Outputs Synthesized
- `.planning/PROJECT.md`
- `.planning/research/STACK.md`
- `.planning/research/FEATURES.md`
- `.planning/research/ARCHITECTURE.md`
- `.planning/research/PITFALLS.md`

### Key Repo Files Referenced Across Research (commit `9234572`)
- **Planning & CI:** `.planning/codebase/ARCHITECTURE.md`, `.planning/codebase/CONCERNS.md`, `.planning/codebase/STACK.md`, `.planning/codebase/TESTING.md`, `.github/workflows/release.yml`, `package.json`, `vite.config.ts`, `docs/PLUGINS.md`, `docs/plugins/example-plugin.ts`, `scripts/offline/plugin.ts`, `scripts/offline/worker.js`
- **Tauri / Rust:** `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `src-tauri/capabilities/default.json`, `src-tauri/src/lib.rs`, `src-tauri/src/sync_server.rs`
- **Board / Sync / Persistence:** `src/lib/board/sync.ts`, `src/lib/board/library.ts`, `src/lib/board/autosave.ts`, `src/lib/board/exchange.ts`, `src/lib/board/persist.ts`, `src/lib/board/vault.ts`, `src/lib/board/pictures.ts`, `src/lib/board/ids.ts`, `src/lib/board/hash.ts`, `src/lib/board/validate.ts`, `src/lib/board/cell.ts`, `src/lib/board/input.ts`, `src/lib/board/ink-layer.ts`, `src/lib/board/hit.ts`, `src/lib/board/tools/eraser.ts`, `src/lib/board/tools/select.ts`, `src/lib/board/Canvas.svelte`
- **Math / Objects / Examples / Plugins:** `src/lib/math/eval/code.ts`, `src/lib/objects/ink/builder.ts`, `src/lib/objects/ink/stroke.ts`, `src/lib/objects/space/card/painter.ts`, `src/lib/objects/space/stage.svelte.ts`, `src/lib/examples/index.ts`, `src/lib/examples/open.ts`, `src/lib/examples/user.ts`, `src/lib/examples/waves.ts`, `src/lib/plugins/registry.ts`, `src/lib/plugins/types.ts`
- **UI & Theme:** `src/App.svelte`, `src/lib/theme/tokens.css`, `src/lib/ui/Settings.svelte`, `src/lib/ui/diagram-import.ts`, `src/lib/ui/clipboard.ts`, `src/lib/ui/commands.ts`, `src/lib/ui/Boards.svelte`, `src/lib/ui/Library.svelte`, `src/lib/ui/TopLeft.svelte`, `src/lib/ui/Zoom.svelte`, `src/lib/ui/History.svelte`, `src/lib/ui/SelectionBar.svelte`

### External References (Summarized via `STACK.md` & `PITFALLS.md`)
- crates.io / docs.rs: `local-ip-address` (`0.6.13`), `getrandom` (`0.4.4`), `subtle` (`2.6.1`), `tiny_http` (`0.12.0`)
- JS bundle & platform docs: `dompurify`, `jspdf`, `svg2pdf.js`, `pdf-lib`, Vite 8 / Rolldown `codeSplitting`, Tauri 2 / WiX MSI numeric version rules, Tauri 2 iOS plugin development, Apple `UIPencilInteraction` & `UIFileSharingEnabled`, WebKit 7-day ITP storage eviction docs

---
*Research completed: 2026-12-27*  
*Ready for roadmap: yes*
