# Roadmap: Math Playground

## Overview

Math Playground (`v0.1.0-beta.3`, baseline commit `9234572`) already ships a rich local-first infinite reactive math canvas, pure-TS math/CAS/neural-net engine, 44 built-in examples, Apple Pencil ergonomics, and a Tauri 2 desktop wrapper with an embedded Rust LAN HTTP server. Reaching `v1.0` focuses on surgical hardening across the existing zero-bloat stack — fixing LAN sync data loss and security boundaries first, tightening SVG/CSP/bundle/CI hygiene, decomposing monolithic hot spots while polishing iPad stability and WCAG contrast, formalizing the community plugin ecosystem, and adding 10k-stroke scaling, optional tags, and vector PDF printing (**Phases 1–5** = core v1.0 release bar). **Phase 6** layers Handwriting Lasso → AI Diagram conversion onto those hardened foundations, and **Phase 7** groups zero-dependency study intuition lenses (7A) alongside `#[cfg(desktop)]`-gated native iPadOS groundwork (7B) so Apple signing never blocks web or desktop releases.

## Phases

**Phase Numbering:**
- Integer phases (1, 2, 3): Planned milestone work
- Decimal phases (2.1, 2.2): Urgent insertions (marked with INSERTED)

Decimal phases appear between their surrounding integers in numeric order.

**Release Tracks:**
- **Core v1.0 Release Bar:** Phases 1–5 (zero external signing or AI API key dependencies)
- **v1.0 Bonus / Post-Core:** Phase 6 (Lasso → AI Diagram)
- **Optional / Separate Signing Track:** Phase 7 (7A zero-dep Study Lenses; 7B Native iPadOS Groundwork requiring macOS/Xcode/Apple signing)

- [x] **Phase 1: Sync v2 Reliability, Security & Tauri Hardening** - Fix duplicate/resurrection sync bugs, lock down LAN HTTP auth/CORS/limits and Tauri IPC `ApprovedDir`, detect offline LAN IPs, and add Rust + TS round-trip tests.
- [x] **Phase 2: Security, Bundle Splitting, Version Hygiene & CI Expansion** - Replace regex SVG sanitization with `DOMPurify` inside modular `src/lib/ui/diagram/`, add explicit Tauri CSP, eliminate `[INEFFECTIVE_DYNAMIC_IMPORT]` warnings, switch SW precache to core-only, unify `APP_VERSION`, and expand CI with `cargo test`, Playwright E2E, and WebKit smoke checks.
- [x] **Phase 3: Hot-Spot Modularization, WebGL/Touch Fixes & UI Polish** - Decompose `Settings.svelte` and `input.ts`, fix plain-HTTP iPad clipboard calls, harden `webglcontextlost`/memory handling, meet WCAG AA contrast and `44×44px` coarse-pointer targets, and ship color hotkeys `1–9,0`, custom shortcut rebinding (Pen=`Q`), hold-to-shape settings (`+Wave` & no-match cue), and easy tiny-object moving.
- [x] **Phase 4: Community Plugin Ecosystem v1** - Validate plugin manifests strictly, isolate async setup and runtime errors, add enable/disable/remove/local-loader UI with trust warning, and update `docs/PLUGINS.md` plus 3 CI-checked starter templates.
- [x] **Phase 5: Performance Scaling, Lightweight Org & Print Export** - Add `SpatialGrid(256)` indexing, zoom-independent ink precision, LRU compiled-function eviction, backward-compatible optional pinning/tags, and light-paper vector PDF print export.
- [x] **Phase 6: Handwriting Lasso → AI Diagram Pipeline** - Add freehand Lasso cropper with zero-key copy-prompt preview handoff (default) and optional opt-in BYO-key / local Ollama vision adapters routing into Undo-safe board placement.
- [x] **Phase 7: Study Intuition Lenses & Native iPadOS Groundwork** - Ship GLSL3 complex domain coloring, Web Audio Fourier listening, and Pencil hover ring (7A), plus `#[cfg(desktop)]` gating and Tauri 2 iOS / `UIPencilInteraction` scaffolding (7B).
- [x] **Phase 8: Official Brand Identity, Wacom Space-Pan & GoodNotes Import** - Deploy the `#4 Twin Filament` official icon across web/PWA/iPad/Tauri/GitHub banner, enable Wacom tablet pen Spacebar-hold panning, add `.goodnotes` & `.pdf` whiteboard import, and automate the Windows Desktop shortcut on every build.
- [x] **Phase 9: Instant Real-Time Laptop ↔ iPad Live Sync** - Stream bidirectional deltas and live ink stroke previews over SSE + HTTP POST + Tauri IPC without interrupting camera, selection, active tool, or undo history.
- [x] **Phase 10: Precision Eraser, Pen/Text Controls, Idea Header & Large-Board Performance** - Add partial stroke erasing (with Settings toggle), Up/Down pen thickness shortcuts, generous Idea header width with ellipsis, custom text font size controls, fast neighborhood graph placement, O(1) order/mountable tracking, and chunked zoom-out ink rendering.
- [x] **Phase 11: Line/Arrow Eraser, Windows Firewall Helper, Binary Picture Sync & Chrome Polish** - Make Eraser (`E`) cut/remove lines drawn with `L` and arrows, add 1-click Windows Firewall rule setup in Settings → Connect, sync pictures out-of-band via `/api/sync/picture/<hash>` with HEAD dedup and `"ref:<hash>"` JSON, add smooth open/close/tab animations to Library, remove the Boards icon, and remove the Settings `X` button.

