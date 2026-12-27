---
last_mapped_commit: 9234572d9a7e7cdd1aafe8f2792ecc4e62d7e5bf
last_mapped_at: 2026-12-27
---
<!-- refreshed: 2026-12-27 -->
# Coding Conventions

**Analysis Date:** 2026-12-27

## Naming Patterns

**Files:**
- Use lowercase `kebab-case.ts` for multi-word TypeScript modules: `src/lib/ui/diagram-import.ts`, `src/lib/ui/selection-items.ts`, `src/lib/board/ink-layer.ts`, `src/lib/trail/way/board-graph.ts`.
- Use `.svelte.ts` suffix exclusively for TypeScript modules that contain Svelte 5 runes (`$state`, `$state.raw`, `$derived`): `src/lib/board/camera.svelte.ts`, `src/lib/board/current.svelte.ts`, `src/lib/board/live.svelte.ts`, `src/lib/board/store.svelte.ts`, `src/lib/theme/theme.svelte.ts`, `src/lib/theme/prefs.svelte.ts`, `src/lib/ui/shell.svelte.ts`, `src/lib/ui/toasts.svelte.ts`.
- Use `PascalCase.svelte` for Svelte components: `src/App.svelte`, `src/lib/board/Board.svelte`, `src/lib/board/Host.svelte`, `src/lib/board/Broken.svelte`, `src/lib/ui/SidePanel.svelte`.
- Use `index.ts` as the registration or re-export entry for object kinds (`src/lib/objects/index.ts`), examples (`src/lib/examples/index.ts`), math modules (`src/lib/math/index.ts`, `src/lib/math/cas/index.ts`), and trail subsystems (`src/lib/trail/index.ts`).
- Use `snake_case.rs` for Rust modules under `src-tauri/src/`: `src-tauri/src/lib.rs`, `src-tauri/src/main.rs`, `src-tauri/src/sync_server.rs`.

**Functions & Methods:**
- Use `camelCase` for functions and methods across TypeScript (`registerPlugin`, `parsePrefs`, `tryImportDiagram`, `diskFileName`, `attachGlobalApi`).
- Use `snake_case` for Tauri commands and Rust functions (`autosave_default_dir`, `autosave_write`, `autosave_delete`, `autosave_read_all`, `autosave_open_folder`, `sync_server_start`, `sync_server_stop`, `sync_server_status` in `src-tauri/src/lib.rs`).
- Use terse, plain-language verbs matching user actions rather than abstract enterprise suffixes: `put`, `run`, `open`, `read`, `write`, `pickFiles`, `messageOf`, `kindOf`, `findKind`, `keysOf`.
- Prefix internal class private fields and helpers with ES `#` private syntax (`#objects`, `#shown`, `#order`, `#commit`, `#save`, `#load`, `#watchSystem`) rather than TypeScript `private` where classes are reactive or stateful (`src/lib/board/store.svelte.ts`, `src/lib/theme/prefs.svelte.ts`).

**Variables & Constants:**
- Use `camelCase` for local variables, properties, and exported singleton instances (`board`, `live`, `keeper`, `theme`, `prefs`, `shell`, `diskSync`).
- Use `UPPER_SNAKE_CASE` for module-level fixed constants and tables (`COLORS`, `NAMES`, `DEFAULT_PREFS`, `THEME_PRESETS`, `DEFAULT_COLOR_ORDER`, `APP_VERSION`, `MIGRATIONS`, `FORMAT`, `UNDO_LIMIT`, `MAX_BOARD_BYTES`).
- Prefer immutable replacements on board objects (`BoardStore` never mutates an object in place; updates go through `patched()` in `src/lib/board/changes.ts`).

