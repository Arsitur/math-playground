<!-- GSD:project-start source:PROJECT.md -->

## Project

**Math Playground**

Math Playground is a free, MIT-licensed, local-first infinite math whiteboard — blending Figma/GoodNotes fluency with live reactive mathematics. Every equation on the canvas actually executes: drag a number like `dx`, and curves, integrals, matrices, 3D WebGL surfaces, tables, and neural networks update immediately. It runs as an offline-first web app/PWA, a cross-platform Tauri 2 desktop app (Windows, macOS, Linux), and on iPads with Apple Pencil via QR pairing and LAN Wi-Fi sync.

**Core Value:** Write math naturally on an infinite canvas — by hand, keyboard, or `Ctrl+V` from AI agents — and watch every connected idea stay live, honest, and reliably saved across PC and iPad without mandatory accounts or cloud servers.

### Constraints

- **License:** MIT (public open-source community repo at `https://github.com/Arsitur/math-playground`).
- **Local-first:** Must work offline in browser and desktop with zero mandatory backend or API keys.
- **Desktop packaging:** `src-tauri/tauri.conf.json` version MUST stay strictly numeric (`0.1.2`, `0.2.0`, …) because WiX MSI rejects non-numeric prerelease suffixes like `-beta.3`; SemVer tags live in `package.json`, `Cargo.toml`, `APP_VERSION`, and git tags.
- **Git identity:** All commits must use noreply identity `Arsitur <65012562+Arsitur@users.noreply.github.com>` — never expose personal email.
- **Performance:** Maintain smooth 60fps interaction on desktop and iPad WebKit (mindful of iPad canvas memory caps and ~8–16 WebGL context limit).
- **Pure math kernel:** `src/lib/math/` must stay DOM-free and Svelte-free for fast Node testing.
- **Plain HTTP iPad compatibility:** Features used on LAN-paired iPads must handle non-secure-context limitations (`crypto.randomUUID`, Web Crypto, `navigator.clipboard`).

<!-- GSD:project-end -->

<!-- GSD:stack-start source:codebase/STACK.md -->

## Technology Stack

## Languages

- TypeScript `^6.0.3` (ES2022 target, ES2023 lib) — Frontend logic, math/CAS engine, board state, custom Vite plugins, unit and E2E tests (`src/`, `tests/`, `scripts/address.ts`, `scripts/offline/plugin.ts`, `vite.config.ts`, `playwright.config.ts`)
- Svelte `^5.63.0` (runes syntax: `*.svelte.ts` / `*.svelte`) — Reactive UI components, dialogs, board host, theme/prefs, camera/store reactivity (`src/App.svelte`, `src/lib/`)
- Rust (edition `2021`, stable toolchain) — Tauri 2 desktop shell, disk autosave commands, and embedded LAN Wi-Fi HTTP sync server (`src-tauri/src/lib.rs`, `src-tauri/src/main.rs`, `src-tauri/src/sync_server.rs`, `src-tauri/build.rs`)
- CSS — Design tokens, Night/Paper themes, bundled fonts, layout styling (`src/app.css`, `src/lib/theme/tokens.css`, `src/lib/theme/fonts.css`, `src/lib/ui/math/field.css`)
- JavaScript (ESM) — Service worker template and standalone helper scripts (`scripts/offline/worker.js`, `scripts/raised-digits.mjs`, `scripts/render-banner.mjs`, `scripts/stage.mjs`, `svelte.config.js`)
- GLSL3 — Custom WebGL shaders for 3D space plots via Three.js `RawShaderMaterial` (`src/lib/objects/space/card/shaders.ts`, `src/lib/objects/space/card/painter.ts`)

## Runtime

- Browser (modern ES2022-capable Chromium, Firefox, Safari/iPadOS) — Primary web/PWA runtime served statically or via local LAN server (`index.html`, `public/manifest.webmanifest`)
- Tauri 2 Desktop WebView (WebView2 on Windows, WKWebView on macOS, WebKitGTK 4.1 on Linux) — Native desktop wrapper (`src-tauri/tauri.conf.json`, `.github/workflows/release.yml`)
- Node.js `22+` (CI pins `node-version: 22`) — Development server, build tooling, unit tests, E2E runner, and scripts (`CONTRIBUTING.md`, `.github/workflows/ci.yml`)
- Rust `stable` (`edition = "2021"`) — Native backend compilation (`src-tauri/Cargo.toml`, `.github/workflows/ci.yml`)
- npm — Frontend dependencies and scripts (`package.json`)
- Cargo — Rust/Tauri backend dependencies (`src-tauri/Cargo.toml`)

## Frameworks

