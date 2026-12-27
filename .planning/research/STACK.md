# Technology Stack — v1.0 Recommendations

**Project:** Math Playground (`v0.1.0-beta.3`, commit `9234572`)
**Researched:** 2026-12-27
**Mode:** Brownfield ecosystem & stack recommendations (v1.0 milestone)

## Existing Baseline (Do Not Churn)

Keep the shipped core stack intact — all versions verified in `package.json`, `src-tauri/Cargo.toml`, and `.planning/codebase/STACK.md`:

| Layer | Technology | Current Version | Key Files |
|-------|------------|-----------------|-----------|
| Frontend UI | Svelte (runes) | `^5.63.0` | `src/App.svelte`, `src/lib/` |
| Language | TypeScript | `^6.0.3` | `tsconfig.json`, `src/`, `tests/` |
| Bundler | Vite (Rolldown) | `^8.4.5` | `vite.config.ts`, `scripts/offline/plugin.ts` |
| Desktop Shell | Tauri + dialog plugin | `2` (`@tauri-apps/api` `^2.13.0`, `@tauri-apps/plugin-dialog` `^2.9.0`) | `src-tauri/Cargo.toml`, `src-tauri/src/lib.rs` |
| 3D / WebGL2 | Three.js (GLSL3 `RawShaderMaterial`) | `^0.188.0` | `src/lib/objects/space/card/painter.ts`, `shaders.ts` |
| Math Input | MathLive | `^0.111.4` | `src/lib/ui/math/render.ts`, `field.ts` |
| Rich Text | ProseMirror (`state`/`view`/`model`/`commands`/`keymap`/`schema-list`) | `1.26`–`1.45` | `src/lib/objects/note/editing.ts` |
| Ink Outlines | `perfect-freehand` | `^1.2.3` | `src/lib/objects/ink/stroke.ts` |
| Diagrams / QR | `mermaid` `^13.0.0`, `qrcode` `^1.5.4` | — | `src/lib/ui/diagram-import.ts`, `src/lib/ui/Settings.svelte` |
| Storage | `idb-keyval` | `^6.3.0` | `src/lib/board/vault.ts`, `src/lib/board/autosave.ts` |
| Testing | Vitest `^5.1.2`, `fast-check` `^5.0.1`, Playwright `1.65.0` | — | `vitest.config.ts`, `playwright.config.ts` |

> **Baseline hygiene:** Derive `APP_VERSION` from `package.json` via Vite `define` and keep `src-tauri/tauri.conf.json` strictly numeric (`0.1.2`, `0.2.0`, …) because WiX MSI rejects prerelease suffixes (`-beta.3`). Drop unused `prosemirror-history` (`^1.5.3`) and `prosemirror-inputrules` (`^1.7.0`) from `package.json` only if confirmed unused.

---

## v1.0 Stack Recommendations (7 Areas)

### 1. Tauri 2 Rust LAN HTTP Server Hardening, Offline IP Detection & Pairing Auth

Current code in `src-tauri/src/sync_server.rs` uses raw `std::net::TcpListener`, spawns unbounded OS threads, has no socket timeouts, silently truncates bodies past `MAX_BODY_BYTES` (30 MiB), sets `Access-Control-Allow-Origin: *`, uses `.lock().unwrap()`, and probes `8.8.8.8:80` / `1.1.1.1:80` for LAN IP detection (fails offline).

