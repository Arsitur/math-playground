/**
 * Which values of a function are nothing but rounding.
 *
 * In (x + 1)² - x² - 2x - 1 everything cancels except for the last digits, and in 1/x - ln(1 + 1/x)
 * nearly everything does once x is large. What is left there jumps about from one place to the
 * next, and adding it up further and further out gives more and more of nothing.
 */

type Fn = (x: number) => number;

const EPS = Number.EPSILON;

/**
 * Steps in which to look at the last digits next to x. Not from one number to the very next: close
 * to 0 the cosine is the same for a hundred of them. `grain`: how far off x is itself, as a part of
 * it. `most`: not more than that.
 */
export function closeBy(x: number, grain: number, most: number): number {
  const least = Math.max(EPS, grain) * Math.abs(x);
  return Math.max(2 * least, Math.min(2 ** 17 * least, most));
}

/** By how much f jumps about, in some steps from x on. */
export function jitter(f: Fn, x: number, step: number): number {
  const y = Array.from({ length: 7 }, (_, k) => f(x + k * step));
  let off = 0;
  // of anything smooth nothing is left in the fourth difference
  for (let k = 4; k < 7; k++) off += Math.abs(y[k - 4] - 4 * y[k - 3] + 6 * y[k - 2] - 4 * y[k - 1] + y[k]);
  // when every value is off by about 1, it is about 6.7
  return off / 20;
}

/** Whether the value at a place, further out than all places before, is only rounding. */
export type Doubt = (u: number) => boolean;

/** Of the size of a value, what has to change close by for it to be nothing but rounding. */
const PART = 0.1;

/**
 * For the way to infinity (`isAway`), or to a singular point at distance 1/u, where g is f/u².
 *
 * Where the digits have run out once, nothing smaller than that can be trusted any more:
 * ln(1 + x) - ln x becomes exactly 0 in the end, and with it ln(1 + x) - ln x - 1/x becomes -1/x.
 * And nothing at all once x + 1 is the same as x.
 */
export function doubter(g: Fn, grain: number, isAway: boolean): Doubt {
  let least = 0;
  return (u) => {
    const step = closeBy(u, 2 * u * grain, 1e-4 * u);
    const y = Array.from({ length: 7 }, (_, k) => g(u + k * step));
    const size = Math.max(...y.map(Math.abs));
    // rounded to the singular point itself
    if (size === Infinity) return !isAway;
    const height = isAway ? size : size * u * u;
    // next to a singular point it is the place itself that has only a few digits left
    const much = (PART + 16 * u * grain) * size;
    if (y.some((value, k) => k > 0 && Math.abs(value - y[k - 1]) >= much) || isStair(g, u, much)) {
      least = Math.max(least, height);
      return true;
    }
    return height <= 2 * least || (isAway && least > 0 && u > 2 ** 50);
  };
}

/**
 * Whether g goes up and down in stairs next to u, like 1 + 1/u - 1 does: between two numbers that
 * are next to each other, at a place that nobody would have typed. `much`: smaller ones do not count.
 */
function isStair(g: Fn, u: number, much: number): boolean {
  let [l, r, most] = [u, u, 0];
  let [x, y] = [u, g(u)];
  for (let k = 1; k < 9; k++) {
    const next = u * (1 + 0.0071 * k);
    const value = g(next);
    if (Math.abs(value - y) > most) [l, r, most] = [x, next, Math.abs(value - y)];
    [x, y] = [next, value];
  }
  if (!(most >= much) || most === Infinity) return false;
  let [yl, yr] = [g(l), g(r)];
  for (let k = 0; k < 60; k++) {
    const m = l + (r - l) / 2;
    if (m <= l || m >= r) break;
    const value = g(m);
    if (Math.abs(value - yl) > Math.abs(yr - value)) [r, yr] = [m, value];
    else [l, yl] = [m, value];
  }
  return Math.abs(yr - yl) >= most / 5 && !(r < 2 ** 50 && isSimple(r));
}

/** Where ⌊x⌋ or ⌊3x⌋ could jump. */
const isSimple = (x: number): boolean => [1, 3, 4, 5, 7, 9, 11].some((k) => Number.isInteger(k * x));
