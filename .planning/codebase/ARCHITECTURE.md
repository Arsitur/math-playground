---
last_mapped_commit: 9234572d9a7e7cdd1aafe8f2792ecc4e62d7e5bf
last_mapped_at: 2026-12-27
---
<!-- refreshed: 2026-12-27 -->
# Architecture

**Analysis Date:** 2026-12-27

## System Overview

```text
┌────────────────────────────────────────────────────────────────────────────┐
│                              UI Shell & Chrome                             │
│  `src/App.svelte` · `src/lib/ui/` · `src/lib/theme/` · `src/lib/trail/`    │
│  `Toolbar.svelte` · `Settings.svelte` · `Library.svelte` · `Palette.svelte`│
└──────────┬───────────────────────────────┬──────────────────────┬──────────┘
           │ commands / paste / plugins    │ reads reactive state │ prefs / theme
           ▼                               ▼                      ▼
┌──────────────────────┐   ┌───────────────────────────────┐   ┌────────────┐
│    Plugin Runtime    │   │         Board Engine          │   │   Theme    │
│ `src/lib/plugins/`   │   │ `src/lib/board/`              │   │ `theme/`   │
│ `window.MathPlayground│  │ `Board.svelte` · `Surface`    │   │ `prefs`    │
│  commands/importers/ │   │ `Input` · `Toolbox` · `Mounter│   │ `tokens`   │
│  example shelves     │   │ `InkLayer` · `BoardStore`     │   └────────────┘
└──────────┬───────────┘   └────────┬──────────┬───────────┘
           │                        │          │
           │                        ▼          ▼
           │          ┌──────────────────┐  ┌──────────────────────────────┐
           │          │  Object System   │  │     Live Math Coordinator    │
           │          │ `src/lib/objects/`  │  `src/lib/board/live.svelte.ts`
           │          │ `registry.ts`    │  │  `late.ts` · `easel.ts`      │
           │          │ 11 object kinds  │  └──────────────┬───────────────┘
           │          │ + `draw/` layer  │                 │
           │          └────────┬─────────┘                 ▼
           │                   │            ┌──────────────────────────────┐
           │                   │            │   Pure TS Math Engine        │
           │                   │            │ `src/lib/math/` (no DOM)     │
           │                   │            │ `parse/` · `eval/` · `num/`  │
           │                   │            │ `cas/` · `discover/` · `net/`│
           │                   │            └──────────────────────────────┘
           │
           ▼
┌────────────────────────────────────────────────────────────────────────────┐
│                    Persistence, Sync & Desktop Host                        │
│  Browser: `persist.ts` (`Keeper`) · `vault.ts` (IndexedDB) · `merge.ts`    │
│  Mirror:  `autosave.ts` (Tauri FS or File System Access API)               │
│  LAN:     `sync.ts` (`planSyncDiff` HTTP polling / `sync-updated` events)  │
│  Rust:    `src-tauri/src/lib.rs` · `src-tauri/src/sync_server.rs`          │
└────────────────────────────────────────────────────────────────────────────┘
```

## Component Responsibilities

| Component | Responsibility | File |
|-----------|----------------|------|
| App Bootstrap | Loads fonts, theme/prefs, registers object kinds, attaches `window.MathPlayground`, initializes offline SW (web only), mounts `App` | `src/main.ts` |
| App Shell | Routes URL hash/place state (`board`, `example`, `boards`, `examples`), handles file/diagram drag-and-drop, wires `initAutoSave` + `initLanSync` + `loadUserExamples`, renders chrome overlays | `src/App.svelte` |
| Board Store | Owns immutable `BoardObject` map, z-order, selection, active tool, undo/redo stacks, append-only `Log`, gestures, and time-travel (`travel`/`restore`) | `src/lib/board/store.svelte.ts` |
| Current Singletons | Exports the single open `board` (`BoardStore`), `live` (`Live`), `vault` (`BrowserVault`), and `keeper` (`Keeper`) | `src/lib/board/current.svelte.ts` |
| Render Surface | Runs the single `requestAnimationFrame` loop uniting pointer flushing (`Input.pass()`), incremental object mounting (`Mounter`), camera CSS transform, paper/ink/overlay canvases | `src/lib/board/surface.ts` |
| Input Controller | Captures mouse, Apple Pencil, touch, and wheel directly on board root; handles palm rejection, pinch-zoom, two/three-finger undo/redo, flick momentum, long-press menus | `src/lib/board/input.ts` |
| Tiled Ink Engine | Renders `pen` and `marker` strokes into 512×512 cached canvas tiles with per-frame time budgets and hot-stroke bypass | `src/lib/board/ink-layer.ts` |
| Object Registry | Decouples board engine from concrete object types via `register()`, `kindOf()`, `findKind()`, `allKinds()` | `src/lib/objects/registry.ts` |
| Live Math Bridge | Watches `BoardStore`, feeds every object's math lines into `World`, tracks per-line reactive revisions via `SvelteMap`, enforces frame patience budgets | `src/lib/board/live.svelte.ts` |
| Math World | Pure-TS dependency graph, lexical scope resolver (note → idea → outer ideas → board), parser/compiler/evaluator orchestrator, caching, quick/late modes | `src/lib/math/eval/world.ts` |
| Shared 3D Painter | Single shared WebGL2 (`Three.js` `RawShaderMaterial` + GLSL3) renderer backing all 3D `space` objects without exhausting browser WebGL contexts | `src/lib/objects/space/card/painter.ts` |
| Persistence Keeper | Debounced IndexedDB persistence (chunked log + snapshot + card), `localStorage` rescue journal on `pagehide`, `BroadcastChannel` multi-window merge, example `sandbox` mode | `src/lib/board/persist.ts` |
| Disk Auto-Save | Mirrors `.board.json` files outside IndexedDB via Tauri commands or Web File System Access API (`showDirectoryPicker`) with per-ID write coalescing | `src/lib/board/autosave.ts` |
| LAN Sync Client | Bidirectional HTTP sync (`planSyncDiff`) for browser/iPad clients talking to the desktop app's embedded server | `src/lib/board/sync.ts` |
| Tauri Rust Backend | Exposes `autosave_*` atomic file commands, OS folder opener, and embedded HTTP + static asset LAN server (`5180–5195`) | `src-tauri/src/lib.rs`, `src-tauri/src/sync_server.rs` |
| Plugin Runtime | Fault-isolated registration of commands, paste importers, and example shelves with rollback on error and `window.MathPlayground` global API | `src/lib/plugins/registry.ts`, `src/lib/plugins/types.ts` |
| Paste Importer Hub | Priority-ordered `Ctrl+V` / drop pipeline (`diagram JSON` 100, `board JSON` 90, `SVG` 80, `Mermaid` 70) plus plugin importers | `src/lib/ui/diagram-import.ts` |
| Examples & Sandbox | 44 built-in examples in 6 shelves plus `My examples` IndexedDB shelf; opens examples in ephemeral `sandbox` mode until promoted | `src/lib/examples/index.ts`, `src/lib/examples/open.ts`, `src/lib/examples/user.ts` |
| Trail System | Provenance threads, what-if branches, *How did I get here* path walker, time-travel filmstrip, *All ideas* index via `registerLayer()` | `src/lib/trail/index.ts` |

