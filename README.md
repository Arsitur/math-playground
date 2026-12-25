# Math playground

An endless board where the math is alive.

Write `dt = 0.5` and `t = 0 -> 8`, and `t` really runs from 0 to 8 in steps of `dt`. Write
`sum v(t) dt` under it, and thin strips are added up. Put them on a plane if you want to see them.
Then make the step smaller, and everything that depends on it follows.

![How far did the car go? A note with live formulas, and the strips under a curve](docs/pictures/distance.png)

Nothing appears that you did not ask for. You name quantities, build something out of them, and
the board tells you what comes out, whether a claim holds, and where it breaks.

## What it can do

- **Small steps are real numbers.** `df` is what `f` really changes by, `df/dx` is that ratio with
  the step you chose, and `f'` is where it is going. Compare them.
- **Everything is connected.** Drag a number, a point or the tip of an arrow, and all lines that
  use it change with it. Names can have colours, and keep them wherever they are used.
- **Claims are checked.** `(a + b)^2 = a^2 + b^2` is false, and you get numbers that show it. When
  something is only true in the end, the board says how fast it gets there.
- **Any line can be seen**: on a plane, in space, as number lines, as a table, as coloured cells.
  Planes can share an axis, so that their graphs stay proportional.
- **Linear algebra and calculus**: vectors, matrices that move the plane, eigenvectors, gradients,
  slopes, areas, limits, series, sequences, complex numbers, chance.
- **Learning machines**: networks whose every weight can be pulled, and which can be used in formulas
  like any other function.
- **All ideas in one place**, with threads between them that say what came from what. Walk back
  through how you got somewhere, or play the whole board from the beginning.
- **Pen, marker, text, pictures**, for the mouse, for fingers and for a pencil.

| | |
| --- | --- |
| ![A network that has learned to tell two kinds of points apart](docs/pictures/network.png) | ![A sound wound around a circle](docs/pictures/winding.png) |
| ![A matrix moves the plane](docs/pictures/matrix.png) | ![The page of examples](docs/pictures/examples.png) |

There are 42 examples to take apart, from the area of a circle to how the words of a sentence look
at each other. They stay out of the way until you open one, and become a board of your own as soon
as you change something.

## Start it

You need [Node.js](https://nodejs.org) 22 or newer.

```
npm install
npm run dev
```

Then open <http://localhost:5180>.

For a tablet in the same network, run `npm run dev:lan` and open the address it shows there. On an
iPad, "Add to Home Screen" gives it the whole screen.

Boards are stored in the browser, on this device only. *Board menu → Export board* makes a file of
one, for a copy somewhere safe or for another device.

## First steps

Double-click anywhere and write. Math is typed the way one would say it:

| Typed | Becomes |
| --- | --- |
| `1/2`, `x^2`, `sqrt(x)`, `pi` | a fraction, a power, a root, π |
| `x = 0 -> 3` | `x` runs from 0 to 3 |
| `sum_{n=1}^infinity 1/n^2` | a sum with its bounds, and what it comes to |
| `int_0^3 x^2 dx` | an integral, exactly |
| `f(x) = x^2`, then `f'(3)`, `df/dx` | a function, its slope, and what one step gives |
| `v = (2, 1)`, `A = [1, 2; 0, 1]`, `A v` | a vector, a matrix, and where the one sends the other |

`/` finds everything that can be done, and `?` shows all keys. What the board understands is written
down in [docs/LANGUAGE.md](docs/LANGUAGE.md), and every row there is a test.

## For whoever wants to change it

Svelte 5, TypeScript and Vite, without a server. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) says
what is where.

```
npm run check     # types
npm test          # the math and everything else that needs no browser
npm run e2e       # in a real browser; the first time after: npx playwright install chromium
npm run build     # the finished page, in dist/
```
