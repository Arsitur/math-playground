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
  math/      the language. Pure TypeScript, no DOM, no Svelte
    ast.ts value.ts world-types.ts     contracts
    parse/     LaTeX and typed text → tree, tree → LaTeX and text
    eval/      names → meaning, families, and the World that keeps every line consistent
    num/       values, built-in functions, shapes, linear algebra; num/calculus: areas, limits, sums
    cas/       exact math: derivatives, simplification, antiderivatives, solving, proofs
    discover/  is this claim true, and where; "looks like ln 2"; the rule behind a sequence
    net/       small neural networks
    clock.ts pace.ts                   nobody waits for ever
  draw/      pictures of math on a canvas, without knowing what a board is
  board/     the infinite board: store, history, camera, tools, saving
  objects/   one folder per kind of object, plus registry.ts and index.ts
  trail/     how you got here: threads, branches, the way back, time travel, all ideas
  examples/  boards to take apart
  ui/        chrome shared by everything: toolbar, panels, menus; ui/math: the math field and answers
  theme/     tokens.css (two papers), theme.svelte.ts
```

Almost every file begins by saying what it is for. This document is about what no single file
can say.

## Who talks to whom

```
person ─▶ board/tools ─▶ BoardStore ─▶ objects (Svelte components)
                              │
                              ▼  kind.lines(object)
                            Live  ──▶ World (math/eval)
                              │
          objects read  ◀─────┘  live.read(line), live.view(line, axes)
