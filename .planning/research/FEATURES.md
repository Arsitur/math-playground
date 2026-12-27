# Feature Landscape: `v0.1.0-beta.3` → `v1.0`

**Project:** Math Playground (MIT, local-first infinite math whiteboard)
**Researched:** 2026-12-27
**Baseline Commit:** `9234572` (`v0.1.0-beta.3`)
**Classification Tags:** `Table Stakes` | `Differentiator` | `Defer / Anti-Feature`

---

## Executive Snapshot

Math Playground already ships a unusually deep core at `v0.1.0-beta.3`: 11 live object kinds (`note`, `ink`, `shape`, `image`, `idea`, `plane`, `space`, `maps`, `table`, `cells`, `net`) plus `thread`, a pure-TS math/CAS/neural-net engine, 44 built-in examples in ephemeral `sandbox` mode, tiled ink rendering, Apple Pencil palm-rejected gestures, a fault-isolated `window.MathPlayground` plugin hook, and a Tauri 2 desktop app with an embedded LAN HTTP server.

Getting to `v1.0` is **not** about adding more object types—it is about closing trust, reliability, and workflow gaps across the 7 product dimensions below while fiercely protecting the local-first, minimalist aesthetic.

---

## 1. PC ↔ iPad Local Sync UX

**What Already Exists (`v0.1.0-beta.3`):**
- Desktop Tauri app runs an embedded LAN HTTP server (`src-tauri/src/sync_server.rs`, `0.0.0.0:5180–5195`) serving static app assets and `/api/sync/info`, `/api/sync/boards`, `GET/PUT/DELETE /api/sync/board/<id>`.
- `Settings.svelte` (`Save & iPad` tab) renders a QR code via `qrcode`, an `Enable Wi-Fi sync` toggle on desktop, and a `Sync now` button on paired clients (`src/lib/board/sync.ts`).
- Clients probe `./api/sync/info` on startup and poll every `5000ms` via `planSyncDiff()` (`+100ms` clock-skew tolerance).
- **Critical existing gaps:** pull calls `importBoards()` which creates duplicate boards with new IDs; deletions resurrect on the next poll; `sync-updated` never fires on `DELETE`; `detect_lan_ip()` breaks offline (`127.0.0.1`); no pairing token or CORS restriction; no top-bar sync status indicator; no conflict resolution UX; polling continues while tab is hidden with no backoff; plain HTTP breaks `navigator.clipboard` and Web Crypto on iPad.

| Feature | Tag | Status vs Repo | UX Spec & Rationale |
|---------|-----|----------------|---------------------|
| **ID-preserving upsert & deletion tombstones** | `Table Stakes` | **New (fixes P0 bugs)** | Replace `importBoards()` in `sync.ts` with a dedicated upsert API keyed by board `id`, and propagate `{ id, deletedAt }` tombstones across both `sync_server.rs` and `library.ts` so deletions stick instead of resurrecting. |
| **Per-session QR pairing token & CORS lock** | `Table Stakes` | **New** | Embed a random per-session token in the QR URL fragment/query (stored once on the iPad and sent via header/cookie). Drop `Access-Control-Allow-Origin: *`. Offer a one-tap **Regenerate pairing code** button in `Save & iPad` to revoke old devices on shared Wi-Fi. |
| **Top-bar sync status pill (subtle, honest)** | `Table Stakes` | **New** (`TopLeft.svelte` only has `Not saved` / `Backup off` today) | Mirror `TopLeft.svelte`'s quiet pill pattern: silent when healthy/idle, brief spinner or green dot on sync, amber **`Sync paused`** when offline/PC asleep, red **`Sync conflict`** / **`Pair again`** when action is needed. Never steal canvas space. |
| **Offline-resilient polling & LAN IP discovery** | `Table Stakes` | **New (fixes bugs)** | Fix `detect_lan_ip()` for hotspots/no-internet LANs (enumerate local interfaces instead of only probing `8.8.8.8`/`1.1.1.1`). Pause 5s polling when `document.hidden`, use exponential backoff when the PC sleeps, and surface the last successful sync timestamp (`Synced 2m ago`) in Settings. |
| **Manual "Resolve conflict" choice** | `Table Stakes` | **New** | When both PC and iPad edit the same board offline (detected via base `changed`/`mark` or `If-Match` returning `409 Conflict`), never silently overwrite. Show a calm modal with three explicit choices: **Keep PC version**, **Keep iPad version**, or **Keep both (save duplicate)** — with object count, last-edited time, and `BoardSketch` preview side by side. |
| **Plain-HTTP pairing helper & fallback UX** | `Table Stakes` | **Partial** (fallbacks exist for IDs/clipboard) | Show a clear hint when LAN sync runs over plain `http://` (e.g., explain why **Add to Home Screen** behaves differently or why clipboard fallback fired) and provide a manual URL display if QR camera scan fails. |
| **Live push updates (SSE / WebSocket)** | `Differentiator` | **New** | Upgrade 5s polling to lightweight SSE once the Rust server hardens so strokes/boards appear on the other screen in <1s without battery drain. Nice polish after P0 sync is rock-solid; not required to call v1.0 done. |
| **Selective board sync / per-board sync toggle** | `Differentiator` | **New** | Optional "Local only" flag on huge reference boards so heavy image boards don't choke slow Wi-Fi or exceed payload caps. |
| **Cloud SaaS relay / user accounts / E2E cloud** | `Defer / Anti-Feature` | Out of scope | Contradicts MIT local-first zero-server philosophy and introduces ongoing hosting, privacy, and auth burden. |
| **Real-time Google-Docs-style CRDT multiplayer** | `Defer / Anti-Feature` | Out of scope | High complexity across 11 object kinds, ProseMirror notes, and ink tiles. Single-user PC ↔ iPad turn-based sync with conflict choice covers 95% of the study workflow. |

