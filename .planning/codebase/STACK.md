---
last_mapped_commit: 9234572d9a7e7cdd1aafe8f2792ecc4e62d7e5bf
last_mapped_at: 2026-12-27
---
# Technology Stack

**Analysis Date:** 2026-12-27

## Languages

**Primary:**
- TypeScript `^6.0.3` (ES2022 target, ES2023 lib) — Frontend logic, math/CAS engine, board state, custom Vite plugins, unit and E2E tests (`src/`, `tests/`, `scripts/address.ts`, `scripts/offline/plugin.ts`, `vite.config.ts`, `playwright.config.ts`)
- Svelte `^5.63.0` (runes syntax: `*.svelte.ts` / `*.svelte`) — Reactive UI components, dialogs, board host, theme/prefs, camera/store reactivity (`src/App.svelte`, `src/lib/`)

**Secondary:**
- Rust (edition `2021`, stable toolchain) — Tauri 2 desktop shell, disk autosave commands, and embedded LAN Wi-Fi HTTP sync server (`src-tauri/src/lib.rs`, `src-tauri/src/main.rs`, `src-tauri/src/sync_server.rs`, `src-tauri/build.rs`)
- CSS — Design tokens, Night/Paper themes, bundled fonts, layout styling (`src/app.css`, `src/lib/theme/tokens.css`, `src/lib/theme/fonts.css`, `src/lib/ui/math/field.css`)
- JavaScript (ESM) — Service worker template and standalone helper scripts (`scripts/offline/worker.js`, `scripts/raised-digits.mjs`, `scripts/render-banner.mjs`, `scripts/stage.mjs`, `svelte.config.js`)
- GLSL3 — Custom WebGL shaders for 3D space plots via Three.js `RawShaderMaterial` (`src/lib/objects/space/card/shaders.ts`, `src/lib/objects/space/card/painter.ts`)

## Runtime

**Environment:**
- Browser (modern ES2022-capable Chromium, Firefox, Safari/iPadOS) — Primary web/PWA runtime served statically or via local LAN server (`index.html`, `public/manifest.webmanifest`)
- Tauri 2 Desktop WebView (WebView2 on Windows, WKWebView on macOS, WebKitGTK 4.1 on Linux) — Native desktop wrapper (`src-tauri/tauri.conf.json`, `.github/workflows/release.yml`)
- Node.js `22+` (CI pins `node-version: 22`) — Development server, build tooling, unit tests, E2E runner, and scripts (`CONTRIBUTING.md`, `.github/workflows/ci.yml`)
- Rust `stable` (`edition = "2021"`) — Native backend compilation (`src-tauri/Cargo.toml`, `.github/workflows/ci.yml`)

**Package Manager:**
- npm — Frontend dependencies and scripts (`package.json`)
  - Lockfile: present (`package-lock.json`)
- Cargo — Rust/Tauri backend dependencies (`src-tauri/Cargo.toml`)
  - Lockfile: present (`src-tauri/Cargo.lock`)

## Frameworks

**Core:**
- Svelte `^5.63.0` — UI framework using runes (`$state`, `$derived`, `$effect`) and `mount()` entry (`src/main.ts`, `svelte.config.js`)
- Vite `^8.4.5` — Dev server, preview server, and production bundler with `@sveltejs/vite-plugin-svelte` `^7.4.0` (`vite.config.ts`)
- Tauri `2` (`@tauri-apps/api` `^2.13.0`, `@tauri-apps/cli` `^2.13.1`, Rust `tauri = "2"`, `tauri-build = "2"`) — Cross-platform desktop shell, IPC bridge, and asset bundling (`src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`)

**Testing:**
- Vitest `^5.1.2` — Unit test runner covering 132 `*.test.ts` files (`vitest.config.ts`, `tests/unit/**/*.test.ts`)
- fast-check `^5.0.1` — Property-based testing for math/CAS and board invariants (`package.json`, `tests/unit/cas/random.test.ts`)
- Playwright `@playwright/test` `1.65.0` — End-to-end browser testing covering 12 `*.spec.ts` files (`playwright.config.ts`, `tests/e2e/**/*.spec.ts`)

**Build/Dev:**
- `svelte-check` `^4.8.2` — Combined TypeScript + Svelte typechecking (`package.json` `check` script)
- TypeScript `^6.0.3` — Static typing with `noEmit: true` (`tsconfig.json`)
- Custom Vite plugins:
  - `offline()` (`scripts/offline/plugin.ts`) — Generates content-hashed `sw.js` service worker from `scripts/offline/worker.js` at build time
  - `stableAddress()` (`scripts/address.ts`) — Prints `<hostname>.local` tablet URL for dev/preview servers
