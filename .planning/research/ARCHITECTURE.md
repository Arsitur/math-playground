# Architecture & Modularization Patterns

**Domain:** Local-first infinite reactive math whiteboard (Web/PWA + Tauri 2 Desktop + iPad LAN Sync)
**Project:** Math Playground (`D:\All (F)\Projects\math-playground`)
**Researched:** 2026-12-27
**Baseline Commit:** `9234572d9a7e7cdd1aafe8f2792ecc4e62d7e5bf` (`v0.1.0-beta.3`)
**Overall Confidence:** HIGH (grounded directly in live source files and `.planning/codebase/` audit)

> **Non-Negotiable Architectural Constraints Preserved Throughout**
> 1. **Single immutable `BoardStore`** (`src/lib/board/store.svelte.ts`) with append-only `Log`, `News` event emission, and `BoardFile.v = 1` compatibility (`MIGRATIONS` in `src/lib/board/persist.ts`).
> 2. **Runes-free `Cell<T>` & `SvelteMap`** (`src/lib/board/cell.ts`) inside plain `.ts` board/engine classes so Vitest runs them directly in Node without the Svelte compiler.
> 3. **Pure `src/lib/math/`** (zero DOM, zero Svelte, zero runtime dependencies).
> 4. **Single shared `THREE.WebGLRenderer`** (`src/lib/objects/space/card/painter.ts`) so iPad/desktop WebGL context caps (~8–16) are never exhausted.
> 5. **Plain HTTP iPad compatibility** — never assume `crypto.randomUUID`, Web Crypto, `showDirectoryPicker`, or `navigator.clipboard.writeText` exist on LAN-paired iPads.

---

## 1. Sync v2 Architecture (Correctness + Security + Performance)

### Root Causes in Current Sync (`v1`)

| Bug / Gap | Exact Location | Root Cause |
|-----------|---------------|------------|
| Duplicate boards on every pull | `src/lib/board/sync.ts` (`pullFromDesktopDisk`, `syncNow`) → `src/lib/board/library.ts` (`importBoards`, `store`) | `importBoards()` sets `cards = several ? await listBoards() : []` and `store()` always executes `const id = newId()`, ignoring the incoming board ID. |
| Deleted boards resurrect | `src/lib/board/sync.ts` (`planSyncDiff`), `src/lib/board/library.ts` (`deleteBoard`), `src-tauri/src/sync_server.rs` (`DELETE`) | No deletion tombstones exist; a missing board looks identical to a "new board on the other peer." |
| Full-folder reload on every `PUT` | `src/lib/board/sync.ts` (`startSyncServer` listener, `pullFromDesktopDisk`) | `sync-updated` already sends `id`, yet the listener ignores the payload and calls `autosave_read_all` (up to 50 MiB/file). |
| Silent `DELETE` on desktop | `src-tauri/src/sync_server.rs` (`handle` → `"DELETE"`) | `DELETE /api/sync/board/:id` deletes the file without emitting `sync-updated`. |
| Body truncation instead of `413` | `src-tauri/src/sync_server.rs` (`read_request`) | `.min(MAX_BODY_BYTES)` clamps `Content-Length` silently at 30 MiB, causing truncated JSON (`400 invalid json`). |
| `.tmp` write race | `src-tauri/src/sync_server.rs`, `src-tauri/src/lib.rs` (`autosave_write`) | Fixed `<filename>.tmp` path plus non-atomic `remove_file` + `rename` race under concurrent writes. |
| Wildcard CORS, no auth, arbitrary `dir` | `src-tauri/src/sync_server.rs` (`respond`), `src-tauri/src/lib.rs` (`autosave_*`, `sync_server_start`) | `Access-Control-Allow-Origin: *`, no session token, and every Tauri IPC command trusts an arbitrary `dir: String` from JS. |
| Offline LAN IP detection fails | `src-tauri/src/sync_server.rs` (`detect_lan_ip`) | Only probes `8.8.8.8:80` / `1.1.1.1:80`, falling back to `127.0.0.1` on isolated Wi-Fi/hotspots. |
| Polling never pauses / no backoff | `src/lib/board/sync.ts` (`initLanSync`) | `setInterval(..., 5000)` runs when hidden, leaks without teardown, and retries immediately on disconnects. |

### Target Sync v2 Topology

```text
  iPad / LAN Browser (plain HTTP)                     Desktop Tauri 2 App
  ───────────────────────────────                     ───────────────────
  QR opens http://<ip>:<port>/#sync=<token>           ApprovedDir (Rust state)
    │  extracts token from fragment → sessionStorage    │  only set by Rust init/dialog
    ▼                                                   ▼
  src/lib/board/sync.ts                               src-tauri/src/sync_server.rs
    │  GET  /api/sync/info                              │  validates X-Sync-Token (const-time)
    │  GET  /api/sync/boards  → { boards, tombstones }  │  same-origin / strict Origin check
    │  GET  /api/sync/board/:id                         │  413 if Content-Length > limit
    │  PUT  /api/sync/board/:id  (If-Match / changed)   │  409 on version conflict
    │  DELETE /api/sync/board/:id                       │  per-ID mutex + unique .tmp rename
    │                                                   │  emits sync-updated { id, op, changed }
    ▼                                                   ▼
  src/lib/board/library.ts                            src/lib/board/sync.ts (desktop listener)
    upsertSyncedBoard(blob, opts)                       calls autosave_read_one(id) (or delete)
    applyRemoteTombstone(id, deletedAt)                 then upsertSyncedBoard / applyRemoteTombstone
    (NEVER calls user importBoards())
```

### Component Design

#### 1.1 ID-Preserving Upsert & Tombstones (`src/lib/board/library.ts` + `src/lib/board/tombstones.ts`)

Decouple sync ingestion completely from user file imports (`importBoards()` keeps assigning `newId()` so user-imported backups remain safe duplicates).