---

## 2. Community Plugin Ecosystem v1

**What Already Exists (`v0.1.0-beta.3`):**
- `window.MathPlayground` exposes `version`, `registerPlugin`, `unregisterPlugin`, `listPlugins`, `registerPasteImporter`, and `Page` (`src/lib/plugins/registry.ts`).
- Synchronous `setup(api)` errors roll back registered disposers and record `{ enabled: false, error }`.
- `PluginAPI` supports `registerCommand`, `registerPasteImporter`, `registerExampleShelf`, and `onDispose` (`src/lib/plugins/types.ts`).
- `docs/PLUGINS.md` and `docs/plugins/example-plugin.ts` exist, **but** `docs/PLUGINS.md` has stale strings (`0.1.0-beta.1`, `42 built-in examples` vs current `0.1.0-beta.3` and `44`).
- `Settings.svelte`'s `Plugins` tab is **read-only**—it can list plugins, nothing more.
- **Existing gaps:** no async `setup()` rejection catch, no runtime `try/catch` around `command.run()` or `importer.import()`, no manifest schema, no enable/disable toggle, no local loader UI, and no explicit trust-boundary warning in docs.

| Feature | Tag | Status vs Repo | UX Spec & Rationale |
|---------|-----|----------------|---------------------|
| **Strict plugin manifest schema & validation** | `Table Stakes` | **Partial** (`MathPlaygroundPlugin` interface exists; no runtime validation) | Validate required fields (`id` reverse-DNS, `name`, SemVer `version`, `apiVersion` compatibility range, optional `description`/`author`/`homepage`, `setup` function) before activation. Return readable validation errors in the Plugins tab instead of silent failure. |
| **Fault-isolated async & runtime boundaries** | `Table Stakes` | **New (hardens existing)** | Await/catch async rejections from `setup()`, and wrap every `command.run()`, `importer.import()`, and `importer.match()` call in `try/catch` with a toast naming the faulting plugin. |
| **Enable / disable toggle & remove button** | `Table Stakes` | **New** (`unregisterPlugin()` exists internally, no UI) | Add a `Switch` toggle per loaded plugin in `Settings → Plugins` that calls `unregisterPlugin` / re-activates without deleting persisted config, plus a `Remove` button for locally loaded plugins. |
| **Local plugin loader UI (file / paste / dev URL)** | `Table Stakes` | **New** | Let users click **Load local plugin…** in `Settings → Plugins` to import a `.js`/`.mjs` bundle (or local file path in Tauri desktop), preceded by a **one-time plain-language trust warning** (*"Plugins run with full access to your boards and app—only load scripts you trust"*). Persist enabled state across reloads. |
| **Updated `docs/PLUGINS.md` & starter templates** | `Table Stakes` | **Partial** (`docs/PLUGINS.md` & `example-plugin.ts` exist, outdated) | Fix version drift (`0.1.0-beta.3` / derive dynamically), update example count (`44`), document exact trust boundary (trusted local scripts, not sandboxed), add `apiVersion` and manifest rules, and provide 3 copyable starter templates: (1) Command + Note insertion, (2) Custom `Ctrl+V` Paste Importer (e.g., CSV → table), (3) Interactive Example Shelf using `Page`. |
| **Built-in "Copy starter template" / plugin test button** | `Differentiator` | **New** | In `Settings → Plugins`, include a compact empty-state card with a **Download starter `.js`** link and **Open Plugin Guide** link so curious tinkerers can build a plugin in under 2 minutes. |
| **Plugin hook for custom SelectionBar / Lasso actions** | `Differentiator` | **New** | Allow plugins to register contextual actions when objects are selected (e.g., "Export selection as LaTeX" or "Send to Anki"), cleanly unlocking community AI/export plugins without core bloat. |
| **Hosted plugin marketplace / registry / auto-updater** | `Defer / Anti-Feature` | Out of scope | Requires moderation, code signing, hosting, and malware review—massive overhead for an MIT local-first tool at v1.0. Link to a simple GitHub topic (`math-playground-plugin`) or curated `COMMUNITY.md` list instead. |
| **Full WASM / iframe sandbox isolation** | `Defer / Anti-Feature` | Out of scope | Breaks ergonomic access to `Page`, live board APIs, and `Ctrl+V` importers; overkill for v1.0 as long as local plugins require explicit user opt-in + clear trust warning. |
| **Remote URL auto-executing plugins without prompt** | `Defer / Anti-Feature` | Anti-feature | Major XSS/supply-chain risk, especially inside Tauri desktop where WebView has IPC privileges. Never auto-run arbitrary remote plugin URLs. |

