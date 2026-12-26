# The language of the board

The board is a place where math is alive. You name a quantity, let it run over an
interval, build pieces out of it, add them up, and change your mind at any point.
Everything that depends on what you changed follows.

This page is both the user guide and the specification. Every row in the tables is a test
(`tests/unit/language.test.ts`).

Lines are written in a math editor and stored as LaTeX. Below they are shown the way you
would type them.

---

## 1. Naming things

| You write | It means |
| --- | --- |
| `a = 2` | `a` is a number. You can drag it. |
| `f(x) = x(8 - x)` | `f` is a function |
| `v = (1, 2)` | `v` is a vector (or a point: same thing) |
| `A = [1, 2; 3, 4]` | `A` is a matrix |
| `loss = (y - p)^2` | names can be whole words once they are defined |
| `v_0 = 3`, `x_max = 10` | subscripts are part of the name |
| `a = 1, b = 2` | several definitions on one line |

**Order does not matter.** A line can use something defined below it or in another note.

**Where a name is looked up.** From the inside out: the function's own parameters → the same
note → the same idea → the open board → built-in names. If two places at the same level define
the same name, the one closest on the board wins. So two chapters can each have their own `f`.
What is inside of an idea counts only there: a line outside says in which idea a name has its
value, and offers to write the same definition here as well.

**An input reaches into everything the function uses.** With `q = x^2` and `f(x) = x + q`,
`f(3)` is 3 + 9 and `f'(3)` is 7: inside of `f` there is only one `x`. The same goes for the
`x` of a sum, an integral or a slope: `int_0^3 q dx` is 9. Only `∂` stops at the first
definition, because it holds everything else fixed.

**Defining twice in one note is a claim, not an error.** The first line defines, the next
ones are checked against it (see §7). That is how a derivation checks itself. `f(x) = …` with
the `x` of the first line is about every `x`; `f(φ) = φ` with a `φ` that has a value is about
that one.

**The axes of a plane have names too.** On axes `t` and `s`, `t^2` is a curve and `s < 2` a
region. When there is a function `s`, then `s(t)` and `s'(t)` are still about it.

**Letters next to each other** are multiplied: `ab` is `a` times `b`. On the left of an equals
sign `ab = 5` gives something the name `ab`, except where it can only be about a product:

| You write | It means |
| --- | --- |
| `ab = 5` with `a = 2`, `b = 3` | a claim about `a` times `b`: false, it is 6 |
| `ab = ba`, `Av = λv` | about both letters, because they stand on their own on the other side |
| `Ax = b` with a matrix `A` | an equation for `x` |
| `AB = B - A`, `AB = segment(A, B)` | a name for what lies between two points |

**`d`, `e` and `i` are letters like any other** where a line goes through the alphabet: in
`[a, b; c, d]`, in `(ax + by, cx + dy)`, in a matrix from `a` to `i`. Everywhere else `dy` is a
nudge, and `e` and `i` are the numbers they always are.

**Functions are made of functions.** `f + g`, `f g`, `f'`, `|f|` and `f(g)` are functions again, so
`(f g)'(2)` has a value and `h = f + g` can be called. Where only a number makes sense, as in
`int_0^1 f dx`, `lim_{x->2} f` or `f dx`, a function means its value `f(x)`.

**What the board already knows can be defined all the same.** `relu(x) = max(0, x)` is "the same as
the built-in relu", and `relu(x) = 2max(0, x)` replaces it. Only what has a sign of its own, like
`sin x`, stays what it is everywhere: `sin x = x` is a claim.

---

## 2. Running quantities

This is the heart of it.

| You write | It means |
| --- | --- |
| `x = 0 -> 3` | `x` runs from 0 to 3 |
| `dx = 0.001` | the step of `x`. A real number you can drag, not a symbol |
| `n = 1 -> 10` | `n` counts 1, 2, … 10 |
| `x in [0, 3]` | same as `x = 0 -> 3` |

- The step of a running quantity `x` is the quantity called `dx`. If there is no `dx`, the
  interval is cut into 100 pieces and `dx` means that step.
- `x` takes the **left edge of every piece**: `0, dx, 2dx, … 3 - dx`. With `dx = 0.001` there
  are exactly 3000 pieces and together they cover the interval.
- If `dx` does not divide the interval evenly, only whole pieces are used and the line says how
  much is left over.