- Svelte `^5.63.0` — UI framework using runes (`$state`, `$derived`, `$effect`) and `mount()` entry (`src/main.ts`, `svelte.config.js`)
- Vite `^8.4.5` — Dev server, preview server, and production bundler with `@sveltejs/vite-plugin-svelte` `^7.4.0` (`vite.config.ts`)
- Tauri `2` (`@tauri-apps/api` `^2.13.0`, `@tauri-apps/cli` `^2.13.1`, Rust `tauri = "2"`, `tauri-build = "2"`) — Cross-platform desktop shell, IPC bridge, and asset bundling (`src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`)
- Vitest `^5.1.2` — Unit test runner covering 132 `*.test.ts` files (`vitest.config.ts`, `tests/unit/**/*.test.ts`)
- fast-check `^5.0.1` — Property-based testing for math/CAS and board invariants (`package.json`, `tests/unit/cas/random.test.ts`)
- Playwright `@playwright/test` `1.65.0` — End-to-end browser testing covering 12 `*.spec.ts` files (`playwright.config.ts`, `tests/e2e/**/*.spec.ts`)
- `svelte-check` `^4.8.2` — Combined TypeScript + Svelte typechecking (`package.json` `check` script)
- TypeScript `^6.0.3` — Static typing with `noEmit: true` (`tsconfig.json`)
- Custom Vite plugins:
- Utility scripts:

## Key Dependencies

- `mathlive` `^0.111.4` — Interactive LaTeX math input fields, static markup rendering (`convertLatexToMarkup`), and bundled KaTeX-compatible math fonts (`src/main.ts`, `src/lib/ui/math/render.ts`, `src/lib/ui/math/field.ts`, `src/lib/ui/math/formula.ts`, `src/lib/ui/math/keyboard.ts`)
- `three` `^0.188.0` (`@types/three` `^0.188.0`) — Hardware-accelerated WebGL2/GLSL3 rendering for 3D `space` objects (`src/lib/objects/space/card/painter.ts`, `src/lib/objects/space/card/atlas.ts`)
- `perfect-freehand` `^1.2.3` — Pressure-sensitive variable-width freehand ink stroke outlines (`src/lib/objects/ink/stroke.ts`)
- `prosemirror-*` (`prosemirror-state` `^1.4.4`, `prosemirror-view` `^1.45.0`, `prosemirror-model` `^1.26.0`, `prosemirror-commands` `^1.7.3`, `prosemirror-keymap` `^1.2.3`, `prosemirror-schema-list` `^1.6.1`) — Rich-text editing for board notes with embedded inline math nodes (`src/lib/objects/note/editing.ts`, `src/lib/objects/note/apply.ts`, `src/lib/objects/note/change-to.ts`, `src/lib/objects/note/commands.ts`). *Note:* `prosemirror-history` `^1.5.3` and `prosemirror-inputrules` `^1.7.0` are declared in `package.json` but not directly imported in `src/`.
- `mermaid` `^13.0.0` — Lazy-loaded client-side Mermaid diagram-to-SVG renderer for clipboard paste imports (`src/lib/ui/diagram-import.ts`)
- `qrcode` `^1.5.4` (`@types/qrcode` `^1.5.6`) — Client-side SVG QR code generation for iPad/tablet connect URLs (`src/lib/ui/Settings.svelte`)
- `idb-keyval` `^6.3.0` — Lightweight IndexedDB wrapper powering `BrowserVault` and persistent File System Access directory handles (`src/lib/board/vault.ts`, `src/lib/board/autosave.ts`)
- `@lucide/svelte` `^1.95.0` — Tree-shaken per-icon SVG UI icons (`@lucide/svelte/icons/*`)
- `@fontsource-variable/instrument-sans` `^5.3.1` — Primary UI sans-serif variable font (`src/main.ts`)
- `@fontsource/cmu-serif` `^5.2.2` — Computer Modern serif weights 500/700 normal & italic for math prose (`src/main.ts`)
- `@fontsource/patrick-hand` `^5.3.1` — Handwritten display/note font option (`src/main.ts`)
- Local custom glyph font `src/lib/theme/fonts/raised-digits.otf` — Generated via `scripts/raised-digits.mjs`
- `@tauri-apps/api` `^2.13.0` — Lazy-imported `invoke` (`@tauri-apps/api/core`) and `listen` (`@tauri-apps/api/event`) (`src/lib/board/autosave.ts`, `src/lib/board/sync.ts`)
- `@tauri-apps/plugin-dialog` `^2.9.0` & Rust `tauri-plugin-dialog = "2"` — Native OS folder picker for desktop autosave (`src/lib/board/autosave.ts`, `src-tauri/src/lib.rs`)
- `serde` `1` (`features = ["derive"]`) & `serde_json` `1` — JSON serialization for Tauri IPC structs and LAN sync HTTP API (`src-tauri/Cargo.toml`, `src-tauri/src/sync_server.rs`)
- `580` source files in `src/` (`*.ts`, `*.svelte`, `*.js`, `*.css`)
- `3` Rust source files in `src-tauri/src/` (`lib.rs`, `main.rs`, `sync_server.rs`)
- `132` unit test files in `tests/unit/` and `12` E2E specs in `tests/e2e/`