- Utility scripts:
  - `opentype.js` `^2.0.2` (devDependency) — Font glyph script to generate superscript digits (`scripts/raised-digits.mjs` → `src/lib/theme/fonts/raised-digits.otf`)
  - `scripts/render-banner.mjs` — Renders `docs/pictures/banner.svg` to PNG via Playwright Chromium
  - `scripts/stage.mjs` — Headless Chromium staging helper for automated screenshots/measurements

## Key Dependencies

**Critical (Frontend):**
- `mathlive` `^0.111.4` — Interactive LaTeX math input fields, static markup rendering (`convertLatexToMarkup`), and bundled KaTeX-compatible math fonts (`src/main.ts`, `src/lib/ui/math/render.ts`, `src/lib/ui/math/field.ts`, `src/lib/ui/math/formula.ts`, `src/lib/ui/math/keyboard.ts`)
- `three` `^0.188.0` (`@types/three` `^0.188.0`) — Hardware-accelerated WebGL2/GLSL3 rendering for 3D `space` objects (`src/lib/objects/space/card/painter.ts`, `src/lib/objects/space/card/atlas.ts`)
- `perfect-freehand` `^1.2.3` — Pressure-sensitive variable-width freehand ink stroke outlines (`src/lib/objects/ink/stroke.ts`)
- `prosemirror-*` (`prosemirror-state` `^1.4.4`, `prosemirror-view` `^1.45.0`, `prosemirror-model` `^1.26.0`, `prosemirror-commands` `^1.7.3`, `prosemirror-keymap` `^1.2.3`, `prosemirror-schema-list` `^1.6.1`) — Rich-text editing for board notes with embedded inline math nodes (`src/lib/objects/note/editing.ts`, `src/lib/objects/note/apply.ts`, `src/lib/objects/note/change-to.ts`, `src/lib/objects/note/commands.ts`). *Note:* `prosemirror-history` `^1.5.3` and `prosemirror-inputrules` `^1.7.0` are declared in `package.json` but not directly imported in `src/`.
- `mermaid` `^13.0.0` — Lazy-loaded client-side Mermaid diagram-to-SVG renderer for clipboard paste imports (`src/lib/ui/diagram-import.ts`)
- `qrcode` `^1.5.4` (`@types/qrcode` `^1.5.6`) — Client-side SVG QR code generation for iPad/tablet connect URLs (`src/lib/ui/Settings.svelte`)
- `idb-keyval` `^6.3.0` — Lightweight IndexedDB wrapper powering `BrowserVault` and persistent File System Access directory handles (`src/lib/board/vault.ts`, `src/lib/board/autosave.ts`)
- `@lucide/svelte` `^1.95.0` — Tree-shaken per-icon SVG UI icons (`@lucide/svelte/icons/*`)

**Typography / Self-Hosted Assets:**
- `@fontsource-variable/instrument-sans` `^5.3.1` — Primary UI sans-serif variable font (`src/main.ts`)
- `@fontsource/cmu-serif` `^5.2.2` — Computer Modern serif weights 500/700 normal & italic for math prose (`src/main.ts`)
- `@fontsource/patrick-hand` `^5.3.1` — Handwritten display/note font option (`src/main.ts`)
- Local custom glyph font `src/lib/theme/fonts/raised-digits.otf` — Generated via `scripts/raised-digits.mjs`

**Infrastructure (Tauri / Rust):**
- `@tauri-apps/api` `^2.13.0` — Lazy-imported `invoke` (`@tauri-apps/api/core`) and `listen` (`@tauri-apps/api/event`) (`src/lib/board/autosave.ts`, `src/lib/board/sync.ts`)
- `@tauri-apps/plugin-dialog` `^2.9.0` & Rust `tauri-plugin-dialog = "2"` — Native OS folder picker for desktop autosave (`src/lib/board/autosave.ts`, `src-tauri/src/lib.rs`)
- `serde` `1` (`features = ["derive"]`) & `serde_json` `1` — JSON serialization for Tauri IPC structs and LAN sync HTTP API (`src-tauri/Cargo.toml`, `src-tauri/src/sync_server.rs`)

**Codebase Scale Snapshot:**
- `580` source files in `src/` (`*.ts`, `*.svelte`, `*.js`, `*.css`)
- `3` Rust source files in `src-tauri/src/` (`lib.rs`, `main.rs`, `sync_server.rs`)
- `132` unit test files in `tests/unit/` and `12` E2E specs in `tests/e2e/`

## Configuration

**NPM Scripts (`package.json`):**
- `npm run dev` — Starts Vite dev server on port `5180` (`strictPort: true`)
- `npm run build` — Runs `vite build` to `dist/` (emits `sw.js` via `offline()` plugin)
- `npm run start` — Builds with `--logLevel warn` and runs `vite preview --open`
- `npm run tablet` — Builds and runs `vite preview --host` for LAN tablet access (prints `.local` URL)
- `npm run check` — Runs `svelte-check --tsconfig ./tsconfig.json`
- `npm test` — Runs `vitest run`
- `npm run test:watch` — Runs `vitest` in watch mode
- `npm run e2e` — Runs `playwright test`
- `npm run tauri` / `npm run app:dev` / `npm run app:build` — Invokes Tauri 2 CLI