- Counting names (`i j k l m n`) with whole endpoints and no step of their own count by 1 and
  **include both ends**.
- An interval can go down: `x = 3 -> 0`.

**Anything that mentions a running quantity becomes a whole family**, one member per piece.

| Given `x = 0 -> 3`, `dx = 0.5` | Value |
| --- | --- |
| `x` | 0, 0.5, 1, 1.5, 2, 2.5 |
| `x^2` | 0, 0.25, 1, 2.25, 4, 6.25 |
| `x^2 dx` | 0, 0.125, 0.5, 1.125, 2, 3.125 |

Two running quantities make a grid: with `x = 0 -> 2` and `y = 0 -> 1`, `x y dx dy` has one
member for every pair.

---

## 3. Adding up

| You write | It means |
| --- | --- |
| `sum x^2 dx` | add over everything that runs |
| `sum_x x y dx` | add over `x` only; still a family over `y` |
| `sum_{x < 2} x^2 dx` | add only the pieces where the condition holds |
| `sum_{n=1}^{10} n^2` | the usual meaning; `n` lives only inside |
| `sum_{n=0}^{oo} 1/n!` | infinite sums are followed until they settle |
| `prod_{k=1}^{5} k` | the same for products |

`sum` takes the product that follows it: `sum x dx + 1` is `(sum x dx) + 1`.

| Expression | Value |
| --- | --- |
| `x = 0 -> 3`, `dx = 0.001`, `sum x^2 dx` | 8.9955005 |
| `r = 0 -> 3`, `dr = 0.1`, `sum 2 pi r dr` | 27.331856 |
| `t = 0 -> 8`, `dt = 0.25`, `sum t(8-t) dt` | 85.25 |
| `sum_{n=1}^{10} n^2` | 385 |
| `sum_{n=0}^{oo} 1/n!` | 2.718281828459045 |

`s(T) = sum_{t < T} v(t) dt` is a perfectly good function: the distance travelled up to `T`,
built out of pieces.

These also collapse a family (or a list) into one value: `mean`, `max`, `min`, `count`,
`median`, `std`, `var`. With `x = 0 -> pi`, `dx = 0.01`, `mean(sin x)` is about 2/π.

These turn a family into another family of the same length: `cumsum` (running total), `diff`
(change to the next member).

And these take everything that runs as one list, or the list they are given: `sort`, `reverse`,
`shuffle` and `hist(c_j, 20)`, which says how many values fall in each of 20 equal bins. On a plane
a histogram stands over the values it has counted.

---

## 4. Nudges are real

`dx` is not a mysterious symbol here. It is a small, concrete number.

**`d` in front of a name is the actual change in that quantity when everything that has a
nudge is nudged.**

| Given | You write | Value |
| --- | --- | --- |
| `f(x) = x^2`, `x = 3`, `dx = 0.01` | `df` | 0.0601 (exactly `f(3.01) - f(3)`) |
| same | `df/dx` | 6.01 |
| same | `f'(x)` | 6 |
| same | `2x dx` | 0.06 |
| `s = x^2 + y^2`, `x = 3`, `y = 4`, `dx = -0.02`, `dy = -0.01` | `ds` | -0.1995 |
| same | `2x dx + 2y dy` | -0.2 |

- `df/dx` uses the concrete nudge when `dx` has a value, and says so. If there is no `dx`
  anywhere, it means the derivative.
- `ddf` is the change of the change. `d(x^2)` is the change of any expression.
- The change is also written out, so the pieces can be seen: with `f(x) = x^2`, `df` is
  `2x dx + dx^2` and `df/dx` is `2x + dx`. With `A = w h`, `dA` is `w dh + h dw + dw dh`.
- `dx = 0.1` gives `x` a nudge, because `x` is free. How much something moves that is made of
  others follows from them, so `df = 2x dx` is a claim about `f` (section 7), not a definition.
- `dz/dy` with `y = x^2` and a `dx` uses the change in `y` that `dx` causes. That is why
  `dz/dx = dz/dy dy/dx` is simply true.
- `f'(x)`, `d/dx (…)`, `∂f/∂x`, `int` and `lim` are always the exact thing: what the ratio or
  the sum **approaches**.