---

## 3. Handwriting Lasso → AI Diagram UX

**What Already Exists (`v0.1.0-beta.3`):**
- Rectangular marquee selection (`k: 'region'`) in `src/lib/board/tools/select.ts`.
- Full ink stroke engine (`src/lib/objects/ink/`, `InkLayer` tiled canvas).
- Mature `Ctrl+V` / drop diagram importer (`src/lib/ui/diagram-import.ts`) that compiles `math-playground/diagram` JSON into live reactive objects via `Page`.
- An `AI_PROMPT` copy card already exists in `Settings.svelte` (lines 129–140).
- **Existing gaps:** no freehand Lasso selection tool; no snapshot export of selected strokes/region; no contextual "Convert handwriting" workflow; no pluggable BYO-key converter.

| Feature | Tag | Status vs Repo | UX Spec & Rationale |
|---------|-----|----------------|---------------------|
| **Freehand Lasso selection tool** | `Table Stakes` (prerequisite) | **New** (only rectangular marquee exists) | Add a toggleable Lasso mode (in toolbar `+` menu / shortcut / inside Select long-press) that draws a smooth dashed loop and selects all `ink` (and optionally other objects) whose bounds/points lie inside the polygon. Essential on iPad where handwritten equations rarely align in neat rectangles. |
| **Zero-cost "Snapshot → Copy for AI" flow** | `Table Stakes` (core v1.0 flow) | **New** | Minimal 3-tap flow directly from `SelectionBar` when ink is selected: **Convert → Copy image + prompt**. Renders a tight, high-contrast PNG snapshot (forced light paper background for OCR accuracy even in Night mode!) plus the concise `math-playground/diagram` / LaTeX / Mermaid instruction prompt ready to paste into ChatGPT, Claude, or Gemini—then user hits `Ctrl+V` back onto the board. Zero API key, zero cloud dependency, matches the existing MIT philosophy. |
| **Preview snapshot modal with target format picker** | `Table Stakes` | **New** | Before copying or calling an API, show a compact preview card of the exact cropped PNG (with white/transparent background toggle and padding) and a `Segmented` target picker: **`Live diagram` (`math-playground/diagram`)**, **`LaTeX`**, or **`Mermaid`**. Prevents wasted tokens/retries on clipped strokes. |
| **Side-by-side result review (never destroy handwriting)** | `Table Stakes` | **New** | Place converted live objects **beside** (or offer **Replace / Place beside**) the original handwritten strokes inside an Undo-able `Gesture`. If OCR misreads a sign or exponent, the user's original ink is untouched and one `Cmd+Z` reverts cleanly. |
| **Pluggable BYO-key / local endpoint converter** | `Differentiator` | **New** | Optional config inside `Settings → General` (or a first-party optional plugin!) for an OpenAI-compatible vision endpoint (`baseUrl`, `model`, `apiKey` stored strictly locally in browser/OS keychain, **never** synced over LAN or exported in `.board.json`). Enables 1-tap conversion directly to live `note` + `plane` + `thread` objects without leaving iPad. Also supports **Ollama / LM Studio** on localhost! |
| **Direct LaTeX → live Math note insertion** | `Differentiator` | **New** | When the converter outputs LaTeX (single line or system of equations), drop it straight into a live executable `note` object (wired into `World`) instead of static text or an image. |
| **Mandatory cloud AI subscription / built-in proxy** | `Defer / Anti-Feature` | Out of scope | Explicitly out of scope in `PROJECT.md`: no mandatory accounts, keys, telemetry, or SaaS billing. |
| **Auto-converting every stroke silently while writing** | `Defer / Anti-Feature` | Anti-feature | Ruinous for thinking/scratchwork flow and battery life on iPad; conversion must always be deliberate (lasso → trigger). |
| **Bundling a 500 MB+ local OCR model into the core app** | `Defer / Anti-Feature` | Anti-feature | Blows up Math Playground's tiny ~5–6 MB Tauri installer and offline PWA precache. Offer it only as an optional external plugin/endpoint. |