```

- `BoardStore` owns the data. Objects are immutable JSON; a change replaces the object.
- `Live` (`board/live.svelte.ts`) watches the store, hands every line of math to the `World`, and
  makes the answers reactive.
- An object component gets `object` as a prop, reads math through `live`, and changes itself
  through the store. It never keeps a second copy of its data.
- `board/current.svelte.ts` exports the open board as `board` and its math as `live`. Components
  import those; they do not receive them through props.

**To add a kind of object:** its type in `board/types.ts`, a folder in `objects/`, one `register`
call (`objects/registry.ts` says what a kind can bring along), and a line in `objects/index.ts`.
Nothing else in the app should need to know.

**To add a built-in function:** a row in `math/names.ts` (the only list there is: help, spelling
and typing all read it), what it does in `num/builtin/`, and an example of it in
`tests/unit/num/builtins.test.ts`, which fails until there is one. For exact answers also its
slope in `cas/diff.ts`, what is known about it in `cas/fns.ts`, and its area in
`cas/integrate.ts`.

## The board (`board/`)

`BoardStore` is documented where it is written. What to know before:

- `get(id)` is reactive per object: an effect that reads one object runs again only when that
  object changes. `objects` is the same as a plain map, for whoever looks at everything at once.
- `gesture(label)` turns many small changes into one step. Everything that is dragged uses it.
- `log` holds every step there ever was, and undo and redo are steps too. Time travel, "how did I
  get here", and saving are made from it. Playing it from an empty board gives the board.
- An object belongs to the innermost idea whose box contains its centre. The store decides that,
  when it is made and when a move ends.

**On screen.** `Board.svelte` stacks, back to front: the dotted paper (canvas) → ideas, threads and
objects, moved together by one `transform` → ink (canvas) → selection, handles and guides. Objects
render in board units inside a `w × h` box. Canvases (`Canvas.svelte`) take their resolution from
the camera and are painted again when it rests. Only what is near the screen is mounted, a few at a
time while something moves (`mounter.ts`); the math of the others still counts.

**Saving** (`persist.ts`, `vault.ts`). IndexedDB keeps, for each board, a card for the list, its
objects as of some step, and its log in pieces, so that a stroke of the pen writes one small piece.
Two windows with the same board are brought together per object and per key (`merge.ts`). What
comes from a file is not trusted: `validate.ts` and `past.ts` read it, `exchange.ts` puts boards,
histories and pictures into one.

**Boards belong to the address of the page.** That is why the app runs on port 5180, always, both
while it is worked on and when it is finished, and tests on others.

## The language (`math/parse`, `math/eval`)

A line goes through these, and each step only knows what it has to:

1. **Read** (`parse/`): LaTeX or typed text → tokens → a tree. What a name means is not known yet,
   except for which words exist and which letters have a meaning, since `AB = C` depends on it.
   What can be meant in two ways is marked (`maybe`, `brackets`, `apart`) and left open.
2. **Look up** (`eval/scopes.ts`): from the inside out, the same note, the same idea, the ideas
   around it, the open board; among equals the closest one. A name means one thing. The second
   definition of it on a board is a claim about the first.
3. **Read again** (`eval/reread.ts`, `kinds.ts`): now that it is known what everything is, `(f + g)(2)`
   turns out to be a call, `u · A v` a dot product, `f^{-1}(x)` the inverse.
4. **Compile** (`eval/compile.ts`): to functions of a frame of slots, and next to them to JavaScript
   text wherever it is plain arithmetic. That is what makes a sum of 300 000 pieces follow a finger.
   Both must always agree, and `tests/unit/eval/fast.test.ts` checks it.
5. **Say** (`eval/reading.ts`): value, exact form, hint, verdict, remarks.

Three ideas do most of the work:

- **A running quantity is a loop waiting to happen.** With `x = 0 -> 3`, an expression with `x` is a
  *family*: a value for every piece. Its axes are part of the compiled code, and `sum`, `cumsum`,
  `sort` … take them away again. `df` is what `f` changes by over one real step.
- **What does not change is worked out once.** Something that reads no local slot is kept, and so are
  running totals, terms of sequences, partial sums and areas up to a moving end (`Kept` in
  `eval/entry.ts`, cleared together when something it depends on changes).
- **Views, not graphs.** `views.ts` says what there is to see in a line, given the names of the axes:
  curves, strips, fields, maps. An object chooses which of them to show and how. When there is
  nothing to see, `unseen` says why.

`World.set` notes that a line has changed; everything that depends on it is worked out again when
somebody asks. Listeners hear which lines may say something else now.

**Letters without a value** do not make an error but a question. An equation is solved for them
(`unknowns.ts` for vectors and matrices, `cas/solve.ts` for numbers), a rule is tried with numbers,
then with matrices and vectors when the letters look like it (`matrices.ts`), and rules about
functions nobody has written with functions everybody knows (`samples.ts`).

## Never silently wrong

This is the rule everything here is measured by. Better "I cannot tell" than a wrong number.

- **Mistakes and undefined values are two things.** `NaN` means "not defined here" and is drawn as a
  gap. A `MathError` is a sentence for the person who wrote the line. A `NotFound` means that there
  may well be an answer, but nobody found it. Whoever catches one lets everything else pass.
- **What cancels to nothing is nothing** (`num/total.ts`): `0.1 + 0.2 - 0.3` is 0. Sums carry their
  rounding along, and a sine knows how far off its angle may be (`num/angle.ts`).
- **Whoever chooses says so** (`num/choices.ts`). Steps of 0.001 look just like the last digits of a
  number. So `⌊x⌋`, `|x|`, `x < 3` and cases tell which way they went and how close it was. Between
  two different choices a jump is meant; every other jump is rounding.
- **Second opinions.** Short cuts are only taken when something independent agrees: a pattern in the
  terms of a sum with what the terms do far away (`ahead.ts`), an exact form with the number, a
  formula with a few values. `tests/unit/eval/second-opinion.test.ts` does the same from outside.
- **Too large is not infinite** (`eval/endless.ts`, `num/large.ts`). The numbers of a computer end at
  10³⁰⁸. What is beyond is written and compared by its logarithm. ∞ is only said where something
  really has no end.
- **What cannot be seen is said** (`draw/sight.ts`): outside of the window, thinner than a pixel,
  hidden behind something, or drawn only in part.

### Calculus with numbers (`num/calculus/`)

For everything that has no formula.

- `integral.ts` divides the line and looks for where a function has corners, jumps, poles and waves;
  `area.ts` measures one stretch; `digits.ts` finds out where only rounding is left; `scale.ts` how
  large the things are that a function is about; `waves.ts` follows waves that go on for ever.
- An area is as exact as `accuracy.ts` says, and that depends on who asks: inside another area or in
  a picture fewer digits do. `alone(…)` starts afresh, for what is kept and used by others.
  `routine.ts` notices that an inner area always has the same shape, and takes the shortest way.
  `accumulated.ts` puts areas that share almost everything together from pieces.
- `limit.ts` and `walk.ts` go towards a place in steps that halve. The first part of the way that
  already points somewhere decides, because the digits run out later on. Places in between have to
  agree. `derivative.ts` is the same for slopes.
- `series.ts` adds up without an end: patterns (`heading.ts`), what is still to come as an area
  (`rest.ts`), and a look far ahead (`ahead.ts`).

### Exact math (`cas/`)

`read.ts` turns a tree into a normal form (`ex.ts`, `algebra.ts`), `write.ts` turns it back into what a
person would write, and `simplify.ts` looks for what is shortest to read. The normal form writes
`ln x` as `ln |x|`, so `prove.ts` only calls something zero where there is a value at all. Algebra can
explode; `fuel.ts` counts its steps. It never looks at the clock: the same line has the same formula
on every computer.

### Claims (`discover/`)

`judge.ts` asks in this order: is there a proof; do both sides have a value; where do they agree
(`line.ts` walks along the number line, `places.ts` makes a place exact). `rounding.ts` says how much
of a difference may be nothing but rounding, so that identities which lose digits are not called
false. A verdict always says how it knows: by proof, by trying, by value.

## Nobody waits, and nothing freezes

A short line can ask for more than anybody would wait for. Three layers deal with that:

- **The clock** (`math/clock.ts`). `within(ms, run)` gives some work a deadline; loops call `beat()` or
  `tick()`. Work that has missed its deadline has no result, even when somebody on the way caught the
  error. `undisturbed` stops in the middle as soon as the person does something.
- **Late lines** (`eval/world.ts`, `board/late.ts`). A line gets a few dozen milliseconds. What takes
  longer keeps what it said before, marked `late`, and is worked out when nobody does anything.
  While something is dragged there is a `quick` version of everything: fewer digits, no proofs.
- **Pictures bit by bit** (`objects/easel.ts`, `studio.svelte.ts`, `draw/draft.ts`). What cannot be
  drawn in one go is drawn a little in every frame, coarse at first, and everything on the board gets
  its turn. Meanwhile the old picture stands where it belongs now (`carried.ts`). `craft.ts` in
  `plane/` and `space/` says how each kind of view is drawn that way. Single results that take long, in
  tables and cells and on number lines, come through `objects/later.svelte.ts`.

`math/pace.ts` remembers how long something took, so that what was too slow is not tried in every
frame. `Unfinished.svelte` tells the person when a picture is rough, partial, or too slow.

Traps: a verdict or a picture must not depend on how fast the computer is in a way that makes it
wrong, only in how much it says. Tests that need a slow computer set the clock by hand. And never
write `xs.map(f)` with one of these functions: the index becomes a second number.

## Pictures (`draw/`, `objects/plane`, `objects/space`)

- `sample.ts` follows a curve and looks closer where it bends or jumps. `contour.ts` draws equations
  and inequalities, also where two sides only touch (`touching.ts`). `labels.ts` puts names next to
  things without covering others.
- `plane.ts` and `pieces.ts` turn views into something that can be painted at any zoom.
- A space is made without a graphics card (`space/model.ts`, `solid.ts`, `drape.ts`, tested in Node)
  and painted by three.js (`space/card/`). All spaces share one renderer, because a browser allows
  only a few, and each gets its picture on a canvas of its own.
- Planes can share an axis or a scale (`plane/ties.ts`): that is how graphs stay proportional.

## The trail (`trail/`)

Threads say what came from what; showing a line on a plane or in anything else makes one by itself
(`objects/show.ts`). A branch is a copy to try something else, with a note of what is different.
*How did I get here* follows threads, the use of names and the log back to the beginning. The strip
at the bottom plays the whole board from its log. *All ideas* lists everything by idea.

## Examples (`examples/`)

They are written the way a person would type them (`page.ts`), and are drawn anew each time. An
example is not stored until somebody changes it, and then it is a board like any other. Their texts
are our own words.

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
- `board/input.ts` listens on the board itself, before Svelte does. A component that wants to be first
  uses `onpointerdowncapture`. Everything is timed by the event, not by when the page got to it.
- Moving and resizing snap to the edges and centres of nearby objects, with a thin guide. Alt
  turns that off.
- Every target is at least 32px with a mouse and 44px on touch (`@media (pointer: coarse)`).

Keys: `V` select, `H` hand, `P` pen, `Y` marker, `E` eraser, `T` text, `M` math, `G` plane,
`A` arrow, `L` line, `R` rectangle, `O` ellipse, `I` idea, or wrap what is selected in one, `B` branch,
`J` how did I get here, `N` roll again, `shift+I` all ideas, `shift+T` the board through time, `/` or
`ctrl+K` everything else, `?` all keys. `ctrl+D` duplicate, `ctrl+A`, `delete`, arrows nudge,
`ctrl+C/X/V`, `shift+1` fit everything, `shift+2` fit selection, `ctrl+0` 100%. They are registered
with their commands (`ui/commands.ts`) and never fire while typing.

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

## Without a connection

`scripts/offline` writes a service worker with the list of files of each build, and `offline.ts` starts
it, only in the finished page. An address on this computer or with https keeps a copy and opens by
itself; plain http from another device cannot.

## Working on this repository

- Contracts: `math/ast.ts`, `math/value.ts`, `math/world-types.ts`, `board/types.ts`,
  `objects/registry.ts`. A change there touches everything.
- A new version of the file format needs a function in `MIGRATIONS` (`board/persist.ts`): boards from
  last year have to open.
- Pure logic lives in `.ts` files with tests in `tests/unit/<area>/*.test.ts` (Vitest, in Node).
  Components stay thin.
- **Every row of the tables in `LANGUAGE.md` is a test** (`tests/unit/language.test.ts`). To change the
  language, change the row first. `new Sheet(…)` in `tests/unit/eval/sheet.ts` is a board without a
  board: it takes typed lines and answers questions about them.
- `tests/e2e` drives the real app with `Desk` (`desk.ts`), which can look at the board through
  `window.playground`. That exists only while developing.
- Comments explain why, not what. No commented-out code, no TODOs left behind.
- `npm run check` (types), `npm test`, `npm run build`, `npm run e2e`.
- To look at the app: `scripts/stage.mjs` starts it on a free port in a real Chromium and hands you
  the page. Always look at a screenshot before calling something visual finished.
