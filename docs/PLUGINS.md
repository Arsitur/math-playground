# Plugins & Extensions

Math Playground is built so you can add your own commands, diagram importers, example shelves, custom board objects, and math functions without fighting the core codebase.

## Starter Templates

Three strictly typechecked starter templates live in `docs/plugins/` and are verified in CI via `npm run check:plugins`:

- [docs/plugins/example-plugin.ts](plugins/example-plugin.ts) — **Physics Starter Pack**: minimal reference showing commands, a `Ctrl+V` paste importer, an example shelf, and `onDispose` cleanup.
- [docs/plugins/csv-table-plugin.ts](plugins/csv-table-plugin.ts) — **CSV → Live Table**: parses pasted CSV/TSV numeric data into a live note and table on the board.
- [docs/plugins/calculus-pack-plugin.ts](plugins/calculus-pack-plugin.ts) — **Calculus Study Pack**: demonstrates `async setup(api)`, `minAppVersion`, conditional commands (`when`), and interactive calculus example boards.

## Quick Plugin API (`window.MathPlayground`)

In the browser or desktop app, `window.MathPlayground` exposes:

- `version` — current app version at runtime (same value exposed as `api.version`)
- `registerPlugin(plugin)` — validates the manifest and starts a plugin (returns `true` if sync `setup()` succeeded or async `setup()` started; `false` if validation fails, the ID is already registered, or sync `setup()` throws)
- `registerPluginAsync(plugin)` — validates the manifest and awaits sync or async `setup(api)` cleanly (rolling back any partial registrations on rejection or mid-flight cancel)
- `setPluginEnabled(id, enabled)` — enables or disables a registered plugin without uninstalling it
- `unregisterPlugin(id)` — cleanly runs all disposers registered by that plugin and removes it
- `listPlugins()` — returns a snapshot of registered plugins with `status`, `enabled`, and optional `error`
- `registerPasteImporter(importer)` — registers a custom `Ctrl+V` format handler
- `Page` — the same builder used by all 47 built-in examples

## Manifest Schema & Validation

Before `setup(api)` runs, every plugin manifest is validated strictly:

| Field | Required | Rules |
| --- | --- | --- |
| `id` | Yes | Matches `/^[a-z0-9][a-z0-9._-]{1,63}$/` (lowercase, unique) |
| `name` | Yes | Non-empty string, max 80 characters |
| `version` | Yes | Strict SemVer string (e.g. `0.1.0`, `1.2.3-beta.1`) |
| `description` | No | String, max 240 characters |
| `author` | No | String, max 80 characters |
| `minAppVersion` | No | Strict SemVer string whose `major.minor.patch` core is `<=` the running app version core (e.g. `0.1.0` matches `0.1.0-beta.3`) |
| `setup` | Yes | Function `(api: PluginAPI) => void \| Promise<void>` |

Invalid manifests or plugins whose `minAppVersion` exceeds the running `api.version` are rejected before `setup(api)` executes.

## Lifecycle, Async `setup(api)` & Fault Isolation

```ts
export interface PluginAPI {
  readonly version: string;
  registerCommand(command: Command): () => void;
  registerPasteImporter(importer: PasteImporter): () => void;
  registerExampleShelf(title: string, examples: readonly Example[]): () => void;
  onDispose(cleanup: () => void): void;
}
```

Each plugin record returned by `listPlugins()` tracks:

- `status`: `'enabled' | 'disabled' | 'loading' | 'error'`
- `enabled`: `boolean`
- `error?`: error message string when loading or validation fails

### Safety Guarantees

- **Sync & async setup rollback:** If `setup(api)` throws synchronously or returns a rejected promise, every disposer registered so far runs in reverse order, the plugin transitions to `status: 'error'`, `enabled: false`, and the board stays intact with zero unhandled rejections.
- **Mid-flight abort:** If `unregisterPlugin(id)` or `setPluginEnabled(id, false)` is called while an async `setup(api)` is still running, the pending activation is invalidated and its disposers are rolled back as soon as it settles.
- **Post-dispose API lock:** A plugin's `api` handle is locked once the plugin is disposed or aborted. Calling `registerCommand`, `registerPasteImporter`, `registerExampleShelf`, or `onDispose` on a stale handle throws `Error('Plugin API handle is disposed.')`.
- **Runtime fault isolation:** Plugin callbacks are wrapped in `try/catch` at call sites (`command.run`, `command.when`, `importer.match`, `importer.import`, and `example.draw`) so a buggy plugin fails locally instead of crashing the board.