## Configuration

- `npm run dev` — Starts Vite dev server on port `5180` (`strictPort: true`)
- `npm run build` — Runs `vite build` to `dist/` (emits `sw.js` via `offline()` plugin)
- `npm run start` — Builds with `--logLevel warn` and runs `vite preview --open`
- `npm run tablet` — Builds and runs `vite preview --host` for LAN tablet access (prints `.local` URL)
- `npm run check` — Runs `svelte-check --tsconfig ./tsconfig.json`
- `npm test` — Runs `vitest run`
- `npm run test:watch` — Runs `vitest` in watch mode
- `npm run e2e` — Runs `playwright test`
- `npm run tauri` / `npm run app:dev` / `npm run app:build` — Invokes Tauri 2 CLI
- `target: "ES2022"`, `module: "ESNext"`, `moduleResolution: "bundler"`, `lib: ["ES2023", "DOM", "DOM.Iterable"]`
- `types: ["svelte", "vite/client", "node"]`
- `strict: true`, `noImplicitOverride: true`, `verbatimModuleSyntax: true`, `isolatedModules: true`, `allowImportingTsExtensions: true`, `resolveJsonModule: true`, `skipLibCheck: true`, `noEmit: true`
- `noUncheckedIndexedAccess: false`
- `include: ["src", "tests", "vite.config.ts", "playwright.config.ts"]`
- Plugins: `[svelte(), offline(), stableAddress()]`
- `base: './'` — Relative asset paths so `dist/` works from any subpath (GitHub Pages, offline zip, LAN server)
- Server & preview share port `5180` with `strictPort: true` (preserves browser storage origin) and `allowedHosts: ['.local', '.ts.net']` (mDNS + Tailscale)
- Build: `target: 'es2022'`, `chunkSizeWarningLimit: 4000`, `rolldownOptions: { checks: { bundlerTimings: false } }`
- Uses `vitePreprocess()` from `@sveltejs/vite-plugin-svelte`
- Loads `svelte()` plugin so `*.svelte.ts` rune modules run directly in tests
- `include: ['tests/unit/**/*.test.ts']`, `environment: 'node'`, `testTimeout: 30_000`, `maxWorkers: '50%'`
- `testDir: 'tests/e2e'`, `globalSetup: './tests/e2e/warm.ts'`
- `timeout: 60_000`, `fullyParallel: true`, `workers: 4`, `reporter: [['list']]`
- Viewport: `1440x900`, `baseURL: 'http://localhost:5182'`
- Starts its own `webServer`: `npx vite --port 5182 --strictPort` with `reuseExistingServer: true`
- Product name: `"Math Playground"`, identifier: `"dev.arsitur.math-playground"`
- *Version drift note:* `package.json` and `src-tauri/Cargo.toml` are at `0.1.0-beta.3`, while `src-tauri/tauri.conf.json` reports `"version": "0.1.2"`
- Window: `1280x820` (`minWidth: 800`, `minHeight: 560`, resizable)
- Build hooks: `beforeDevCommand: "npm run dev"`, `devUrl: "http://localhost:5180"`, `beforeBuildCommand: "npm run build"`, `frontendDist: "../dist"`
- Bundle: `active: true`, `targets: "all"`, icons in `src-tauri/icons/` (`32x32.png`, `128x128.png`, `128x128@2x.png`, `icon.icns`, `icon.ico`)
- Security: `"csp": null`
- Capabilities (`src-tauri/capabilities/default.json`): `windows: ["main"]`, permissions `["core:default", "dialog:default"]`
- Release binary suppresses Windows console window via `#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]` (`src-tauri/src/main.rs`)
- No `.env` files detected in the repository. No runtime secrets or API keys are required.
- App version constant for plugin API is defined inline in `src/lib/plugins/registry.ts` (`APP_VERSION = '0.1.0-beta.3'`).

## Platform Requirements