---

## 4. Optional Board Organization

**What Already Exists (`v0.1.0-beta.3`):**
- `src/lib/ui/Boards.svelte` shows a flat responsive grid of `BoardSketch` cards sorted by `changed` descending.
- `src/lib/ui/Library.svelte` has a `SearchField` matching `card.name` via `fuzzy()`.
- `Card` interface in `src/lib/board/persist.ts` stores `v, id, name, made, changed, camera, mark, steps, count, pictures, sketch` — no `tags`, `pinned`, or `folder` field yet.
- `src/lib/examples/` already organizes built-in examples into 6 visual shelves + `My examples`.
- **Decision in `PROJECT.md`:** Keep boards flat by default; avoid UI clutter while small.

| Feature | Tag | Status vs Repo | UX Spec & Rationale |
|---------|-----|----------------|---------------------|
| **Flat default view (zero setup tax)** | `Table Stakes` | **Existing** | Users with 1–10 boards see the exact same calm grid with zero empty folder rows, zero "Create workspace" prompts, and zero visual noise. |
| **Favorites / Pinned boards** | `Table Stakes` | **New** | Optional `pinned?: boolean` on `Card` (and `BoardFile` v1-compatible optional field). Right-click / `...` menu → **Pin to top**. Pinned boards float to the front with a quiet star/pin icon; zero extra layout chrome when none are pinned. |
| **Lightweight optional tags & filter pills** | `Differentiator` | **New** | Optional `tags?: string[]` on `Card` (max ~5 short tags, lowercase normalized, editable inside the board `...` menu). **Hide the tag filter bar completely until at least 1 board has a tag.** When tags exist, render a slim horizontal pill row (`All`, `Calculus`, `Exam Prep`, …) right below the header. Far lighter than rigid nested folders—a board like "Fourier Midterm" can wear both `Waves` and `Exam`. |
| **Enhanced search (name + tag + object preview)** | `Table Stakes` | **Partial** (`Boards.svelte` searches `card.name` only) | Extend `Boards.svelte` fuzzy search to match `card.tags` alongside `card.name` (e.g., typing `calc` finds both "Calculus 2" and any board tagged `calc`). Add `Cmd/Ctrl+K` / `/` hint for finding boards quickly from inside a canvas. |
| **Sync & migration safety for metadata** | `Table Stakes` | **New** | Add `tags` and `pinned` as optional fields keeping `BoardFile.v === 1` backward-compatible with older `.board.json` files (never break existing exports). |
| **Deep nested folders / sub-folder trees** | `Defer / Anti-Feature` | Anti-feature | Adds drag-into-folder complexity, path renaming bugs across LAN sync, and desktop-file-manager clutter inside a calm study whiteboard. |
| **Spaces / Workspaces / Team permissions / Kanban** | `Defer / Anti-Feature` | Anti-feature | Belongs to Notion/Miro, not a focused local-first math whiteboard. |
| **Full-text search inside 100k ink strokes / every board blob** | `Defer / Anti-Feature` | Defer to post-v1.0 | Expensive to index on startup and in IndexedDB; name + tags cover 90% of board recall until library size justifies a lazy search index. |

---

## 5. Advanced Study Output & Intuition Tools

**What Already Exists (`v0.1.0-beta.3`):**
- Single shared WebGL2 renderer (`src/lib/objects/space/card/painter.ts`) using `Three.js` `RawShaderMaterial` + GLSL3 for 3D `space` objects.
- 2D `plane` already supports `line`, `dots`, `strips`, `bars`, `fill`, `arrow`, `point`, `heat`, `contours`, `field`, `map`, `floor` (`src/lib/board/types.ts`).
- `src/lib/examples/waves.ts` already includes `'Walking to −1'`, `'Circles that draw a square'`, and `'Which notes are in a sound?'`.
- Export currently only writes `.board.json` (plus pasted diagrams saved as PNG). **No PDF/print output, no Web Audio API / `AudioContext`, and no complex domain coloring shader exist yet.**

