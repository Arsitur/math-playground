---
last_mapped_commit: 9234572d9a7e7cdd1aafe8f2792ecc4e62d7e5bf
last_mapped_at: 2026-12-27
---
# Codebase Structure

**Analysis Date:** 2026-12-27

## Directory Layout

```text
math-playground/
├── .github/                  # Issue/PR templates and CI, Pages, Release workflows
├── .planning/                # GSD planning workspace and codebase analysis docs
├── docs/                     # Product/language/architecture/plugin docs + pictures
│   └── plugins/              # Working plugin example (`example-plugin.ts`)
├── public/                   # PWA icons (`icon.svg`, PNGs) and `manifest.webmanifest`
├── scripts/                  # Build plugins, SW generator, asset & Playwright helpers
│   └── offline/              # Service worker Vite plugin and worker template
├── src/                      # Frontend application root (Svelte 5 + TypeScript)
│   ├── main.ts               # Bootstrap: fonts, theme, objects, plugin API, mount
│   ├── app.css               # Global base styles
│   ├── App.svelte            # Top-level shell, URL routing, drag-drop, overlays
│   └── lib/
│       ├── dev.ts            # Dev-only `window` helpers for Playwright `Desk`
│       ├── offline.ts        # Service worker registration (web production only)
│       ├── board/            # (53 files) Board store, input, canvases, tools, persistence, sync
│       │   └── tools/        # Active pointer tools (`select`, `pen`, `eraser`, `shape`, `place`)
│       ├── draw/             # (30 files) Board-agnostic 2D math rendering helpers
│       ├── examples/         # (10 files) 6 shelves (44 examples), `Page` builder, sandbox & user examples
│       ├── math/             # (189 files) Pure-TS math kernel (zero DOM / zero Svelte)
│       │   ├── parse/        # LaTeX/text lexers, grammar, printers
│       │   ├── eval/         # `World`, scopes, compiler, families, views, readings
│       │   ├── num/          # Numerics, linalg, eigen/SVD, complex, large numbers
│       │   │   ├── builtin/  # Built-in math function implementations
│       │   │   ├── calculus/ # Adaptive integrals, derivatives, limits, series
│       │   │   └── shape/    # 2D/3D shape math
│       │   ├── cas/          # Exact symbolic algebra, diff, integrate, solve, prove
│       │   ├── discover/     # Claim judging, rounding analysis, sequence recognition
│       │   └── net/          # Neural network architecture, batches, Adam trainer
│       ├── objects/          # (160 files) 11 registered board object kinds + shared helpers
│       │   ├── cells/        # Matrix heatmap cells object
│       │   ├── idea/         # Enclosing idea frames and section headers
│       │   ├── image/        # Raster/diagram image object
│       │   ├── ink/          # `perfect-freehand` stroke builder & canvas painter
│       │   ├── maps/         # Stacked linked number lines
│       │   ├── net/          # Interactive neural network playground object
│       │   ├── note/         # ProseMirror + MathLive rich note object
│       │   ├── plane/        # 2D graphing plane, ties, sliders, point exploration
│       │   ├── rows/         # Shared row-list helpers for plane/space/maps/table/cells
│       │   ├── shape/        # Line, arrow, rect, ellipse shapes
│       │   ├── space/        # 3D plotting model (pure TS) + Three.js card painter
│       │   │   └── card/     # Shared WebGL2 renderer, GLSL3 shaders, label atlas
│       │   └── table/        # Evaluation & difference table object
│       ├── plugins/          # (2 files) `window.MathPlayground` plugin API & fault-isolated registry
│       ├── theme/            # (5 files) Design tokens, custom font, theme & prefs singletons
│       │   └── fonts/        # `raised-digits.otf`
│       ├── trail/            # (45 files) Provenance & history UI/logic
│       │   ├── branch/       # What-if branching and diffs
│       │   ├── ideas/        # All ideas index & highlight lights layer
│       │   ├── threads/      # Thread objects, curves, layer & bar
│       │   ├── time/         # Log time-travel filmstrip
│       │   └── way/          # "How did I get here?" graph walker
│       └── ui/               # (81 files) Chrome, menus, settings, library, clipboard, importers
│           └── math/         # (28 files) MathField, MathLine, sliders, tuning, sweep/reading views
├── src-tauri/                # Tauri 2 Rust desktop wrapper + embedded LAN sync server
│   ├── capabilities/         # Tauri permission capabilities (`default.json`)
│   ├── gen/schemas/          # Generated Tauri ACL/schema JSON
│   ├── icons/                # Desktop/iOS/Android app icons
│   └── src/                  # `main.rs`, `lib.rs`, `sync_server.rs`
├── tests/                    # Vitest unit tests + Playwright E2E tests
│   ├── e2e/                  # (14 files) Full browser specs driven via `Desk`
│   └── unit/                 # Pure Node tests mirroring `src/lib/` areas
├── index.html                # Single-page HTML shell
├── package.json              # Scripts, dependencies, version (`0.1.0-beta.3`)
├── playwright.config.ts      # Playwright E2E configuration
├── svelte.config.js          # Svelte compiler config
├── tsconfig.json             # Strict TS config (`allowImportingTsExtensions`, `verbatimModuleSyntax`)
├── vite.config.ts            # Vite 8 config (`base: './'`, locked `port: 5180`, plugins)
└── vitest.config.ts          # Vitest unit test configuration
```

