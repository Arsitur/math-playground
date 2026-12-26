# Plugins & Extensions

Math Playground is built so you can add your own commands, diagram importers, example shelves, custom board objects, and math functions without fighting the core codebase.

## Quick Plugin API (`window.MathPlayground`)

In the browser or desktop app, `window.MathPlayground` exposes:

- `version` — current app version (`"0.1.0-beta.1"`)
- `registerPlugin(plugin)` — loads a plugin with fault isolation (if `setup()` throws, everything it already registered is cleanly rolled back so the board never breaks)
- `unregisterPlugin(id)` — cleanly runs all disposers registered by that plugin
- `listPlugins()` — returns enabled and failed plugins
- `registerPasteImporter(importer)` — registers a custom `Ctrl+V` format handler
- `Page` — the same builder used by all 42 built-in examples

See a complete working example in [docs/plugins/example-plugin.ts](plugins/example-plugin.ts).

## What `setup(api)` Gives You

```ts
export interface PluginAPI {
  readonly version: string;
  registerCommand(command: Command): () => void;
  registerPasteImporter(importer: PasteImporter): () => void;
  registerExampleShelf(title: string, examples: readonly Example[]): () => void;
  onDispose(cleanup: () => void): void;
}
```

### 1. Custom Commands (`/` palette & shortcuts)

```ts
api.registerCommand({
  id: 'my-plugin.hello',
  label: 'Insert greeting',
  hint: 'adds a note to the board',
  group: 'Plugins',
  run: () => console.log('Hello from a plugin!')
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
  priority: 85,
  match: (text) => text.startsWith('x,y\n'),
  async import(text, at) {
    // Parse and paste objects or images onto the board at `at`.
    return true;
  }
});
```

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

## Extending Core (for Contributors & Forks)

Math Playground already uses clean internal registries so adding first-class features is small and self-contained:

- **New board object type:** add its type to `src/lib/board/types.ts`, create `src/lib/objects/<name>/` with a `register()` call (`src/lib/objects/registry.ts`), and import it in `src/lib/objects/index.ts`.
- **New built-in math function:** add one row to `src/lib/math/names.ts` (automatically powers parser, spelling, and help), implement it in `src/lib/math/num/builtin/`, and add a test in `tests/unit/num/builtins.test.ts`. For exact symbolic answers, also add hooks in `src/lib/math/cas/diff.ts`, `fns.ts`, and `integrate.ts`.
- **New example board:** add an entry to any shelf in `src/lib/examples/` using `Page`.

Read [docs/ARCHITECTURE.md](ARCHITECTURE.md) for the full map of the codebase.