- Node.js `22+` and npm
- Optional for desktop app: Rust `stable` toolchain + Tauri 2 OS prerequisites (`libwebkit2gtk-4.1-dev`, `libappindicator3-dev`, `librsvg2-dev`, `patchelf` on Ubuntu Linux per `.github/workflows/release.yml`)
- Optional for E2E tests: Playwright Chromium binary
- **Web / PWA:** Static hosting over HTTPS or localhost (deployed to GitHub Pages via `.github/workflows/pages.yml`, plus zipped offline web bundle in `.github/workflows/release.yml`)
- **Desktop:** Native Tauri 2 installers built for Windows (`windows-latest`), macOS universal (`--target universal-apple-darwin` on `macos-latest`), and Linux (`ubuntu-latest`) via `.github/workflows/release.yml`
- **Tablet / iPad:** Served directly from the desktop app's built-in LAN HTTP server (`src-tauri/src/sync_server.rs`) or `npm run tablet` over local Wi-Fi / Tailscale

<!-- GSD:stack-end -->

<!-- GSD:conventions-start source:CONVENTIONS.md -->

## Conventions

## Naming Patterns

- Use lowercase `kebab-case.ts` for multi-word TypeScript modules: `src/lib/ui/diagram-import.ts`, `src/lib/ui/selection-items.ts`, `src/lib/board/ink-layer.ts`, `src/lib/trail/way/board-graph.ts`.
- Use `.svelte.ts` suffix exclusively for TypeScript modules that contain Svelte 5 runes (`$state`, `$state.raw`, `$derived`): `src/lib/board/camera.svelte.ts`, `src/lib/board/current.svelte.ts`, `src/lib/board/live.svelte.ts`, `src/lib/board/store.svelte.ts`, `src/lib/theme/theme.svelte.ts`, `src/lib/theme/prefs.svelte.ts`, `src/lib/ui/shell.svelte.ts`, `src/lib/ui/toasts.svelte.ts`.
- Use `PascalCase.svelte` for Svelte components: `src/App.svelte`, `src/lib/board/Board.svelte`, `src/lib/board/Host.svelte`, `src/lib/board/Broken.svelte`, `src/lib/ui/SidePanel.svelte`.
- Use `index.ts` as the registration or re-export entry for object kinds (`src/lib/objects/index.ts`), examples (`src/lib/examples/index.ts`), math modules (`src/lib/math/index.ts`, `src/lib/math/cas/index.ts`), and trail subsystems (`src/lib/trail/index.ts`).
- Use `snake_case.rs` for Rust modules under `src-tauri/src/`: `src-tauri/src/lib.rs`, `src-tauri/src/main.rs`, `src-tauri/src/sync_server.rs`.
- Use `camelCase` for functions and methods across TypeScript (`registerPlugin`, `parsePrefs`, `tryImportDiagram`, `diskFileName`, `attachGlobalApi`).
- Use `snake_case` for Tauri commands and Rust functions (`autosave_default_dir`, `autosave_write`, `autosave_delete`, `autosave_read_all`, `autosave_open_folder`, `sync_server_start`, `sync_server_stop`, `sync_server_status` in `src-tauri/src/lib.rs`).
- Use terse, plain-language verbs matching user actions rather than abstract enterprise suffixes: `put`, `run`, `open`, `read`, `write`, `pickFiles`, `messageOf`, `kindOf`, `findKind`, `keysOf`.
- Prefix internal class private fields and helpers with ES `#` private syntax (`#objects`, `#shown`, `#order`, `#commit`, `#save`, `#load`, `#watchSystem`) rather than TypeScript `private` where classes are reactive or stateful (`src/lib/board/store.svelte.ts`, `src/lib/theme/prefs.svelte.ts`).
- Use `camelCase` for local variables, properties, and exported singleton instances (`board`, `live`, `keeper`, `theme`, `prefs`, `shell`, `diskSync`).
- Use `UPPER_SNAKE_CASE` for module-level fixed constants and tables (`COLORS`, `NAMES`, `DEFAULT_PREFS`, `THEME_PRESETS`, `DEFAULT_COLOR_ORDER`, `APP_VERSION`, `MIGRATIONS`, `FORMAT`, `UNDO_LIMIT`, `MAX_BOARD_BYTES`).
- Prefer immutable replacements on board objects (`BoardStore` never mutates an object in place; updates go through `patched()` in `src/lib/board/changes.ts`).
- Use `PascalCase` for interfaces, classes, and type aliases (`BoardObject`, `BoardFile`, `MathRow`, `PluginAPI`, `MathPlaygroundPlugin`, `PluginRecord`, `PasteImporter`, `Command`, `Kind`, `PrefsState`, `Colors`).
- Discriminated unions use short literal tag fields:
- Export `readonly` array and record annotations for public contracts and immutable data (`readonly Color[]`, `readonly Command[]`, `Readonly<Record<number, ...>>`).