**TypeScript (`tsconfig.json`):**
- `target: "ES2022"`, `module: "ESNext"`, `moduleResolution: "bundler"`, `lib: ["ES2023", "DOM", "DOM.Iterable"]`
- `types: ["svelte", "vite/client", "node"]`
- `strict: true`, `noImplicitOverride: true`, `verbatimModuleSyntax: true`, `isolatedModules: true`, `allowImportingTsExtensions: true`, `resolveJsonModule: true`, `skipLibCheck: true`, `noEmit: true`
- `noUncheckedIndexedAccess: false`
- `include: ["src", "tests", "vite.config.ts", "playwright.config.ts"]`

**Vite (`vite.config.ts`):**
- Plugins: `[svelte(), offline(), stableAddress()]`
- `base: './'` — Relative asset paths so `dist/` works from any subpath (GitHub Pages, offline zip, LAN server)
- Server & preview share port `5180` with `strictPort: true` (preserves browser storage origin) and `allowedHosts: ['.local', '.ts.net']` (mDNS + Tailscale)
- Build: `target: 'es2022'`, `chunkSizeWarningLimit: 4000`, `rolldownOptions: { checks: { bundlerTimings: false } }`

**Svelte (`svelte.config.js`):**
- Uses `vitePreprocess()` from `@sveltejs/vite-plugin-svelte`

**Vitest (`vitest.config.ts`):**
- Loads `svelte()` plugin so `*.svelte.ts` rune modules run directly in tests
- `include: ['tests/unit/**/*.test.ts']`, `environment: 'node'`, `testTimeout: 30_000`, `maxWorkers: '50%'`

**Playwright (`playwright.config.ts`):**
- `testDir: 'tests/e2e'`, `globalSetup: './tests/e2e/warm.ts'`
- `timeout: 60_000`, `fullyParallel: true`, `workers: 4`, `reporter: [['list']]`
- Viewport: `1440x900`, `baseURL: 'http://localhost:5182'`
- Starts its own `webServer`: `npx vite --port 5182 --strictPort` with `reuseExistingServer: true`

**Tauri 2 (`src-tauri/tauri.conf.json` & `src-tauri/capabilities/default.json`):**
- Product name: `"Math Playground"`, identifier: `"dev.arsitur.math-playground"`
- *Version drift note:* `package.json` and `src-tauri/Cargo.toml` are at `0.1.0-beta.3`, while `src-tauri/tauri.conf.json` reports `"version": "0.1.2"`
- Window: `1280x820` (`minWidth: 800`, `minHeight: 560`, resizable)
- Build hooks: `beforeDevCommand: "npm run dev"`, `devUrl: "http://localhost:5180"`, `beforeBuildCommand: "npm run build"`, `frontendDist: "../dist"`
- Bundle: `active: true`, `targets: "all"`, icons in `src-tauri/icons/` (`32x32.png`, `128x128.png`, `128x128@2x.png`, `icon.icns`, `icon.ico`)
- Security: `"csp": null`
- Capabilities (`src-tauri/capabilities/default.json`): `windows: ["main"]`, permissions `["core:default", "dialog:default"]`
- Release binary suppresses Windows console window via `#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]` (`src-tauri/src/main.rs`)

**Environment:**
- No `.env` files detected in the repository. No runtime secrets or API keys are required.
- App version constant for plugin API is defined inline in `src/lib/plugins/registry.ts` (`APP_VERSION = '0.1.0-beta.3'`).

## Platform Requirements

**Development:**
- Node.js `22+` and npm
- Optional for desktop app: Rust `stable` toolchain + Tauri 2 OS prerequisites (`libwebkit2gtk-4.1-dev`, `libappindicator3-dev`, `librsvg2-dev`, `patchelf` on Ubuntu Linux per `.github/workflows/release.yml`)
- Optional for E2E tests: Playwright Chromium binary

**Production:**
- **Web / PWA:** Static hosting over HTTPS or localhost (deployed to GitHub Pages via `.github/workflows/pages.yml`, plus zipped offline web bundle in `.github/workflows/release.yml`)
- **Desktop:** Native Tauri 2 installers built for Windows (`windows-latest`), macOS universal (`--target universal-apple-darwin` on `macos-latest`), and Linux (`ubuntu-latest`) via `.github/workflows/release.yml`
- **Tablet / iPad:** Served directly from the desktop app's built-in LAN HTTP server (`src-tauri/src/sync_server.rs`) or `npm run tablet` over local Wi-Fi / Tailscale

---

*Stack analysis: 2026-12-27*