| Expression | Value |
| --- | --- |
| `d/dx x^3` | `3x^2` (as a formula, when `x` has no value) |
| `f(x) = x(8 - x)`, `f'(1)` | 6 |
| `f(x) = sin x`, `f''(0)` | 0 |
| `int_0^8 t(8 - t) dt` | 256/3 ≈ 85.3333 |
| `int_1^7 t(8 - t) dt` | 78 |
| `int_0^oo e^(-x) dx` | 1 |
| `int x^2 dx` | `x^3/3 + C` |
| `lim_{h->0} ((2+h)^3 - 2^3)/h` | 12 |
| `lim_{x->1} sin(pi x)/(x^2 - 1)` | -π/2 |
| `grad f(1, 2)` with `f(x,y) = x^2 y` | (4, 1) |
| `grad L((1, 2))` with `L(w) = w . w + 3 w_1` | (5, 4): one slope for each entry of `w` |
| `grad L(W)` with `L(M) = \|M (1, 2) - (0, 1)\|^2` and `W = [1, 2; 3, 4]` | `[10, 20; 20, 40]`: a matrix has slopes in its own shape |
| `∂F/∂v ((1, 0))` with `F(v) = (v_1^2 v_2, 5 v_1)` | `[0, 1; 5, 0]`: how each number moves with each entry |

**Where it is heading.** When the algebra can show what a limit, an area or a sum comes to, the
line says it exactly, also with names in it that have no value. Otherwise it is followed as far as
it takes, and when it is not heading anywhere, it is undefined.

| Expression | Value |
| --- | --- |
| `lim_{h->0} (sin(x+h) - sin x)/h` | `cos x` |
| `lim_{n->oo} (1 + a/n)^n` | `e^a`, and with `a = 1` it is e |
| `sum_{n=0}^oo x^n/n!` | `e^x` |
| `lim_{x->0} a/x` | nothing to say: it depends on the side |
| `lim_{n->oo} sin(pi n)` | 0: `n` counts, so only whole numbers matter |
| `lim_{x->oo} sin(pi x)`, `lim_{n->oo} (-1)^n` | undefined |
| `lim_{n->oo} sum_{k=1}^n 1/k^2` | π²/6, the same as `sum_{k=1}^oo 1/k^2` |
| `int_1^oo 1/x dx`, `int_0^oo (sin x)^2 dx` | ∞: the area grows without end |
| `int_0^oo sin x dx` | undefined: it goes up and down for ever |
| `int_{-1}^1 1/x dx` | undefined: ∞ on one side and -∞ on the other |
| `int_0^oo (sin x)/x dx` | π/2: up and down as well, but less and less |

**Somewhere in particular.** What stands in brackets after a slope is where to look, and a bar
says it for any expression. With something above it, a bar says how much grows in between.

| Given | You write | Value |
| --- | --- | --- |
| `f(x, y) = x^2 y` | `∂f/∂x (1, 2)` | 4 |
| same | `∂_x f(1, 2)` | 4: the place does not move with `x` |
| `g(t) = t^3` | `dg/dt(2)` | 12, or 12.61 with `dt = 0.1` |
| same | `dg/dt|_{t=2}`, `dg/dt|_2` | the same |
| `y = x^2` | `dy/dx|_{x=3}` | 6 |
| | `d/dx x^2|_{x=3}` | 6: first the slope, then the place |
| | `x^3/3|_0^3`, `[x^3/3]_0^3` | 9 |
| | `-e^(-x)|_0^oo` | 1: far away, it is where it is heading |

- Without a name under the bar, the value goes to the one thing that can change. When there are
  several the line asks which one: `x y|_{x=2}`.
- `x^3/3 + x|_0^3` does not say what the bar belongs to, so the line asks for brackets.
- `dg/dx` with `g(t) = t^3` is a mistake and not zero, unless `t` depends on `x`.

**Let something go somewhere.** `dx -> 0` on a line of its own is an action: press play and
`dx` shrinks while everything that depends on it follows.

---

## 5. Building shapes out of pieces

Shapes are values like any other. They run, they add up, they can be moved and measured. They
appear when you put the line on a plane.

| Shape | |
| --- | --- |
| `(x, y)` or `point(x, y)` | a point |
| `segment(P, Q)` `line(P, Q)` `ray(P, Q)` `arrow(P, Q)` | |
| `rect(x, y, w, h)` | lower-left corner, width, height (either may be negative) |
| `polygon(P, Q, R, …)` `path(P, Q, …)` | closed / open |
| `circle(C, r)` `disk(C, r)` `ring(C, r, dr)` | outline / filled / the band between `r` and `r + dr` |
| `arc(C, r, a, b)` `sector(C, r, a, b)` | angles in radians |
| `label("text", P)` `brace(P, Q, "text")` `angle(P, O, Q)` | annotations |
| `box(P, w, h, d)` `ball(C, r)` | in space |