- **New pure-ID upsert API in `src/lib/board/library.ts`:**
  - `upsertSyncedBoard(raw: string, opts?: { expectedId?: string; baseChanged?: number; onConflict?: 'keep-both' | 'reject' }): Promise<UpsertOutcome>`
  - Validates via `readBoards(raw, Date.now())` (never bypasses `validate.ts`).
  - Uses `expectedId ?? one.file.id` verbatim — **never** calls `newId()`.
  - Checks existing `Card` at `cardKey(id)` and checks `board.id === id`:
    - If `id` is currently open in `BoardStore`, either applies cleanly via `openBoard(id)` after `keeper.drop()` (only when remote is strictly newer and no unsaved local edit exists) or forks local unsaved work as a conflict copy before switching.
    - Stores content-addressed pictures via `keepPicture()` before writing the board so orphan references never exist.
    - Writes via `writeFile(vault, { ...one.file, id }, 'Sync', one.steps ?? [])` preserving remote `made` and `changed` timestamps (critical so the next `planSyncDiff()` sees convergence instead of bouncing the board back!).
    - Deletes any stale tombstone for `id` **only** if `one.file.changed > tombstone.deletedAt`.
    - Returns `{ status: 'created' | 'updated' | 'skipped' | 'conflict', id, conflictCopyId? }`.
  - **Fix `restoreIfEmpty()` coupling (`src/lib/board/autosave.ts`):** When IndexedDB is non-empty but disk holds newer files or missing IDs, allow an explicit non-destructive sync check using `upsertSyncedBoard` rather than skipping silently.

- **Deletion Tombstones (stored alongside cards & disk):**
  - **IndexedDB:** Store `tombstone/<id>` records via `Vault`:
    ```ts
    export interface Tombstone {
      id: string;
      deletedAt: number;
      /** Originating device tag (optional, helps debugging/UI). */
      origin?: string;
    }
    ```
  - **Disk:** Store a single compact `.tombstones.json` file in the approved autosave folder (written atomically via the same per-key temp-file helper in Rust). Prune entries older than 30 days on write/list so the file stays tiny.
  - **Delete flow (`deleteBoard(id)` in `src/lib/board/library.ts`):**
    1. Write `tombstone/<id>` (`deletedAt: Date.now()`) in the same `vault.write()` batch that drops `card/<id>`, `board/<id>`, `log/<id>/*`, and unused `picture/*`.
    2. Invoke `removeBoardFromDisk(id)` (which now writes the tombstone to `.tombstones.json` and deletes `<name> [<id>].board.json`).
    3. On remote peers, `DELETE /api/sync/board/:id` records the tombstone on disk and emits `sync-updated`.
  - **Pure diff extension (`planSyncDiff` in `src/lib/board/sync.ts`):**
    ```ts
    export interface SyncSnapshot {
      boards: readonly SyncBoardMeta[];
      tombstones: readonly Tombstone[];
    }
    export interface SyncDiffV2 {
      pull: string[];
      push: string[];
      deleteLocal: string[];
      deleteRemote: string[];
      conflicts: string[];
    }
    ```
    Rules (keeping `SKEW_MS = 100` tolerance):
    - Remote tombstone with `t.deletedAt >= local.changed + SKEW_MS` → `deleteLocal`.
    - Local tombstone with `t.deletedAt >= remote.changed + SKEW_MS` → `deleteRemote`.
    - Board resurrected after tombstone (`changed > t.deletedAt + SKEW_MS`) → treated as live update (wins over older tombstone).
    - Both sides changed since `lastSyncedChanged` (or remote `changed` differs without known base) → `conflicts` (never silently clobber).

#### 1.2 Targeted `sync-updated` Event + `autosave_read_one`

- **Rust payload (`src-tauri/src/sync_server.rs`):**
  ```rust
  #[derive(Clone, Serialize)]
  pub struct SyncUpdatedEvent {
      pub id: String,
      pub op: &'static str, // "put" | "delete"
      pub changed: f64,
  }
  ```
  Emit on **both** `PUT` (`op: "put"`) and `DELETE` (`op: "delete"`).
- **Single-board Tauri command (`src-tauri/src/lib.rs`):**
  Add `autosave_read_one(state: State<'_, ApprovedDir>, id: String) -> Result<Option<String>, String>` so desktop handles a `sync-updated` event in O(1) disk read instead of calling `autosave_read_all` across up to 50 MiB × N files.

#### 1.3 Pairing Token, Strict Origin/CORS & Conflict Protocol

- **Per-session pairing token (`src-tauri/src/sync_server.rs`):**
  - Generate 32 random bytes (CSPRNG via `getrandom` or OS `/dev/urandom` / `BCryptGenRandom` — zero heavy deps) encoded as URL-safe base64 when `sync_server::start()` runs.
  - Embed token in the **URL fragment** (`http://<lan_ip>:<port>/#sync=<token>`) shown in the QR code so it never hits HTTP request lines, Referer headers, or proxy logs.
  - On load in `initLanSync()` (`src/lib/board/sync.ts`), read and strip `#sync=<token>` from `window.location.hash` into `sessionStorage`, then attach `X-Sync-Token: <token>` on every `/api/sync/*` request.
  - Verify token in Rust with a constant-time byte comparison (`subtle` or a 6-line XOR fold loop). Only `/api/sync/info` (non-sensitive `{ ok, app, version, authRequired: true }` without board count) and static SPA assets remain unauthenticated so the client can detect LAN mode cleanly.
- **CORS & Origin hardening:**
  - Delete `Access-Control-Allow-Origin: *` from `respond()` (`src-tauri/src/sync_server.rs`). Because the iPad loads the SPA from the exact same `http://<lan_ip>:<port>` origin, cross-origin CORS headers are completely unnecessary.
  - On `PUT` and `DELETE`, if an `Origin` header is present, require its host:port to match the `Host` header (blocking CSRF from malicious websites on the LAN).
  - Respond `405` / `403` to unexpected `OPTIONS` preflights.
- **Conflict handling (`409 Conflict` + explicit keep-both copy):**
  - `PUT /api/sync/board/:id` accepts optional `If-Match: "<current_changed_ms>"` (or header `X-Base-Changed`).
  - If the file on disk exists and its `changed` timestamp does not match `baseChanged` (beyond `SKEW_MS`), return `409 Conflict` with `{ "error": "conflict", "remoteChanged": <ms>, "remoteName": "..." }` instead of overwriting.
  - Client handles `409` cleanly without data loss:
    1. Keep the remote version under the original `id` via `upsertSyncedBoard()`.
    2. Save the local version as a new explicit conflict copy (`"<name> (iPad conflict)"` / `"<name> (conflict copy)"`) with a fresh `newId()` via `writeFile()`.
    3. Emit a toast telling the user both copies were kept.