## Pattern Overview

**Overall:** Local-first, reactive canvas-plus-DOM hybrid workbench with a pure functional math kernel and an optional Tauri 2 desktop/LAN-sync shell.

**Key Characteristics:**
- **Single-store immutable data model:** `BoardStore` (`src/lib/board/store.svelte.ts`) stores immutable JSON `BoardObject` values; edits replace objects via `patched()` and append immutable `Step` entries to `Log` (`src/lib/board/log.ts`).
- **Event-sourced history with snapshot acceleration:** Replaying `Log` from empty produces the exact board state. Persistence (`src/lib/board/persist.ts`) stores `card/<id>`, snapshot `board/<id>`, and 64 KB log chunks `log/<id>/<n>` so strokes write only the tail chunk.
- **Registry-based extensibility:** Object kinds (`src/lib/objects/registry.ts`), tools (`src/lib/board/tools/index.ts`), board overlay layers (`src/lib/board/layers.ts`), commands (`src/lib/ui/commands.ts`), paste importers (`src/lib/ui/diagram-import.ts`), and example shelves (`src/lib/examples/index.ts`) are all registered dynamically instead of hardcoded in central switch statements.
- **Pure computation isolated from UI:** `src/lib/math/` (189 files) has zero DOM or Svelte imports and is fully testable in Node via Vitest. `src/lib/draw/` (30 files) renders math geometry without knowing about `BoardStore`.
- **Cooperative time-budgeted responsiveness:** Every heavy path uses explicit budgets — `math/clock.ts` (`within`, `beat`, `tick`, `undisturbed`), `Live` patience limits (`rest: 80ms`, `moving: 40ms`, frame share `400ms`/`100ms`), `Latecomers` (`src/lib/board/late.ts`), `Mounter` frame budgets (`src/lib/board/mounter.ts`), and `InkLayer` tile budgets (`5ms` / `60ms` first paint).
- **Never silently wrong:** Math distinguishes `NaN` (undefined gap), `MathError` (user-facing message), and `NotFound` (unknown answer). Exact CAS (`src/lib/math/cas/`), claim checking (`src/lib/math/discover/`), and numerical calculus (`src/lib/math/num/calculus/`) cross-check results and report uncertainty rather than guessing.

## Layers

### 1. Board Engine (`src/lib/board/`)
- Purpose: Infinite canvas runtime, immutable state/history, camera math, hit testing, snapping, pointer/touch arbitration, tiled ink rendering, and persistence/sync orchestration.
- Location: `src/lib/board/` (53 files)
- Contains: `BoardStore`, `CameraState`, `Surface`, `Input`, `InkLayer`, `Mounter`, `Live`, `Keeper`, `autosave.ts`, `sync.ts`, `vault.ts`, `merge.ts`, `codec.ts`, `validate.ts`, `tools/`.
- Depends on: `src/lib/math/` (via `Live`), `src/lib/objects/registry.ts`, `src/lib/theme/`, `src/lib/ui/keys.ts` (`isIPad`), `@tauri-apps/api` (lazy dynamic import).
- Used by: `src/App.svelte`, `src/lib/objects/`, `src/lib/trail/`, `src/lib/examples/`, `src/lib/ui/`.

