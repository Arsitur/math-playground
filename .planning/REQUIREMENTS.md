# Requirements

**Project:** Math Playground (`v0.1.0-beta.3` → `v1.0`)
**Date:** 2026-12-27
**Status:** Initial draft for roadmap traceability

## v1.0 Requirements

### Sync Reliability & Security (`SYNC`)

- [ ] **SYNC-01**: User can sync edited boards between desktop and iPad without creating duplicate boards — pulling a remote board updates the matching board ID in place via a dedicated `upsertSyncedBoard()` path instead of `importBoards()`.
- [ ] **SYNC-02**: User can delete a board on desktop or iPad and have that deletion propagate to peers via tombstones (`.tombstones.json` + IndexedDB `tombstone/<id>`) without deleted boards resurrecting on the next poll.
- [ ] **SYNC-03**: User sees `sync-updated` events propagate for both `PUT` and `DELETE` carrying `{ id, op, changed }`, and desktop reads only the changed board via O(1) `autosave_read_one(id)`.
- [ ] **SYNC-04**: User pairing an iPad receives a QR URL with a per-session random pairing token in the fragment (`#sync=<token>`), stripped immediately into `sessionStorage` and sent via `X-Sync-Token` header verified with constant-time comparison (`getrandom` + `subtle`), with a **Regenerate token** control in Settings.
- [ ] **SYNC-05**: LAN HTTP sync server removes `Access-Control-Allow-Origin: *`, validates `Origin` against `Host`, rejects oversized uploads (`> 50 MiB` aligned with `lib.rs`) with HTTP `413` instead of truncating, and validates incoming board JSON structure before atomic writes.
- [ ] **SYNC-06**: LAN IP detection enumerates real offline/isolated LAN adapters (`local-ip-address`), filtering loopback, link-local, WSL, and Docker interfaces so QR pairing works without internet routing.
- [ ] **SYNC-07**: Rust sync server and autosave layer eliminate `.lock().unwrap()` panics, enforce socket read/write timeouts and bounded worker threads, serialize concurrent writes per board ID with unique `.tmp` filenames, and store the approved autosave folder inside Rust-managed `ApprovedDir` state (no arbitrary `dir: String` IPC paths).
- [ ] **SYNC-08**: TS and Rust share one canonical board filename sanitization contract covering Unicode NFC normalization, Windows reserved names (`CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9`), and trailing dots/spaces, verified with shared test vectors.
- [ ] **SYNC-09**: Conflicting offline edits return `409 Conflict` (non-destructive conflict copy + optional Resolve dialog letting the user pick Keep PC / Keep iPad / Keep both); polling pauses when `document.hidden` and backs off exponentially on disconnect; top bar shows a quiet sync status pill.
- [ ] **SYNC-10**: Rust backend (`src-tauri/`) has unit tests covering filename safety, HTTP request parsing, `413`/`409`/`401` status handling, and tombstones; TS has integration tests covering pull/push/delete/conflict round-trips.

### Security, Bundle & Release Hygiene (`SEC`, `PERF`, `CI`)

- [ ] **SEC-01**: SVG paste sanitization replaces regex stripping with `DOMPurify` SVG allowlist (forbidding `<foreignObject>`, `<use>`, `<style>`, unsafe URIs, external `href`s) plus decoded base64 byte-size caps, verified by adversarial XSS bypass tests.
- [ ] **SEC-02**: `src-tauri/tauri.conf.json` replaces `"csp": null` with an explicit Content Security Policy compatible with MathLive, Mermaid strict mode, WebGL2, and LAN `http://` sync, with graceful `speed.on = false` evaluator fallback if dynamic code generation is blocked.
- [ ] **PERF-01**: Plugin shelf registry is extracted into `src/lib/examples/shelves.ts` and `library.ts` uses a registered `onBoardDeleted` callback, eliminating both `[INEFFECTIVE_DYNAMIC_IMPORT]` bundler warnings and shrinking `dist/assets/index-*.js` substantially.
- [ ] **PERF-02**: Vite 8 / Rolldown `codeSplitting.groups` separates heavy optional chunks (`three`, `mermaid`, `qrcode`), `chunkSizeWarningLimit` is lowered to catch regressions, and `scripts/offline/plugin.ts` + `worker.js` precaches core shell assets only (concurrency 4–6) with runtime caching for Mermaid/`three`.
- [ ] **CI-01**: `APP_VERSION` is derived from `package.json` via Vite `define` (single source of truth), and `.github/workflows/ci.yml` verifies numeric `src-tauri/tauri.conf.json` version is strictly monotonic above previous builds for WiX MSI compatibility.
- [ ] **CI-02**: `.github/workflows/ci.yml` runs `cargo test --manifest-path src-tauri/Cargo.toml`, Playwright E2E tests (`npm run e2e`), and a WebKit smoke check on pushes/PRs to `main` and release tags.