## Directory Purposes

**`src/lib/board/` (53 files):**
- Purpose: Core infinite board engine, state, history, camera, input arbitration, rendering loop, and persistence/sync.
- Contains: Plain `.ts` engine classes (using `Cell<T>`), `.svelte.ts` singletons, and 3 Svelte components (`Board.svelte`, `Host.svelte`, `Canvas.svelte`, plus `Broken.svelte` fallback — 4 components total).
- Key files: `store.svelte.ts`, `current.svelte.ts`, `live.svelte.ts`, `camera.svelte.ts`, `surface.ts`, `input.ts`, `ink-layer.ts`, `mounter.ts`, `persist.ts`, `autosave.ts`, `sync.ts`, `vault.ts`, `merge.ts`, `log.ts`, `codec.ts`, `validate.ts`, `exchange.ts`, `library.ts`, `pictures.ts`, `types.ts`, `create.ts`, `layers.ts`, `late.ts`, `cell.ts`, `ideas.ts`, `hit.ts`, `snap.ts`, `resize.ts`, `geometry.ts`.

**`src/lib/board/tools/` (7 files):**
- Purpose: Pointer interaction tools driving `BoardStore`.
- Contains: `Tool` interface + hit helpers (`tool.ts`), `Toolbox` + `registerTool()` (`index.ts`), `select.ts`, `pen.ts` (handles both `pen` and `marker`), `eraser.ts`, `shape.ts` (`line`/`arrow`/`rect`/`ellipse`), `place.ts` (handles `place:<type>[/<how>]`).

**`src/lib/math/` (189 files):**
- Purpose: Pure TypeScript math language and computation engine with zero DOM/Svelte dependencies.
- Contains: Public entry (`index.ts`), contracts (`ast.ts`, `value.ts`, `world-types.ts`, `names.ts`), cooperative clock/pace (`clock.ts`, `pace.ts`), and 6 cohesive subsystems (`parse/`, `eval/`, `num/`, `cas/`, `discover/`, `net/`).
- Key files: `eval/world.ts`, `eval/scopes.ts`, `eval/compile.ts`, `eval/reread.ts`, `eval/views.ts`, `eval/reading.ts`, `names.ts`, `num/builtins.ts`, `num/calculus/integral.ts`, `cas/index.ts`, `cas/diff.ts`, `cas/integrate.ts`, `cas/fns.ts`, `cas/solve.ts`, `discover/judge.ts`, `net/trainer.ts`.

**`src/lib/draw/` (30 files):**
- Purpose: Board-agnostic math drawing algorithms for 2D planes and curves.
- Contains: Adaptive sampling (`sample.ts`), contour/implicit curve tracing (`contour.ts`, `touching.ts`), axis/tick/label layout (`axes.ts`, `ticks.ts`, `labels.ts`), progressive drafts (`draft.ts`, `carried.ts`), visibility warnings (`sight.ts`).