| Do something with them | |
| --- | --- |
| `area(S)` `length(S)` `center(S)` | measure |
| `move(S, v)` `rotate(S, a)` `rotate(S, a, C)` `scale(S, k)` | |
| `A S` or `apply(f, S)` | push a shape through a matrix or a function |
| `morph(S, T, t)` | `S` at `t = 0`, `T` at `t = 1`, and everything in between |

The area of a circle, by hand:

```
r = 0 -> 3,  dr = 0.1
ring((0,0), r, dr)                                   30 rings
rect(r, 0, dr, 2 pi r)                               the same rings, straightened
morph(ring((0,0), r, dr), rect(r, 0, dr, 2 pi r), t) drag t and watch
sum 2 pi r dr                                        27.33, and 9π as dr -> 0
```

---

## 6. Sequences

| You write | It means |
| --- | --- |
| `a_n = 1/n^2` | a formula for every `n` |
| `x_0 = 1`, `x_{n+1} = 1 + 1/x_n` | each one from the one before |
| `w_0 = (3, 2)`, `w_{n+1} = w_n - 0.1 grad L(w_n)` | gradient descent |
| `x_{n+1} = x_n + v_n dt`, `v_{n+1} = v_n - sin(x_n) dt` | two that are built from each other: the place and the speed of a swing |
| `F_n = {n < 2: n, F_{n-1} + F_{n-2}}` | a rule that says itself how it begins |
| `w_{n,1}`, `(w_n)_1` | the first number in `w_n` |

`x_5` is the sixth value; `x_n` with `n = 0 -> 20` is a family. `x_20` for the second row is
1.618033985, the golden ratio showing up on its own. When something to begin with is missing, the
board says which line to add.

**Without an `n` on the board** a sequence is counted from where it can begin: `a_n = 1/n` from 1,
and `x_n` of the second row from 0. The line shows how it begins, and a plane as many dots as fit
on it. What ends says where: with `P = (4, 5, 6, 7)`, `a_n = P_n` is undefined after `a_4`.

---

## 7. Claims

An equation that is not a definition is a claim, and the board checks it.

| You write | The board says |
| --- | --- |
| `(a + b)^2 = a^2 + 2 a b + b^2` | always true |
| `(a + b)^2 = a^2 + b^2` | not always: with `a = 1`, `b = 1` it is 4 and 2 |
| `x^2 = 4` | true for `x = -2`, `x = 2` |
| `x^2 = -1` | never true for real `x` |
| `sin(x)^2 + cos(x)^2 = 1` | always true |
| `sum_{k=1}^{n} k = n(n+1)/2` with `n = 1 -> 50` | true for all 50 |
| `2 + 2 = 5` | false: 4 and 5, off by 1 |
| `a = b = c` | each `=` is checked |
| `sum 2 pi r dr = 9 pi` with `r = 0 -> 3`, `dr = 0.1` | off by 0.942, and equal as `dr → 0` |
| `df = 2x dx` with `f(x) = x^2`, `x = 3`, `dx = 0.01` | off by 0.0001, which shrinks faster than `dx` |
| `d(x^2) = 2x dx`, nothing else given | true, ignoring what shrinks faster than `dx` |
| `d(x y) = x dy` | always true, with `x` held still |

"Always true" means it held at many points chosen to break it, or that the two sides reduce to
the same expression. The board says which of the two it was. When every single try takes long, it
stops sooner and says "no solution found yet, this takes long", which is not the same as never.
Where a claim begins or stops to be true can often only be followed to a few digits. Then it is
"true for about 0 < x < 2π".

**A capital letter without a value may be a matrix**, and `u`, `v`, `w` may be vectors. What holds
for numbers is tried with those as well, in the plane and in space.

| You write | The board says |
| --- | --- |
| `A B = B A` | true for numbers, but not for matrices |
| `(A B)^T = B^T A^T` | true for all matrices tried |
| `A^2 = -I` | never true for numbers, but for some matrices, like `A = [0, -1; 1, 0]` |
| `u . (u xx v) = 0` | true for vectors in space, but not for vectors in the plane |
| `det(A) = A_{11} A_{22} - A_{12} A_{21}` | true for 2 × 2 matrices, but not for 3 × 3 matrices |

