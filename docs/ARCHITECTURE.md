# How it is built

An infinite board where math is alive. The person names a quantity (`dx = 0.001`), lets it run
over an interval (`x = 0 -> 3`), builds pieces out of it, adds them up, and discovers things.
The magic is in combining, not in ready-made graphs: **nothing appears on the board that the
person did not ask for.** All their ideas live in one place, and they can always see how they
got from one to the next.

Read `docs/LANGUAGE.md` first. It is the heart of the product and the specification of the math.

Svelte 5 (runes) + TypeScript + Vite. No backend: everything is saved in the browser. It has to
feel right with a mouse on a PC and with a finger and Apple Pencil on an iPad.

```
src/lib/
  math/      the language. Pure TypeScript, no DOM, no Svelte. Fully unit-tested
    ast.ts value.ts world-types.ts     contracts
    parse/   LaTeX and typed text → tree, tree → LaTeX
    num/     values, built-in functions, shapes, linear algebra, numeric calculus
    cas/     exact derivatives, simplification, antiderivatives, solving
    discover/  claims, "looks like ln 2", patterns, shrinking a nudge
    eval/    names → meaning, families, the world that keeps every line consistent
  board/     the infinite board: store, undo, camera, tools, saving
  objects/   one folder per kind of object, plus registry.ts and index.ts
  trail/     how you got here: threads, branching, walking back, time travel
  ui/        chrome shared by everything: toolbar, panels, math field, icons
  theme/     tokens.css (two papers), theme.svelte.ts
```

## Who talks to whom

```
person ─▶ board/tools ─▶ BoardStore ─▶ objects (Svelte components)
                              │
                              ▼  kind.lines(object)
                            Live  ──▶ World (math/eval)
                              │
          objects read  ◀─────┘  live.read(lineId), live.view(lineId)
```

- `BoardStore` owns the data. Objects are immutable JSON; a change replaces the object.
- `Live` (`board/live.svelte.ts`) watches the store, hands every line of math to the `World`, and
  makes the answers reactive.
- An object component gets `object` as a prop, reads math through `live`, and changes itself
  through the store. It never keeps a second copy of its data.
- Adding a kind of object = a type in `board/types.ts` + a folder in `objects/` + one `register`
  call. Nothing else in the app should need to know.

## BoardStore (`board/store.svelte.ts`)

```ts
class BoardStore {
  readonly id: string;
  name: string;                                  // reactive
  readonly order: readonly string[];             // back to front, reactive
  get(id: string): BoardObject | undefined;      // reactive per object: an effect that reads one
                                                 //   object reruns only when that object changes
  list(): BoardObject[];                         // back to front
  readonly loaded: boolean;

  add(draft: Draft | Draft[], how?: { select?: boolean; label?: string }): string[];
  update<T extends BoardObject>(id: string, patch: Partial<T>, label?: string): void;
  remove(ids: string[], label?: string): void;   // also removes threads to them, and what an idea holds
  arrange(ids: string[], to: 'front' | 'back'): void;

  gesture(label: string): Gesture;               // many small changes, one undo step
  undo(): void; redo(): void;
  readonly canUndo: boolean; readonly canRedo: boolean;
  readonly log: Log;                             // everything that ever happened, for time travel

  readonly selection: readonly string[];         // reactive
  select(ids: string[]): void; toggle(id: string): void;
  readonly inside: string | null;                // the object being worked on from inside
  enter(id: string, at?: Point): void; leave(): void;

  tool: ToolName;                                // reactive
  pen: { color: Color; size: number };           // current ink, reactive
  readonly camera: CameraState;
}
interface Gesture {
  update(id: string, patch: object): void; add(d: Draft): string; remove(ids: string[]): void;
  commit(): void; cancel(): void;                // cancel puts everything back
}
/** A finished change. The log is append-only: undo and redo are steps too. */
interface Step { at: number; label: string; changes: Change[] }
interface Change { id: string; before: BoardObject | null; after: BoardObject | null;
                   index?: [before: number | null, after: number | null] }
```

`Draft` is an object without `id`, `idea`, `born` (all optional). The store sets `idea` to the
innermost idea whose box contains the centre of the object, on creation and when a move ends.

There is one `store` for the open board, exported from `board/current.svelte.ts` as `board`
together with `live`. Components import those; they do not receive them through props.