**`src/lib/objects/` (160 files):**
- Purpose: All interactive board object types and shared rendering/layout plumbing.
- Contains: One subfolder per object type (`note`, `ink`, `shape`, `image`, `idea`, `plane`, `space`, `maps`, `table`, `cells`, `net`), shared `rows/` helpers, and central coordination (`registry.ts`, `index.ts`, `see.ts`, `show.ts`, `easel.ts`, `studio.svelte.ts`, `later.svelte.ts`, `Mover.svelte`, `Bubble.svelte`, `Readout.svelte`, `Unfinished.svelte`).

**`src/lib/plugins/` (2 files):**
- Purpose: Public runtime plugin contract and fault-isolated manager.
- Key files: `types.ts` (`PluginAPI`, `MathPlaygroundPlugin`, `PluginRecord`), `registry.ts` (`registerPlugin`, `unregisterPlugin`, `listPlugins`, `attachGlobalApi`, `APP_VERSION`).

**`src/lib/examples/` (10 files):**
- Purpose: Built-in interactive example boards, procedural `Page` builder, ephemeral sandbox launcher, and user-saved `My examples` shelf.
- Key files: `index.ts` (`SHELVES`, `allShelves`, `registerExampleShelf`, `onShelvesChange`, `findExample`, `drawn`), `page.ts` (`Page` builder), `open.ts` (`openExample`, `exampleHere`), `user.ts` (`loadUserExamples`, `saveBoardAsExample`, `deleteUserExample`, `duplicateExampleToBoards`), plus shelves `start.ts`, `calculus.ts`, `algebra.ts`, `waves.ts`, `chance.ts`, `learning.ts` (44 built-in examples total).

**`src/lib/trail/` (45 files):**
- Purpose: Provenance threads, branching, causal path walker (*How did I get here?*), time-travel strip, and *All ideas* sidebar.
- Key files: `index.ts`, `Trail.svelte`, `threads/index.ts`, `branch/index.ts`, `way/index.ts`, `time/index.ts`, `ideas/index.ts`.

**`src/lib/ui/` (81 files):**
- Purpose: Neutral floating UI chrome, dialogs, command system, keyboard/clipboard integration, diagram importers, and math input widgets (`ui/math/`).
- Key files: `shell.svelte.ts`, `commands.ts`, `actions.ts`, `diagram-import.ts`, `clipboard.ts`, `address.ts`, `shortcuts.ts`, `keyboard.ts`, `keys.ts`, `inks.ts`, `Settings.svelte`, `Toolbar.svelte`, `SelectionBar.svelte`, `Library.svelte`, `Boards.svelte`, `Examples.svelte`, `Palette.svelte`, `Menu.svelte`, `SidePanel.svelte`, `Toast.svelte`, `toasts.svelte.ts`, `ui/math/MathField.svelte`, `ui/math/MathLine.svelte`, `ui/math/grip.ts`.

**`src/lib/theme/` (5 files):**
- Purpose: Design system CSS variables, custom math font, and persistent user preferences.
- Key files: `tokens.css`, `fonts.css`, `fonts/raised-digits.otf`, `theme.svelte.ts`, `prefs.svelte.ts`.

**`src-tauri/`:**
- Purpose: Native Tauri 2 desktop app wrapper and embedded Wi-Fi sync/asset server.
- Key files: `Cargo.toml`, `tauri.conf.json`, `capabilities/default.json`, `src/main.rs`, `src/lib.rs`, `src/sync_server.rs`.

**`scripts/` (6 files):**
- Purpose: Build-time tooling and local automation.
- Key files: `offline/plugin.ts` & `offline/worker.js` (service worker manifest builder), `address.ts` (Vite address helper), `stage.mjs` (launches app in Chromium for visual inspection), `raised-digits.mjs`, `render-banner.mjs`.