- **HTTP robustness & Rust safety (`src-tauri/src/sync_server.rs`):**
  - Return `413 Payload Too Large` immediately when `content_length > MAX_BODY_BYTES` (and align `MAX_BODY_BYTES` across `sync_server.rs`, `lib.rs`, and client warning threshold — e.g. 50 MiB).
  - Set `stream.set_read_timeout(Some(Duration::from_secs(15)))` and `set_write_timeout(Some(Duration::from_secs(15)))`.
  - Cap active connection workers with an `Arc<Semaphore>` / atomic counter (e.g. max 32 concurrent threads) returning `503 Service Unavailable` when saturated.
  - Replace `.lock().unwrap()` with a `lock_or_recover` helper (`unwrap_or_else(|e| e.into_inner())`) so one panic cannot permanently poison `SyncState`.
  - Use a per-board-ID write mutex table + unique temp filename (`format!("{filename}.{nonce}.tmp")`) before `fs::rename()` so concurrent `PUT` / `autosave_write` calls never collide.
  - Canonicalize filename sanitization across `src/lib/board/autosave.ts` (`diskFileName`), `src-tauri/src/lib.rs`, and `src-tauri/src/sync_server.rs` (`safe_name`), explicitly guarding Windows reserved device names (`CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9`, `LPT1`–`LPT9`) and trailing dots/spaces.
  - Fix offline `detect_lan_ip()`: try non-routed private gateway probes (`192.168.1.1:80`, `192.168.0.1:80`, `10.0.0.1:80`, `172.16.0.1:80`) and enumerate local IPv4 interfaces (filtering loopback/link-local `169.254.x.x`) before falling back to `127.0.0.1`.
  - Pause `syncNow()` polling in `src/lib/board/sync.ts` when `document.visibilityState === 'hidden'`, add exponential backoff (5s → 60s cap) on consecutive errors, and return a cleanup function from `initLanSync()`.

#### 1.4 Rust-Owned Approved Autosave Folder State

Remove the arbitrary `dir: String` parameter from Tauri IPC commands (`autosave_write`, `autosave_delete`, `autosave_read_all`, `autosave_read_one`, `autosave_open_folder`, `sync_server_start`).

```rust
// src-tauri/src/lib.rs
pub struct ApprovedDir(pub Mutex<PathBuf>);
```

- **Lifecycle:**
  1. On app `setup()`, resolve `autosave_default_dir` (or load a previously saved path **only** from an app-config file inside `app_data_dir`, validated as canonical absolute directory) into `app.manage(ApprovedDir(...))`.
  2. Add `autosave_choose_folder(app, state) -> Result<Option<String>, String>` that opens the native folder dialog **inside Rust** (`tauri_plugin_dialog::DialogExt::file().pick_folder()`), updates `ApprovedDir`, persists it to app config, and returns the display path to JS.
  3. All other `autosave_*` and `sync_server_start` commands read `state: State<'_, ApprovedDir>` directly — compromised WebView JS can never redirect reads/writes/deletes or `explorer` launches to arbitrary OS paths.
  4. Combine with a tighter `csp` in `src-tauri/tauri.conf.json` (allowing `'unsafe-eval'` only if `speed.on` stays enabled for `Writer.make()`, while restricting `connect-src`, `script-src`, and `img-src`).

---

## 2. Modularization Plan for Hot Spots

Every split below preserves existing public imports and keeps `Cell<T>` / pure-TS testability intact. Do **one hot spot per PR/plan** so diffs stay surgical.

### 2.1 `src/lib/ui/Settings.svelte` (1,356 lines) → `src/lib/ui/settings/`

Current sections and exact line boundaries in `Settings.svelte`:
- Lines 295–351: `general`
- Lines 352–517: `appearance` (color reorder DnD lines 147–166, `hexOf` line 249)
- Lines 518–588: `canvas` (AI prompt copy card lines 130–145)
- Lines 589–634: `shortcuts` (platform-aware `shortcutGroups` + `TOUCH_GESTURES` lines 169–191)
- Lines 635–740: `connect` (QR generation + LAN toggle lines 193–247, static `QRCode` import!)
- Lines 741–770: `plugins` (`listPlugins()` line 254)
- Lines 771–1,356: `<style>` (~585 lines of shared + section styles)

**Target layout:**

| File | Responsibility | Notes |
|------|---------------|-------|
| `src/lib/ui/Settings.svelte` | ~140-line modal shell (`Dialog`, nav rail, `Saved` indicator flash, dynamic section mount) | Lazy-loaded from `src/App.svelte` via `import('./lib/ui/Settings.svelte')` only when `shell.page`/settings opens. |
| `src/lib/ui/settings/settings.css` | Shared section card/row/toggle tokens (moved out of the 585-line `<style>` block) | Imported by sections so styles stay cohesive without duplication. |
| `src/lib/ui/settings/GeneralSection.svelte` | General defaults, quick tour trigger | Pure presentation over `prefs`. |
| `src/lib/ui/settings/AppearanceSection.svelte` | Theme mode, presets, accent swatches, custom palette hex inputs | Reuses shared `ColorOrderList.svelte` if needed or keeps palette local. |
| `src/lib/ui/settings/ColorOrderList.svelte` | Drag-to-reorder toolbar colors `1–10` with iPad ↑/↓ touch fallback | Isolates DnD state (`dragIndex`, `overIndex`). |
| `src/lib/ui/settings/CanvasToolbarSection.svelte` | Grid style, note font/size, idle fade, tool visibility toggles, AI diagram prompt card | Uses plain-HTTP-safe clipboard helper from `src/lib/ui/clipboard.ts` (fixes line 135). |
| `src/lib/ui/settings/ShortcutsSection.svelte` | `TOUCH_GESTURES` + `shortcutGroups` (iPad/Mac/PC aware) | Zero side effects. |
| `src/lib/ui/settings/ConnectSection.svelte` | Disk auto-save folder picker, delay, LAN sync toggle, pairing token/QR SVG | Dynamically imports `qrcode` inside `$effect` (`const { default: QRCode } = await import('qrcode')`) so `qrcode` never lands in `index-*.js`. Uses HTTP-safe clipboard helper (fixes line 222). |
| `src/lib/ui/settings/PluginsSection.svelte` | Registered plugins table (enabled/failed badges, error detail, trust-boundary notice, unregister button) | Subscribes to plugin change notifications (see §3). |