| Sub-area | Best Choice | Fallback | Tradeoffs & Rationale |
|----------|-------------|----------|-----------------------|
| **HTTP Server** | **Hardened `std::net::TcpListener`** (keep zero extra HTTP crate) | **`axum`** (on Tauri's existing Tokio runtime) | The server only exposes 5 routes (`/api/sync/info`, `/api/sync/boards`, `GET/PUT/DELETE /api/sync/board/:id`) plus Tauri `asset_resolver()` static files. Keeping `std::net` adds **0 KB** binary size and **0 s** compile time; just add `set_read_timeout` / `set_write_timeout` (15–30 s), a fixed worker semaphore/pool (e.g., 8–16 slots), reject `Content-Length > MAX_BODY_BYTES` with `413`, drop `Transfer-Encoding` ambiguity, replace `.unwrap()` with lock recovery, remove wildcard CORS (same-origin needs no `Access-Control-Allow-Origin`), validate board JSON before atomic write (unique temp filename + per-ID lock), and emit `sync-updated` on `DELETE`. Avoid `tiny_http` `0.12.0` because upstream maintenance has largely stalled. Switch to **`axum`** only if v1.x adds WebSockets, streaming blob endpoints (`/api/sync/picture/<hash>`), or >10 routes (+3–7 MB binary, slower clean builds, but type-safe extractors & async Tokio integration). |
| **Offline LAN IP** | **`local-ip-address` `0.6.13`** | **Zero-dep UDP trick to RFC 1918 / link-local dummy** (`10.255.255.255:80`) | `local-ip-address` uses native OS interface APIs (Win32, `getifaddrs` on macOS, Netlink on Linux) with **100% offline accuracy** and `list_afinet_netifas()` to filter out loopback, link-local (`169.254.x.x`), and virtual Docker/WSL adapters. Fallback UDP connect to `10.255.255.255:80` adds zero crates but can still pick a virtual adapter on multi-NIC Windows machines. |
| **Pairing Token Auth** | **`getrandom` `0.4.4` + `subtle` `2.6.1`** | `uuid` v4 / `rand` | Generate 128–256 bits of CSPRNG bytes on `sync_server::start()`, hex/base64url-encode into the QR URL fragment (e.g., `#pair=<token>` so it is never leaked in HTTP referrers or logs), exchange/send via `X-MP-Token` header or `HttpOnly; SameSite=Strict` session cookie on plain HTTP, and compare with `subtle::ConstantTimeEq` (`ct_eq`). Tiny compile footprint, zero heavy crypto frameworks. |

*Confidence: **HIGH** (crates verified on crates.io / docs.rs; exact routes inspected in `src-tauri/src/sync_server.rs`).*

---

### 2. Safe DOM Allowlist SVG Sanitization (`src/lib/ui/diagram-import.ts`)

Current `sanitizeSvg()` (lines 352–357 of `src/lib/ui/diagram-import.ts`) uses regex stripping, missing `<foreignObject>`, `<use>`, `<style>@import`, `<animate>`, `<feImage>`, slash-separated event handlers (`<svg/onload=...>`), `vbscript:`/`data:text/html`, and unbounded base64 decode size in `extractSvg()` (lines 408–431).

| Choice | Library | Bundle Size | Tradeoffs & Rationale |
|--------|---------|-------------|-----------------------|
| **Best Choice** | **`dompurify`** (configured with SVG profile) | **~11.9 KB gzip** (~30 KB min) | Battle-tested against mXSS, HTML-entity URI tricks, SVG `<use>`/`<foreignObject>`/`<style>` bypasses, and DOM clobbering. Configure `DOMPurify.sanitize(svg, { USE_PROFILES: { svg: true, svgFilters: true }, FORBID_TAGS: ['foreignObject', 'style', 'script', 'iframe', 'object', 'embed', 'animate', 'set', 'image', 'feImage'], FORBID_ATTR: ['onload', 'onerror'] })` plus a `uponSanitizeAttribute` hook rejecting any `href` / `xlink:href` that does not start with `#` (blocks SSRF / external fetches). Also cap raw input & decoded `atob()` length (e.g., 5 MiB) before parsing. Negligible size next to `mermaid` (`^13.0.0`) and `index-*.js` (2.56 MB); can even be dynamically imported inside `diagram-import.ts` or kept tiny in core. |
| **Fallback** | **Zero-dep `DOMParser` (`image/svg+xml`) allowlist walker** | **0 KB** | Parse with `new DOMParser().parseFromString(svg, 'image/svg+xml')`, reject `parsererror`, walk nodes and strip everything outside an explicit element + attribute allowlist (geometry, gradients, `<text>`, `viewBox`, `transform`, presentation attrs; allow only `#id` fragment `href`). Safe *if* strictly allowlisted and tested against OWASP SVG XSS payloads, though easier to miss subtle serializer/namespace quirks than DOMPurify. |

*Confidence: **HIGH** (bundle size verified; bypass vectors verified against `src/lib/ui/diagram-import.ts`).*

---

### 3. Tauri 2 iOS/iPadOS Support & Native Swift Plugin Bridge

iPad users currently hit Safari/WebKit browser limits: no `showDirectoryPicker` backup, non-secure-context HTTP restrictions (`crypto.randomUUID`, `navigator.clipboard`), no Apple Pencil double-tap, and browser chrome.

| Sub-area | Best Choice | Fallback | Tradeoffs & Rationale |
|----------|-------------|----------|-----------------------|
| **Apple Pencil Double-Tap / Squeeze** | **Custom Tauri 2 Swift plugin attaching `UIPencilInteraction` to `WKWebView`** | Keep web-only `PointerEvent` toolbars (no double-tap) | Inside the plugin's `load(webview: WKWebView)`, dispatch to main thread, attach `UIPencilInteraction` with `UIPencilInteractionDelegate` on `webview.superview ?? webview`, read `UIPencilInteraction.preferredTapAction`, and emit `trigger("apple-pencil-event", data: ...)` to `@tauri-apps/api/event` `listen()` in `src/lib/board/input.ts`. Optionally handle iPadOS 17.5+ Apple Pencil Pro squeeze via `pencilInteraction(_:didReceiveSqueeze:)`. Zero third-party deps, ~60 lines of Swift. |
| **Full-Screen `WKWebView` & Safe Areas** | **Tauri 2 `tauri ios init` + CSS `env(safe-area-inset-*)` + `prefersStatusBarHidden` / `viewport-fit=cover`** | PWA `manifest.webmanifest` `"display": "standalone"` | Eliminates Safari address bar, `document.execCommand('copy')` pain, and browser eviction risk. Note WebKit memory caps (`MOST = 8e6` in `src/lib/board/Canvas.svelte`, `MOST = 7e6` in `src/lib/objects/space/card/painter.ts`) still apply inside `WKWebView`. |
| **Files App & iCloud Drive Sync** | **`UIFileSharingEnabled: true` + `LSSupportsOpeningDocumentsInPlace: true` (`Info.plist`) + `tauri-plugin-fs` (or iCloud ubiquity container plugin)** | Keep LAN Wi-Fi HTTP sync to desktop | Setting both keys under `bundle.iOS.infoPlist` in `src-tauri/tauri.conf.json` immediately exposes `Documents/` in the iPad **Files** app ("On My iPad → Math Playground") for zero-cost local backup & manual import/export. For true automatic **iCloud Drive** sync, add an iCloud container entitlement (`entitlements.plist`) + Apple Developer account signing and either a small Swift `NSFileCoordinator` / `FileManager.url(forUbiquityContainerIdentifier:)` bridge or a community crate like `tauri-plugin-icloud-container`. |

> **Constraint note:** Do not block v1.0 desktop/web release on Apple Developer signing; keep native iPadOS behind `src-tauri/gen/apple/` scaffolding + Swift plugin source until Xcode/signing is ready.

*Confidence: **HIGH** for `UIPencilInteraction` and `Info.plist` keys; **MEDIUM** for `tauri-plugin-icloud-container` (verify maintenance status before adopting over a small in-house Swift bridge).*

---

### 4. WebGL2 GPU Complex Domain Coloring & Web Audio API Sonification

| Sub-area | Best Choice | Fallback | Tradeoffs & Rationale |
|----------|-------------|----------|-----------------------|
| **GPU Complex Domain Coloring** | **Reuse the single `THREE.WebGLRenderer` in `src/lib/objects/space/card/painter.ts` with a new GLSL3 `RawShaderMaterial` full-screen quad** | Offscreen Canvas2D pixel loop (CPU fallback when WebGL context is lost) | **0 KB** new dependencies. iPad WebKit caps active WebGL contexts at ~8–16, so spawning a second `WebGLRenderer` per complex-plane card will silently blank canvases. Extend `Painter` (which already uses `setScissorTest(true)` and `glslVersion: GLSL3`) with a domain-coloring fragment shader evaluating compiled/transpiled complex GLSL ops (or sampling a tiny `DataTexture` grid if expression uses unsupported ops) and mapping `arg(z)` → HSV/Oklch hue, `|z|` → log-contour rings, plus poles/zeros highlighting. Respect `MOST = 7e6` pixel cap and `webglcontextlost`. |
| **Fourier / Wave Sonification** | **Zero-dep native Web Audio API (`AudioContext`, `OscillatorNode`, `PeriodicWave`, `GainNode`)** | Disable audio button gracefully when unavailable | **0 KB** new dependencies. `ctx.createPeriodicWave(real, imag)` maps directly onto computed Fourier coefficients (zero DSP library needed!). Schedule gain ramps with `setTargetAtTime` to prevent clicks, guard `AudioContext.resume()` behind a user gesture (required by iPad Safari), and cap output gain (e.g., `<= 0.25`) for hearing safety. No need for Tone.js. |

*Confidence: **HIGH** (directly aligned with `src/lib/objects/space/card/painter.ts` and native browser APIs).*

---

### 5. Client-Side Printable PDF Worksheet Export

| Choice | Approach / Library | Bundle Size | Tradeoffs & Rationale |
|--------|--------------------|-------------|-----------------------|
| **Best Choice** | **Native vector CSS `@media print` + `window.print()` print stylesheet** | **0 KB** | Preserves crisp vector SVG strokes (`perfect-freehand` paths), selectable MathLive/HTML math typography, exact margins (`@page { size: A4; margin: 12mm; }`, `break-inside: avoid`), and zero font-embedding headaches (reuses bundled `@fontsource/cmu-serif`, `@fontsource-variable/instrument-sans`, and MathLive KaTeX fonts). Works identically on desktop browsers, Tauri WebView (`window.print()`), and iPadOS ("Save as PDF" via share sheet). Note: rasterize WebGL 3D `space` cards to data-URI PNG right before print since WebGL canvases can print blank in some WebViews. |
| **Fallback (Programmatic Downloadable PDF)** | **Lazy-imported `jspdf` + `svg2pdf.js`** (only when user clicks "Download .pdf" directly without print dialog) | **~380+ KB min+gzip** (`jspdf` ~126 KB + `svg2pdf.js` ~258 KB) | Best client-side pipeline for converting real SVG trees into vector PDF primitives + searchable text without raster blur. **Must** be behind dynamic `import()` and excluded from core SW precache. Choose `pdf-lib` (~173 KB min+gzip) *only* if you later need to merge/annotate/form-fill existing uploaded PDFs — it lacks native full-SVG DOM parsing out of the box (requiring `drawSvgPath` per path or third-party `svg4pdf-lib`). |

*Confidence: **HIGH** (bundle sizes verified; WebKit/Tauri print behavior should be verified during implementation, especially WebGL snapshot hook).*

---

### 6. Handwriting Lasso → AI Diagram Conversion (Zero Mandatory Cloud)

Core project constraint: no mandatory accounts, telemetry, or cloud API keys. `src/lib/ui/diagram-import.ts` already accepts `math-playground/diagram` JSON, SVG, and Mermaid on paste.

| Tier | Approach | Bundle / Cost | Tradeoffs & Rationale |
|------|----------|---------------|-----------------------|
| **Best Default (Zero Cost / Zero Cloud)** | **Lasso rasterize → Copy Image + Prompt Card** | **0 KB**, $0, works everywhere | Render selected ink strokes onto a crisp white/transparent offscreen `<canvas>` (2× PNG), copy image (or download fallback on plain-HTTP iPad) + structured prompt asking any user-chosen LLM (ChatGPT, Claude, Gemini, local Ollama) to reply with `math-playground/diagram` JSON, LaTeX, or Mermaid. Reuses existing `Ctrl+V` importer (`src/lib/ui/diagram-import.ts`) with zero API keys or storage of secrets. |
| **Best Optional Direct Integration** | **Pluggable Provider Interface: BYO-key Vision API (OpenAI / Anthropic / Gemini-compatible) + Local Ollama endpoint (`http://localhost:11434`)** | **~2 KB** fetch adapter, user owns key/model | Store optional endpoint URL + API key strictly in local browser storage / OS keychain (never committed, never proxied). Sends the rasterized lasso PNG directly from client to user's chosen vision model and pipes output straight through `tryImportDiagram()`. Works offline with local vision models (Ollama) and with best-in-class math/diagram accuracy via BYO vision models. |
| **Anti-Recommendation / Do NOT Bundle** | **`tesseract.js`** | **~9–10 MB** first load (~4.5 MB WASM + `eng`/`equ` `.traineddata`) | **Poor fit for this use case.** Tesseract is built for machine-printed text; it fails badly on freehand handwriting and cannot parse 2D math notation (fractions, integrals, matrices) or diagram topology into LaTeX/Mermaid. Massive SW/offline bloat for weak accuracy. |
| **Fallback (Commercial Specialized Ink API)** | **Optional BYO-key `MyScript` Interactive Ink / Mathpix adapter** | **0 KB** core (REST fetch) | Superior real-time stroke-sequence handwriting-to-LaTeX recognition, especially on iPad Apple Pencil strokes (x, y, t). Only wire as an optional BYO-key plugin (`window.MathPlayground` plugin API), never as a core dependency or mandatory cloud service. |

*Confidence: **HIGH** (Tesseract.js limitations & payload verified; pluggable architecture matches `docs/PLUGINS.md` & `src/lib/ui/diagram-import.ts`).*

---

### 7. Bundle Splitting & Service Worker Precaching (`vite.config.ts`, `scripts/offline/plugin.ts`)

Current state: `dist/assets/index-*.js` is **2.56 MB** raw out of **7.2 MB** total `dist/` (240 files, 204 `.js`), with `chunkSizeWarningLimit: 4000` hiding regressions and `scripts/offline/plugin.ts` precaching **every** chunk eagerly via `Promise.all` in `scripts/offline/worker.js`.

| Optimization | Best Choice | Fallback | Tradeoffs & Rationale |
|--------------|-------------|----------|-----------------------|
| **Fix Ineffective Dynamic Imports** | **Extract `registerExampleShelf` → `src/lib/examples/shelves.ts`** + **remove `void import('./autosave')` in `src/lib/board/library.ts:88`** + **lazy-load `Settings.svelte` & `qrcode`** | Keep `Settings.svelte` static but dynamic-import `qrcode` on tab open | Currently `src/lib/plugins/registry.ts:1` statically imports `registerExampleShelf` from `../examples`, forcing all 6 built-in example decks into `index-*.js` and breaking 4 dynamic `import('../examples')` call sites. Extracting the shelf registry fixes `[INEFFECTIVE_DYNAMIC_IMPORT]` immediately with zero new deps. |
| **Vite 8 / Rolldown Chunk Splitting (`vite.config.ts`)** | **`build.rolldownOptions.output.codeSplitting.groups`** | Leave default dynamic-import boundaries + lower `chunkSizeWarningLimit` | Vite 8 uses **Rolldown**, where `manualChunks` object-form is dropped and function-form is deprecated. Define declarative `codeSplitting.groups` separating `mathlive`, `three`, `prosemirror`, `mermaid`, and `vendor`, and lower `chunkSizeWarningLimit` from `4000` to `900`–`1200` so bloat fails loudly. |
| **Split SW Precache vs Runtime Cache (`scripts/offline/plugin.ts` + `worker.js`)** | **Extend existing `offline()` Vite plugin** (2 lists: `CORE_FILES` precached with concurrency limit 4–6; `LAZY_ASSETS` cached on first fetch) | `vite-plugin-pwa` (Workbox) | Existing `scripts/offline/plugin.ts` + `worker.js` is only **104 lines combined**, zero-dep, and cleanly matches `base: './'`. Adding a regex exclusion for heavy optional chunks (Mermaid diagram renderers, `three` painter, optional `jspdf`) shrinks install-time precache dramatically on iPad Wi-Fi while caching those chunks transparently on first use (stale-while-revalidate / cache-first in `file()`). Avoid adding `vite-plugin-pwa`/Workbox unless background sync or push notifications are ever needed. |

*Confidence: **HIGH** (exact bundler behavior confirmed for Vite 8 / Rolldown; plugin code inspected directly in `scripts/offline/plugin.ts` and `scripts/offline/worker.js`).*

---

## Alternatives Considered

| Category | Recommended | Alternative | Why Not |
|----------|-------------|-------------|---------|
| Rust LAN HTTP server | Hardened `std::net::TcpListener` | `tiny_http` `0.12.0` | Upstream `tiny_http` is largely inactive; gains very little over hardening our 5-route handler |
| Rust LAN HTTP server | Hardened `std::net::TcpListener` | `axum` | Adds +3–7 MB binary & Tokio/Hyper compile time; overkill until WebSockets/streaming blobs exist |
| SVG Sanitizer | `dompurify` (~11.9 KB gz) | Regex stripping (current) | Trivially bypassed by `<foreignObject>`, `<use>`, `<style>@import`, `<svg/onload=...>` |
| SVG Sanitizer | `dompurify` (~11.9 KB gz) | Custom `DOMParser` allowlist | Zero deps, viable fallback, but higher risk of subtle namespace/serialization edge cases |
| PDF Export | CSS `@media print` + `window.print()` | `jspdf` + `svg2pdf.js` | ~380+ KB min+gzip; keep only as lazy optional direct-download fallback |
| PDF Export | CSS `@media print` / `jspdf` + `svg2pdf.js` | `pdf-lib` (~173 KB gz) | Does not natively parse arbitrary SVG DOM trees into vectors without extra community glue |
| Domain Coloring | Reuse `Painter` (`THREE.WebGLRenderer`) | New `<canvas>` WebGL context per card | Hits iPad WebKit ~8–16 WebGL context limit and blanks canvases |
| Sonification | Native Web Audio API (`PeriodicWave`) | `tone` (Tone.js) | Adds unnecessary bundle weight when native oscillators + `PeriodicWave` match Fourier sums directly |
| Handwriting OCR | Prompt-card copy + pluggable BYO-key / Ollama vision API | `tesseract.js` | ~9–10 MB WASM/data payload and poor accuracy on handwriting & 2D math notation |
| Service Worker | Enhance `scripts/offline/plugin.ts` | `vite-plugin-pwa` (Workbox) | Unnecessary dependency churn for an already working 104-line zero-dep SW generator |

---

## Installation Summary (Only When Implementing Each Phase)

```bash
# Phase: SVG sanitization (P1)
npm install dompurify

# Phase: Optional lazy direct-PDF download (P2 — skip if @media print suffices)
npm install jspdf svg2pdf.js
```

```toml
# src-tauri/Cargo.toml — Phase: LAN sync hardening (P0)
local-ip-address = "0.6"
getrandom = "0.4"
subtle = "2.6"
```

*(Note: verify exact compatible versions on npm / crates.io at install time; `tauri-plugin-fs` is only needed when beginning native iOS/iPadOS builds.)*

---

## Sources

- Repo files inspected: `package.json`, `vite.config.ts`, `src-tauri/Cargo.toml`, `src-tauri/src/sync_server.rs`, `src/lib/objects/space/card/painter.ts`, `src/lib/ui/diagram-import.ts`, `src/lib/plugins/registry.ts`, `src/lib/board/library.ts`, `src/lib/board/sync.ts`, `src/lib/ui/Settings.svelte`, `scripts/offline/plugin.ts`, `scripts/offline/worker.js`, `.planning/PROJECT.md`, `.planning/codebase/STACK.md`, `.planning/codebase/CONCERNS.md`
- Rust crates: [local-ip-address](https://crates.io/crates/local-ip-address) (`0.6.13`), [tiny_http](https://crates.io/crates/tiny_http) (`0.12.0`), [subtle](https://crates.io/crates/subtle) (`2.6.1`), [getrandom](https://crates.io/crates/getrandom) (`0.4.4`)
- JS bundle & docs: [dompurify](https://bundlephobia.com/package/dompurify) (~11.9 KB gz), [pdf-lib](https://bundlephobia.com/package/pdf-lib) (~173 KB gz), [jspdf](https://bundlephobia.com/package/jspdf) (~126 KB gz), [svg2pdf.js](https://bestofjs.org/projects/svg2pdf.js) (~258 KB gz), [Vite 8 / Rolldown codeSplitting](https://vite.dev/), [Tauri 2 iOS plugin development](https://tauri.app/), [Apple `UIPencilInteraction`](https://developer.apple.com/), [Apple `UIFileSharingEnabled`](https://developer.apple.com/)