## Code Style & TypeScript Configuration

- No ESLint, Prettier, or Biome config file is present in the repository root.
- Match the observed formatting in existing source files:
- Typechecking and Svelte validation are enforced via `svelte-check --tsconfig ./tsconfig.json` (`npm run check`).
- `strict: true` (with `noUncheckedIndexedAccess: false`).
- `noImplicitOverride: true` — always mark subclass overrides with `override` (e.g., `override name = 'MathError';` in `src/lib/math/value.ts`, `override async write(...)` in `tests/unit/board/persist.test.ts`).
- `verbatimModuleSyntax: true` — always use `import type` / `type` qualifiers for type-only imports (`import type { BoardObject, Point } from '../board/types';`).
- `isolatedModules: true` and `allowImportingTsExtensions: true`.
- `target: "ES2022"`, `module: "ESNext"`, `moduleResolution: "bundler"`, `lib: ["ES2023", "DOM", "DOM.Iterable"]`.
- `include`: `["src", "tests", "vite.config.ts", "playwright.config.ts"]`.
- Note on callback mapping: as warned in `docs/ARCHITECTURE.md`, never pass math/clock helpers directly to `xs.map(f)` because array index becomes an unintended second argument; wrap explicitly as `xs.map((x) => f(x))`.

## Svelte 5 Conventions

- Across `src/` (96 `.svelte` files, 29 `.svelte.ts` files), the codebase uses exclusively Svelte 5 runes: `$state` (184), `$state.raw` (31), `$derived` (427), `$derived.by` (153), `$effect` (55), `$props` (76), `$bindable` (2), `svelte:boundary` (8).
- Never use `export let`, `$:`, `createEventDispatcher`, or `on:click` (0 occurrences in `src/`).
- Use `$state.raw` for immutable snapshot objects replaced wholesale (e.g., `colors = $state.raw<Colors>({} as Colors);` in `src/lib/theme/theme.svelte.ts`).
- Pass typed callback props instead of event dispatchers (`onmenu`, `onclose`, `retry`).
- For core classes tested directly in Node (such as `BoardStore` in `src/lib/board/store.svelte.ts`, `CameraState`, and `diskSync` in `src/lib/board/autosave.ts`), wrap single reactive fields with `Cell<T>` from `src/lib/board/cell.ts` (backed by `SvelteMap<0, T>`).
- Use `SvelteMap` for keyed reactive collections where subscribers should rerun only when their specific key changes (`#shown` in `src/lib/board/store.svelte.ts`, `commands` in `src/lib/ui/commands.ts`).
- Wrap dynamic object views in `<svelte:boundary>` with a `{#snippet failed(_, retry)}` fallback rendering `src/lib/board/Broken.svelte` (`src/lib/board/Host.svelte`). One failing object must never crash the board.
- Uses `vitePreprocess()` from `@sveltejs/vite-plugin-svelte`.
- Document components with `@component` HTML comments above `<script lang="ts">` (see `src/lib/board/Host.svelte`, `src/lib/board/Broken.svelte`).
- Use `svelte-ignore` sparingly and with a short inline comment explaining why (e.g., `// svelte-ignore state_referenced_locally` in `src/lib/board/Broken.svelte`, `<!-- svelte-ignore a11y_no_static_element_interactions -->` in `src/lib/board/Host.svelte`).
- Shortcut specs in `src/lib/ui/commands.ts` and `src/lib/ui/keys.ts` use lowercase strings with `mod` abstracting `Ctrl` (Windows/Linux) and `⌘` (macOS/iPad): `'mod+shift+z'`, `'mod+d'`, `'shift+1'`, `'v'`, `'delete'`, `'/'`.
- Sentence case for UI labels, buttons, and messages ("Delete board", "Back to content"). No uppercase labels, no emojis in chrome, no gradients/glass/glow (`docs/ARCHITECTURE.md`).
- Icons come from `@lucide/svelte` imported per icon path (`import Trash from '@lucide/svelte/icons/trash-2';` in `src/lib/ui/actions.ts`), sized at 18px with stroke 1.75.
- Interactive targets must stay >=32px for mouse and >=44px on touch (`@media (pointer: coarse)`).
- Elements handling their own pointer drag inside the board mark themselves with `data-grab`. Components needing priority over `src/lib/board/input.ts` use `onpointerdowncapture`.

## Import Organization

- None configured. Use relative imports throughout (`../board/types`, `../../../src/lib/...` in tests).

## File Organization & Architecture Boundaries