### 2.2 `src/lib/ui/diagram-import.ts` (618 lines) → `src/lib/ui/diagram/`

Separate security-sensitive parsing/sanitization, GPU/canvas rasterization, built-in format adapters, and registry orchestration so each can be unit-tested in Node without DOM/Mermaid leakage.

| File | Responsibility | Exported Symbols Moved |
|------|---------------|----------------------|
| `src/lib/ui/diagram/types.ts` | Pure interfaces (`PasteImporter`, `PasteHost`, `DiagramSpec`, `DiagramItem`, `DiagramThread`, `DiagramRow`, `DiagramMathBlock`) | Zero runtime imports. |
| `src/lib/ui/diagram/fence.ts` | `extractFence()`, `parseJsonCandidate()` shared helper | Pure string parsing. |
| `src/lib/ui/diagram/sanitize-svg.ts` | **Replaces regex `sanitizeSvg()`** with `DOMParser` allowlist sanitizer + `svgDimensions()` + `MAX_SVG_BYTES` cap before `atob()`/`decodeURIComponent()` + `extractSvg()` | Eliminates `<foreignObject>`, `<iframe>`, `<animate>`, `<style>@import`, `<svg/onload=...>`, entity-encoded URI bypasses. Also adds `withBackground()`. |
| `src/lib/ui/diagram/rasterize.ts` | `svgToPngBlob()` + lazy `renderMermaidToSvg()` (`securityLevel: 'strict'`) | Keeps `mermaid` strictly in an async dynamic chunk. |
| `src/lib/ui/diagram/build-spec.ts` | `extractDiagramSpec()`, `buildDiagramObjects()` (reusing `Page` from `src/lib/examples/page.ts`) | Pure board-object construction, independently testable. |
| `src/lib/ui/diagram/builtins.ts` | `isBoardJson()`, `extractMermaid()`, `BUILTIN_IMPORTERS` array (takes `getHost: () => PasteHost \| null`) | Clean separation from custom registry state. |
| `src/lib/ui/diagram/registry.ts` | `customImporters`, `setPasteHost()`, `registerPasteImporter()`, `listPasteImporters()`, `tryImportDiagram()` (with `try/catch` around `importer.match()` too, see §3) | Eliminates silent `null` host hazard by warning loudly if `tryImportDiagram()` runs before `setPasteHost()` or accepting an optional explicit `host` arg. |
| `src/lib/ui/diagram-import.ts` | Thin barrel re-exporting all public types & functions from `./diagram/*` | Zero breaking changes for `clipboard.ts`, `plugins/registry.ts`, or existing tests. |

### 2.3 Kill `[INEFFECTIVE_DYNAMIC_IMPORT]` & Shrink `index-*.js` (2.56 MB)

Two static imports currently sabotage Vite/Rolldown code-splitting:

1. **Extract `src/lib/examples/shelves.ts`:**
   - Move `Shelf`, `extraShelves`, `listeners`, `notifyShelves()`, `registerExampleShelf()`, `onShelvesChange()`, and `getExtraShelves()` into a tiny zero-data module `src/lib/examples/shelves.ts` (~35 lines).
   - Update `src/lib/plugins/registry.ts:1` and `src/lib/examples/user.ts:6` to import `registerExampleShelf` from `../examples/shelves` / `./shelves` (and `type Example` from `../examples/page`).
   - Update `src/lib/examples/index.ts` to re-export from `./shelves` and compute `allShelves = () => [...SHELVES, ...getExtraShelves()]`.
   - **Result:** All 6 built-in example decks (`start.ts`, `calculus.ts`, `algebra.ts`, `waves.ts`, `chance.ts`, `learning.ts`) leave `index-*.js` and load strictly on demand via `openExample()` / `Examples.svelte` / `Palette.svelte`.

2. **Decouple `src/lib/board/library.ts:88` from `autosave.ts`:**
   - `library.ts:88` currently calls `void import('./autosave').then((m) => m.removeBoardFromDisk(id))`, while `autosave.ts` is already statically imported by `src/App.svelte`, `src/lib/board/sync.ts`, `src/lib/ui/actions.ts`, `src/lib/ui/History.svelte`, `src/lib/ui/Library.svelte`, `src/lib/ui/Settings.svelte`, and `src/lib/ui/TopLeft.svelte`.
   - **Clean fix:** Add a tiny hook setter `onBoardDeleted(handler: (id: string) => void)` in `library.ts` (registered once inside `initAutoSave()` in `src/lib/board/autosave.ts`). This removes the circular dependency **and** kills the warning cleanly.

3. **Additional bundle wins:**
   - Lazy-load `Settings.svelte` in `src/App.svelte` and `qrcode` in `ConnectSection.svelte`.
   - Update `scripts/offline/plugin.ts` so `sw.js` eagerly precaches only the core shell (HTML, CSS, core JS, essential fonts) and runtime-caches optional chunks (Mermaid diagrams, `painter-*.js` Three.js chunk) on first use.
   - Lower `chunkSizeWarningLimit` in `vite.config.ts` from `4000` so regressions trigger immediately.

### 2.4 `src/lib/board/input.ts` (807 lines) → `src/lib/board/input/`

Keep `Input` (`src/lib/board/input.ts`) as the single event-binding facade owning `root`, `desk`, `tools`, `hooks`, `#contacts`, `#tool`, and `pass()`, while extracting three pure/state-machine helpers:

| File | Extracted Concerns (Current Lines) | Pure/Testable? |
|------|-----------------------------------|----------------|
| `src/lib/board/input/contacts.ts` | `Role`, `Contact`, `PENCIL_KEY`, `PALM` (160ms), `FAT` (58px), pencil detection (`#seePencil`), palm rejection (`isPalmContact`), active finger filtering (`liveFingers`), `dropPalms` helper | Yes — pure contact table testable in Node without DOM. |
| `src/lib/board/input/gestures.ts` | `DOUBLE` (380ms), `LONG` (500ms), `TAP` (280ms), `ClickTracker` (`#countClick`), `PinchState` (`#startPinch`, `#beginPinch`, `#movePinch`, `#endPinch`, `#pinchMoved`), Safari `gesture*` adapter (`#macPinch`) | Yes — timing/geometry math testable in Node. |
| `src/lib/board/input/inertia.ts` | Wheel zoom/pan smoothing (`WheelGlide`: `#owed`, `#gliding`, `#glide`) and touch flick momentum (`FlickSwing`: `#trail`, `#swing`, `#letSwing`) with injected `apply()` + `raf()` callbacks | Yes — deterministic tests with fake timers/frames. |
| `src/lib/board/input.ts` | Thin native listener router (~300 lines) binding `pointer*`, `wheel`, `touchmove`, `gesture*`, keyboard `Space`, cursor updates, and `Input.pass()` | Unchanged public API for `Surface` & `Board.svelte`. |

### 2.5 `Writer.make()` LRU Eviction (`src/lib/math/eval/code.ts`)

Current bug (line 185): `if (factories.size > 2000) factories.clear();` wipes every compiled formula simultaneously, causing a frame stall on complex boards.

Replace with zero-dependency ES `Map` insertion-order LRU (pure TS, 8 lines):

```ts
const MAX_FACTORIES = 2000;

private make(text: string): unknown {
  const holds = this.pool.map((_, k) => `const p${k}=P[${k}];`).join('');
  const whole = holds + text;
  let factory = factories.get(whole);
  if (factory) {
    // Refresh recency in O(1): Map iteration order is insertion order.
    factories.delete(whole);
    factories.set(whole, factory);
  } else {
    // Assembled solely from generated identifiers and numeric literals, never user text.
    factory = new Function('P', whole) as (pool: unknown[]) => unknown;
    if (factories.size >= MAX_FACTORIES) {
      const oldest = factories.keys().next().value;
      if (oldest !== undefined) factories.delete(oldest);
    }
    factories.set(whole, factory);
  }
  return factory(this.pool);
}
```

Keep `speed.on` fallback working unchanged so CSP-restricted environments or unit tests can disable codegen cleanly.

---

## 3. Plugin Ecosystem v1 Architecture

### Explicit Trust-Boundary Model

Math Playground plugins execute **in the same JavaScript realm** as the host app (no iframe/Worker/WebAssembly sandbox). Plugins have unrestricted access to the DOM, IndexedDB, `localStorage`, `window.MathPlayground`, clipboard, network, and (in Tauri desktop builds) Tauri IPC.

- **Architectural rule:** Treat plugins explicitly as **trusted local user scripts**, never as sandboxed untrusted extensions.
- **What fault isolation protects against:** Accidental crashes, partial registrations, bad manifests, and runtime exceptions inside callbacks — **not** malicious code.
- Surface this clearly in `docs/PLUGINS.md` and inside `PluginsSection.svelte`.

### Hardened Lifecycle & State Machine

```text
  registerPlugin(plugin)
        │
        ▼
  validatePluginManifest(plugin) ──invalid──► record { enabled: false, error } (return false)
        │ valid (and id not registered)
        ▼
  entry { state: 'loading', disposers: [] }
        │
        ▼
  wrap runtime hooks (command.run, importer.match/import, example.draw)
        │
        ▼
  setup(api)  ──sync throw OR async rejection──► rollback(disposers.reverse())
        │                                          record { enabled: false, error }
        │ resolved (and entry not unregistered mid-flight!)
        ▼
  state: 'active'  (notify listeners via Cell<number>)
        │
        ▼  unregisterPlugin(id)
  state: 'disposed' → run disposers.reverse() safely → delete entry → notify
```

### Key Upgrades in `src/lib/plugins/`

1. **Manifest Schema Validation (`src/lib/plugins/manifest.ts`):**
   - Pure Node-testable `validatePluginManifest(raw: unknown): { ok: true; value: MathPlaygroundPlugin } | { ok: false; error: string }`.
   - Checks: `id` matches `/^[a-z0-9][a-z0-9._-]{1,63}$/i`, non-empty `name`, valid SemVer-like `version`, `typeof setup === 'function'`, optional `minAppVersion` compared against build-derived `APP_VERSION` (injected via Vite `define` from `package.json` to eliminate version drift).
2. **Async `setup()` Support & Mid-Flight Rollback (`src/lib/plugins/registry.ts`):**
   - Update `MathPlaygroundPlugin.setup(api: PluginAPI): void | Promise<void>`.
   - Return `Promise<boolean>` from `registerPluginAsync(plugin)` while keeping `registerPlugin(plugin): boolean` synchronous-compatible (still attaching a `.catch()` handler to any returned promise so unhandled rejections never leak!).
   - Guard against **late completion**: if `unregisterPlugin(id)` runs while an async `setup()` is pending, mark the entry `aborted = true`; when `setup()` resolves, immediately run all disposers created during it instead of re-activating the plugin.
   - Lock `api` after setup finishes or fails (calling `api.registerCommand()` post-dispose returns a no-op and warns instead of leaking registrations).
3. **Runtime Fault Isolation Wrappers (`src/lib/plugins/registry.ts`):**
   - Wrap every plugin-registered callback inside `api.registerCommand`, `api.registerPasteImporter`, and `api.registerExampleShelf`:
     - **`command.run()`:** Wrap in `try/catch` (and `Promise.resolve(...).catch(...)`), logging to `entry.record.lastError` and displaying a `problem` toast naming the plugin.
     - **`importer.match()`:** Wrap in `try/catch` returning `false` on throw so one broken plugin cannot break `Ctrl+V` for all built-in importers (`tryImportDiagram()` checks `match()` before its existing `try/catch` around `import()`!).
     - **`importer.import()`:** Wrapped identically; errors rethrow cleanly into `tryImportDiagram()`'s toast handler with plugin attribution.
     - **`example.draw()`:** Wrap so a bad plugin example surfaces an error instead of crashing `openExample()`.
4. **Reactive Discovery (`src/lib/plugins/registry.ts`):**
   - Add a `pluginsRev = new Cell(0)` (incremented on register/fail/unregister) or `onPluginsChange(listener)` helper so `PluginsSection.svelte` updates live without manual refresh.
   - Expose `manifest` metadata (`description`, `author`, `minAppVersion`, `state: 'loading' | 'active' | 'failed'`) in `PluginRecord`.