**`tests/`:**
- Purpose: Automated verification split into pure Node unit tests (`tests/unit/`, mirrored by subsystem: `board/`, `cas/`, `cells/`, `discover/`, `draw/`, `eval/`, `maps/`, `net/`, `num/`, `objects/`, `parse/`, `plane/`, `plugins/`, `space/`, `table/`, `theme/`, `trail/`, `ui/`, `writing/`, plus `clock.test.ts`, `format.test.ts`, `language.test.ts`) and Playwright E2E specs (`tests/e2e/`, 14 files).

## Key File Locations

**Entry Points:**
- `index.html`: Single HTML shell with `#app`, night theme default, PWA manifest/icons.
- `src/main.ts`: Font/CSS imports, object registration, `attachGlobalApi()`, offline SW registration, `mount(App)`.
- `src/App.svelte`: Root shell, URL place sync, startup sequence, drag-and-drop, chrome composition.
- `src-tauri/src/main.rs` → `src-tauri/src/lib.rs`: Desktop binary entry point and Tauri command registration.

**Configuration:**
- `package.json`: npm scripts (`dev`, `start`, `tablet`, `build`, `app:dev`, `app:build`, `check`, `test`, `test:watch`, `e2e`).
- `vite.config.ts`: `base: './'`, locked `port: 5180`, `.local`/`.ts.net` allowed hosts, `svelte()`, `offline()`, `stableAddress()`.
- `tsconfig.json`: Strict TypeScript with `verbatimModuleSyntax`, `allowImportingTsExtensions`, `noImplicitOverride`.
- `vitest.config.ts` / `playwright.config.ts`: Test runner configs.
- `src-tauri/tauri.conf.json` / `src-tauri/Cargo.toml` / `src-tauri/capabilities/default.json`: Desktop bundle, Rust crates, permissions.

**Core Contracts:**
- `src/lib/board/types.ts`: All persisted `BoardObject`, `BoardFile`, `Camera`, `MathRow`, and `Color` types.
- `src/lib/objects/registry.ts`: `Kind<T>` interface and registration API.
- `src/lib/math/ast.ts`, `src/lib/math/value.ts`, `src/lib/math/world-types.ts`: Pure math language contracts.
- `src/lib/plugins/types.ts`: Public plugin contract (`PluginAPI`, `MathPlaygroundPlugin`).

**Testing:**
- `tests/unit/eval/sheet.ts`: Headless math board (`new Sheet(...)`) for testing language/evaluator without DOM.
- `tests/unit/language.test.ts`: Tests every row of `docs/LANGUAGE.md`.
- `tests/unit/num/builtins.test.ts`: Enforces coverage for every row in `src/lib/math/names.ts`.
- `tests/e2e/desk.ts` & `src/lib/dev.ts`: E2E driver and dev-only browser inspection hooks.

## Naming Conventions

**Files:**
- Svelte components: `PascalCase.svelte` (e.g., `Board.svelte`, `NoteEditor.svelte`, `SelectionBar.svelte`).
- Modules containing Svelte 5 runes outside components: `lowercase.svelte.ts` (e.g., `store.svelte.ts`, `camera.svelte.ts`, `prefs.svelte.ts`, `scene.svelte.ts`, `shell.svelte.ts`).
- Plain TypeScript modules (Node-testable, no compiler runes): `kebab-case.ts` or single lowercase word (e.g., `ink-layer.ts`, `diagram-import.ts`, `selection-items.ts`, `latex-lexer.ts`, `persist.ts`).
- Unit tests: `<name>.test.ts` under `tests/unit/<area>/`.
- E2E tests: `<name>.spec.ts` under `tests/e2e/`.
- Rust modules: `snake_case.rs` (`lib.rs`, `main.rs`, `sync_server.rs`).

**Directories:**
- All directories use lowercase single words (`board`, `draw`, `math`, `objects`, `plugins`, `theme`, `trail`, `ui`, `examples`, `tools`, `card`).