- **Pure math (`src/lib/math/`):** zero DOM, zero Svelte imports. Contracts live in `src/lib/math/ast.ts`, `src/lib/math/value.ts`, and `src/lib/math/world-types.ts`.
- **Single source of truth for built-ins:** `src/lib/math/names.ts` (`NAMES`) drives parser keywords, spelling, evaluator dispatch, help UI, and `tests/unit/num/builtins.test.ts` coverage checks.
- **Board layer (`src/lib/board/`):** owns `BoardStore` (`src/lib/board/store.svelte.ts`), reactive `board`/`live`/`keeper` singletons (`src/lib/board/current.svelte.ts`), persistence/migrations (`src/lib/board/persist.ts`), schema validation (`src/lib/board/validate.ts`), and disk auto-save (`src/lib/board/autosave.ts`).
- **Object kinds (`src/lib/objects/`):** one subfolder per object kind (`cells`, `idea`, `image`, `ink`, `maps`, `net`, `note`, `plane`, `shape`, `space`, `table`, plus shared `rows`), registered via `register()` from `src/lib/objects/registry.ts` and imported once in `src/lib/objects/index.ts`.
- **UI & Chrome (`src/lib/ui/`):** shared components, commands registry (`src/lib/ui/commands.ts`), clipboard & diagram import (`src/lib/ui/clipboard.ts`, `src/lib/ui/diagram-import.ts`), keyboard mapping (`src/lib/ui/keys.ts`), and thin wrappers around `board`.
- **Plugins (`src/lib/plugins/`):** `types.ts` defines contracts; `registry.ts` implements fault-isolated registration and exposes `window.MathPlayground`.
- **Examples (`src/lib/examples/`):** authored with the `Page` builder (`src/lib/examples/page.ts`) instead of raw JSON blobs.
- **Build & dev scripts (`scripts/`):** `scripts/address.ts` (fixed port `5180`), `scripts/offline/plugin.ts` + `scripts/offline/worker.js` (service worker generation), `scripts/stage.mjs` (browser inspection), `scripts/raised-digits.mjs`, `scripts/render-banner.mjs`.
- **Desktop wrapper (`src-tauri/`):** Tauri 2 Rust shell mirroring `.board.json` files and hosting the optional LAN Wi-Fi sync server (`src-tauri/src/sync_server.rs`).

## CSS & Theming Tokens

- All visual styling uses CSS custom properties defined in `src/lib/theme/tokens.css`; avoid hardcoded colors in components.
- Two base themes switched via `:root[data-theme='night']` (default dark) and `:root[data-theme='paper']` (light):
- `src/lib/theme/theme.svelte.ts` reads resolved CSS variables into `theme.colors` (`$state.raw<Colors>`) for HTML5 `<canvas>` / Three.js renderers and exposes `cssColor(c)`.
- `src/lib/theme/prefs.svelte.ts` persists user customization under `localStorage` key `'math-playground:prefs:v1'`, applies preset/custom hex overrides (`--paper`, `--accent`, `--c-*`, `--grid`, `--grid-strong`) onto `document.documentElement.style`, and calls `theme.refresh()`.
- Global floating panels share the `.floating` class defined in `src/app.css`.

## Error Handling

