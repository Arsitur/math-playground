# Changelog

All notable changes to **Math Playground** are documented here. This project follows [Semantic Versioning](https://semver.org/).

## [0.1.0-beta.4] — 2026-12-29

### Added
- **Real-time PC ↔ iPad Live Sync:** bidirectional Server-Sent Events (SSE) + HTTP delta streaming with live in-progress ink previews, `LiveHub` epoch tracking, and Tauri IPC bridge — no more waiting on 5s polling.
- **Auto-follow synced edits (default on):** smoothly pans and zooms toward where your paired iPad or PC is writing/editing (toggle in Settings → Save & iPad).
- **Persistent pairing token + 6-digit PIN:** stays paired across PC restarts and rebuilds; standalone iPad Home Screen apps pair once with a rate-limited 6-digit code.
- **1-click Windows Firewall setup:** auto-detects if Windows Firewall blocks ports `5180–5195` and offers a single **Allow in Windows Firewall** button inside Settings → Save & iPad (uses full System32 paths with zero flashing consoles).
- **Binary picture sync (`/api/sync/picture/<hash>`):** uploads/downloads images out-of-band with `HEAD` deduplication and `"ref:<hash>"` board JSON, removing base64 bloat for picture-heavy and GoodNotes/PDF boards.
- **Precision partial eraser & line erasing:** default **Partial** mode cuts ink strokes and `L` lines cleanly (arrows delete whole); toggle **Whole stroke** anytime in Settings → Canvas & toolbar. Added eraser size dots and `↑`/`↓` thickness hotkeys for pen, marker, and eraser.
- **Custom text font size controls:** inline `− [size] +` stepper on notes plus slider & numeric input (`8–400`) in the selection bar.
- **Handwriting Lasso → AI Diagram pipeline:** freehand lasso crops handwritten sketches into PNGs for zero-key copy-prompt export or optional BYO-key / local Ollama conversion.
- **Study intuition lenses & brand refresh:** GPU WebGL2 complex domain coloring (3 examples), Web Audio Fourier wave **Listen (`▶`)**, Apple Pencil hover ring, official `#4 Twin Filament` icon, Wacom Spacebar-hold pan, GoodNotes 5/6 & PDF import, optional board pins/tags, vector PDF printing, and 10k-stroke spatial-grid performance.
- **Library transitions & cleaner chrome:** smooth fade/lift open, close, and tab-switch animations (respecting `prefers-reduced-motion`), removed redundant Boards icon and Settings `X` button.
- **Community plugin ecosystem v1:** strict manifest validation, async setup & runtime fault isolation, enable/disable/local-loader UI with trust warning, and 3 CI-checked starter templates.

### Changed
- Replaced automatic `(conflict copy)` duplication on LAN sync conflicts with clean in-place last-write-wins resolution.
- Default tool on iPad is now **Pen** (`Q` on desktop; `E` Eraser; `1–9, 0` color slots).
- Wider Idea header default (`520px`, auto-expanding divider with clean ellipsis).
- Large-board perf overhaul: O(1) order/mountable tracking, `SpatialGrid(256)` queries, `beside.ts` ink bucketing, chunked zoom-out tile painting, and LRU formula cache.

### Fixed
- **Offline boot regression:** removed `fflate` from the lazy `pdfjs` chunk group in `vite.config.ts`, stopping a 444 KB `pdfjs` preload from breaking offline startup.
- **Sync reliability:** fixed cross-board live edits advancing `lastSyncedMap`, unconditional `data:` → `ref:` stripping, stale higher-numbered IndexedDB log chunks on overwrite, missing `X-Sync-Pictures` / SSE CORS headers, `connectToLanUrl` overwriting working pairings before probing, and `removeBoardFromDisk` pending debounce timers.
- **UI & accessibility:** fixed Settings `Saved` pill timer loop (`$effect`), `tauri.localhost` QR URL fallback on Windows before Wi-Fi sync starts, `NaN` in custom text size input, `Library` focus trap/restoration & interrupted-outro dead-zone, missing `aria-label` on example links, missing `label="Eraser width"`, coarse-pointer `44px` tap targets / `16px` iOS inputs, and Paper-theme WCAG AA contrast on tinted pills.

### Security
- Header-first HTTP parsing with strict pre-auth Origin/token verification, per-route body caps (`4 KiB` pair / `10 MiB` live / `25 MiB` picture / `50 MiB` board), duplicate `Content-Length` & `Transfer-Encoding` rejection, base64 size cap before decode, and `withBackground()` hex color validation.
- Explicit Tauri CSP, `DOMPurify` SVG sanitizer allowlist, `ApprovedDir` IPC sandboxing, OS keychain credential storage, constant-time token verification, and `#[cfg(desktop)]` gating for iPadOS.
- Scrubbed personal email from unpushed history and local paths from tracked files.

## [0.1.0-beta.3] — 2026-12-27

### Added
- **Built-in PC ↔ iPad Wi-Fi Sync & universal pairing:** desktop app includes a zero-config LAN server (`Enable Wi-Fi sync` in Settings → Save & iPad) with a live QR code matching your real local IP — works for everyone, not hardcoded to one repo! Connected iPads auto-sync bidirectionally every 5s.
- **Customizable bottom toolbar:** default 5 colors, drag-to-reorder color list (with touch `↑`/`↓` arrows for iPad), max toolbar color count (`1–10`), show/hide color strip toggle, and per-tool visibility toggles in Settings → Canvas & toolbar.
- **Settings auto-save feedback:** calm `Saved` pill confirms every change saves instantly (no Save button required).
- **AI diagram paste prompt card:** Settings → General explains how to ask any AI for diagrams and paste with `Ctrl+V`, with a 1-click **Copy AI prompt** button.
- **Examples sandbox & Board ↔ Examples transfer:** opening any example stays ephemeral (never clutters **Boards**) with a quiet **Save copy** button; copy or move boards into **My examples**, or duplicate/move examples back to **Boards**.
- **Fullscreen button** in browser mode (top-right bar), with **Settings** moved cleanly to the very last position and dark/light toggle removed from the top bar.
- **Disk backup delay** (`1s` / `3s` / `5s` / `10s`) in Settings → Save & iPad; silent browser IndexedDB saves (no `Saving…` flicker).
- **Future roadmap** documented in `docs/ROADMAP.md` (native iPadOS build, lasso-to-diagram OCR, optional board categories).

### Fixed
- **iPad touch & palm rejection:** 1-finger pan and 2-finger zoom work from second zero on iPad; resting palms no longer block 2-finger tap Undo / 3-finger Redo / pinch-zoom; smoother pinch lock-in.
- **Pen brush & scribble fidelity:** raised light-pressure floor and gentle smoothing so thin Apple Pencil brushes no longer look pixelated/beaded; zoomed-out dense scribbles keep their exact shape.
- **Empty board hint:** removed calculus-only `dx = 0.001` prompt; clean universal hint on PC and minimal links only on iPad.

## [0.1.0-beta.2] — 2026-12-27

### Added
- **Claude / Codex-style Settings page** (`Ctrl+,` / `⌘,` + gear button in top-right and Boards page): General, Appearance & Colors, Canvas & Editor, Shortcuts, Save & iPad Connect, and Plugins.
- **Custom colors & theme presets:** Night / Paper / System theme modes, 6 curated presets (Default Night, Default Paper, Slate Minimal, Warm Paper, Solarized Dark, Chalk Board), custom accent color, custom paper background, and custom hex pickers for all 10 math/ink palette colors.
- **Canvas background styles & editor defaults:** Dots, Grid, or Blank paper, default note font (`Serif` / `Sans` / `Hand`), default note size, and configurable text toolbar idle delay.
- **Seamless iPad & tablet QR connect:** offline-generated QR code in Settings → Save & iPad (Live Web App or Current URL) for instant Add to Home Screen setup.
- **Idea header mode:** single-clicking with the Idea tool (`I`) now places a clean section header with an underline divider; dragging (or wrapping a selection) creates a scoped rectangle frame. Toggle any idea between Header and Frame from its selection bar.
- **Platform-aware shortcuts:** Mac displays native symbols (`⌘`, `⇧`, `⌥`, `⌫`, `↩`); iPad defaults to touch & Apple Pencil gestures with a toggle for external keyboards.
- **Lost-on-canvas rescue & jump-to-last:** `Shift+3` jumps to the most recently added item, and a quiet **Back to content** pill appears automatically when you pan or zoom away from everything on the board.
- **Start Here starter shelf:** new **60-second quick tour** and **Organize & format a board** interactive examples at the top of Examples (plus direct link from empty boards).

### Fixed
- **Text toolbar flash:** pressing `T` + click (or clicking existing text) no longer blinks the formatting toolbar away on focus; it stays calmly visible, steps aside while actively typing, and glides back after your configured pause (default `1.5s`).

## [0.1.0-beta.1] — 2026-12-27

First public beta release!

### Added
- **Smart `Ctrl+V` diagram import:** paste **Live Math Playground JSON** (`math-playground/diagram`), exported `.board.json` text, raw **SVG**, or **Mermaid** diagrams straight onto the board (plus drag-and-drop for `.svg`, `.mmd`, and `.mermaid` files).
- **Desktop app (Tauri 2):** downloadable Windows, macOS, and Linux builds wrapping the same fast offline-first workspace.
- **Automatic disk folder auto-save:** desktop app automatically mirrors every saved board (with full history & pictures) to `Documents/Math Playground` as `.board.json` files and restores them if browser storage is empty. Chrome/Edge users can also opt into a local auto-save folder from the Boards page.
- **Plugin & extension API:** `window.MathPlayground`, `registerPlugin`, `unregisterPlugin`, pluggable paste importers, and community example shelves — documented in `docs/PLUGINS.md` with a working example plugin.
- **Human-first README & docs:** new hero banner, `docs/GUIDE.md` (zero-intimidation beginner guide), `docs/DIAGRAMS.md` (copy-paste diagram specs), `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, MIT `LICENSE`, and issue/PR templates.
- **Automated CI, GitHub Pages live demo, and cross-platform GitHub Releases** on every `v*` tag.