**Code & Domain:**
- Storage keys in IndexedDB use `/` prefixes: `card/<id>`, `board/<id>`, `log/<id>/<6-digit>`, `picture/<hash>`, `user-example/<id>`.
- `localStorage` keys use `math-playground:` prefix: `math-playground:prefs:v1`, `math-playground:theme`, `math-playground:pencil`, `math-playground:save-dir`, `math-playground:lan-sync`, `math-playground:rescue:<id>`.
- Board auto-save filenames on disk: `<safeName> [<safeId>].board.json`.
- Command IDs use dot notation: `tool.select`, `board.export`, `nudge.up`, `boards.saveFolder`, `way.next`.
- Object placement tools use `place:<type>` or `place:<type>/<how>` (e.g., `place:note/math`, `place:plane`, `place:idea`).

## Module Boundaries

- **`src/lib/math/` must never import** from `src/lib/board/`, `src/lib/objects/`, `src/lib/ui/`, `src/lib/draw/`, `svelte`, or DOM globals.
- **`src/lib/draw/`** may import from `src/lib/math/` and geometry types, never from `BoardStore` or Svelte components.
- **`src/lib/board/`** talks to object implementations exclusively through `src/lib/objects/registry.ts` (`findKind`, `kindOf`) — avoid importing concrete `src/lib/objects/<kind>/` modules inside `src/lib/board/` (the only intentional direct coupling is `src/lib/board/ink-layer.ts` importing `inkBounds`/`paintInk` from `src/lib/objects/ink/stroke.ts`).
- **`src/lib/ui/diagram-import.ts`** avoids circular imports with `clipboard.ts` via `setPasteHost()`.
- **Tauri APIs** (`@tauri-apps/api/*`, `@tauri-apps/plugin-dialog`) are always dynamically imported inside `isTauriApp()` guards in `src/lib/board/autosave.ts` and `src/lib/board/sync.ts` so web builds run without Tauri runtime presence.
- **`src/lib/dev.ts`** is dynamically imported only when `import.meta.env.DEV` is true (`src/main.ts`).

## Where to Add New Code

**New Board Object Type:**
1. Add the object interface and union member to `BoardObject` in `src/lib/board/types.ts`.
2. Create `src/lib/objects/<name>/` containing `index.ts` (with `register<'<name>'>({...})`), its Svelte view (`<Name>.svelte` or `View.svelte`), and optional `Bar.svelte`, `Panel.svelte`, `Many.svelte`, and `scene.svelte.ts`.
3. If it visualizes math lines from notes, also call `registerWay()` (`src/lib/objects/see.ts`).
4. Add `import './<name>';` to `src/lib/objects/index.ts`.
5. If it should appear in the toolbar/palette with a key or `+` menu slot, update `KNOWN`/`KEYS`/`MORE` in `src/lib/ui/actions.ts` (otherwise `registerKinds()` adds it to the command palette automatically).
6. If it should be importable via `math-playground/diagram` JSON, add a case to `DiagramItem` and `buildDiagramObjects()` in `src/lib/ui/diagram-import.ts` and helper in `src/lib/examples/page.ts`.
7. Add tests in `tests/unit/<name>/` (or `tests/unit/objects/`).

**New Pointer Tool:**
1. Implement `Tool` (`src/lib/board/tools/tool.ts`) in `src/lib/board/tools/<name>.ts`.
2. Register it in `makers` (or call `registerTool(name, maker)`) in `src/lib/board/tools/index.ts`.
3. Add its tool name to `ToolName` in `src/lib/board/store.svelte.ts` (if built-in).
4. Register its command/shortcut in `src/lib/ui/actions.ts` and optionally add its button in `src/lib/ui/Toolbar.svelte`.

**New Built-in Math Function:**
1. Add one row to `src/lib/math/names.ts` (single source of truth for parser, spelling, help, and typing).
2. Implement evaluation in the appropriate file under `src/lib/math/num/builtin/`.
3. Add an example/test in `tests/unit/num/builtins.test.ts` (fails if missing).
4. For exact symbolic support, add hooks in `src/lib/math/cas/diff.ts`, `src/lib/math/cas/fns.ts`, and `src/lib/math/cas/integrate.ts`.