- Distinguish undefined math values (`NaN`, rendered as gaps) from user-facing errors and solver limits:
- **Untrusted external data:** `src/lib/board/validate.ts` rejects malformed JSON keys strictly with `Unfit` instead of guessing/repairing; `parsePrefs()` in `src/lib/theme/prefs.svelte.ts` validates field-by-field and falls back safely to `DEFAULT_PREFS`.
- **UI error surfacing:** wrap async user actions with `attempt(work)` (`src/lib/ui/actions.ts`), which converts thrown values via `messageOf(problem)` (`src/lib/ui/files.ts`) and displays a problem toast (`toast({ text: messageOf(problem), tone: 'problem' })`).
- **Rust / Tauri IPC:** return `Result<T, String>` with explicit error messages and validate filenames against `..`, `/`, `\`, and required `.board.json` suffix (`validate_filename` in `src-tauri/src/lib.rs`); write atomically via `.tmp` + rename.
- **Storage fallbacks:** wrap `localStorage` access in `try`/`catch` with quiet fallback so private browsing windows do not break the app (`src/lib/theme/theme.svelte.ts`, `src/lib/theme/prefs.svelte.ts`).

## Logging & Comments

- No structured logging framework is used; errors in `<svelte:boundary>` log via `console.error(error)` (`src/lib/board/Host.svelte`).
- Zero `TODO`, `FIXME`, `HACK`, or `XXX` comments exist in `src/lib/` (per `docs/ARCHITECTURE.md`: "Comments explain why, not what. No commented-out code, no TODOs left behind.").
- Almost every file starts with a concise doc comment explaining its purpose and invariants in plain language.

## Plugin API Conventions

- Attached at startup in `src/main.ts` via `attachGlobalApi()` onto `window.MathPlayground`: `{ version: APP_VERSION, registerPlugin, unregisterPlugin, listPlugins, registerPasteImporter, Page }`.
- Plugins implement `MathPlaygroundPlugin` (`id`, `name`, `version`, optional `description`/`author`, `setup(api: PluginAPI)`).
- Use dot-namespaced IDs for plugins, commands, and importers (e.g., `'community.physics-starter'`, `'physics.info'`, `'physics.vector-csv'` in `docs/plugins/example-plugin.ts`).
- `PluginAPI` provides three tracked extension points plus cleanup:
- **Fault isolation:** `registerPlugin()` rejects missing/duplicate IDs, wraps `setup(api)` in `try`/`catch`, rolls back all already-registered disposers in LIFO order on failure, and records `{ enabled: false, error }` in `listPlugins()`.
- **Doc note:** `docs/PLUGINS.md` still references `"0.1.0-beta.1"` as an example version string; the runtime constant `APP_VERSION` in `src/lib/plugins/registry.ts` is `'0.1.0-beta.3'`.

## Persistence & File Format Conventions

- **Origin stability:** boards are scoped to browser origin/port, so `vite.config.ts` pins both `server` and `preview` to `port: 5180` with `strictPort: true` and `allowedHosts: ['.local', '.ts.net']`. Tests use separate ports (`5182` in `playwright.config.ts`, `5184` in `tests/e2e/offline.spec.ts`).
- **Board format migrations:** `BoardFile.v` is currently `1` (`src/lib/board/types.ts`, `FORMAT = 1` in `src/lib/board/persist.ts`). Any breaking change to `BoardFile` must bump `v` and add a matching step function to `MIGRATIONS` in `src/lib/board/persist.ts`.
- **Disk auto-save filenames:** deterministic `<safeName> [<safeId>].board.json` via `diskFileName()` in `src/lib/board/autosave.ts` (matched in Rust by `matching_suffix()` in `src-tauri/src/lib.rs`) so renames replace stale files cleanly.

## Commit & Release Conventions

- Recent feature/release commits use concise conventional-style or plain sentence subjects (e.g., `feat: release v0.1.0-beta.3 (...)`, `v0.1.0-beta.2: ...`, `Add plugin and extension registry ...`).
- PRs follow `.github/PULL_REQUEST_TEMPLATE.md` (`npm run check`, `npm test`, `npm run build`, update `docs/LANGUAGE.md` if math syntax changes, attach screenshots for UI changes).
- **Privacy / commit identity rule:** always commit with a GitHub noreply identity (`Arsitur <<id>+<username>@users.noreply.github.com>`) so no personal email address is exposed in git history.
- **Keep SemVer prerelease tags** on `package.json`, `src-tauri/Cargo.toml`, `APP_VERSION` (`src/lib/plugins/registry.ts`), `CHANGELOG.md`, and git release tags (currently `0.1.0-beta.3` / `v0.1.0-beta.3`).
- **Keep `src-tauri/tauri.conf.json` strictly numeric** (currently `"0.1.2"`, no `-beta.N` suffix) because WiX MSI rejects non-numeric prerelease suffixes on Windows installers.
- Pushing a `v*` tag triggers `.github/workflows/release.yml`, which builds and uploads the offline web zip plus Windows, macOS universal (`universal-apple-darwin`), and Linux desktop installers, automatically marking tags containing `-` as GitHub prereleases.

<!-- GSD:conventions-end -->

<!-- GSD:architecture-start source:ARCHITECTURE.md -->

## Architecture

## System Overview

```text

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
- Depends on: Nothing external (zero DOM, zero Svelte).
- Used by: `src/lib/board/live.svelte.ts`, `src/lib/draw/`, `src/lib/objects/`, `src/lib/ui/math/`.

### 3. Rendering & Objects Layer (`src/lib/draw/`, `src/lib/objects/`)

- Purpose: Domain-specific math rendering and interactive object types living on the board.
- Location: `src/lib/draw/` (30 files) and `src/lib/objects/` (160 files)
- Contains:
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
- Depends on: `tauri`, `tauri-plugin-dialog`, `serde`, `serde_json` (no async runtime like Tokio).
- Used by: `src/lib/board/autosave.ts`, `src/lib/board/sync.ts`.

## Data Flow

### Primary Request Path: User Edit → Reactive Math → Painted Frame

### Persistence & LAN Sync Flow

### Paste & Diagram Import Flow

## Reactivity Model (Svelte 5 Runes + Compiler-Free `Cell<T>`)

## Touch / iPad Input Architecture