| Feature | Tag | Status vs Repo | UX Spec & Rationale |
|---------|-----|----------------|---------------------|
| **Printable PDF / Print worksheet export** | `Table Stakes` | **New** | Add **Export → Printable PDF…** (in board `...` menu & `/` palette). Two clean modes: **Current view** and **Entire board (auto-tiled A4/Letter pages with margins)**. Always force **Paper (light) theme** for ink-friendly printing, hide floating chrome/dots toggle, and render crisp vector notes/LaTeX + high-DPI plots via native print stylesheet (`@media print` + `window.print()`) with optional header (board title + date + page numbers). Zero heavy PDF library bloat in the main bundle! |
| **GPU complex domain coloring card/mode** | `Differentiator` | **New** | Leverage the **existing shared WebGL2 renderer** (`painter.ts` — do NOT spin up a new WebGL context!) as either a new `as: 'domain'` view on `plane` or a dedicated complex plane option. Evaluate `f(z)` in GLSL/fragment shader (hue = `arg(f(z))`, lightness/rings = `log|f(z)|` + optional contour lines for modulus & phase) with live pan/zoom at 60fps. Pair with 2–3 new built-in examples (e.g., `1/z`, `Γ(z)`, `ζ(s)` approximation) and a legend swatch explaining phase angle colors. |
| **Optional Web Audio Fourier / wave listening** | `Differentiator` | **New** | Add a quiet **Listen (`▶`)** button inside `SelectionBar` / row controls when a compatible `f(t)` / Fourier series wave row is selected (especially lighting up existing `waves.ts` examples like `'Circles that draw a square'` and `'Which notes are in a sound?'`). Uses lazy browser `AudioContext` (zero deps, strictly opt-in click—never auto-play), soft fade-in/fade-out envelope (no speaker pop), master volume safety limiter, and visual playhead sweeping the graph in sync with audio! |
| **Custom vector/PDF annotation importer (GoodNotes-style)** | `Defer / Anti-Feature` | Defer to v1.1+ | Great study feature eventually, but pulls in `pdf.js` (~1–2 MB + worker complexity + annotation sync). Keep v1.0 focused on clean **export** first. |
| **Full DAW / MIDI sequencer / multi-track audio editor** | `Defer / Anti-Feature` | Anti-feature | Keep audio strictly a 1-click math intuition lens (hear a wave/harmonic sum), not a music production tool. |
| **Pixel-by-pixel CPU domain coloring fallback for arbitrarily deep CAS** | `Defer / Anti-Feature` | Anti-feature | Keep complex domain coloring GPU-first for interactive speed; fall back gracefully with a clear message if a complex expression isn't shader-compilable (rather than silently wrong or freezing the main thread). |

---

## 6. Native iPadOS App UX Expectations

**What Already Exists (`v0.1.0-beta.3`):**
- Web/PWA already handles `isIPad()`, Apple Pencil detection (`localStorage`), palm rejection (`PALM = 160ms`, `FAT = 58px`), 1-finger pan + 2-finger pinch/undo + 3-finger redo, Pencil eraser button/flip, `getCoalescedEvents`/`getPredictedEvents`, `env(safe-area-inset-*)` in `TopLeft.svelte`/`Zoom.svelte`/`Library.svelte`, and browser Fullscreen toggle in `History.svelte` (hidden in standalone PWA/Tauri).
- **Existing gaps:** browser WebKit cannot expose Apple Pencil barrel **double-tap** or **Pencil Pro squeeze**; no hover preview cursor; Safari has no `showDirectoryPicker()` (so iPad lacks automated external backup); WebKit enforces tight aggregate canvas memory caps and ~8–16 WebGL contexts; no WebKit E2E tests in CI.