## Phase Details

### Phase 1: Sync v2 Reliability, Security & Tauri Hardening
**Goal:** Desktop and iPad LAN sync updates boards in place, propagates deletions via tombstones, protects boards with per-session pairing auth and strict CORS/IPC boundaries, detects offline LAN IPs, and passes Rust and TypeScript round-trip tests.
**Mode:** mvp
**Depends on:** Nothing (first phase; baseline `v0.1.0-beta.3`, commit `9234572`)
**Requirements:** SYNC-01, SYNC-02, SYNC-03, SYNC-04, SYNC-05, SYNC-06, SYNC-07, SYNC-08, SYNC-09, SYNC-10
**Success Criteria** (what must be TRUE):
  1. Editing a board on desktop or iPad and syncing updates the matching board ID in place with zero duplicate boards created, while deleting a board propagates via tombstones (`.tombstones.json` + IndexedDB `tombstone/<id>`) without resurrecting on subsequent polls.
  2. Both `PUT` and `DELETE` emit `sync-updated` carrying `{ id, op, changed }`, and desktop reads only the modified board via O(1) `autosave_read_one(id)` while serializing concurrent writes with unique `.tmp` files and Rust-managed `ApprovedDir` state (no arbitrary `dir: String` IPC paths).
  3. QR pairing resolves reachable offline/isolated LAN adapters (skipping loopback, link-local, WSL, and Docker), embeds `#sync=<token>` stripped to `sessionStorage` and verified in constant time via `X-Sync-Token` with a **Regenerate token** control in Settings, locks CORS/Origin against `Host`, and rejects uploads `> 50 MiB` with HTTP `413` instead of truncating.
  4. Conflicting offline edits return `409 Conflict` with non-destructive conflict copies and an optional Resolve dialog (`Keep PC` / `Keep iPad` / `Keep both`); polling pauses when `document.hidden` with exponential backoff on disconnect; and the top bar shows a quiet sync status pill.
  5. Shared TS and Rust test vectors pass for canonical board filenames (Unicode NFC, Windows reserved names, trailing dots/spaces), and `cargo test` plus TS sync round-trip integration tests pass.
**Plans**: 3/3 complete (`01-01`, `01-02`, `01-03` — Verified PASS in `01-VERIFICATION.md`)
**UI hint**: yes