**A function nobody has written stands for any function.** Rules that can be proven are, the
others are tried with functions everybody knows.

| You write | The board says |
| --- | --- |
| `(f g)' = f' g + f g'` | always true |
| `(f g)' = f' g'` | not always: with `x²` and `x³` it is 5 and 6 at `x = 1` |
| `f' = f` | true for some functions, like `f(x) = e^x`, but not for `f(x) = x²` |
| `f(a b) = f(a) + f(b)` | true for some functions, like `f(x) = ln x`, but not for `f(x) = x²` |

**Equations are solved**, also those for vectors, matrices and the numbers in front of them.

| Given | You write | The board says |
| --- | --- | --- |
| `A = [2, 1; 1, 3]`, `b = (3, 4)` | `A x = b` | true for `x = (1, 1)` |
| `B = [1, 2; 2, 4]` | `B v = λ v` | true for `λ = 5` with `v` along (1, 2), `λ = 0` with `v` along (2, −1) |
| same | `B x = (1, 3)` | no `x` can make this true |
| | `x (1, 3) + y (2, 4) = (5, 11)` | true for `x = 1`, `y = 2` |

---

## 8. Vectors, matrices, lists

| Expression | Value |
| --- | --- |
| `(1,2) + (3,4)` | (4, 6) |
| `(1,2) . (3,4)` (`\cdot`) | 11 |
| `(1,0,0) xx (0,1,0)` (`\times`) | (0, 0, 1) |
| `[1,2;3,4] (1,1)` | (3, 7) |
| `[1,2;3,4][0,1;1,0]` | [2, 1; 4, 3] |
| `det [1,2;3,4]` | -2 |
| `[1,2;3,4]^-1` | [-2, 1; 1.5, -0.5] |
| `A^T` | transpose |
| `\|v\|` | length |
| `v_1`, `A_{12}` | entries, counted from 1: row 1, column 2 |
| `sum_k A_{1k} B_{k2}` | what stands in row 1, column 2 of `A B` |
| `[1, 4, 9]` | a list |
| `[1 ... 5]`, `[0, 0.5 ... 2]` | lists that count, both ends included |
| `[1,2,3] + 1` | lists work member by member: [2, 3, 4] |
| `relu(v)`, `sin(v)` | functions of a number act on every entry |
| `softmax(v)` | over the whole vector |
| `eigenvalues(A)`, `eigenvectors(A)`, `eig(A)`, `tr(A)` | `eig` and `tr` are short for `eigenvalues` and `trace` |
| `svd(A)` | a list of three matrices `U`, `S`, `V` with `A = U S V^T` |
| `reshape(v, 2, 3)` | the same numbers row by row, 2 by 3 |

A function of several numbers accepts a vector: if `L(x, y)` then `L(w)` works for `w = (3, 2)`.

**Matrices can be made of letters.** With `M = [a, b; c, d]`, `det M` is `ad - bc`, and `M^-1`,
`M^2` and `M (x, y)` are written out as well. `v = (v_1, v_2)` names the entries, so `v . v` is
`v_1^2 + v_2^2`. Next to a `v` that has a value, `v_1 = 5` is a claim about it.

---

## 9. Everything else

| You write | It means |
| --- | --- |
| `{x < 0: -x, x}` | cases (also the big brace) |
| `f(x) {0 < x < 3}` | only where the condition holds |
| `x \|-> x^2` | a function without a name |
| `\|x\|` | size: absolute value, length of a vector, determinant of a matrix |
| `x^2 (6 - x)`, `x (6 - x)^2` | products, because `x` is a number |
| `f^2(x)`, `sin^2 x` | `f(x)` squared, because `f` is a function |
| `f^(-1)(x)`, `sin^(-1) x` | what undoes `f`: the input for which `f` is `x`. The one closest to 0 when there are several, so 3 for `x^2` at 9. `1/f(x)` is `f(x)^(-1)` |
| `n!`, `5%`, `90°`, `a mod b`, `mod(a, b)` | |
| `random()`, `random(100)`, `normal(100)` | stays put until you roll again |
| `random(3, 4)`, `normal(3, 4)` | a matrix of them, 3 by 4. Up to a million numbers |
| `i` | the imaginary unit unless you define `i`. `e^(i pi) = -1` |