| Feature | Tag | Status vs Repo | UX Spec & Rationale |
|---------|-----|----------------|---------------------|
| **Safe areas & full-screen chrome-less canvas** | `Table Stakes` | **Partial** (CSS insets exist; native wrapper new) | In Tauri 2 iPadOS shell, verify `viewport-fit=cover`, home-indicator clearance, Dynamic Island / split-view / Stage Manager resizing, and zero Safari URL bar. Hide web-only fullscreen toggle automatically (already gated on `isTauriApp()`). |
| **Apple Pencil 2 / Pro double-tap (Pen ↔ Eraser)** | `Table Stakes` (native app) | **New** | Bridge native iOS `UIPencilInteraction` (`onTap`) into the WebView to respect the user's **iPadOS Settings → Apple Pencil** preference (toggle Pen ↔ Eraser, toggle last tool, or show palette). Also handle **Pencil Pro squeeze** hook cleanly when supported by iPadOS SDK. |
| **Apple Pencil hover preview** | `Table Stakes` (iPad M2/Pro/Air) | **New** | When hovering Apple Pencil (`pointermove` with `pointerType === 'pen' && pressure === 0 && buttons === 0` or native hover bridge), draw a crisp lightweight ink-size / eraser-radius ring on the `over` canvas before touch-down so precision math sketching feels native. |
| **iCloud Drive backup folder sync** | `Table Stakes` (native app) | **New** | Since iPad Safari lacks `showDirectoryPicker()`, expose a native iOS document-picker / app-ubiquity **iCloud Drive backup folder** inside `Save & iPad` so iPad boards automatically mirror portable `.board.json` files outside WebKit's evictable IndexedDB. |
| **Scribble compatibility & smart field focus** | `Table Stakes` | **Partial** (needs WebKit QA) | Ensure Apple Pencil **Scribble** writes cleanly into board title rename inputs (`TopLeft.svelte`), search fields (`Library.svelte`), and tag inputs without triggering board drag/pan—while explicitly **disabling** accidental Scribble hijacking over the infinite drawing canvas and ProseMirror math fields. |
| **Native Files app / AirDrop `.board.json` Open-In** | `Differentiator` | **New** | Register `.board.json` UTI/document type in the iOS app manifest so tapping a shared board file in Files, Mail, or AirDrop opens it directly in Math Playground. |
| **WebKit / iPadOS memory & gesture verification** | `Table Stakes` | **New** | Add WebKit Playwright smoke tests and verify aggregate canvas memory under heavy ink + multiple 3D `space` cards (single shared painter already protects WebGL contexts). |
| **Mandatory App Store purchase / IAP paywall** | `Defer / Anti-Feature` | Anti-feature | Keep Math Playground free & MIT open-source; PWA + LAN sync remains a first-class zero-cost path alongside any native iPadOS build. |
| **Custom gesture overhaul replacing OS conventions** | `Defer / Anti-Feature` | Anti-feature | Keep standard GoodNotes/Procreate muscle memory (2-finger undo, 3-finger redo, double-tap Pen↔Eraser). |

---

## 7. UI Polish Bar for `impeccable` Audit

**What Already Exists (`v0.1.0-beta.3`):**
- Clean neutral floating chrome using `tokens.css` custom properties (`Night` default + `Paper` daylight).
- `IconButton.svelte`, `TopLeft.svelte` (`.name`/`.field`), and `Zoom.svelte` (`.percent`) already bump to `44px` on `@media (pointer: coarse)`.
- `Settings.svelte` uses a clean two-column Claude/Codex-style layout with instant auto-save and a `Saved` indicator.
- **Specific concrete audit defects found in the codebase:**
  1. **`Settings.svelte` lacks `@media (pointer: coarse)` completely** — `.nav-item` (`34px`), `.tool-chip` (`30px`), `.btn` (`32px`), color reorder buttons (`22px–26px`), and `.sc-row` (`28px`) are undersized for iPad fingers.
  2. **`TopLeft.svelte` status pills** (`.save-copy` and `.failed`) are `24px` tall with no coarse-pointer hit-area expansion.
  3. **Contrast failure on `--faint` text** — measured against `src/lib/theme/tokens.css`:
     - Night `--faint` (`#61646c`) on `--paper` (`#0f1012`) = **3.22:1**, on `--surface` (`#17181b`) = **3.00:1** (fails WCAG AA 4.5:1!).
     - Paper `--faint` (`#8a8e96`) on `--paper` (`#ffffff`) = **3.29:1** (fails WCAG AA 4.5:1!).
     - Night/Paper `--muted` (`#8d9097` / `#5f636b`) pass AA (**5.55:1** and **6.03:1**), so the fix is surgical.
  4. **Settings discoverability & monolith:** `Settings.svelte` is **1,356 lines** mixing 6 unrelated sections; AI prompt card, backup folder, LAN pairing, and plugin loader are buried without deep-linking/search or clear cross-links (e.g., clicking a `Sync paused` pill should jump straight to `Settings → Save & iPad`).
  5. **Keyboard navigation & focus trapping:** Needs formal audit across `Dialog`, `Settings` sidebar tabs (arrow-key roving tabindex), `Boards` grid, `SelectionBar` popover menus, and `Command Palette` — plus verifying every `:focus-visible` ring is crisp in both `Night` and `Paper`.