- **Unified raw listener:** `Input` attaches native `pointerdown`, `pointermove`, `pointerup`, `pointercancel`, `wheel`, `touchmove`, and Safari `gesturestart/change/end` listeners directly on the board root (not Svelte event props). Components needing priority inside an object use `onpointerdowncapture` or mark interactive sub-controls with `data-grab`, `data-body`, or `data-fingers="all"`.
- **iPad & Pencil detection:** `isIPad()` (`src/lib/ui/keys.ts`) checks `/iPad/i` or `Mac` with `maxTouchPoints > 1`. Once a `pen` event is seen (or on an iPad), `#pencil` flips `true` and persists to `localStorage` (`math-playground:pencil`).
- **Palm rejection:** When `#pencil` is active, any touch arriving while a pen contact is active, within `PALM = 160ms` of a pen event, or larger than `FAT = 58px` is marked `role = 'ignored'` and `palm = true` (excluded from `#fingers()` so palms never block two-finger undo or pinch). `#dropPalms()` retroactively cancels in-flight touch tools and rolls back micro-pans started immediately before a pencil lands.
- **Role arbitration & gestures:**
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

### Using Svelte 5 runes inside plain `.ts` files tested in Node

### Swallowing `TooLong` / `Disturbed` / `NotFound` errors as `NaN` or empty answers

### Reading `board.objects` inside reactive Svelte effects when per-object tracking is needed

### Creating one `THREE.WebGLRenderer` per 3D `space` object

## Error Handling

- **Command & async UI wrapper:** `attempt(work)` (`src/lib/ui/actions.ts`) catches thrown errors and surfaces `messageOf(problem)` in a `problem`-toned toast.
- **Storage safety:** `leaveSafely()` (`src/lib/board/current.svelte.ts`) refuses to switch away from an unsaved board when `keeper.flush()` fails; `Keeper.#failed()` retries with exponential backoff (`1s` → `30s` cap) and warns once per outage with an `Export` action.
- **Untrusted imports:** `src/lib/board/validate.ts` and `src/lib/board/past.ts` validate imported JSON/steps strictly and report skipped boards/objects/pasts in toast summaries (`openFile` in `src/lib/ui/actions.ts`).
- **Plugin isolation:** `registerPlugin()` (`src/lib/plugins/registry.ts`) wraps `plugin.setup(api)` in `try/catch`, reverses and runs every already-registered disposer on failure, and stores the failure record with `enabled: false` and `error`.
- **Disk mirror non-fatality:** `removeBoardFromDisk()` and `pullFromDesktopDisk()` swallow secondary disk errors so primary IndexedDB operations remain authoritative.

## Cross-Cutting Concerns

- Board files/imports: `src/lib/board/validate.ts`, `src/lib/board/codec.ts`, `src/lib/board/past.ts`.
- Preferences: field-by-field sanitization with hex color regexes and numeric clamps in `parsePrefs()` (`src/lib/theme/prefs.svelte.ts`).
- Rust filenames & IDs: `safe_id()`, `safe_name()`, and `validate_filename()` (blocks `..`, `/`, `\`, enforces `.board.json`) in `src-tauri/src/lib.rs` and `src-tauri/src/sync_server.rs`.
- SVG / Mermaid paste security: `sanitizeSvg()` strips `<script>`, inline `on*`, and `javascript:` URIs; Mermaid runs with `securityLevel: 'strict'` (`src/lib/ui/diagram-import.ts`).

<!-- GSD:architecture-end -->

<!-- GSD:skills-start source:skills/ -->

## Project Skills

No project skills found. Add skills to any of: `.agents/skills/`, `.agents/skills/`, `.cursor/skills/`, `.github/skills/`, or `.codex/skills/` with a `SKILL.md` index file.
<!-- GSD:skills-end -->

<!-- GSD:workflow-start source:GSD defaults -->

## GSD Workflow Enforcement

Before using Edit, Write, or other file-changing tools, start work through a GSD command so planning artifacts and execution context stay in sync.

Use these entry points:
- `/gsd-fast` for a trivial task inline, with no subagents and no PLAN.md
- `/gsd-quick` for small fixes, doc updates, and ad-hoc tasks
- `/gsd-debug` for investigation and bug fixing
- `/gsd-execute-phase` for planned phase work

Do not make direct repo edits outside a GSD workflow unless the user explicitly asks to bypass it.
<!-- GSD:workflow-end -->

<!-- GSD:profile-start -->

## Developer Profile

> Profile not yet configured. Run `/gsd-profile-user` to generate your developer profile.
> This section is managed by `generate-claude-profile` -- do not edit manually.
<!-- GSD:profile-end -->