Random numbers are rolled again with the dice next to them, or all at once with the key `N`.
Everything made of them follows, and nothing else changes.

---

## 10. On a plane and in space

Nothing is drawn until somebody puts a line on a plane or in space. Then it is drawn as what it is:

| On a plane | What is drawn |
| --- | --- |
| `f(x) = x^2`, `y = x^2`, or only `x^2` | a curve |
| `x = y^2`, `x = 3` | a curve as well, but along `y` |
| `f(x) dx` with a running `x` | a strip for every piece |
| `int_0^3 f(x) dx` | the area under the curve |
| `a_n = 1/n` | a dot for every `n` |
| `(1, 2)` | a point, which can be dragged |
| `(cos t, sin t)`, `r = 1 + cos theta` | the way of a point |
| `F(x, y) = (-y, x)` | an arrow at every place |
| `dy/dx = x - y` | the slope at every place |
| `g(x, y) = x y` | how high it is, as a colour. In space it is a surface |
| `A = [0, -1; 1, 0]` | how it moves the plane |

What is typed on a plane stands on its own: there, `x` and `y` are its axes, whatever they are on
the rest of the board. When the name of an axis is a number on the board, a line is drawn for all the
other numbers it could be. With `w = 0.9` and `a = w^2`, a plane of `w` and `a` shows the parabola.

**An equation is drawn where it holds**, also where that is less than a line, or more:

| You write | What is drawn |
| --- | --- |
| `x^2 + y^2 = 4` | a circle |
| `(x - y)^2 = 0` | a line, although neither side is ever the smaller one |
| `x^2 + y^2 = 0` | a single point |
| `\|x + y\| = \|x\| + \|y\|` | two whole quarters of the plane, where `x` and `y` have the same sign |
| `x^2 + y^2 = -1` | nothing, and the line says that no solutions were found |
| `x^2 + y^2 < 4` | a disk. Its edge does not belong to it, so it is dashed |
| `x^2 + y^2 <= 4` | the same disk with its edge |

**What is there but cannot be seen says so.** "Out of sight." comes with a button that shows it, and
"Seen from above" is for what has a third coordinate on a plane that has only two.

**What takes long is drawn bit by bit**, roughly at first. The board goes on meanwhile, and the
drawing says so when it stays rough.

---

## 11. What happens when something is missing

A name that has no value is not an error. The line stays open, and if it can be simplified
as a formula, it is (`d/dx x^3` gives `3x^2`). The board suggests giving the name a value or
letting it run.

A drawing never stays empty without a word. What cannot be worked out anywhere on it says why
(`sort(x)` on a plane, where `x` is a number), and so does what has no place there: a function of
three numbers on two axes, or one that gives a matrix.

**Numbers that are no ordinary number** are told apart:

| Expression | |
| --- | --- |
| `1/0`, `ln 0`, `tan(pi/2)` | not defined. So is everything built on them |
| `0.1 + 0.2 - 0.3` | 0. What rounding leaves behind when numbers cancel is not an answer |
| `int_0^10 ((x+1)^2 - x^2 - 2x - 1) dx` | 0 for the same reason, wherever in it something cancels |
| `lim_{x->0} 1/x^2`, `sum_{n=1}^oo 1/n` | ∞: it grows without end |
| `200!` | 7.886579 × 10^374, which is only too large for a computer's numbers |
| `2000! > 2^2000` | true, although both are |

**A line that takes long does not hold up the others.** It is worked out while nobody does anything.
Until then it says `…`, or what it said before, only paler, and so does everything built on it.

**What takes too long says so.** Four areas inside each other can take longer than anybody would
wait. After a few seconds the line says "This takes too long to work out." and gives no number at
all, rather than one that is only half worked out. The rest of the board goes on.

**What nobody can tell says so too.** Better no number than a wrong one:

| Expression | What the line says |
| --- | --- |
| `sum_{n=3}^oo 1/(n ln(n) ln(ln(n))^2)` | "This settles too slowly to tell where it ends." |
| `int_0^1 sin(100000 x)^2 dx` | "There are too many waves or steps in there to measure this area." |
| `lim_{n->oo} (n!)^(1/n)/n` | "There are no values far enough out to tell where this goes." |