| Feature / Bar | Tag | Status vs Repo | Concrete Acceptance Criteria |
|---------------|-----|----------------|------------------------------|
| **WCAG AA contrast (`>= 4.5:1`) on all readable text** | `Table Stakes` | **Fix existing** (`--faint` fails at 3.0–3.3:1) | Reserve `--faint` strictly for disabled/decorative glyphs, OR raise `--faint` luminance to `>= 4.5:1` on both `--paper` and `--surface` (Night & Paper). Verify all 10 semantic math colors (`--c-*`) remain `>= 4.5:1` on both papers. |
| **44×44px minimum touch targets on `@media (pointer: coarse)`** | `Table Stakes` | **Fix existing** (`Settings.svelte` & `TopLeft.svelte` pills miss this) | Audit every interactive button/chip/toggle/nav-item/swatch in `Settings.svelte`, `TopLeft.svelte` (`.save-copy`, `.failed`), `Toolbar.svelte`, `SelectionBar.svelte`, and `Boards.svelte`. Ensure visible or invisible tap area reaches `>= 44×44px` on coarse pointers (Apple HIG). |
| **Full keyboard navigation & focus visibility** | `Table Stakes` | **Audit & harden** | Every modal/dialog traps focus and restores it on `Esc`; `Settings` tabs support ArrowUp/ArrowDown; `Boards` cards + `...` menu work entirely by keyboard; every control shows a visible high-contrast `:focus-visible` ring without clipping inside overflow containers. |
| **Settings discoverability & deep-link jumps** | `Table Stakes` | **New** (decompose `Settings.svelte` first) | Split `Settings.svelte` into `src/lib/ui/settings/*` components. Support opening directly to any section from contextual triggers (`Sync` pill → `connect`, `Backup off` → `connect`, plugin error toast → `plugins`). Add a compact **status dot** inside the Settings button / `Save & iPad` nav row when sync or backup needs attention. |
| **Consistent micro-copy & platform accuracy** | `Table Stakes` | **Fix existing** | Audit every shortcut hint (`Cmd` vs `Ctrl`, hide irrelevant keyboard hints on iPad unless external keyboard is toggled—already started in `Settings.svelte`), remove stale version numbers (`0.1.0-beta.1` in `docs/PLUGINS.md`), and keep error toasts plain-language and actionable. |
| **Settings fuzzy search bar** | `Differentiator` | **New** | Optional tiny search box at the top of `Settings` sidebar once Settings grows with Lasso AI BYO-key, sync pairing controls, and plugin loader. |
| **Over-engineered theme builder / CSS editor** | `Defer / Anti-Feature` | Anti-feature | Current presets + accent + custom 10-color palette covers tinkering cleanly; don't bloat Settings into a VS Code workbench. |

---

## Feature Dependencies

```text
[P0: ID-preserving upsert + tombstones + pairing token]
   ├──► [Top-bar sync status pill]
   ├──► [Manual "Resolve conflict" modal]
   └──► [Optional live SSE push (v1.1)]

[P1: Settings.svelte decomposition]
   ├──► [impeccable audit: 44px touch targets + contrast + keyboard nav]
   ├──► [Settings → Plugins: enable/disable + local loader UI + trust warning]
   ├──► [Settings → Save & iPad: regenerate pairing token + iCloud Drive folder]
   └──► [Settings → Lasso AI optional BYO-key config]

[P1: Freehand Lasso selection tool]
   └──► [Snapshot PNG preview + "Copy for AI" prompt]
           ├──► [Result placement beside handwriting (Undo-safe)]
           └──► [Optional BYO-key / local Ollama vision converter]

[P1: Card optional metadata (pinned, tags) keeping BoardFile.v = 1]
   ├──► [Pin to top in Boards.svelte]
   └──► [Lazy tag pill filter bar + tag-aware fuzzy search]

[Independent Study Intuition & Output]
   ├──► [Printable PDF / @media print light-paper stylesheet]
   ├──► [WebGL2 complex domain coloring (reuses shared painter.ts)]
   └──► [Web Audio Fourier/wave listen button (reuses waves.ts/plane rows)]

[Native iPadOS Shell (Tauri 2 iOS)]
   ├──► [UIPencilInteraction double-tap Pen↔Eraser bridge]
   ├──► [Pencil hover preview (also testable in WebKit)]
   └──► [iCloud Drive backup folder sync]
```

---

## Recommended `v1.0` Scope vs Post-`v1.0`

