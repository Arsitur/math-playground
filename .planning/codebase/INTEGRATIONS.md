---
last_mapped_commit: 9234572d9a7e7cdd1aafe8f2792ecc4e62d7e5bf
last_mapped_at: 2026-12-27
---
# External Integrations

**Analysis Date:** 2026-12-27

## APIs & External Services

**Cloud / Third-Party APIs:**
- None. Math Playground is 100% local-first and offline-capable with zero backend API calls, telemetry, or third-party cloud SDKs.
- Only hardcoded external URL in `src/`: `FALLBACK_WEB_URL = 'https://arsitur.github.io/math-playground/'` (`src/lib/ui/Settings.svelte`), used strictly as the QR code fallback target when running outside HTTP(S) without an active LAN sync server.

**Same-Origin Desktop LAN Sync API (local HTTP only):**
- Probed and consumed via relative `./api/sync/*` `fetch()` calls in `src/lib/board/sync.ts`:
  - `GET ./api/sync/info` — Startup probe (`1200ms` `AbortController` timeout); expects `{ ok: true, app: "math-playground", version, count }`
  - `GET ./api/sync/boards` — Lists board metadata (`{ id, name, changed }[]`)
  - `GET ./api/sync/board/<id>` — Downloads a full `.board.json` document
  - `PUT ./api/sync/board/<id>` — Uploads a `.board.json` document (validates `format === "math-playground/board"`)
  - `DELETE ./api/sync/board/<id>` — Removes a board file on the host (server-supported in `src-tauri/src/sync_server.rs`; not currently called by client `syncNow()`)
  - `OPTIONS *` — CORS preflight (`Access-Control-Allow-Origin: *`, methods `GET, PUT, DELETE, OPTIONS`)

## Data Storage

**Primary Browser Database (IndexedDB):**
- `BrowserVault` (`src/lib/board/vault.ts`) wraps `idb-keyval` with a dedicated store `createStore('math-playground', 'records')`.
  - Key namespaces (`src/lib/board/persist.ts`, `src/lib/board/pictures.ts`):
    - `card/<id>` — Board metadata, camera, `mark` concurrency token, step/object counts, picture list, and preview sketch
    - `board/<id>` — Periodic snapshot of serialized board objects
    - `log/<id>/<000000>` — Chunked append-only edit history logs (`PIECE = 64_000` chars per chunk; full snapshot rewritten for boards `< 250_000` chars or when delta exceeds `1/3` weight)
    - `picture/<hash>` — Content-addressed image bytes (`ArrayBuffer` + MIME type, max `60 MB` ingest, downscaled to `LONGEST = 2400px`)
  - Supports atomic guarded write transactions (`guard: { key, ok }`) using `IDBTransaction.commit?.()` to avoid clobbering concurrent tab edits.
- Separate default `idb-keyval` store (`keyval-store` / `keyval`) used in `src/lib/board/autosave.ts` to persist `FileSystemDirectoryHandle` under key `math-playground:disk-handle`.
- Requests durable storage via `navigator.storage?.persist?.()` after saving (`src/lib/board/persist.ts`).

**Browser `localStorage` Keys:**
- `math-playground:rescue:<id>` — Unsaved edit rescue buffer written on page hide/unload (`src/lib/board/persist.ts`)
- `math-playground:save-dir` — Selected Tauri desktop auto-save directory path (`src/lib/board/autosave.ts`)
- `math-playground:lan-sync` — `'1'`/`'0'` flag to auto-restart desktop LAN sync server on launch (`src/lib/board/sync.ts`)
- `math-playground:prefs:v1` — User preferences JSON (`src/lib/theme/prefs.svelte.ts`)
- `math-playground:theme` — Current/legacy theme (`src/lib/theme/theme.svelte.ts`, read fallback in `src/lib/theme/prefs.svelte.ts`)
- `math-playground:last` — Last opened board ID (`src/lib/ui/address.ts`)
- `math-playground:inks` — Custom/recent ink colors (`src/lib/ui/inks.ts`)
- `math-playground:pencil` — Stylus/pencil input preference (`src/lib/board/input.ts`)