### Modularization, iPad Stability & UI Craft (`ARCH`, `UI`)

- [ ] **ARCH-01**: `src/lib/ui/Settings.svelte` (1,356 lines) is split into lazy-loaded `src/lib/ui/settings/` section components with dynamic `qrcode` import and deep-link navigation from status pills/toasts.
- [ ] **ARCH-02**: `src/lib/ui/diagram-import.ts` (618 lines) is decomposed into `src/lib/ui/diagram/` (`types.ts`, `fence.ts`, `sanitize-svg.ts`, `rasterize.ts`, `build-spec.ts`, `builtins.ts`, `registry.ts`) with explicit `PasteHost` initialization.
- [ ] **ARCH-03**: `src/lib/board/input.ts` (807 lines) is decomposed into `src/lib/board/input/` (`contacts.ts`, `gestures.ts`, `inertia.ts`) with stale-contact cleanup on `pointercancel`/`blur`/`visibilitychange` and palm-pinch cooldown.
- [ ] **UI-01**: All Settings copy buttons (`Settings.svelte` lines 135/222) route through HTTP-safe `src/lib/ui/clipboard.ts` so copying works on plain-HTTP LAN-paired iPads.
- [ ] **UI-02**: Shared WebGL2 `painter.ts` calls `event.preventDefault()` on `webglcontextlost`, resizes strictly to exact `(w, h)` buffers (not `max×max`), applies tighter iPad canvas memory caps (`MOST`), and surfaces `QuotaExceededError` toasts cleanly.
- [ ] **UI-03**: `impeccable` UI polish fixes raise `--faint` text contrast to WCAG AA (`>= 4.5:1`), expand `@media (pointer: coarse)` tap targets in `Settings.svelte` and `TopLeft.svelte` pills to `>= 44×44px`, and verify keyboard focus traps / navigation across modals on desktop and tablet viewports.
- [ ] **UI-04**: Number keys `1`–`9` and `0` switch active color slots following `prefs.colorOrder` (works across pen, marker, shape, selected objects, and active note color).
- [ ] **UI-05**: Users can rebind keyboard shortcuts easily in `Settings → Shortcuts` (with conflict notice, per-shortcut reset, and reset all); **Pen** defaults to **`Q`** (right next to **`E`** Eraser, keeping `P` as legacy alias).
- [ ] **UI-06**: Hold-to-shape settings (master toggle + per-shape toggles for `Line`, `Rectangle`, `Circle`, `Ellipse`, `Triangle`, `Wave`) are available on both desktop (mouse/drawing tablet) and iPad (Apple Pencil), `recognize.ts` supports smooth sine waves (`wave`), and `PenTool` shows a brief subtle "no shape matched" visual cue when hold fires with no match.
- [ ] **UI-07**: Small selected objects (`min(w, h) < 48px` on screen) prioritize moving anywhere inside their bounding box instead of accidental resizing; corner handles stay reachable from the outer rim.

### Community Plugin Ecosystem v1 (`PLUG`)