### Ship in `v1.0` (High-Trust Core + Signature Study Workflows)
1. **Sync Reliability & Security (`Table Stakes`):** ID-preserving upsert, deletion tombstones, pairing token + CORS lock, offline LAN IP detection, top-bar sync status pill, offline backoff, manual **Resolve conflict** dialog.
2. **UI Craft & `impeccable` Polish Bar (`Table Stakes`):** Decompose `Settings.svelte`, bump all coarse-pointer targets to `44px`, fix `--faint` WCAG AA contrast, tighten keyboard nav/focus, contextual deep links to Settings tabs, update stale docs (`docs/PLUGINS.md`).
3. **Community Plugin Ecosystem v1 (`Table Stakes`):** Manifest validation, async/runtime error isolation, enable/disable toggle, local plugin loader UI with trust warning, updated `docs/PLUGINS.md` + 3 starter templates.
4. **Handwriting Lasso → AI Diagram v1 (`Table Stakes` core):** Freehand lasso tool → tight light-background PNG snapshot preview → target format picker (`math-playground/diagram` / `LaTeX` / `Mermaid`) → **Copy image + prompt** zero-key flow + Undo-safe beside placement.
5. **Lightweight Board Organization (`Table Stakes` + 1 small `Differentiator`):** `pinned` boards + optional `tags` (filter bar hidden when unused) + tag-aware fuzzy search, all `BoardFile.v = 1` compatible.
6. **Printable PDF Worksheet Export (`Table Stakes`):** Light-theme `@media print` / tiled board export using zero extra heavy bundle deps.

### Good `v1.0` Bonus or `v1.1` Follow-Up (`Differentiators`)
- Optional BYO-key / local Ollama vision converter on top of Lasso → Snapshot.
- GPU complex domain coloring mode reusing the existing shared WebGL2 `painter.ts` + 2–3 showcase examples.
- Web Audio opt-in **Listen (`▶`)** button for Fourier/wave rows.
- Apple Pencil hover preview (can land in web/PWA too).
- Plugin contextual SelectionBar actions hook.
- Native iPadOS App Store build (Tauri 2 iOS + `UIPencilInteraction` double-tap + iCloud Drive backup + `.board.json` Open-In) — track as dedicated milestone if Apple signing/Xcode build cadence would delay core `v1.0`.

---

## Anti-Features Summary (Explicitly Do NOT Build for `v1.0`)

| Anti-Feature | Why Avoid | What to Do Instead |
|--------------|-----------|-------------------|
| Hosted cloud SaaS / user accounts / subscriptions | Breaks MIT local-first promise and creates server cost/liability | Harden local PC ↔ iPad Wi-Fi sync + iCloud/folder backups |
| Real-time CRDT multiplayer | Massive complexity across 11 object kinds & ink tiles | Reliable turn-based sync with conflict choice UI |
| Hosted plugin marketplace / auto-updating remote scripts | Moderation, signing, and supply-chain security overhead | Local loader UI + trust warning + `docs/PLUGINS.md` + GitHub topic |
| Mandatory AI API keys or bundled 500 MB+ local OCR | Destroys zero-key onboarding & ~5–6 MB installer size | Zero-key **Copy snapshot + prompt** default; BYO-key/Ollama optional |
| Deep nested folders / Notion-style workspaces | Clutters calm minimalist study canvas | Flat default + optional `pinned` & lazy `tags` |
| Heavy `pdf.js` annotation editor / DAW audio suite | Bundle bloat & scope creep | Clean `@media print` PDF export + 1-click wave listening lens |
| Creating extra WebGL contexts for domain coloring | Hits browser ~8–16 WebGL context cap (especially iPadOS) | Reuse existing shared `src/lib/objects/space/card/painter.ts` |

---

## Sources (Repo-Verified)

- `.planning/PROJECT.md` (milestone goals, constraints, out-of-scope decisions)
- `.planning/codebase/ARCHITECTURE.md` (component boundaries, input/touch, persistence, single WebGL2 renderer)
- `.planning/codebase/CONCERNS.md` (P0 sync bugs, LAN security, bundle size, missing tests)
- `docs/ROADMAP.md` & `docs/PLUGINS.md` & `docs/plugins/example-plugin.ts`
- `src/lib/board/sync.ts`, `src/lib/board/library.ts`, `src/lib/board/persist.ts` (`Card`), `src/lib/board/types.ts`, `src/lib/board/tools/select.ts`
- `src/lib/plugins/types.ts`, `src/lib/plugins/registry.ts`
- `src/lib/ui/Settings.svelte`, `src/lib/ui/Boards.svelte`, `src/lib/ui/Library.svelte`, `src/lib/ui/TopLeft.svelte`, `src/lib/ui/History.svelte`, `src/lib/ui/IconButton.svelte`, `src/lib/ui/Zoom.svelte`, `src/lib/ui/Toolbar.svelte`, `src/lib/ui/SelectionBar.svelte`, `src/lib/ui/diagram-import.ts`
- `src/lib/theme/tokens.css` (WCAG contrast ratios computed directly: Night `--faint` 3.22:1 / 3.00:1, `--muted` 5.55:1; Paper `--faint` 3.29:1, `--muted` 6.03:1)
- `src/lib/examples/waves.ts` (`Circles that draw a square`, `Which notes are in a sound?`, `Walking to −1`)