**Disk Autosave & Mirroring (`src/lib/board/autosave.ts`):**
- Mirrors boards as `<name> [<id>].board.json` (stale renamed files matching `[<id>].board.json` are deleted cleanly).
- Three runtime modes (`DiskMode`):
  - `tauri` — Automatic via Tauri IPC commands (`autosave_default_dir` defaults to `<Documents>/Math Playground` with fallback to `<AppData>/Math Playground`; atomic `.tmp` write + rename; max `50 MB` per file on read in `src-tauri/src/lib.rs`)
  - `web-folder` — Persistent local folder via File System Access API (`window.showDirectoryPicker`, Chrome/Edge)
  - `browser-only` — IndexedDB only (fallback when folder picker is unavailable or permission denied)
- Restores `.board.json` files from disk automatically on startup if IndexedDB is empty (`restoreIfEmpty()`).
- Debounced writes (`prefs.diskSyncDelayMs ?? 3000`) with coalescing per-board queue (`createSyncQueue`).

**Caching / Offline Support:**
- Service Worker (`scripts/offline/worker.js`, emitted as `sw.js` by `scripts/offline/plugin.ts`):
  - Cache name `math-playground/<12-char sha256 hash>` covering all built assets and `public/` files (excluding `.woff`, `.ttf`, `.map`).
  - Navigation requests use network-first with a `3000ms` timeout falling back to cached `./`.
  - Asset requests use cache-first with cross-version reuse for hashed `assets/*`.
  - Registered by `src/lib/offline.ts` in production web builds only (explicitly skipped when `'__TAURI_INTERNALS__' in window`).
- Web App Manifest (`public/manifest.webmanifest`) enables standalone PWA installation (`icon.svg`, `icon-192.png`, `icon-512.png`, maskable `icon-mask-512.png`).

## Tauri 2 IPC & Plugins

**Detection:**
- Runtime guard `isTauriApp()` checks `'__TAURI_INTERNALS__' in window` (`src/lib/board/autosave.ts`, `src/lib/offline.ts`).
- All `@tauri-apps/*` imports are dynamic (`await import(...)`) so web bundles never fail when run in a browser.

**Registered Rust Commands (`src-tauri/src/lib.rs`):**
| Command | Caller | Purpose |
| --- | --- | --- |
| `autosave_default_dir` | `src/lib/board/autosave.ts` | Resolves/creates `<Documents>/Math Playground` (fallback: app data dir) |
| `autosave_write` | `src/lib/board/autosave.ts` | Validates filename (`*.board.json`), removes stale renamed `[id]` files, writes atomically via `.tmp` |
| `autosave_delete` | `src/lib/board/autosave.ts` | Deletes files matching `[<safe_id>].board.json` |
| `autosave_read_all` | `src/lib/board/autosave.ts`, `src/lib/board/sync.ts` | Reads all `*.board.json` files up to `50 MB` |
| `autosave_open_folder` | `src/lib/board/autosave.ts` | Opens autosave directory via `explorer` (Win), `open` (macOS), or `xdg-open` (Linux) |
| `sync_server_start` | `src/lib/board/sync.ts` | Starts LAN HTTP server bound to `0.0.0.0:5180..5195` |
| `sync_server_stop` | `src/lib/board/sync.ts` | Signals server stop flag and clears `SyncState` |
| `sync_server_status` | `src/lib/board/sync.ts` | Returns `{ running, url, lan_ip, port }` |

**Events:**
- Backend emits `sync-updated` with the updated board `id` whenever a client `PUT`s a board (`src-tauri/src/sync_server.rs`); desktop frontend listens via `@tauri-apps/api/event` `listen('sync-updated', ...)` and imports updated files from disk (`src/lib/board/sync.ts`).

**Tauri Plugins & Capabilities:**
- `tauri-plugin-dialog` (`@tauri-apps/plugin-dialog` `open({ directory: true, multiple: false })`) — Native directory chooser (`src/lib/board/autosave.ts`)
- Capabilities (`src-tauri/capabilities/default.json`): `core:default`, `dialog:default` for window `main`.

## Embedded LAN Wi-Fi HTTP Sync Server

- Implemented using Rust stdlib `TcpListener` / `TcpStream` / `UdpSocket` (`src-tauri/src/sync_server.rs`, no external HTTP crate).
- Discovers local LAN IP via non-sending UDP socket connect trick against `8.8.8.8:80` / `1.1.1.1:80` (falls back to `127.0.0.1`).
- Binds first free port in `5180..=5195` on `0.0.0.0`; spawns a thread per incoming connection with `MAX_BODY_BYTES = 30 MB` and `64 KB` header cap.
- Dual role:
  1. Serves REST JSON endpoints `/api/sync/info`, `/api/sync/boards`, and `/api/sync/board/<id>` (`GET`/`PUT`/`DELETE`/`OPTIONS`).
  2. Serves the bundled frontend assets directly via `app.asset_resolver()` (SPA fallback to `index.html`), so an iPad/tablet needs no external web server.