### 2. Pure Math & Evaluator Engine (`src/lib/math/`)
- Purpose: Complete custom math language, AST/parser/printer, reactive dependency `World`, compiled numeric evaluator, arbitrary-magnitude/complex/linear-algebra numerics, exact CAS, claim discovery/proofs, and tiny neural net trainer.
- Location: `src/lib/math/` (189 files across `parse/`, `eval/`, `num/`, `cas/`, `discover/`, `net/`)
- Contains:
  - Contracts: `ast.ts`, `value.ts`, `world-types.ts`, `names.ts`, `clock.ts`, `pace.ts`, `format.ts`, `automath.ts`.
  - `parse/`: LaTeX and plain-text lexers, grammar, ambiguity markers, LaTeX/text printers.
  - `eval/`: `World` (`world.ts`), lexical scopes (`scopes.ts`), type-directed re-reading (`reread.ts`, `kinds.ts`), dual slot-interpreter + JS codegen compiler (`compile.ts`), families/axes (`axis.ts`), cached entries (`entry.ts`), views (`views.ts`), unknowns (`unknowns.ts`).
  - `num/`: Built-in implementations (`num/builtin/`), complex/exact/large numbers, linear algebra (`linalg.ts`, `eigen.ts`, `svd.ts`), geometry/shapes (`num/shape/`), and adaptive numerical calculus (`num/calculus/`).
  - `cas/`: Normalized algebraic trees (`ex.ts`, `algebra.ts`), fuel-bounded simplification (`fuel.ts`, `simplify.ts`), differentiation (`diff.ts`), integration (`integrate.ts`), solving (`solve.ts`, `roots.ts`, `sturm.ts`), proving (`prove.ts`).
  - `discover/`: Truth checking and domain-splitting (`judge.ts`, `line.ts`, `places.ts`), rounding tolerance (`rounding.ts`), sequence/constant recognition (`recognize.ts`, `pattern.ts`, `shrink.ts`).
  - `net/`: Forward/backprop/Adam trainer (`trainer.ts`, `plan.ts`, `batch.ts`, `history.ts`, `samples.ts`).
- Depends on: Nothing external (zero DOM, zero Svelte).
- Used by: `src/lib/board/live.svelte.ts`, `src/lib/draw/`, `src/lib/objects/`, `src/lib/ui/math/`.

### 3. Rendering & Objects Layer (`src/lib/draw/`, `src/lib/objects/`)
- Purpose: Domain-specific math rendering and interactive object types living on the board.
- Location: `src/lib/draw/` (30 files) and `src/lib/objects/` (160 files)
- Contains:
  - `draw/`: Board-agnostic 2D curve sampling (`sample.ts`), implicit contours (`contour.ts`, `touching.ts`), labels (`labels.ts`), axes/ticks/lattice, clipped/draft rendering (`draft.ts`, `carried.ts`), visibility diagnostics (`sight.ts`).
  - `objects/`: 11 registered object types (`note`, `ink`, `shape`, `image`, `idea`, `plane`, `space`, `maps`, `table`, `cells`, `net`) plus `thread` (managed by `src/lib/trail/threads/`). Shared object infrastructure includes `registry.ts`, `easel.ts`, `studio.svelte.ts`, `later.svelte.ts`, `see.ts`, `show.ts`, `Mover.svelte`, `Bubble.svelte`, `Readout.svelte`, `Unfinished.svelte`, and shared `rows/` helpers.
  - `objects/ink/`: `perfect-freehand` stroke builder (`builder.ts`) and canvas painter (`stroke.ts`); rendered by `src/lib/board/ink-layer.ts` rather than as DOM components.
  - `objects/note/`: ProseMirror schema (`schema.ts`), editor (`NoteEditor.svelte`), MathLive bridge (`math-view.svelte.ts`, `writing.svelte.ts`), ink/paste integration.
  - `objects/space/`: Pure-Node 3D geometry model (`model.ts`, `solid.ts`, `drape.ts`, `lens.ts`) decoupled from Three.js GPU painter (`card/painter.ts`, `card/shaders.ts`, `card/atlas.ts`).
- Depends on: `src/lib/board/`, `src/lib/math/`, `src/lib/draw/`, `src/lib/theme/`, `three`, `prosemirror-*`, `perfect-freehand`, `mathlive`.
- Used by: `src/lib/board/Host.svelte`, `src/lib/board/Board.svelte`, `src/lib/ui/actions.ts`.

### 4. Persistence, Auto-Save & LAN Sync Layer
- Purpose: Durable zero-loss storage in the browser, optional disk mirroring, multi-tab merging, and desktop-to-iPad Wi-Fi sync.
- Location: `src/lib/board/vault.ts`, `src/lib/board/persist.ts`, `src/lib/board/merge.ts`, `src/lib/board/library.ts`, `src/lib/board/exchange.ts`, `src/lib/board/pictures.ts`, `src/lib/board/autosave.ts`, `src/lib/board/sync.ts`.
- Depends on: `idb-keyval`, `localStorage`, `BroadcastChannel`, `@tauri-apps/api/core`, `@tauri-apps/api/event`, `@tauri-apps/plugin-dialog`.
- Used by: `src/lib/board/current.svelte.ts`, `src/App.svelte`, `src/lib/ui/Settings.svelte`, `src/lib/ui/Library.svelte`, `src/lib/ui/actions.ts`.