### Phase 2: Security, Bundle Splitting, Version Hygiene & CI Expansion
**Goal:** Neutralizes SVG paste XSS and Tauri CSP gaps, decomposes `diagram-import.ts` around explicit `PasteHost` initialization, slashes cold-load bundle size and service worker precaching for fast iPad boot, unifies app versioning, and expands CI with Rust, E2E, and WebKit smoke checks.
**Mode:** mvp
**Depends on:** Phase 1
**Requirements:** SEC-01, SEC-02, ARCH-02, PERF-01, PERF-02, CI-01, CI-02
**Success Criteria** (what must be TRUE):
  1. Pasting SVGs containing `<foreignObject>`, `<use>`, `<style>`, unsafe URIs, external `href`s, or oversized base64 payloads is sanitized or rejected by the `DOMPurify` SVG allowlist inside modular `src/lib/ui/diagram/` (`types.ts`, `fence.ts`, `sanitize-svg.ts`, `rasterize.ts`, `build-spec.ts`, `builtins.ts`, `registry.ts`) with explicit `PasteHost` initialization, verified by adversarial XSS bypass tests.
  2. Desktop Tauri runs with an explicit `Content-Security-Policy` (replacing `"csp": null`) compatible with MathLive, strict Mermaid, WebGL2, and LAN `http://` sync, and gracefully falls back to `speed.on = false` if dynamic code generation is blocked.
  3. Production builds emit zero `[INEFFECTIVE_DYNAMIC_IMPORT]` warnings, substantially shrink `dist/assets/index-*.js` via `src/lib/examples/shelves.ts` and `onBoardDeleted` callback registration, split optional heavy chunks (`three`, `mermaid`, `qrcode`) with a lowered `chunkSizeWarningLimit`, and precache core shell assets only (concurrency 4–6) with runtime caching for Mermaid and `three`.
  4. `APP_VERSION` derives from `package.json` via Vite `define`, and `.github/workflows/ci.yml` verifies strictly monotonic numeric `src-tauri/tauri.conf.json` versions alongside `cargo test`, Playwright E2E (`npm run e2e`), and a WebKit smoke check on pushes/PRs to `main` and release tags.
**Plans**: 3/3 complete (`02-01`, `02-02`, `02-03` — Verified PASS in `02-VERIFICATION.md`)

### Phase 3: Hot-Spot Modularization, WebGL/Touch Fixes & UI Polish
**Goal:** Decomposes `Settings.svelte` and `input.ts` into focused modules, fixes plain-HTTP iPad clipboard and WebGL/touch stability bugs, and elevates contrast, coarse-pointer tap targets, and modal keyboard navigation to WCAG AA / tablet standards.
**Mode:** mvp
**Depends on:** Phase 2
**Requirements:** ARCH-01, ARCH-03, UI-01, UI-02, UI-03, UI-04, UI-05, UI-06, UI-07
**Success Criteria** (what must be TRUE):
  1. Opening Settings lazy-loads modular `src/lib/ui/settings/` section components with dynamic `qrcode` import, supports deep-link navigation straight to target sections from status pills/toasts, and routes every Settings copy button through HTTP-safe `src/lib/ui/clipboard.ts` so copying works on plain-HTTP LAN-paired iPads.
  2. Pointer and touch handling runs through modular `src/lib/board/input/` (`contacts.ts`, `gestures.ts`, `inertia.ts`) with stale-contact cleanup on `pointercancel`/`blur`/`visibilitychange` and palm-pinch cooldown preventing ghost contacts or unintended jumps.
  3. Shared WebGL2 `painter.ts` calls `event.preventDefault()` on `webglcontextlost`, resizes strictly to exact `(w, h)` buffers, applies tighter iPad canvas memory caps (`MOST`), and surfaces `QuotaExceededError` toasts cleanly instead of blanking cards or dropping writes silently.
  4. `--faint` text meets WCAG AA (`>= 4.5:1` contrast), `@media (pointer: coarse)` controls in Settings and `TopLeft` pills meet `>= 44×44px` tap targets, and keyboard focus traps / navigation work across modals on desktop and tablet viewports.
  5. Color hotkeys `1–9, 0` follow `prefs.colorOrder`, Pen defaults to `Q` (keeping `P` alias) with live shortcut rebinding/reset in `Settings → Shortcuts`, hold-to-shape settings (6 shapes including `Wave`) work for mouse/tablet/Apple Pencil with a subtle "no shape matched" visual cue, and small selected objects (`min(w, h) < 48px`) move easily anywhere inside their bounding box.