- Client sync loop (`src/lib/board/sync.ts`):
  - `planSyncDiff()` performs bidirectional last-write-wins sync with a `100ms` clock-skew tolerance (`changed > other.changed + 100`).
  - Connected browsers poll `./api/sync/boards` every `5000ms` via `setInterval`.

## Browser APIs

- **IndexedDB & StorageManager** — `src/lib/board/vault.ts`, `src/lib/board/persist.ts` (`navigator.storage.persist()`)
- **BroadcastChannel (`'math-playground'`)** — Cross-tab sync notifications (`saved`, `deleted`, `listed`) in `src/lib/board/current.svelte.ts` and `src/lib/board/persist.ts`
- **File System Access API (`showDirectoryPicker`)** — Optional web folder autosave in `src/lib/board/autosave.ts`
- **Clipboard API (`navigator.clipboard.read` / `writeText`) & `copy`/`cut`/`paste` events** — With `document.execCommand('copy')` fallback for non-HTTPS LAN iPad origins (`src/lib/ui/clipboard.ts`, `src/lib/ui/Settings.svelte`)
- **Canvas 2D, `Path2D`, & `HTMLImageElement.decode()`** — Board rendering, `perfect-freehand` strokes, SVG-to-PNG rasterization (`2x` DPI), and image downscaling (`src/lib/objects/ink/stroke.ts`, `src/lib/board/pictures.ts`, `src/lib/ui/diagram-import.ts`)
- **WebGL2 / GLSL3 (via Three.js `WebGLRenderer`)** — 3D mathematical surfaces/axes rendering (`src/lib/objects/space/card/painter.ts`)
- **ResizeObserver** — Responsive sizing for board surface, notes, tables, popovers, examples (`src/lib/board/surface.ts`, `src/lib/objects/note/Note.svelte`, `src/lib/objects/table/Table.svelte`, `src/lib/ui/Examples.svelte`, `src/lib/ui/Popover.svelte`)
- **`window.matchMedia`** — Theme preference (`prefers-color-scheme`), reduced motion, and compact/touch layout detection (`src/lib/theme/prefs.svelte.ts`, `src/lib/board/camera.svelte.ts`, UI panels)
- **Service Worker & Cache Storage** — Offline app shell (`src/lib/offline.ts`, `scripts/offline/worker.js`)
- **File `<input>` & Blob Object URLs (`URL.createObjectURL`)** — File picking, `.board.json`/`.boards.json` export downloads, and picture display (`src/lib/ui/files.ts`, `src/lib/board/pictures.ts`)
- **Public Browser Plugin Global (`window.MathPlayground`)** — Exposes `{ version, registerPlugin, unregisterPlugin, listPlugins, registerPasteImporter, Page }` (`src/lib/plugins/registry.ts`, attached in `src/main.ts`)

## Diagram & Board Import/Export Formats