### 5. Plugin & Extension Layer (`src/lib/plugins/`)
- Purpose: Safe public extension API exposed on `window.MathPlayground`.
- Location: `src/lib/plugins/types.ts`, `src/lib/plugins/registry.ts`.
- Contains: `registerPlugin()`, `unregisterPlugin()`, `listPlugins()`, `attachGlobalApi()`. Tracks disposers per plugin so thrown errors in `setup(api)` roll back all partial registrations without corrupting the app.
- Depends on: `src/lib/examples/`, `src/lib/examples/page.ts`, `src/lib/ui/commands.ts`, `src/lib/ui/diagram-import.ts`.
- Used by: `src/main.ts`, `src/lib/ui/Settings.svelte` (Plugins tab), external user/community scripts.

### 6. Trail Layer (`src/lib/trail/`)
- Purpose: Tracks relationships, history, and navigation across ideas on a board.
- Location: `src/lib/trail/` (45 files across `threads/`, `branch/`, `way/`, `time/`, `ideas/`).
- Contains: Board overlay layers registered via `registerLayer()` (`Threads` on `'under'`, `ThreadBar`, `Lights`, and `Stage` on `'screen'`), `Branch` creation/diffing, *How did I get here* graph walker, time-travel strip, and *All ideas* sidebar.
- Depends on: `src/lib/board/`, `src/lib/ui/commands.ts`.
- Used by: `src/App.svelte` (`Trail.svelte`).

### 7. UI Shell, Chrome & Theme (`src/lib/ui/`, `src/lib/theme/`)
- Purpose: Floating neutral chrome, command palette, keyboard dispatch, clipboard/diagram importers, settings window, library/examples browser, math input widgets, and theming.
- Location: `src/lib/ui/` (81 files, including `ui/math/` with 28 files) and `src/lib/theme/` (5 files).
- Contains: `shell.svelte.ts` (modal/panel state), `commands.ts`, `actions.ts`, `diagram-import.ts`, `clipboard.ts`, `shortcuts.ts`, `keys.ts`, `Settings.svelte` (6 sections: `general`, `appearance`, `canvas`, `shortcuts`, `connect`, `plugins`), `Library.svelte`, `Examples.svelte`, `Boards.svelte`, `Toolbar.svelte`, `SelectionBar.svelte`, `theme.svelte.ts`, `prefs.svelte.ts`, `tokens.css`.
- Depends on: `src/lib/board/`, `src/lib/objects/`, `src/lib/examples/`, `src/lib/plugins/`, `@lucide/svelte`, `mermaid` (lazy dynamic import), `qrcode`, `mathlive`.
- Used by: `src/App.svelte`, `src/lib/board/Board.svelte`, object views/bars/panels.

### 8. Tauri 2 Rust Backend (`src-tauri/`)
- Purpose: Native desktop wrapper providing atomic disk auto-save, native folder picker integration, and an embedded LAN HTTP server that serves both the sync REST API and bundled frontend assets to iPads/browsers on the same Wi-Fi network.
- Location: `src-tauri/src/main.rs`, `src-tauri/src/lib.rs`, `src-tauri/src/sync_server.rs`, `src-tauri/capabilities/default.json`, `src-tauri/tauri.conf.json`.
- Contains:
  - Tauri commands: `autosave_default_dir`, `autosave_write`, `autosave_delete`, `autosave_read_all`, `autosave_open_folder`, `sync_server_start`, `sync_server_stop`, `sync_server_status`.
  - Embedded HTTP server (`std::net::TcpListener` on `0.0.0.0:5180–5195`, per-connection thread): serves `/api/sync/info`, `/api/sync/boards`, `GET/PUT/DELETE /api/sync/board/<id>`, and SPA static assets from `app.asset_resolver()`. Emits `sync-updated` Tauri event on `PUT`.
  - Atomic writes via `<filename>.tmp` + rename, stale renamed-file cleanup matching `[<safe_id>].board.json`, 30 MB HTTP body limit / 50 MB read-all limit.
- Depends on: `tauri`, `tauri-plugin-dialog`, `serde`, `serde_json` (no async runtime like Tokio).
- Used by: `src/lib/board/autosave.ts`, `src/lib/board/sync.ts`.

## Data Flow

### Primary Request Path: User Edit → Reactive Math → Painted Frame