## What `setup(api)` Gives You

### 1. Custom Commands (`/` palette & shortcuts)

```ts
api.registerCommand({
  id: 'my-plugin.hello',
  label: 'Insert greeting',
  hint: 'adds a note to the board',
  group: 'Plugins',
  when: () => true,
  run: () => console.info(`Hello from Math Playground ${api.version}!`)
});
```

### 2. Custom `Ctrl+V` Paste Importers

Higher `priority` runs first. Built-in priorities are:
- `100` — Live Math Playground diagram JSON (`math-playground/diagram`)
- `90` — Exported board JSON (`math-playground/board`)
- `80` — Raw SVG
- `70` — Mermaid

```ts
api.registerPasteImporter({
  id: 'my-plugin.csv-table',
  priority: 65,
  match: (text) => text.startsWith('x,y\n'),
  async import(text, at) {
    // Parse and paste objects or images onto the board at `at`.
    return true;
  }
});
```

See [docs/plugins/csv-table-plugin.ts](plugins/csv-table-plugin.ts) for a complete CSV → Live Table importer using `Page` and `getPasteHost()`.

### 3. Custom Example Shelves

```ts
api.registerExampleShelf('Physics Pack', [
  {
    id: 'projectile-motion',
    title: 'Projectile motion',
    topic: 'Kinematics',
    about: 'Drag angle and speed to watch the arc change.',
    face: 'y = x\\tan\\theta - \\frac{gx^2}{2v^2\\cos^2\\theta}',
    draw(page) {
      page.note(0, 0, ['# Projectile motion', page.math('g = 9.81')]);
    }
  }
]);
```

### 4. Cleanup with `onDispose`

```ts
api.onDispose(() => {
  // Release timers, listeners, or custom state when disabled or removed.
});
```

## Loading Local Plugins (`Settings → Plugins`)

Users can load local ES module plugins (`.js` or `.mjs`) directly from **Settings → Plugins**:

1. Accept the one-time trust warning to unlock the local plugin loader.
2. Pick a `.js` or `.mjs` file exporting a `MathPlaygroundPlugin` (default export or named export).
3. The loader imports the module from a temporary Blob URL (immediately revoked in `finally`), validates the manifest against `window.MathPlayground.version`, and registers it via `registerPluginAsync`.
4. Use the plugin card's toggle switch to enable/disable it, or click **Remove** to dispose and unregister it.

## Security & Trust Boundary

> **Important: Plugins run as trusted same-realm JavaScript — they are NOT sandboxed.**

Loading a plugin executes its code in the same browser/WebView realm as Math Playground itself:

- A plugin has full access to the DOM, `window`, board contents, browser storage (`localStorage`, IndexedDB), and any network origins permitted by the app's Content Security Policy.
- Manifest validation, rollback, API locks, and runtime `try/catch` wrappers exist for **stability and fault isolation**, not security isolation.
- Only load plugins from authors and files you trust, and inspect `.js` / `.mjs` source files before importing them.
- In the desktop app (Tauri), local plugins load via `blob:` ES module imports allowed by CSP `script-src`; they still execute inside the same WebView context as the app.

## Typechecking Starter Templates

All templates in `docs/plugins/` are checked in CI against the repository types:

```bash
npm run check:plugins
```

The standalone project config lives at [docs/plugins/tsconfig.json](plugins/tsconfig.json).

## Extending Core (for Contributors & Forks)

Math Playground already uses clean internal registries so adding first-class features is small and self-contained:

- **New board object type:** add its type to `src/lib/board/types.ts`, create `src/lib/objects/<name>/` with a `register()` call (`src/lib/objects/registry.ts`), and import it in `src/lib/objects/index.ts`.
- **New built-in math function:** add one row to `src/lib/math/names.ts` (automatically powers parser, spelling, and help), implement it in `src/lib/math/num/builtin/`, and add a test in `tests/unit/num/builtins.test.ts`. For exact symbolic answers, also add hooks in `src/lib/math/cas/diff.ts`, `fns.ts`, and `integrate.ts`.
- **New example board:** add an entry to any shelf in `src/lib/examples/` using `Page`.

Read [docs/ARCHITECTURE.md](ARCHITECTURE.md) for the full map of the codebase.