- [ ] **PLUG-01**: `src/lib/plugins/manifest.ts` defines and strictly validates plugin manifests/IDs/versions before registration.
- [ ] **PLUG-02**: `registerPlugin()` supports async `setup()` rejection rollback, aborts cleanly mid-flight if unregistered, locks disposed `api` handles, and wraps runtime `command.run`, `command.when`, `importer.match`, `importer.import`, and `example.draw` calls in `try/catch` fault boundaries.
- [ ] **PLUG-03**: `Settings → Plugins` provides reactive enable/disable toggles (`Switch`), remove action, and a local plugin loader UI with an explicit one-time trust warning (documenting same-realm execution).
- [ ] **PLUG-04**: `docs/PLUGINS.md` is updated with dynamic app version, 44 examples, clear same-realm trust boundary documentation, and 3 typechecked starter plugin templates checked in CI.

### Scaling, Organization & Print Export (`SCALE`, `ORG`, `PRINT`)

- [ ] **SCALE-01**: Pure `SpatialGrid(256)` (`src/lib/board/spatial-grid.ts`) with overflow bucket accelerates `InkLayer`, `hit.ts`, `EraserTool`, and `Mounter` while preserving exact z-order on 10k+ stroke boards.
- [ ] **SCALE-02**: `inkFrom()` (`src/lib/objects/ink/builder.ts`) preserves at least 3 decimal digits of coordinate precision regardless of draw zoom, keeping `pts` lossless.
- [ ] **SCALE-03**: `Writer.make()` (`src/lib/math/eval/code.ts`) replaces abrupt `.clear()` cache resets with O(1) ES `Map` LRU eviction (`MAX_FACTORIES = 2000`).
- [ ] **ORG-01**: Boards support optional `pinned?: boolean` and `tags?: string[]` (`BoardFile.v = 1` backward-compatible), keeping the default board list flat with tag filters hidden until at least one board is tagged, plus tag-aware fuzzy search.
- [ ] **PRINT-01**: Users can print/export boards to vector PDF via light-paper `@media print` (`Current view` or auto-tiled A4/Letter pages), hiding floating chrome and snapshotting WebGL2 cards before printing.

### Handwriting Lasso → AI Diagram Pipeline (`LASSO`)

- [ ] **LASSO-01**: Users can draw a freehand Lasso selection (`LassoTool`) around handwritten ink/sketches and generate a tight light-paper PNG snapshot (`MAX_CROP_EDGE = 2048` px) reusing `paintInk()`.
- [ ] **LASSO-02**: Preview modal lets users pick target format (`math-playground/diagram`, `LaTeX`, or `Mermaid`) and copy image + prompt with zero API keys (HTTP-safe on iPad), then paste/import beside the original handwriting inside a single Undo-safe `Gesture`.
- [ ] **LASSO-03**: Pluggable `SketchConverter` registry supports optional opt-in BYO-key vision API and local Ollama/LM Studio adapters (desktop API keys stored in OS keychain, web session-memory default, `AbortController` cancel, `board.id === homeBoardId` guard).

### Study Intuition Lenses & Native iPadOS Groundwork (`LENS`, `IPAD`)

- [ ] **LENS-01**: Shared `painter.ts` WebGL2 renderer supports a GLSL3 `RawShaderMaterial` complex domain coloring card/mode (no extra WebGL context) with 2–3 built-in showcase examples.
- [ ] **LENS-02**: Fourier/wave rows offer an opt-in Web Audio API `PeriodicWave` **Listen (`▶`)** control with safety gain limiting (no Tone.js dependency).
- [ ] **LENS-03**: Apple Pencil hover shows a subtle preview ring on the `over` canvas where supported.
- [ ] **IPAD-01**: Desktop-only Rust commands (`xdg-open`, `sync_server_*`, `autosave_open_folder`) are gated with `#[cfg(desktop)]` so iOS/iPadOS builds compile cleanly.
- [ ] **IPAD-02**: Tauri 2 iOS scaffolding (`tauri ios init`, `Info.plist` permissions for local network, `UIFileSharingEnabled`, `LSSupportsOpeningDocumentsInPlace`, `.board.json` UTI) and a Swift `UIPencilInteraction` plugin spec/bridge for Apple Pencil double-tap (Pen ↔ Eraser) **plus Apple Pencil Pro Squeeze customizable radial wheel** (default: drag-and-release color wheel; optional tool list) are prepared without blocking web/desktop `v1.0` releases.