1. Pointer/keyboard event enters `Input` (`src/lib/board/input.ts`) directly on `Board.svelte`'s root element (before Svelte delegation), or a typing action edits a ProseMirror/MathLive field inside `src/lib/objects/note/`.
2. `Input` coalesces pointer moves (`getCoalescedEvents`) and schedules a frame via `Surface.ask()` (`src/lib/board/surface.ts`). On the next `requestAnimationFrame`, `Surface.#run()` calls `Input.pass()` to hand batched samples to the active `Tool` (`src/lib/board/tools/`).
3. The tool mutates the board through `BoardStore.add()` / `update()` / `remove()` or a `Gesture` (`src/lib/board/store.svelte.ts`). `#put()` swaps the immutable object in both `#objects` (plain `Map`) and `#shown` (`SvelteMap`).
4. `#tell()` emits `{ k: 'changes', changes }` synchronously to watchers (`InkLayer`, `Mounter`, `Live`, `Keeper`) before anything paints. Commit appends a `Step` to `Log` and emits `{ k: 'step' }`.
5. `Live.#hear()` (`src/lib/board/live.svelte.ts`) batches changed object lines into `World.set()` / `World.delete()` (`src/lib/math/eval/world.ts`). `World` invalidates only affected scope lookups and downstream dependents, then notifies `Live`, which increments per-line counters in `#revs` (`SvelteMap`).
6. Svelte 5 effects/derived values in visible object components (mounted via `Mounter` shelves in `src/lib/board/Board.svelte`) re-run only for changed objects or lines, reading `live.read(line)` / `live.view(line, names)` under `Live`'s frame patience budget.
7. `Surface.#paint()` applies the snapped CSS `transform` to `.world`, repaints paper (`PaperLayer`), tiled `marker`/`pen` canvases (`InkLayer`), and selection/tool guides (`over` canvas) from the exact same `Camera` snapshot.

### Persistence & LAN Sync Flow

1. `Keeper` (`src/lib/board/persist.ts`) hears `{ k: 'step' | 'name' }`, marks status `'waiting'`, and debounces writes (`PAUSE = 300ms`, max wait `LONGEST = 2000ms`). If `keeper.sandbox` is true, disk and IndexedDB writes are skipped completely.
2. `Keeper.#save()` writes `card/<id>`, incremental 64 KB `log/<id>/<n>` chunk(s), and (when new, small `<250KB`, or delta `> weight/3`) snapshot `board/<id>` atomically in IndexedDB (`BrowserVault`) with an optimistic `mark` guard.
3. On conflict or `BroadcastChannel` message from another tab, `Keeper.#catchUp()` performs a 3-way per-object/per-key merge via `merge()` (`src/lib/board/merge.ts`).
4. On `pagehide` / `visibilitychange` hidden (`src/App.svelte`), `keeper.hide()` writes unsaved tail steps synchronously into `localStorage` under `math-playground:rescue:<id>` and calls `flushDiskSync()`.
5. After each IndexedDB save, `keeper.onSaved` triggers `syncBoardToDisk(id)` (`src/lib/board/autosave.ts`), which debounces (`prefs.diskSyncDelayMs`, default `3000ms`) and writes `<safeName> [<safeId>].board.json` via Tauri `autosave_write` or Web File System Access API.
6. On desktop LAN sync: an iPad/browser served from the Tauri HTTP server probes `./api/sync/info` at startup (`initLanSync` in `src/lib/board/sync.ts`), runs `syncNow()` immediately and every `5000ms`, diffs `changed` timestamps (`+100ms` skew tolerance) via `planSyncDiff()`, pulls/pushes `/api/sync/board/<id>`. On desktop, `PUT` emits Tauri event `sync-updated`, triggering `pullFromDesktopDisk(dir)`.

### Paste & Diagram Import Flow

1. `paste` / `drop` event hits `listenToClipboard()` (`src/lib/ui/clipboard.ts`) or `App.svelte`'s `drop()` handler.
2. `tryImportDiagram(text, at, html)` (`src/lib/ui/diagram-import.ts`) sorts custom plugin importers and built-in importers by descending `priority` (`diagram-json` 100 → `board-json` 90 → `svg` 80 → `mermaid` 70).
3. `math-playground/diagram` JSON is compiled into live `BoardObject[]` using the exact same `Page` builder class (`src/lib/examples/page.ts`) used by built-in examples.
4. `svg` is sanitized (stripping `<script>`, `on*` handlers, `javascript:` URLs) and rasterized at 2× DPI to PNG; `mermaid` is lazily imported, rendered with `securityLevel: 'strict'` in the active theme, sanitized, and rasterized to PNG; both are stored in `pictures.ts` as content-addressed blobs.

## Reactivity Model (Svelte 5 Runes + Compiler-Free `Cell<T>`)

The codebase intentionally splits reactivity into two interoperable mechanisms:

1. **Svelte 5 Runes (`.svelte` and `.svelte.ts` files, 29 `.svelte.ts` modules):**
   - Components use `$props()`, `$state()`, `$state.raw()`, `$derived()`, `$derived.by()`, and `$effect()`.
   - UI singletons like `shell` (`src/lib/ui/shell.svelte.ts`), `prefs` (`src/lib/theme/prefs.svelte.ts`), `theme` (`src/lib/theme/theme.svelte.ts`), and object scene controllers (`plane/scene.svelte.ts`, `space/scene.svelte.ts`, `maps/scene.svelte.ts`, `table/scene.svelte.ts`, `cells/scene.svelte.ts`, `net/learning.svelte.ts`, `later.svelte.ts`, `studio.svelte.ts`) use class-field `$state` / `$state.raw`.
   - `Board.svelte` mounts objects inside 32-item `Mounter` shelves so adding one object doesn't force Svelte to reconcile every sibling on a large board.
