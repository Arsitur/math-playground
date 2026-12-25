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
npm start
```

That opens <http://localhost:5180>. The browser keeps a copy of the app, so next time the address
works even when nothing is running. Chrome and Edge can also install it, from the right end of the
address bar, and then it has a window of its own.

### On a tablet

Run `npm run tablet` on the computer, and open the address it shows behind *Tablet* on the tablet,
in the same network. Windows asks once whether Node.js may do that. On an iPad, *Share → Add to Home
Screen* gives the board the whole screen. Do this first and write afterwards: what is on the home
screen keeps boards of its own, apart from those in Safari.

This way the computer has to be on. With [Tailscale](https://tailscale.com) on both devices,
`tailscale serve --bg 5180` gives the app an https address of your own, and from there the iPad keeps
a copy as well and opens it anywhere.

### Where the boards are

In the browser, on the device where they were made, and nowhere else. The page *Boards* can export
all of them as one file, to keep somewhere safe or to take to another device; *Import* reads it
there. What is in the file is everything, also how each board came to be.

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
npm run dev       # at the same address, and follows every change
npm run check     # types
npm test          # the math and everything else that needs no browser
npm run e2e       # in a real browser; the first time after: npx playwright install chromium
npm run build     # the finished page, in dist/
```