**Plans**: 3/3 complete (`03-01`, `03-02`, `03-03` — Verified PASS in `03-VERIFICATION.md`)
**UI hint**: yes

### Phase 4: Community Plugin Ecosystem v1
**Goal:** Makes community plugins strictly validated, fault-isolated during async setup and runtime callbacks, manageable in `Settings → Plugins` with an explicit trust warning, and backed by up-to-date docs and CI-checked starter templates.
**Mode:** mvp
**Depends on:** Phase 3
**Requirements:** PLUG-01, PLUG-02, PLUG-03, PLUG-04
**Success Criteria** (what must be TRUE):
  1. Registering a plugin strictly validates its manifest, ID, and version via `src/lib/plugins/manifest.ts` and rejects invalid manifests cleanly before executing setup code.
  2. Async `setup()` rejections roll back registered disposers, unregistering mid-flight aborts registration and locks disposed `api` handles, and runtime throws in `command.run`, `command.when`, `importer.match`, `importer.import`, or `example.draw` are isolated in `try/catch` boundaries without crashing the app.
  3. `Settings → Plugins` provides reactive enable/disable toggles (`Switch`), a remove action, and a local plugin loader UI gated by a one-time trust warning documenting same-realm execution.
  4. `docs/PLUGINS.md` reflects the dynamic app version, 44 built-in examples, and explicit same-realm trust boundary, and 3 starter plugin templates typecheck cleanly in CI.
**Plans**: 3/3 complete (`04-01`, `04-02`, `04-03` — Verified PASS in `04-VERIFICATION.md`)
**UI hint**: yes

### Phase 5: Performance Scaling, Lightweight Org & Print Export
**Goal:** Keeps 10k-stroke boards responsive and zoom-accurate, prevents compiled-formula cache stalls, introduces optional backward-compatible board pinning and tags, and enables light-paper vector PDF printing.
**Mode:** mvp
**Depends on:** Phase 3
**Requirements:** SCALE-01, SCALE-02, SCALE-03, ORG-01, PRINT-01
**Success Criteria** (what must be TRUE):
  1. Boards with 10k+ ink strokes pan, zoom, hit-test, erase, and mount smoothly using `SpatialGrid(256)` with overflow bucket while preserving exact visual z-order.
  2. Strokes drawn while zoomed far out retain at least 3 decimal digits of coordinate precision inside lossless `pts` and remain crisp when zoomed back in.
  3. Evaluating more than 2,000 unique formulas evicts oldest entries smoothly via O(1) ES `Map` LRU (`MAX_FACTORIES = 2000`) without triggering a sudden full-cache recompilation stall.
  4. Users can pin boards and attach optional `tags` (`BoardFile.v = 1` backward-compatible), keeping the default board list flat with tag filters hidden until at least one board is tagged, and fuzzy search matches both names and tags.
  5. Users can print or export boards to vector PDF via light-paper `@media print` (`Current view` or auto-tiled A4/Letter pages) with floating chrome hidden and WebGL2 cards snapshotted prior to printing.
**Plans**: 3/3 complete (`05-01`, `05-02`, `05-03` — Verified PASS in `05-VERIFICATION.md`)
**UI hint**: yes

### Phase 6: Handwriting Lasso → AI Diagram Pipeline
**Goal:** Lets users lasso handwritten strokes/sketches on iPad or PC and convert them into editable diagrams, LaTeX, or Mermaid using a zero-key copy-prompt flow by default, with optional opt-in BYO-key or local vision adapters.
**Mode:** mvp
**Depends on:** Phase 2, Phase 3
**Requirements:** LASSO-01, LASSO-02, LASSO-03
**Success Criteria** (what must be TRUE):
  1. Users can draw a freehand Lasso selection (`LassoTool`) around handwritten ink/sketches and generate a tight light-paper PNG snapshot (`MAX_CROP_EDGE = 2048` px) reusing `paintInk()`.
  2. Preview modal lets users choose `math-playground/diagram`, `LaTeX`, or `Mermaid`, copy the image + prompt with zero API keys (HTTP-safe on iPad), and paste/import the result beside the original handwriting inside a single Undo-safe `Gesture`.
  3. Pluggable `SketchConverter` registry supports optional opt-in BYO-key vision API and local Ollama/LM Studio adapters with desktop API keys stored in the OS keychain (session memory default on web), `AbortController` cancel support, and a `board.id === homeBoardId` guard preventing stale-board insertion.