**Priority-ordered paste importers (`src/lib/ui/diagram-import.ts`, extensible via `registerPasteImporter`):**
1. **`builtin.diagram-json` (priority `100`)** — Bare or fenced (`` ```json `` / `` ```math-board `` / `` ```math-playground ``) JSON with `"format": "math-playground/diagram"`. Builds live board items (`note`, `plane`, `space`, `maps`, `table`, `cells`, `net`, `idea`) and `threads` via `Page`.
2. **`builtin.board-json` (priority `90`)** — Bare or fenced JSON with `"format": "math-playground/board"`. Parsed by `readBoards()` (`src/lib/board/exchange.ts`); embeds base64 data-URI pictures (restricted to `png`, `jpeg`, `webp`, `gif`, `avif`).
3. **`builtin.svg` (priority `80`)** — Bare SVG, fenced `` ```svg `` / `` ```xml ``, or `data:image/svg+xml` URI (and `image/svg+xml` clipboard MIME or `.svg` file drop). Sanitized (`sanitizeSvg()` strips `<script>`, `on*` handlers, and `javascript:` hrefs) and rasterized to `2x` PNG Blob (clamped to `2400px`).
4. **`builtin.mermaid` (priority `70`)** — Fenced `` ```mermaid `` / `` ```mmd `` or bare multi-line Mermaid syntax (with optional YAML frontmatter and `%%` comments; guards against prose like `"graph of x^2"`). Dynamically imports `mermaid`, renders with `securityLevel: 'strict'` matching Night/Paper theme, sanitizes SVG, adds rounded background rect, and rasterizes to `2x` PNG Blob.

**Board File Exchange (`src/lib/board/exchange.ts`):**
- Single board export: `*.board.json` (`"format": "math-playground/board"`, `v: 1`, includes serialized `objects`, `steps`, `camera`, and base64 `pictures`)
- Multi-board export: `*.boards.json` (`"format": "math-playground/boards"`, `v: 1`, streaming array of board JSON strings)
- Internal clipboard MIME: `application/x-math-playground` (`src/lib/ui/clipboard.ts`, marker `math-playground/objects` in `src/lib/board/copies.ts`)
- Import file size cap: `300 MB` (`src/lib/board/library.ts`); image ingest cap: `60 MB` (`src/lib/board/pictures.ts`)

## QR Code Generation

- Uses `qrcode` (`QRCode.toString(url, { type: 'svg', margin: 1, width: 168, ... })`) in `src/lib/ui/Settings.svelte`.
- Encodes the active Tauri LAN sync URL (`lanSync.serverUrl`, e.g., `http://<lan-ip>:<port>/`) when running on desktop with Wi-Fi sync enabled; otherwise encodes the current HTTP(S) origin+path or `FALLBACK_WEB_URL`.
- Generated 100% client-side as inline SVG (no external QR API calls).

## Authentication & Identity

**Auth Provider:**
- None. Single-user local-first app with no accounts, login, OAuth, or session tokens.
- *LAN sync note:* `src-tauri/src/sync_server.rs` intentionally serves with `Access-Control-Allow-Origin: *` and no bearer auth for frictionless home Wi-Fi tablet pairing.

## Monitoring & Observability

**Error Tracking:**
- None (no Sentry or external crash reporting). Errors surface via UI toast notifications (`src/lib/ui/toasts.svelte.ts`), reactive status/problem cells (`Keeper.problem`, `diskSync.error`, `lanSync.error`), and plugin fault isolation (`src/lib/plugins/registry.ts`).

**Logs:**
- Standard browser `console.warn` (e.g., service worker registration failure in `src/lib/offline.ts`) and Vite dev server logger (`scripts/address.ts`).

## CI/CD & Deployment

**Hosting:**
- GitHub Pages (`https://arsitur.github.io/math-playground/`) — Automated static deployment of `dist/` (`.github/workflows/pages.yml`).
- GitHub Releases — Offline web zip (`math-playground-web-<tag>.zip`) and cross-platform Tauri installers (`.github/workflows/release.yml`).

**CI Pipelines (`.github/workflows/`):**
- `ci.yml` — Triggered on pushes to `main` and all pull requests:
  - `web` (`ubuntu-latest`, Node `22`): `npm ci` → `npm run check` → `npm test` → `npm run build`
  - `desktop-check` (`windows-latest`, Node `22`, Rust `stable`): `npm ci` → `npm run build` → `cargo check --manifest-path src-tauri/Cargo.toml`
  - *Note:* Playwright E2E (`npm run e2e`) is not run in `ci.yml`.
- `pages.yml` — Triggered on pushes to `main` and `workflow_dispatch`: builds `dist/` and deploys via `actions/upload-pages-artifact@v3` + `actions/deploy-pages@v4`.
- `release.yml` — Triggered on `v*` tags and `workflow_dispatch`:
  - `web-bundle`: builds and uploads `math-playground-web-<ref>.zip` via `softprops/action-gh-release@v2`
  - `desktop` matrix (`windows-latest`, `macos-latest` with `--target universal-apple-darwin`, `ubuntu-latest` installing WebKitGTK 4.1 deps): builds & publishes installers via `tauri-apps/tauri-action@v0` using `GITHUB_TOKEN`.

## Environment Configuration

**Required env vars:**
- Local dev / runtime: None.
- Release CI only: `GITHUB_TOKEN` (provided automatically by GitHub Actions in `.github/workflows/release.yml`).

**Secrets location:**
- No `.env` files exist in the repository; no secrets are stored in client or desktop code.

## Webhooks & Callbacks

**Incoming:**
- None (apart from local LAN sync HTTP endpoints described above).

**Outgoing:**
- None.

---

*Integration audit: 2026-12-27*