5. **Local Plugin Registration Lifecycle:**
   - Keep zero mandatory remote marketplace. Support two explicit local sources:
     - Runtime API (`window.MathPlayground.registerPlugin`) for console/userscript/bundled plugins.
     - Optional user-managed local plugin entries loaded from IndexedDB or desktop `plugins/` folder **only when explicitly enabled by the user** (showing the trust warning once).

---

## 4. Lasso → AI Diagram Pipeline

Zero mandatory cloud, zero mandatory API keys, zero duplication of diagram parsing or rendering logic.

### Data Flow

```text
  User selects region (SelectTool box or new LassoTool freehand polygon)
        │
        ▼
  Selection Snapshot (`src/lib/board/tools/lasso.ts` / action button in SelectionBar)
        │  queries SpatialGrid for ink / shapes / notes / images inside polygon/box
        ▼
  Offscreen Canvas Crop (`src/lib/ui/ai/crop.ts`)
        │  creates offscreen <canvas> bounded to iPad-safe max (e.g. 2048px longest side)
        │  paints background fill (theme paper/white) + selected ink via `paintInk()`
        │  + shapes + optional note text preview → exports PNG Blob + dimensions
        ▼
  Pluggable `SketchConverter` (`src/lib/ui/ai/converters.ts`)
        ├── default: `clipboard-prompt` (always available, $0, offline-safe)
        │     copies structured diagram prompt + image (or opens handoff card on HTTP iPad)
        ├── optional: `byo-key` adapter (OpenAI/Anthropic/Gemini-compatible REST, user key in localStorage)
        └── optional: `local` adapter (user-configured localhost Ollama / LM Studio vision URL)
        │
        ▼  returns `{ text, formatHint?: 'diagram' | 'mermaid' | 'latex' | 'svg' }`
  Existing `tryImportDiagram(result.text, targetCenter)` hub (`src/lib/ui/diagram-import.ts`)
        │  gets DOMParser SVG sanitization, `buildDiagramObjects()`, Mermaid strict render,
        │  and toast error handling for free!
        ▼
  Optional: replace original strokes (undoable single `Gesture`) or place beside selection
```

### Component Contracts

```ts
// src/lib/ui/ai/types.ts
export interface CropPayload {
  png: Blob;
  width: number;
  height: number;
  /** World-space bounding box so converted objects land right over or beside the sketch. */
  bounds: Box;
  /** Optional plain-text hints extracted from any selected notes. */
  notesText?: string;
}

export interface ConvertResult {
  /** Fenced `math-playground/diagram` JSON, Mermaid, SVG, or LaTeX text. */
  text: string;
  /** Optional explicit format hint when the converter knows what it returned. */
  formatHint?: 'diagram' | 'mermaid' | 'svg' | 'latex';
}

export interface SketchConverter {
  id: string;
  name: string;
  kind: 'clipboard-prompt' | 'byo-key' | 'local';
  available(): boolean;
  convert(crop: CropPayload, signal: AbortSignal): Promise<ConvertResult>;
}
```

### Key Architectural Details

- **Reuses existing primitives:**
  - `paintInk()` (`src/lib/objects/ink/stroke.ts`) renders cropped ink strokes identically to the board without duplicating `perfect-freehand` logic.
  - `SelectionBar.svelte` adds a compact `"To diagram"` action whenever ink strokes are selected — works seamlessly with both existing box selection (`SelectTool`) and an optional future freehand `LassoTool` registered via `registerTool('lasso', ...)` (`src/lib/board/tools/index.ts`).
  - `tryImportDiagram()` (`src/lib/ui/diagram-import.ts`) handles conversion output uniformly; plugins can even register additional `SketchConverter`s via the same pattern as `registerPasteImporter()`.