2. **`Cell<T>` & `SvelteMap` (plain `.ts` classes testable in Node):**
   - `src/lib/board/cell.ts` wraps a single-key `SvelteMap<0, T>` so classes like `BoardStore`, `CameraState`, `Keeper`, `Mounter`, `Input`, `Surface`, `diskSync`, and `lanSync` remain plain `.ts` modules executable in Vitest/Node (where the Svelte compiler does not run) while still driving fine-grained reactivity in Svelte components.
   - `BoardStore.#shown` (`SvelteMap<string, BoardObject>`) gives per-object reactivity: reading `board.get(id)` re-runs only when that specific object changes. `BoardStore.objects` exposes the non-reactive `#objects` `Map` for painting, tools, and saving.
   - `Live.#revs` (`SvelteMap<string, number>`) gives per-line math reactivity: reading `live.read(line)` or `live.view(line)` subscribes strictly to that line's revision counter.

## Touch / iPad Input Architecture

Implemented centrally in `src/lib/board/input.ts` and `src/lib/ui/keys.ts`:

- **Unified raw listener:** `Input` attaches native `pointerdown`, `pointermove`, `pointerup`, `pointercancel`, `wheel`, `touchmove`, and Safari `gesturestart/change/end` listeners directly on the board root (not Svelte event props). Components needing priority inside an object use `onpointerdowncapture` or mark interactive sub-controls with `data-grab`, `data-body`, or `data-fingers="all"`.
- **iPad & Pencil detection:** `isIPad()` (`src/lib/ui/keys.ts`) checks `/iPad/i` or `Mac` with `maxTouchPoints > 1`. Once a `pen` event is seen (or on an iPad), `#pencil` flips `true` and persists to `localStorage` (`math-playground:pencil`).
- **Palm rejection:** When `#pencil` is active, any touch arriving while a pen contact is active, within `PALM = 160ms` of a pen event, or larger than `FAT = 58px` is marked `role = 'ignored'` and `palm = true` (excluded from `#fingers()` so palms never block two-finger undo or pinch). `#dropPalms()` retroactively cancels in-flight touch tools and rolls back micro-pans started immediately before a pencil lands.
- **Role arbitration & gestures:**
  - Mouse: middle drag / `Space`+drag pans, `Ctrl/Meta`+wheel zooms (with smooth `#glide()` easing for notched wheels), right click opens menu.
  - Touch with pencil present: one finger pans (or drags selected objects within a 14px board-slack hit box), flicking applies exponential-decay inertia (`#letSwing`). A short single-finger tap with `select` tool still selects/enters.
  - Two/three fingers: two-finger drag pinches/pans (`#startPinch` / `#beginPinch` / `#movePinch`), cancelling any nested `theirs` pointer gesture via dispatched `pointercancel`; two-finger tap (`< 280ms`) triggers undo, three-finger tap triggers redo.
  - Pencil eraser: side button or flipped eraser (`e.button === 5 || (e.buttons & 34) !== 0`) dynamically switches `pen`/`marker` to `eraser`.
  - Long press (`500ms`) opens context menu with subtle `navigator.vibrate?.(8)`.
  - High-rate ink: uses `getCoalescedEvents()` and `getPredictedEvents()`, queued until `Surface.#run()` calls `Input.pass()`.
  - Timing accuracy: uses `e.timeStamp` (via `timeOf(e)`) rather than handler arrival time so slow frames don't break double-click (`380ms`) or tap detection.
- **Mac trackpad pinch:** Handled via Safari `gesture*` events (`#macPinch`) when no touch contacts are active.

## Examples Sandbox Architecture

- **Builder-driven authoring:** Built-in examples live in `src/lib/examples/` (`start.ts`, `calculus.ts`, `algebra.ts`, `waves.ts`, `chance.ts`, `learning.ts` — 44 total across 6 shelves). They construct objects procedurally via `Page` (`src/lib/examples/page.ts`), the exact same API reused by `buildDiagramObjects()` and plugins.
- **Ephemeral `sandbox` mode:** `openExample(id)` (`src/lib/examples/open.ts`) generates a fresh board ID, records `{ board, example }` in `started` cell, and calls `newBoard(..., { objects: drawn(example), sandbox: true })`. While `keeper.sandbox` is `true` (`src/lib/board/persist.ts`), `Keeper` skips all IndexedDB saves, `localStorage` rescue writes, camera saves, and `diskSync` callbacks — users can freely drag sliders, edit equations, or draw on examples without polluting `Boards`.
- **Promotion to real board:** Calling `keeper.promoteToBoard()` clears `sandbox` and `untouched`, immediately saving the board into IndexedDB. `duplicateExampleToBoards()` (`src/lib/examples/user.ts`) creates a fresh persisted copy in `Boards`.
- **User-saved examples (`My examples`):** `src/lib/examples/user.ts` persists custom examples directly in IndexedDB under prefix `user-example/` (`uex-<id>`). On startup, `loadUserExamples()` reads them and dynamically registers the `'My examples'` shelf via `registerExampleShelf()` (the same API plugins use). `onShelvesChange()` notifies `Examples.svelte` reactively.
- **URL addressing:** `App.svelte` keeps the address bar pointing at `{ k: 'example', id }` while `keeper.untouched || keeper.sandbox`, switching to `{ k: 'board', id }` only when promoted.

## Key Abstractions