## Live (`board/live.svelte.ts`)

```ts
class Live {
  read(line: string): Reading;                   // reactive
  view(line: string): View[];                    // reactive
  handles(line: string): Handle[];               // reactive
  tokens(line: string): Token[];                 // reactive
  sources(line: string): string[];               // lines this one is built on
  users(line: string): string[];                 // lines built on this one
  whereIs(line: string): string | undefined;     // the object that owns a line
  /** Drag a number. Rewrites the source of the line it lives in, through the store. */
  tune(t: Tune, value: number, gesture?: Gesture): void;
  sweep(line: string, nudge?: string): Sweep | null;
  probe(line: string, given: Record<string, number>): Value | null;
}
```

## The board on screen

`Board.svelte` stacks, back to front: the dotted paper (canvas) → the world layer (one `div` with
`transform: translate() scale()`; ideas, threads as SVG, then every object component) → ink
(canvas) → selection, handles, guides (screen space). Objects outside the screen are not mounted,
but their math still counts.

Objects render inside a `w × h` box in board units and must stay sharp when zoomed: canvases take
their backing resolution from `camera.z * devicePixelRatio` (capped), updated when zooming stops.

## Pointer rules

| | Mouse | Pencil / finger |
| --- | --- | --- |
| Pan | middle drag, space + drag, wheel | one finger once a pencil has been used, two fingers always |
| Zoom | ctrl + wheel, trackpad pinch | pinch |
| Undo / redo | ctrl+Z / ctrl+shift+Z, ctrl+Y | two-finger tap / three-finger tap |
| Menu | right click | long press |

- Pencil writes with the pen tool; a finger never draws once a pencil has been seen (palm!).
- Select tool: click selects, shift-click adds, drag moves, drag on empty board selects a region.
  Double-click on empty board starts a note right there; double-click on an object goes inside,
  and so does a tap with a finger or a pencil on one that is selected.
  Escape goes out, then deselects.
- Inside a plane or a space, dragging and the wheel move *its* view, not the board.
- Anything with `data-grab` handles its own dragging (sliders, points on a curve, numbers).
- Moving and resizing snap to the edges and centres of nearby objects, with a thin guide. Alt
  turns that off.
- Every target is at least 32px with a mouse and 44px on touch (`@media (pointer: coarse)`).

Keys: `V` select, `H` hand, `P` pen, `Y` marker, `E` eraser, `T` text, `M` math, `G` plane,
`I` idea, `A` arrow, `L` line, `R` rectangle, `O` ellipse, `B` branch, `/` or `ctrl+K` everything
else. `ctrl+D` duplicate, `ctrl+A`, `delete`, arrows nudge, `ctrl+C/X/V`, `shift+1` fit everything,
`shift+2` fit selection, `ctrl+0` 100%. Shortcuts never fire while typing.

## Look

Quiet chrome around a loud board. The board is set in Computer Modern (`--font-board`), like the
videos it is inspired by; the chrome is Instrument Sans (`--font-ui`), small and grey, and gets
out of the way. Two papers: night (default) and paper.

- Use only the variables from `theme/tokens.css`. Colour on the board means something (a
  quantity, a curve); chrome is neutral, with `--accent` only for selection and focus.
- Chrome: `--surface`, 1px `--line`, radius `--r-l` for floating bars and `--r-m` inside them,
  `--shadow`. No gradients, no glass, no glow, no emoji, no uppercase labels.
- Icons: `@lucide/svelte`, 18px, stroke 1.75.
- Movement: 120–220ms, only to explain a change. The camera flies in about 450ms.
- Words: sentence case, short, plain. Say what happens ("Delete board"), and in errors what to do
  next. The person may not know the jargon.

## Working on this repository

- Contracts: `math/ast.ts`, `math/value.ts`, `math/world-types.ts`, `board/types.ts`,
  `objects/registry.ts`, and the interfaces above. Do not change them on your own.
- Pure logic lives in `.ts` files with tests in `tests/unit/<area>/*.test.ts` (Vitest). Components
  stay thin.
- Comments explain why, not what. No commented-out code, no TODOs left behind.
- `npm run check` (types), `npm test`, `npm run build`, `npm run e2e`.
- To look at the app: `scripts/stage.mjs` starts it on a free port in a real Chromium and hands you
  the page. Always look at a screenshot before calling something visual finished.