**New Plugin (Runtime Extension):**
- External/runtime plugins use `window.MathPlayground.registerPlugin({ id, name, version, setup(api) })` — see contract in `src/lib/plugins/types.ts` and reference implementation in `docs/plugins/example-plugin.ts`.
- To expand what plugins can hook into, extend `PluginAPI` in `src/lib/plugins/types.ts` and wire the tracked disposer helper in `registerPlugin()` inside `src/lib/plugins/registry.ts`.

**New Paste Importer:**
- Built-in importer: add an entry to `BUILTIN_IMPORTERS` with an appropriate `priority` (`100` diagram JSON, `90` board JSON, `80` SVG, `70` Mermaid) in `src/lib/ui/diagram-import.ts`.
- Plugin importer: call `api.registerPasteImporter(...)` (or `window.MathPlayground.registerPasteImporter(...)`).
- Tests: `tests/unit/ui/diagram-import.test.ts`.

**New Built-in Example Board:**
1. Add an `Example` entry using the `Page` builder (`src/lib/examples/page.ts`) in the matching shelf file (`src/lib/examples/start.ts`, `calculus.ts`, `algebra.ts`, `waves.ts`, `chance.ts`, or `learning.ts`).
2. To add a whole new shelf, append it to `SHELVES` in `src/lib/examples/index.ts`.
3. Add/verify E2E rendering via `tests/e2e/examples.spec.ts`.

**New Persistent User Setting:**
1. Add the field and default value to `PrefsState` and `DEFAULT_PREFS` in `src/lib/theme/prefs.svelte.ts`.
2. Add safe parsing/clamping in `parsePrefs()` and persistence in `Prefs.#save()` / `Prefs.update()`.
3. Add the UI control in the appropriate section (`general`, `appearance`, `canvas`, `shortcuts`, `connect`, or `plugins`) of `src/lib/ui/Settings.svelte`.
4. Add a unit test in `tests/unit/theme/prefs.test.ts`.

**New Tauri Desktop Command:**
1. Implement `#[tauri::command]` in `src-tauri/src/lib.rs` (or a submodule like `src-tauri/src/sync_server.rs`) and add it to `tauri::generate_handler![...]` in `pub fn run()`.
2. Add any required plugin permission to `src-tauri/capabilities/default.json`.
3. Invoke it lazily behind `isTauriApp()` in `src/lib/board/autosave.ts` or `src/lib/board/sync.ts`.

**Board Format Migration:**
- When bumping `BoardFile.v` in `src/lib/board/types.ts` and `FORMAT` in `src/lib/board/persist.ts`, add a `MIGRATIONS[oldVersion]` transformer in `src/lib/board/persist.ts`.

**New Board Overlay Layer:**
- Call `registerLayer('under' | 'over' | 'screen', Component)` (`src/lib/board/layers.ts`) from a side-effect module imported by `src/main.ts` or `src/lib/trail/index.ts`.

## Special Directories

**`dist/`:**
- Purpose: Built Vite frontend bundle (served by `vite preview`, GitHub Pages, and embedded by Tauri `frontendDist: "../dist"`).
- Generated: Yes (`npm run build`).
- Committed: No (gitignored).

**`src-tauri/target/`:**
- Purpose: Cargo/Rust build artifacts and desktop installers.
- Generated: Yes (`npm run app:build` / `cargo build`).
- Committed: No (gitignored).

**`src-tauri/gen/schemas/`:**
- Purpose: Generated Tauri 2 ACL and capability JSON schemas for IDE validation and builds.
- Generated: Yes (by Tauri CLI/build).
- Committed: Yes (checked in for Tauri tooling).

**`node_modules/`:**
- Purpose: Installed npm dependencies.
- Generated: Yes (`npm install`).
- Committed: No (gitignored).

**`.planning/codebase/`:**
- Purpose: GSD codebase architecture and analysis maps.
- Generated: Yes (by `gsd-codebase-mapper`).
- Committed: Managed by orchestrator.

---

*Structure analysis: 2026-12-27*