- **`BoardStore` (`src/lib/board/store.svelte.ts`):** Central mutable handle over immutable `BoardObject` records, `Log`, `CameraState`, `Gesture` transactions, undo/redo, selection, and `inside` edit focus.
- **`Kind<T>` (`src/lib/objects/registry.ts`):** Plugin-like descriptor for each board object type (`view`, `panel`, `bar`, `many`, `create`, `lines`, `setLine`, `rename`, `resize`, `resized`, `reaches`, `inside`, `words`).
- **`World` (`src/lib/math/eval/world.ts`):** Stateful incremental math evaluator managing `Info` per line, `Scopes`, `Kept` caches, patience deadlines, quick mode, and dependency notifications.
- **`Live` (`src/lib/board/live.svelte.ts`):** Reactive Svelte bridge over `World` exposing `read`, `view`, `isOld`, `unseen`, `axes`, `runs`, `handles`, `factors`, `tokens`, `sources`, `users`, `sweep`, `probe`, `ask`, `tune`, and `roll`.
- **`Vault` (`src/lib/board/vault.ts`):** Minimal transactional key-value + prefix-range interface (`BrowserVault` for IndexedDB, `MemoryVault` for tests).
- **`DiskBackend` (`src/lib/board/autosave.ts`):** Minimal write/remove/readAll/openFolder interface implemented for both Tauri IPC and Web File System Access API.
- **`Page` (`src/lib/examples/page.ts`):** High-level fluent builder for assembling live connected board objects, math references, ideas, and threads. Used by built-in examples, `math-playground/diagram` paste import, and plugins.
- **`PasteImporter` (`src/lib/ui/diagram-import.ts`):** Priority-ranked clipboard/drop parser interface shared by built-ins and plugins.
- **`Cell<T>` (`src/lib/board/cell.ts`):** Single-key `SvelteMap` wrapper giving Svelte 5 reactivity inside plain `.ts` files testable in Node.

## Entry Points

- **Web / PWA entry:** `index.html` → `src/main.ts` → `src/App.svelte`.
- **Desktop (Tauri 2) entry:** `src-tauri/src/main.rs` → `math_playground_lib::run()` (`src-tauri/src/lib.rs`), loading `http://localhost:5180` in dev or `../dist` in release (`src-tauri/tauri.conf.json`).
- **Offline Service Worker:** `src/lib/offline.ts` registers `sw.js` (generated at build time by `scripts/offline/plugin.ts` + `scripts/offline/worker.js`) in web production builds only (explicitly skipped when `'__TAURI_INTERNALS__' in window`).
- **Dev & Test Hooks:** In `import.meta.env.DEV`, `src/main.ts` dynamically imports `src/lib/dev.ts` and assigns it to `window` (used by Playwright `Desk` in `tests/e2e/`).
- **Public Plugin Global:** `window.MathPlayground` attached in `src/main.ts` via `attachGlobalApi()` (`src/lib/plugins/registry.ts`).
- **Object Kind Registration:** Side-effect import `./lib/objects` in `src/main.ts` (`src/lib/objects/index.ts`) registers all 11 built-in object kinds; `src/lib/trail/index.ts` registers trail layers and commands.

## Architectural Constraints

- **Single open board:** `src/lib/board/current.svelte.ts` exports module-level singletons (`board`, `live`, `vault`, `keeper`). Components import them directly instead of receiving them via props; opening another board replaces contents inside the same `BoardStore`.
- **Single shared WebGL2 renderer:** `src/lib/objects/space/card/painter.ts` shares one `WebGLRenderer` across all 3D `space` objects (browser WebGL context limit). Each `space` gets its own output canvas image.
- **Origin-scoped IndexedDB:** Boards belong to the page origin, so `vite.config.ts` locks both dev and preview to `port: 5180` (`strictPort: true`).
- **No external runtime dependencies in `src/lib/math/`:** All math code must remain DOM-free and Svelte-free so Vitest can test it in Node.
- **One DOM ground layer:** `Board.svelte` places an invisible `2,000,000 × 2,000,000` `.ground` div inside `.world` to prevent browsers from promoting distant objects into hundreds of separate compositor layers.
- **Single-threaded JS event loop:** No Web Workers are used for math evaluation; instead, responsiveness relies on cooperative time slicing (`math/clock.ts`, `Latecomers`, `InkLayer` budgets, `Mounter` frame budgets, `objects/easel.ts`).
- **Static asset CSP:** `src-tauri/tauri.conf.json` sets `"csp": null` to support bundled fonts, MathLive, data-URI SVG rasterization, and plugin scripts.
- **LAN server threading:** `src-tauri/src/sync_server.rs` spawns one OS thread per accepted TCP connection (no Tokio/async pool) and binds `0.0.0.0` with `Access-Control-Allow-Origin: *` and no auth token (intended strictly for trusted local Wi-Fi).
- **File format compatibility:** `BoardFile.v` is `1`; any bump requires a sequential migration entry in `MIGRATIONS` inside `src/lib/board/persist.ts`.

## Anti-Patterns

