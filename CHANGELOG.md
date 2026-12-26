# Changelog

All notable changes to **Math Playground** are documented here. This project follows [Semantic Versioning](https://semver.org/).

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