**Plans**: 3/3 complete (`06-01`, `06-02`, `06-03` — Verified PASS in `06-VERIFICATION.md`)
**UI hint**: yes

### Phase 7: Study Intuition Lenses & Native iPadOS Groundwork
**Goal:** Adds zero-dependency visual/audio study intuition lenses (7A: GPU complex domain coloring, Web Audio Fourier listening, Apple Pencil hover ring) and prepares `#[cfg(desktop)]`-gated Tauri 2 iPadOS scaffolding and `UIPencilInteraction` bridge specs (7B) without blocking the core v1.0 web/desktop release.
**Mode:** mvp
**Depends on:** Phase 3
**Requirements:** LENS-01, LENS-02, LENS-03, IPAD-01, IPAD-02
**Success Criteria** (what must be TRUE):
  1. *(Sub-track 7A)* Shared `painter.ts` WebGL2 renderer renders GLSL3 `RawShaderMaterial` complex domain coloring cards/modes without creating extra WebGL contexts, showcased by 2–3 built-in examples.
  2. *(Sub-track 7A)* Fourier/wave rows provide an opt-in Web Audio API `PeriodicWave` **Listen (`▶`)** control with safety gain limiting and zero Tone.js dependency.
  3. *(Sub-track 7A)* Apple Pencil hover displays a subtle preview ring on the `over` canvas on hover-capable devices.
  4. *(Sub-track 7B)* Desktop-only Rust commands (`xdg-open`, `sync_server_*`, `autosave_open_folder`) are gated with `#[cfg(desktop)]` so iOS/iPadOS targets compile cleanly.
  5. *(Sub-track 7B)* Tauri 2 iOS scaffolding (`tauri ios init`, `Info.plist` local network/Files/`.board.json` UTI permissions) and a Swift `UIPencilInteraction` plugin spec/bridge for Apple Pencil double-tap (Pen ↔ Eraser) and Pro Squeeze customizable radial wheel (default: color wheel) exist in-repo without blocking web or desktop v1.0 releases.
**Plans**: 3/3 complete (`07-01`, `07-02`, `07-03` — Verified PASS in `07-VERIFICATION.md`)
**UI hint**: yes

## Progress

**Execution Order:**
Phases execute in numeric order: 1 → 2 → 3 → 4 → 5 → 6 → 7 (Phase 7B Apple signing track proceeds independently once macOS/Xcode/Apple Developer account is ready).

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Sync v2 Reliability, Security & Tauri Hardening | 3/3 | Complete | 2026-12-27 |
| 2. Security, Bundle Splitting, Version Hygiene & CI Expansion | 3/3 | Complete | 2026-12-27 |
| 3. Hot-Spot Modularization, WebGL/Touch Fixes & UI Polish | 3/3 | Complete | 2026-12-27 |
| 4. Community Plugin Ecosystem v1 | 3/3 | Complete | 2026-12-27 |
| 5. Performance Scaling, Lightweight Org & Print Export | 3/3 | Complete | 2026-12-27 |
| 6. Handwriting Lasso → AI Diagram Pipeline | 3/3 | Complete | 2026-12-27 |
| 7. Study Intuition Lenses & Native iPadOS Groundwork | 3/3 | Complete | 2026-12-27 |
| 8. Official Brand Identity, Wacom Space-Pan & GoodNotes Import | 1/1 | Complete | 2026-12-27 |
| 9. Instant Real-Time Laptop ↔ iPad Live Sync | 2/2 | Complete | 2026-12-29 |
| 10. Precision Eraser, Pen/Text Controls, Idea Header & Large-Board Performance | 3/3 | Complete | 2026-12-29 |
| 11. Line/Arrow Eraser, Windows Firewall Helper, Binary Picture Sync & Chrome Polish | 1/1 | Complete | 2026-12-29 |