**Types & Interfaces:**
- Use `PascalCase` for interfaces, classes, and type aliases (`BoardObject`, `BoardFile`, `MathRow`, `PluginAPI`, `MathPlaygroundPlugin`, `PluginRecord`, `PasteImporter`, `Command`, `Kind`, `PrefsState`, `Colors`).
- Discriminated unions use short literal tag fields:
  - `type` for board objects (`BoardObject` in `src/lib/board/types.ts`, narrowed via `ObjectOf<T> = Extract<BoardObject, { type: T }>`).
  - `k` for AST nodes, news events, places, and cross-window messages (`Node.k` in `src/lib/math/ast.ts`, `News.k` in `src/lib/board/store.svelte.ts`, `Place.k` in `src/lib/ui/address.ts`, `Word.k` in `src/lib/board/persist.ts`).
  - `t` for runtime math values (`FnValue.t` in `src/lib/math/value.ts`).
- Export `readonly` array and record annotations for public contracts and immutable data (`readonly Color[]`, `readonly Command[]`, `Readonly<Record<number, ...>>`).

## Code Style & TypeScript Configuration

**Formatting & Linting:**
- No ESLint, Prettier, or Biome config file is present in the repository root.
- Match the observed formatting in existing source files:
  - 2-space indentation.
  - Single quotes in TypeScript/JavaScript (`'use strict'`, `'night'`, `'math-playground/diagram'`).
  - Semicolons enabled.
  - Trailing commas omitted in objects/arrays (matches `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `src/`).
  - Keep line lengths readable (~100–120 characters).
- Typechecking and Svelte validation are enforced via `svelte-check --tsconfig ./tsconfig.json` (`npm run check`).

**TypeScript Compiler Rules (`tsconfig.json`):**
- `strict: true` (with `noUncheckedIndexedAccess: false`).
- `noImplicitOverride: true` — always mark subclass overrides with `override` (e.g., `override name = 'MathError';` in `src/lib/math/value.ts`, `override async write(...)` in `tests/unit/board/persist.test.ts`).
- `verbatimModuleSyntax: true` — always use `import type` / `type` qualifiers for type-only imports (`import type { BoardObject, Point } from '../board/types';`).
- `isolatedModules: true` and `allowImportingTsExtensions: true`.
- `target: "ES2022"`, `module: "ESNext"`, `moduleResolution: "bundler"`, `lib: ["ES2023", "DOM", "DOM.Iterable"]`.
- `include`: `["src", "tests", "vite.config.ts", "playwright.config.ts"]`.
- Note on callback mapping: as warned in `docs/ARCHITECTURE.md`, never pass math/clock helpers directly to `xs.map(f)` because array index becomes an unintended second argument; wrap explicitly as `xs.map((x) => f(x))`.

## Svelte 5 Conventions

**Runes Only (Zero Legacy Svelte 4 Syntax):**
- Across `src/` (96 `.svelte` files, 29 `.svelte.ts` files), the codebase uses exclusively Svelte 5 runes: `$state` (184), `$state.raw` (31), `$derived` (427), `$derived.by` (153), `$effect` (55), `$props` (76), `$bindable` (2), `svelte:boundary` (8).
- Never use `export let`, `$:`, `createEventDispatcher`, or `on:click` (0 occurrences in `src/`).
- Use `$state.raw` for immutable snapshot objects replaced wholesale (e.g., `colors = $state.raw<Colors>({} as Colors);` in `src/lib/theme/theme.svelte.ts`).
- Pass typed callback props instead of event dispatchers (`onmenu`, `onclose`, `retry`).

```svelte
<script lang="ts">
  interface Props {
    id: string;
    place: number;
    lift: number;
  }
  let { id, place, lift }: Props = $props();

  const object = $derived(board.get(id));
  const kind = $derived(object && findKind(object.type));
  const isOnTop = $derived(kind?.reaches && (inside || over || board.selection.includes(id)));
</script>
```
*(Pattern from `src/lib/board/Host.svelte`)*

**Class Reactivity Without Runes (`Cell<T>`):**
- For core classes tested directly in Node (such as `BoardStore` in `src/lib/board/store.svelte.ts`, `CameraState`, and `diskSync` in `src/lib/board/autosave.ts`), wrap single reactive fields with `Cell<T>` from `src/lib/board/cell.ts` (backed by `SvelteMap<0, T>`).
- Use `SvelteMap` for keyed reactive collections where subscribers should rerun only when their specific key changes (`#shown` in `src/lib/board/store.svelte.ts`, `commands` in `src/lib/ui/commands.ts`).

**Error Isolation in Views:**
- Wrap dynamic object views in `<svelte:boundary>` with a `{#snippet failed(_, retry)}` fallback rendering `src/lib/board/Broken.svelte` (`src/lib/board/Host.svelte`). One failing object must never crash the board.

**Svelte Preprocessing (`svelte.config.js`):**
- Uses `vitePreprocess()` from `@sveltejs/vite-plugin-svelte`.
- Document components with `@component` HTML comments above `<script lang="ts">` (see `src/lib/board/Host.svelte`, `src/lib/board/Broken.svelte`).
- Use `svelte-ignore` sparingly and with a short inline comment explaining why (e.g., `// svelte-ignore state_referenced_locally` in `src/lib/board/Broken.svelte`, `<!-- svelte-ignore a11y_no_static_element_interactions -->` in `src/lib/board/Host.svelte`).

**UI / Shortcut & Chrome Rules:**
- Shortcut specs in `src/lib/ui/commands.ts` and `src/lib/ui/keys.ts` use lowercase strings with `mod` abstracting `Ctrl` (Windows/Linux) and `⌘` (macOS/iPad): `'mod+shift+z'`, `'mod+d'`, `'shift+1'`, `'v'`, `'delete'`, `'/'`.
- Sentence case for UI labels, buttons, and messages ("Delete board", "Back to content"). No uppercase labels, no emojis in chrome, no gradients/glass/glow (`docs/ARCHITECTURE.md`).
- Icons come from `@lucide/svelte` imported per icon path (`import Trash from '@lucide/svelte/icons/trash-2';` in `src/lib/ui/actions.ts`), sized at 18px with stroke 1.75.
- Interactive targets must stay >=32px for mouse and >=44px on touch (`@media (pointer: coarse)`).
- Elements handling their own pointer drag inside the board mark themselves with `data-grab`. Components needing priority over `src/lib/board/input.ts` use `onpointerdowncapture`.

## Import Organization

**Order:**
1. External packages (`svelte`, `svelte/reactivity`, `@lucide/svelte/icons/*`, `three`, `prosemirror-*`, `mathlive`, `idb-keyval`).
2. Relative parent/sibling modules sorted roughly alphabetically (`../board/*`, `../examples/*`, `../objects/*`, `../theme/*`, `./*`).
3. Keep `import type` / inline `type` specifiers explicit (`verbatimModuleSyntax: true`).
4. CSS and side-effect registration imports appear at the top of `src/main.ts` before `mount(App, ...)`:
   - Fontsource fonts → `mathlive` CSS → `src/lib/theme/fonts.css` → `src/lib/theme/tokens.css` → `src/lib/theme/prefs.svelte` → `src/app.css` → `src/lib/objects` (registers all 11 built-in object kinds).

**Path Aliases:**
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

**Token Authority (`src/lib/theme/tokens.css`):**
- All visual styling uses CSS custom properties defined in `src/lib/theme/tokens.css`; avoid hardcoded colors in components.
- Two base themes switched via `:root[data-theme='night']` (default dark) and `:root[data-theme='paper']` (light):
  - Typography: `--font-board` (`'CMU Serif', KaTeX_Main, ...`), `--font-hand` (`'Patrick Hand', ...`), `--font-ui` (`'Instrument Sans Variable', ...`). Superscript digits are supplemented by `src/lib/theme/fonts.css` (`./fonts/raised-digits.otf`).
  - Radii: `--r-s` (`6px`), `--r-m` (`10px`), `--r-l` (`14px`).
  - Motion: `--fast` (`120ms cubic-bezier(0.2, 0, 0, 1)`), `--calm` (`220ms cubic-bezier(0.2, 0, 0, 1)`). Global reduced-motion clamp lives in `src/app.css`.
  - Surfaces & chrome: `--paper`, `--dot`, `--surface`, `--raised`, `--line`, `--line-strong`, `--ink`, `--muted`, `--faint`, `--accent`, `--on-accent`, `--grid`, `--grid-strong`, `--shadow`, `--marker-blend`.
  - Semantic board palette (guaranteed 4.5:1 contrast on both papers): `--c-ink`, `--c-blue`, `--c-teal`, `--c-green`, `--c-yellow`, `--c-orange`, `--c-red`, `--c-pink`, `--c-purple`, `--c-gray`.

**Runtime Theme & Canvas Sync:**
- `src/lib/theme/theme.svelte.ts` reads resolved CSS variables into `theme.colors` (`$state.raw<Colors>`) for HTML5 `<canvas>` / Three.js renderers and exposes `cssColor(c)`.
- `src/lib/theme/prefs.svelte.ts` persists user customization under `localStorage` key `'math-playground:prefs:v1'`, applies preset/custom hex overrides (`--paper`, `--accent`, `--c-*`, `--grid`, `--grid-strong`) onto `document.documentElement.style`, and calls `theme.refresh()`.
- Global floating panels share the `.floating` class defined in `src/app.css`.

## Error Handling

**Core Principle ("Never silently wrong", `docs/ARCHITECTURE.md`):**
- Distinguish undefined math values (`NaN`, rendered as gaps) from user-facing errors and solver limits:
  - `MathError` (`src/lib/math/value.ts`): human-readable sentence telling the user what went wrong and what to do next (`override name = 'MathError';`).
  - `NotFound` extends `MathError`: no answer found this way (caller may try fallback strategy).
  - `TooMany` extends `NotFound`: piece count exceeded.
  - `TooLong` extends `NotFound` (`src/lib/math/clock.ts`): deadline missed inside `within(ms, run)`; propagates through catches via `isMissed`.
  - `Disturbed` extends `Error` (`src/lib/math/clock.ts`): user interrupted background work (`undisturbed`).
  - Domain-local internal control-flow errors: `OutOfFuel`, `Undefined` (`src/lib/math/cas/fuel.ts`), `NoSeries`, `NotPlain`, `NoFormula`, `Unfit` (`src/lib/board/validate.ts`), `Problem` (`src/lib/math/parse/token.ts`).
- **Untrusted external data:** `src/lib/board/validate.ts` rejects malformed JSON keys strictly with `Unfit` instead of guessing/repairing; `parsePrefs()` in `src/lib/theme/prefs.svelte.ts` validates field-by-field and falls back safely to `DEFAULT_PREFS`.
- **UI error surfacing:** wrap async user actions with `attempt(work)` (`src/lib/ui/actions.ts`), which converts thrown values via `messageOf(problem)` (`src/lib/ui/files.ts`) and displays a problem toast (`toast({ text: messageOf(problem), tone: 'problem' })`).
- **Rust / Tauri IPC:** return `Result<T, String>` with explicit error messages and validate filenames against `..`, `/`, `\`, and required `.board.json` suffix (`validate_filename` in `src-tauri/src/lib.rs`); write atomically via `.tmp` + rename.
- **Storage fallbacks:** wrap `localStorage` access in `try`/`catch` with quiet fallback so private browsing windows do not break the app (`src/lib/theme/theme.svelte.ts`, `src/lib/theme/prefs.svelte.ts`).

## Logging & Comments

- No structured logging framework is used; errors in `<svelte:boundary>` log via `console.error(error)` (`src/lib/board/Host.svelte`).
- Zero `TODO`, `FIXME`, `HACK`, or `XXX` comments exist in `src/lib/` (per `docs/ARCHITECTURE.md`: "Comments explain why, not what. No commented-out code, no TODOs left behind.").
- Almost every file starts with a concise doc comment explaining its purpose and invariants in plain language.

## Plugin API Conventions

**Public Surface (`src/lib/plugins/registry.ts`, `src/lib/plugins/types.ts`, `docs/PLUGINS.md`):**
- Attached at startup in `src/main.ts` via `attachGlobalApi()` onto `window.MathPlayground`: `{ version: APP_VERSION, registerPlugin, unregisterPlugin, listPlugins, registerPasteImporter, Page }`.
- Plugins implement `MathPlaygroundPlugin` (`id`, `name`, `version`, optional `description`/`author`, `setup(api: PluginAPI)`).
- Use dot-namespaced IDs for plugins, commands, and importers (e.g., `'community.physics-starter'`, `'physics.info'`, `'physics.vector-csv'` in `docs/plugins/example-plugin.ts`).
- `PluginAPI` provides three tracked extension points plus cleanup:
  - `registerCommand(command: Command): () => void`
  - `registerPasteImporter(importer: PasteImporter): () => void` (higher `priority` runs first; built-ins: `100` live diagram JSON, `90` board JSON, `80` SVG, `70` Mermaid)
  - `registerExampleShelf(title: string, examples: readonly Example[]): () => void`
  - `onDispose(cleanup: () => void): void`
- **Fault isolation:** `registerPlugin()` rejects missing/duplicate IDs, wraps `setup(api)` in `try`/`catch`, rolls back all already-registered disposers in LIFO order on failure, and records `{ enabled: false, error }` in `listPlugins()`.
- **Doc note:** `docs/PLUGINS.md` still references `"0.1.0-beta.1"` as an example version string; the runtime constant `APP_VERSION` in `src/lib/plugins/registry.ts` is `'0.1.0-beta.3'`.

## Persistence & File Format Conventions

- **Origin stability:** boards are scoped to browser origin/port, so `vite.config.ts` pins both `server` and `preview` to `port: 5180` with `strictPort: true` and `allowedHosts: ['.local', '.ts.net']`. Tests use separate ports (`5182` in `playwright.config.ts`, `5184` in `tests/e2e/offline.spec.ts`).
- **Board format migrations:** `BoardFile.v` is currently `1` (`src/lib/board/types.ts`, `FORMAT = 1` in `src/lib/board/persist.ts`). Any breaking change to `BoardFile` must bump `v` and add a matching step function to `MIGRATIONS` in `src/lib/board/persist.ts`.
- **Disk auto-save filenames:** deterministic `<safeName> [<safeId>].board.json` via `diskFileName()` in `src/lib/board/autosave.ts` (matched in Rust by `matching_suffix()` in `src-tauri/src/lib.rs`) so renames replace stale files cleanly.

## Commit & Release Conventions

**Commit History Style (observed in `git log`):**
- Recent feature/release commits use concise conventional-style or plain sentence subjects (e.g., `feat: release v0.1.0-beta.3 (...)`, `v0.1.0-beta.2: ...`, `Add plugin and extension registry ...`).
- PRs follow `.github/PULL_REQUEST_TEMPLATE.md` (`npm run check`, `npm test`, `npm run build`, update `docs/LANGUAGE.md` if math syntax changes, attach screenshots for UI changes).
- **Privacy / commit identity rule:** always commit with a GitHub noreply identity (`Arsitur <<id>+<username>@users.noreply.github.com>`) so no personal email address is exposed in git history.

**Versioning & Release Rules:**
- **Keep SemVer prerelease tags** on `package.json`, `src-tauri/Cargo.toml`, `APP_VERSION` (`src/lib/plugins/registry.ts`), `CHANGELOG.md`, and git release tags (currently `0.1.0-beta.3` / `v0.1.0-beta.3`).
- **Keep `src-tauri/tauri.conf.json` strictly numeric** (currently `"0.1.2"`, no `-beta.N` suffix) because WiX MSI rejects non-numeric prerelease suffixes on Windows installers.
- Pushing a `v*` tag triggers `.github/workflows/release.yml`, which builds and uploads the offline web zip plus Windows, macOS universal (`universal-apple-darwin`), and Linux desktop installers, automatically marking tags containing `-` as GitHub prereleases.

---

*Convention analysis: 2026-12-27*