### Calling reactive/clock-budgeted math helpers directly via `xs.map(fn)`
**What happens:** Passing functions with optional numeric parameters (e.g., tolerance/depth) directly to `Array.prototype.map` leaks the array index as the second argument.
**Why it's wrong:** Produces silently corrupted numeric calculations or unexpected recursion depth.
**Do this instead:** Always wrap with an arrow function: `xs.map((x) => fn(x))`.

### Using Svelte 5 runes inside plain `.ts` files tested in Node
**What happens:** Runes (`$state`, `$derived`) fail outside `.svelte` / `.svelte.ts` compilation in Vitest/Node.
**Why it's wrong:** Breaks pure unit tests for board engine classes (`BoardStore`, `CameraState`, `Keeper`, `Mounter`).
**Do this instead:** Use `Cell<T>` (`src/lib/board/cell.ts`) or `SvelteMap` inside plain `.ts` classes, matching `src/lib/board/store.svelte.ts` and `src/lib/board/camera.svelte.ts`.

### Swallowing `TooLong` / `Disturbed` / `NotFound` errors as `NaN` or empty answers
**What happens:** Catching all exceptions around math evaluation hides timeouts or missing proofs as valid "undefined" or "false" values.
**Why it's wrong:** Violates the core rule *"never silently wrong"* — stale or partial computations must be distinguishable from genuine mathematical undefinedness.
**Do this instead:** Only catch the specific error type intended (`MathError`, `NotFound`, `TooLong`, `Disturbed`) and rethrow everything else, as enforced in `src/lib/math/eval/world.ts` and `src/lib/math/clock.ts`.

### Reading `board.objects` inside reactive Svelte effects when per-object tracking is needed
**What happens:** `board.objects` is the raw non-reactive `Map` for painting/tools/saving; reading it won't re-run effects when an object changes, while `board.list()` subscribes to every object on the board.
**Why it's wrong:** Either causes stale UI or triggers full-board rerenders on every drag frame.
**Do this instead:** Read `board.get(id)` for a single object's reactive state (used by `src/lib/board/Host.svelte` and object views).

### Creating one `THREE.WebGLRenderer` per 3D `space` object
**What happens:** Browsers cap active WebGL contexts (~8–16); boards with multiple 3D plots lose contexts.
**Why it's wrong:** Blank/crashed 3D views on rich boards.
**Do this instead:** Route all 3D rendering through the shared painter in `src/lib/objects/space/card/painter.ts`.

## Error Handling

**Strategy:** Fail loudly with plain-language user messages on I/O/import/command boundaries; isolate plugin faults; degrade gracefully (keep last valid result marked `late`) on slow math; never silently corrupt saved boards.

**Patterns:**
- **Command & async UI wrapper:** `attempt(work)` (`src/lib/ui/actions.ts`) catches thrown errors and surfaces `messageOf(problem)` in a `problem`-toned toast.
- **Storage safety:** `leaveSafely()` (`src/lib/board/current.svelte.ts`) refuses to switch away from an unsaved board when `keeper.flush()` fails; `Keeper.#failed()` retries with exponential backoff (`1s` → `30s` cap) and warns once per outage with an `Export` action.
- **Untrusted imports:** `src/lib/board/validate.ts` and `src/lib/board/past.ts` validate imported JSON/steps strictly and report skipped boards/objects/pasts in toast summaries (`openFile` in `src/lib/ui/actions.ts`).
- **Plugin isolation:** `registerPlugin()` (`src/lib/plugins/registry.ts`) wraps `plugin.setup(api)` in `try/catch`, reverses and runs every already-registered disposer on failure, and stores the failure record with `enabled: false` and `error`.
- **Disk mirror non-fatality:** `removeBoardFromDisk()` and `pullFromDesktopDisk()` swallow secondary disk errors so primary IndexedDB operations remain authoritative.

## Cross-Cutting Concerns

**Logging:** Minimal console usage (e.g., `console.warn` in `src/lib/offline.ts` when service worker registration fails). Errors destined for users flow through `toasts.svelte.ts`.

**Validation:**
- Board files/imports: `src/lib/board/validate.ts`, `src/lib/board/codec.ts`, `src/lib/board/past.ts`.
- Preferences: field-by-field sanitization with hex color regexes and numeric clamps in `parsePrefs()` (`src/lib/theme/prefs.svelte.ts`).
- Rust filenames & IDs: `safe_id()`, `safe_name()`, and `validate_filename()` (blocks `..`, `/`, `\`, enforces `.board.json`) in `src-tauri/src/lib.rs` and `src-tauri/src/sync_server.rs`.
- SVG / Mermaid paste security: `sanitizeSvg()` strips `<script>`, inline `on*`, and `javascript:` URIs; Mermaid runs with `securityLevel: 'strict'` (`src/lib/ui/diagram-import.ts`).

**Authentication:** None (single-user local-first app). LAN sync server in `src-tauri/src/sync_server.rs` has no authentication and is intended for local Wi-Fi use.

**Theming & Design Tokens:** Only CSS custom properties from `src/lib/theme/tokens.css` are used. `prefs.apply()` overrides `--paper`, `--accent`, `--grid`, `--grid-strong`, and `--c-*` on `document.documentElement`, then calls `theme.refresh()` so canvas layers (`PaperLayer`, `InkLayer`, `Surface`, `Space`) stay synchronized with DOM chrome.

---

*Architecture analysis: 2026-12-27*