- **iPad & plain-HTTP safety:**
  - Clamp offscreen crop canvas to `MAX_CROP_EDGE = 2048` px (≤ 4.2M px, well under WebKit's canvas budget).
  - Never crash if `ClipboardItem` / `navigator.clipboard.write()` is unavailable over plain HTTP LAN sync: the `clipboard-prompt` converter gracefully opens a minimal modal/popover showing the cropped preview PNG (long-press → Copy/Save on iPad) and a one-tap HTTP-safe copy button for the exact prompt.
- **Privacy & cancellation:**
  - `byo-key` and `local` converters are strictly opt-in, disabled by default, store keys only locally on the user's device, and accept an `AbortSignal` so the user can cancel slow requests cleanly.
  - Never put raw AI output into `{@html}` — route everything through `tryImportDiagram()` or plain-text note creation.
- **Undoability:**
  - Placing converted objects (and optionally removing the source handwriting) executes inside a single `BoardStore.gesture('Convert sketch')` commit so `Ctrl+Z` restores the raw handwriting in one step.

---

## 5. Spatial Index for `InkLayer` & Hit-Testing (10k+ Strokes)

### Current Linear Hot Paths

1. `InkLayer.#strokesIn(region)` (`src/lib/board/ink-layer.ts:215–222`): iterates all `this.board.order` IDs for every tile batch; `#paintTile()` re-filters again per tile.
2. `pick()` & `within()` (`src/lib/board/hit.ts:48–81`): linear scan over every board object on pointer move/click/marquee drag.
3. `EraserTool.#erase()` (`src/lib/board/tools/eraser.ts:75–77`): scans `board.objects.values()` linearly for every coalesced eraser sample (tens of times per frame on Apple Pencil!).
4. `Mounter.update()` (`src/lib/board/mounter.ts:112+`): scans all board objects on pan/zoom.

### Design: Lightweight Uniform `SpatialGrid` (`src/lib/board/spatial-grid.ts`)

Choose a **uniform hash grid** over an R-tree:
- Zero external dependencies, ~130 lines of pure Node-testable TypeScript.
- O(1) insert, O(1) remove, O(k) incremental update (vastly simpler than R-tree rebalancing during live stroke drags and eraser sweeps).
- Ideal for math whiteboards where 95%+ of strokes are small-to-medium handwriting clustered around notes/planes.

```ts
// src/lib/board/spatial-grid.ts
import { overlaps } from './geometry';
import type { Box } from './types';

export interface SpatialEntry {
  box: Box;
  /** Encoded cell keys occupied by this entry (for fast removal). */
  cells: string[];
  overflow: boolean;
}

/** Max cells an object may occupy before falling into the small `overflow` bucket. */
const MAX_CELLS = 64;

export class SpatialGrid {
  readonly #cellSize: number;
  readonly #buckets = new Map<string, Set<string>>();
  readonly #entries = new Map<string, SpatialEntry>();
  /** Huge objects (e.g. giant divider lines, large idea frames) live here to avoid cell explosion. */
  readonly #overflow = new Set<string>();

  constructor(cellSize = 256) {
    this.#cellSize = cellSize;
  }

  clear(): void {
    this.#buckets.clear();
    this.#entries.clear();
    this.#overflow.clear();
  }

  /** Inserts or updates an object's axis-aligned bounding box. */
  set(id: string, box: Box): void {
    this.delete(id);
    const c0 = Math.floor(box.x / this.#cellSize);
    const c1 = Math.floor((box.x + box.w) / this.#cellSize);
    const r0 = Math.floor(box.y / this.#cellSize);
    const r1 = Math.floor((box.y + box.h) / this.#cellSize);
    const span = (c1 - c0 + 1) * (r1 - r0 + 1);
    if (!Number.isFinite(span) || span > MAX_CELLS) {
      this.#overflow.add(id);
      this.#entries.set(id, { box, cells: [], overflow: true });
      return;
    }
    const cells: string[] = [];
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const key = `${c},${r}`;
        cells.push(key);
        let bucket = this.#buckets.get(key);
        if (!bucket) {
          bucket = new Set();
          this.#buckets.set(key, bucket);
        }
        bucket.add(id);
      }
    }
    this.#entries.set(id, { box, cells, overflow: false });
  }

  delete(id: string): void {
    const entry = this.#entries.get(id);
    if (!entry) return;
    if (entry.overflow) {
      this.#overflow.delete(id);
    } else {
      for (const key of entry.cells) {
        const bucket = this.#buckets.get(key);
        if (!bucket) continue;
        bucket.delete(id);
        if (bucket.size === 0) this.#buckets.delete(key);
      }
    }
    this.#entries.delete(id);
  }

  /** Returns unique candidate IDs whose bounding boxes overlap `region`. */
  query(region: Box): string[] {
    const found = new Set<string>();
    for (const id of this.#overflow) {
      const entry = this.#entries.get(id);
      if (entry && overlaps(entry.box, region)) found.add(id);
    }
    const c0 = Math.floor(region.x / this.#cellSize);
    const c1 = Math.floor((region.x + region.w) / this.#cellSize);
    const r0 = Math.floor(region.y / this.#cellSize);
    const r1 = Math.floor((region.y + region.h) / this.#cellSize);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const bucket = this.#buckets.get(`${c},${r}`);
        if (!bucket) continue;
        for (const id of bucket) {
          const entry = this.#entries.get(id);
          if (entry && overlaps(entry.box, region)) found.add(id);
        }
      }
    }
    return [...found];
  }
}
```

### Integration Points

1. **Per-`InkLayer` grid (`src/lib/board/ink-layer.ts`):**
   - Each `InkLayer` (`pen` and `marker`) owns a `SpatialGrid(256)` populated on `news.k === 'open'` and updated incrementally in `hear(news)` whenever `was` or `is` matches `this.pen`.
   - `#strokesIn(region)` and `#paintTile(col, row)` query `#grid.query(box)` instead of scanning `this.board.order`.
   - Preserve exact **paint z-order** by sorting queried tile candidates against a cached z-index map (`zOrder.get(a) - zOrder.get(b)`) — typically only 5–50 strokes per tile, so sorting is sub-microsecond and visually identical!
   - Also optimize `#addToTiles(ink)` by looking up only the tile coordinates covered by `inkBounds(ink)` (`c0..c1, r0..r1`) instead of iterating every tile in `sheet.tiles.values()`.

2. **Shared board-level spatial index (optional single instance on `BoardStore` or `Surface`):**
   - Maintain a `SpatialGrid(256)` updated in the same `News` listener using `inkBounds(o)` for `ink` and `o` (`Box`) for other objects (skipping `thread`).
   - Pass candidate IDs into:
     - `pick(objects, at, reach)` (`src/lib/board/hit.ts`): query `{ x: at.x - reach, y: at.y - reach, w: 2 * reach, h: 2 * reach }`, map to objects, sort by z-index, run exact `hits()`.
     - `within(objects, box)` (`src/lib/board/hit.ts`): query `box`, run exact `inkWithin` / `encloses` / `touches`.
     - `EraserTool.#erase()` (`src/lib/board/tools/eraser.ts`): query the swept segment bounding box expanded by `reach` before calling `inkTouched(o, from, to, reach)`.
     - `Mounter.update()` (`src/lib/board/mounter.ts`): query expanded viewport box instead of iterating every object on the board.

### Preserving Coordinate Precision in `inkFrom()` (`src/lib/objects/ink/builder.ts`)

Current line 127:
```ts
const digits = Math.min(4, Math.max(1, Math.ceil(1 - Math.log10(how.unit))));
```
When zoomed far out (`z = 0.1` → `how.unit = 10`), `1 - log10(10) = 0`, clamped to `digits = 1`. Every point is permanently rounded to `0.1` board units, causing visible faceting when zoomed back in.

**Fix:**
```ts
/** Keep at least 3 decimal digits in board units even when drawn zoomed far out. */
const digits = Math.min(4, Math.max(3, Math.ceil(1 - Math.log10(how.unit))));
```
Storage impact is negligible (typically +1–2 chars per coordinate pair in JSON; 10k strokes stay well inside IndexedDB chunk budgets) while preserving crisp Apple Pencil handwriting at any later zoom level.

For zoomed-out rendering performance at 10k+ strokes, keep `pts` lossless and tune only the cached `roughSpines` path in `spineOf(ink, rough)` (`src/lib/objects/ink/stroke.ts:85`) — e.g. compute an adaptive stride based on screen-pixel span while keeping `rough === false` at full fidelity.

---

## 6. Anti-Patterns to Avoid

| Anti-Pattern | Why It Breaks Math Playground | Do This Instead |
|--------------|------------------------------|-----------------|
| Calling `importBoards()` for sync/disk restore | Always mints a fresh `newId()`, creating infinite duplicate boards | Use dedicated `upsertSyncedBoard()` in `src/lib/board/library.ts` |
| Using Svelte 5 runes inside `SpatialGrid`, `contacts.ts`, `gestures.ts`, or `manifest.ts` | Breaks pure Node Vitest execution | Keep them plain `.ts`; use `Cell<T>` (`src/lib/board/cell.ts`) only where Svelte reactivity is required |
| Hardcoding `dir: String` in new Tauri commands | Allows compromised WebView JS to access arbitrary OS folders | Read `State<'_, ApprovedDir>` managed strictly in Rust |
| Regex-based SVG/HTML sanitization | Bypassable via `<foreignObject>`, `<svg/onload=...>`, CSS `@import`, entity-encoded URIs | Use `DOMParser` allowlist + decoded byte cap in `diagram/sanitize-svg.ts` |
| Importing `src/lib/examples/index.ts` from plugins or always-loaded UI | Pulls all 44 built-in example decks into `index-*.js` and breaks dynamic splitting | Import `registerExampleShelf` from `src/lib/examples/shelves.ts` |
| Calling `navigator.clipboard.writeText` directly in Settings / AI handoff | Fails silently over plain HTTP on LAN-paired iPads | Route through the HTTP-safe helper in `src/lib/ui/clipboard.ts` |
| Replacing `factories.clear()` with an unbounded cache | Leaks memory on long math sessions | Use bounded ES `Map` LRU eviction (`MAX_FACTORIES = 2000`) |
| Unindexed scans of `board.objects` inside `pointermove` / tile paint | Stutters Apple Pencil erasing & tile fills past a few thousand strokes | Query `SpatialGrid` first, then run exact segment/outline checks |
| Mutating `ink.pts` during zoomed-out LOD simplification | Permanently destroys handwriting fidelity | Keep `ink.pts` immutable (`digits >= 3`); simplify only cached `roughSpines` `Path2D` |

---

## 7. Scalability Considerations

| Concern | At 100 strokes / 10 boards | At 10,000 strokes / 50 boards | At 100,000 strokes / 500 boards |
|---------|---------------------------|------------------------------|----------------------------------|
| Ink tile painting & invalidation | Negligible either way | `SpatialGrid(256)` + indexed `#addToTiles` keeps tile paint <5ms budget | Same grid + `overflow` bucket; consider OffscreenCanvas worker only if profiling proves main-thread bottleneck |
| Hit-testing & eraser sweep | Linear <0.1ms | `SpatialGrid.query()` drops checks from 10k → ~5–30 candidates | Same O(k) query; z-order maintained via sparse index map |
| Compiled math functions (`Writer.make`) | <50 cached factories | LRU (`MAX_FACTORIES = 2000`) eliminates sudden full-clear stalls | Increase cap only with memory profiling |
| LAN sync payload & events | Full list tiny (<5 KB) | `autosave_read_one(id)` eliminates O(N) disk reads; `413` caps oversized uploads | Move pictures out of monolithic `.board.json` to `/api/sync/picture/<hash>` content-addressed blobs |
| Initial JS bundle & SW install | Fast on Wi-Fi | Extracting `shelves.ts`, lazy `Settings`/`qrcode`, runtime-cached Mermaid/`three` slashes cold install | Same core-only precache; monitor via lowered `chunkSizeWarningLimit` |

---

## 8. Recommended Phase Implementation Order

1. **Sync v2 Foundation & Security (P0):** `tombstones.ts` + `upsertSyncedBoard()` in `library.ts`, Rust `ApprovedDir` + `autosave_read_one` + `SyncUpdatedEvent`, pairing token + strict CORS + `413`/`409` + unique `.tmp` lock + offline IP detection + Rust unit tests.
2. **Security, Bundle & Lifecycle Quick Wins (P1):** `src/lib/examples/shelves.ts` split + `library.ts` `onBoardDeleted` hook, `diagram/` split with `DOMParser` `sanitize-svg.ts`, lazy `Settings` + `qrcode`, `Writer.make()` LRU, `sw.js` core-only precache.
3. **Hot-Spot Modularization & Plugin v1 (P1):** Split `Settings.svelte` → `src/lib/ui/settings/*`, harden `src/lib/plugins/` (manifest validator, async `setup()` rollback, runtime `try/catch`, trust-boundary doc), split `input.ts` → `src/lib/board/input/*`.
4. **Ink Spatial Index & Precision (P1/P2):** `SpatialGrid` in `src/lib/board/spatial-grid.ts`, wire into `InkLayer`, `hit.ts`, `EraserTool`, `Mounter`; raise `inkFrom()` precision floor to `>= 3` digits.
5. **Lasso → AI Diagram Pipeline (P2):** Selection snapshot + offscreen crop (`paintInk`), `SketchConverter` registry with default `clipboard-prompt` adapter, optional BYO-key / local adapters, routing straight into `tryImportDiagram()`.

---

## Sources & Verification Basis

- Direct inspection of `D:\All (F)\Projects\math-playground` at commit `9234572d9a7e7cdd1aafe8f2792ecc4e62d7e5bf`:
  - `src/lib/board/library.ts`, `src/lib/board/sync.ts`, `src/lib/board/autosave.ts`, `src/lib/board/persist.ts`, `src/lib/board/cell.ts`, `src/lib/board/ink-layer.ts`, `src/lib/board/hit.ts`, `src/lib/board/input.ts`, `src/lib/board/tools/eraser.ts`, `src/lib/board/tools/index.ts`, `src/lib/board/tools/select.ts`, `src/lib/board/store.svelte.ts`
  - `src/lib/objects/ink/builder.ts`, `src/lib/objects/ink/stroke.ts`
  - `src/lib/math/eval/code.ts`
  - `src/lib/plugins/registry.ts`, `src/lib/plugins/types.ts`
  - `src/lib/examples/index.ts`, `src/lib/examples/open.ts`, `src/lib/examples/user.ts`
  - `src/lib/ui/diagram-import.ts`, `src/lib/ui/Settings.svelte`, `src/lib/ui/clipboard.ts`, `src/App.svelte`
  - `src-tauri/src/lib.rs`, `src-tauri/src/sync_server.rs`
- Project baseline & audit docs: `.planning/PROJECT.md`, `.planning/codebase/ARCHITECTURE.md`, `.planning/codebase/CONCERNS.md`.