## v2 / Deferred Requirements

- Compact **"Center / Back to Content"** button next to the Zoom controls (mirroring `Shift+3` jump-to-last/main content — intentionally deferred, not added yet).

- Content-addressed binary picture sync endpoint (`/api/sync/picture/<hash>`) to remove base64 bloat and lift the 50 MiB sync cap.
- Signed/notarized macOS universal builds and App Store iPadOS submission (requires Apple Developer account + Xcode host).
- iCloud Drive ubiquity container backup folder on native iPadOS.
- SSE/WebSocket push sync replacing 5s HTTP polling and per-board "Local only" sync opt-out.
- Printable PDF *import* / annotation editor.

## Out of Scope

- Paid SaaS cloud backend, accounts, subscriptions, or mandatory telemetry — project is MIT open-source and strictly local-first.
- Real-time collaborative CRDT multiplayer server — local PC ↔ iPad sync covers the primary study workflow first.
- Mandatory external AI API keys or bundling 500 MB+ local OCR / `tesseract.js` WASM models.
- Hosted plugin marketplace, auto-executing remote plugin URLs, or WASM/iframe plugin sandboxes.
- Breaking changes to `.board.json` `v = 1` compatibility without sequential `MIGRATIONS`.

## Traceability

| Requirement | Phase | Status |
|-------------|-------|--------|
| SYNC-01 | Phase 1 | Complete |
| SYNC-02 | Phase 1 | Complete |
| SYNC-03 | Phase 1 | Complete |
| SYNC-04 | Phase 1 | Complete |
| SYNC-05 | Phase 1 | Complete |
| SYNC-06 | Phase 1 | Complete |
| SYNC-07 | Phase 1 | Complete |
| SYNC-08 | Phase 1 | Complete |
| SYNC-09 | Phase 1 | Complete |
| SYNC-10 | Phase 1 | Complete |
| SEC-01 | Phase 2 | Complete |
| SEC-02 | Phase 2 | Complete |
| ARCH-02 | Phase 2 | Complete |
| PERF-01 | Phase 2 | Complete |
| PERF-02 | Phase 2 | Complete |
| CI-01 | Phase 2 | Complete |
| CI-02 | Phase 2 | Complete |
| ARCH-01 | Phase 3 | Complete |
| ARCH-03 | Phase 3 | Complete |
| UI-01 | Phase 3 | Complete |
| UI-02 | Phase 3 | Complete |
| UI-03 | Phase 3 | Complete |
| UI-04 | Phase 3 | Complete |
| UI-05 | Phase 3 | Complete |
| UI-06 | Phase 3 | Complete |
| UI-07 | Phase 3 | Complete |
| PLUG-01 | Phase 4 | Complete |
| PLUG-02 | Phase 4 | Complete |
| PLUG-03 | Phase 4 | Complete |
| PLUG-04 | Phase 4 | Complete |
| SCALE-01 | Phase 5 | Complete |
| SCALE-02 | Phase 5 | Complete |
| SCALE-03 | Phase 5 | Complete |
| ORG-01 | Phase 5 | Complete |
| PRINT-01 | Phase 5 | Complete |
| LASSO-01 | Phase 6 | Complete |
| LASSO-02 | Phase 6 | Complete |
| LASSO-03 | Phase 6 | Complete |
| LENS-01 | Phase 7 | Complete |
| LENS-02 | Phase 7 | Complete |
| LENS-03 | Phase 7 | Complete |
| IPAD-01 | Phase 7 | Complete |
| IPAD-02 | Phase 7 | Complete |

**Coverage:** 43/43 v1.0 requirements mapped (0 orphaned, 0 duplicated).
