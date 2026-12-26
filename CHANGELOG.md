# Changelog

All notable changes to **Math Playground** are documented here. This project follows [Semantic Versioning](https://semver.org/).

## [0.1.0-beta.1] — 2026-12-27

First public beta release!

### Added
- **Smart `Ctrl+V` diagram import:** paste **Live Math Playground JSON** (`math-playground/diagram`), exported `.board.json` text, raw **SVG**, or **Mermaid** diagrams straight onto the board (plus drag-and-drop for `.svg`, `.mmd`, and `.mermaid` files).
- **Desktop app (Tauri 2):** downloadable Windows, macOS, and Linux builds wrapping the same fast offline-first workspace.
- **Automatic disk folder auto-save:** desktop app automatically mirrors every saved board (with full history & pictures) to `Documents/Math Playground` as `.board.json` files and restores them if browser storage is empty. Chrome/Edge users can also opt into a local auto-save folder from the Boards page.
- **Plugin & extension API:** `window.MathPlayground`, `registerPlugin`, `unregisterPlugin`, pluggable paste importers, and community example shelves — documented in `docs/PLUGINS.md` with a working example plugin.
- **Human-first README & docs:** new hero banner, `docs/GUIDE.md` (zero-intimidation beginner guide), `docs/DIAGRAMS.md` (copy-paste diagram specs), `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, MIT `LICENSE`, and issue/PR templates.
- **Automated CI, GitHub Pages live demo, and cross-platform GitHub Releases** on every `v*` tag.
