/**
 * Which values of a function are nothing but rounding.
 *
 * In (x + 1)² - x² - 2x - 1 everything cancels except for the last digits, and in 1/x - ln(1 + 1/x)
 * nearly everything does once x is large. What is left there jumps about from one place to the
 * next, and adding it up further and further out gives more and more of nothing.
 */

import { unfolded } from '../choices';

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
  let [p, q, r, s] = [f(x), f(x + step), f(x + 2 * step), f(x + 3 * step)];
  let off = 0;
  for (let k = 4; k < 7; k++) {
    const t = f(x + k * step);
    // of anything smooth nothing is left in the fourth difference
    off += Math.abs(p - 4 * q + 6 * r - 4 * s + t);
    [p, q, r, s] = [q, r, s, t];
  }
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
 * And nothing at all once x + 1 is the same as x, or as 1. Before that (e^x - 1 - x)/x² goes up and
 * down in ever larger stairs, and most places are between two of them.
 */
export function doubter(g: Fn, grain: number, isAway: boolean): Doubt {
  let least = 0;
  let latest = 0;
  return (u) => {
    const step = closeBy(u, 2 * u * grain, 1e-4 * u);
    const y = Array.from({ length: 7 }, (_, k) => g(u + k * step));
    const size = Math.max(...y.map(Math.abs));
    // rounded to the singular point itself
    if (size === Infinity) return !isAway;
    if (size < NOTHING) return least > 0 || ranOut(g, u);
    const height = isAway ? size : size * u * u;
    // next to a singular point it is the place itself that has only a few digits left
    const much = (PART + 16 * u * grain) * size;
    if (isUneven(y, much) || isStair(g, u, much)) {
      least = Math.max(least, height);
      latest = u;
      return true;
    }
    return height <= 2 * least || (least > 0 && u > 2 ** 50) || (!isAway && u < 16 * latest);
  };
}

/**
 * Whether some values change by `much` from one to the next, and not as something does that comes
 * from 0 or goes there, like x - ⌊x⌋ does at every whole number.
 */
function isUneven(y: readonly number[], much: number): boolean {
  let [most, off] = [0, 0];
  for (let k = 1; k < y.length; k++) most = Math.max(most, Math.abs(y[k] - y[k - 1]));
  if (most < much) return false;
  for (let k = 4; k < y.length; k++) off += Math.abs(y[k - 4] - 4 * y[k - 3] + 6 * y[k - 2] - 4 * y[k - 1] + y[k]);
  return off > 0.1 * most;
}

/** Smaller numbers than this have only a few digits, or none at all. */
const NOTHING = 1e-290;
/** Further out than that, most powers are too large for the computer. */
export const FARTHEST = 2 ** 100;

const isThere = (y: number): boolean => Math.abs(y) >= NOTHING;

/** The last place before u where there is something, and the first one where there is not. */
function endBefore(g: Fn, u: number, is = isThere): readonly [some: number, none: number] {
  const isSome = (x: number) => is(g(x));
  let some = u / 2;
  while (some > 0 && !isSome(some)) some /= 2;
  let none = 2 * some;
  for (let k = 0; k < 60; k++) {
    const m = some + (none - some) / 2;
    if (m <= some || m >= none) break;
    if (isSome(m)) some = m;
    else none = m;
  }
  return [some, none];
}

/**
 * Whether there is nothing at u only because something in g has become too large for the computer
 * on the way, like the powers in x³/(1 + x⁴).
 */
export function isCutOff(g: Fn, u: number): boolean {
  if (Math.abs(g(u)) >= NOTHING) return false;
  const [some, none] = endBefore(g, u);
  const left = Math.abs(g(some) / g(some / 2));
  // 1/x becomes too small bit by bit, although every octave has as much in it as the one before
  if (Math.abs(g(none)) > NOTHING / 2) return left > 0.45 && some > FARTHEST;
  return left > 1e-3 && isTooFar(some, none);
}

/**
 * The last place before u with a value, when there is none at u only because a number on the way there
 * is too large for the computer: xⁿ e⁻ˣ is a very large number times a very small one.
 */
export function lastBefore(g: Fn, u: number): number | undefined {
  if (Number.isFinite(g(u))) return undefined;
  const [some, none] = endBefore(g, u, Number.isFinite);
  return isTooFar(some, none) ? some : undefined;
}

/** Parts of the way to where nothing is left, at which there would already be hardly a digit left. */
const SHORTLY = [0.9, 0.7, 0.5, 0.3, 0.1];

/**
 * Whether there is nothing at u only because the digits have run out, and then g jumps about shortly
 * before that, or because it is cut off. Otherwise there really is nothing any more, as for e^(-x²).
 */
export function ranOut(g: Fn, u: number): boolean {
  if (isCutOff(g, u)) return true;
  const [some] = endBefore(g, u);
  const isLast = SHORTLY.some((part) => {
    const x = part * some;
    const size = Math.abs(g(x));
    return size >= NOTHING && size < Infinity && jitter(g, x, closeBy(x, 0, 1e-4 * x)) > 1e-7 * size;
  });
  return isLast || (some > 0 && isStair(g, some / 10, NOTHING, 1.1));
}

/** Whether e^x or a power of x is still a number at `some`, but not any more at `none`. */
function isTooFar(some: number, none: number): boolean {
  // that is what somebody has typed: 1 where x < 10000
  if ([some, none].some((x) => Number(x.toPrecision(6)) === x)) return false;
  if (some > FARTHEST) return true;
  const most = Math.log(Number.MAX_VALUE);
  const x = Math.log(some);
  // e^(3x), e^(x²/10), 10^x, x^50 and (1 + x)^50
  const times = [most / some, most / some ** 2, most / some / Math.LN10, most / x, most / Math.log1p(some)];
  return times.some((c) => [1, 2, 3, 4, 5, 10].some((k) => Math.abs(c * k - Math.round(c * k)) < 1e-9 * c * k));
}

/** Whether g goes up and down in stairs next to u. `much`: smaller ones do not count. */
const isStair = (g: Fn, u: number, much: number, part = 0.0071): boolean => stairs(g, u, part * u) >= much;

/**
 * How much g changes at most in one of a few steps from u on when it goes up and down in stairs, like
 * 1 + 1/u - 1 does: between two numbers that are next to each other, at a place that nobody would
 * have typed. 0 when it is something else.
 */
export function stairs(g: Fn, u: number, step: number): number {
  let [l, r, most] = [u, u, 0];
  let [x, y] = [u, g(u)];
  for (let k = 1; k < 9; k++) {
    const next = u + step * k;
    const value = g(next);
    if (Math.abs(value - y) > most) [l, r, most] = [x, next, Math.abs(value - y)];
    [x, y] = [next, value];
  }
  if (!(most > 0 && most < Infinity)) return 0;
  let [yl, yr] = [g(l), g(r)];
  for (let k = 0; k < 60; k++) {
    const m = l + (r - l) / 2;
    if (m <= l || m >= r) break;
    const value = g(m);
    if (Math.abs(value - yl) > Math.abs(yr - value)) [r, yr] = [m, value];
    else [l, yl] = [m, value];
    // it is smooth. Between two stairs it can look so for a moment
    if (Math.abs(yr - yl) < most / 1000) return 0;
  }
  return Math.abs(yr - yl) >= most / 5 && !isSimple(r) ? most : 0;
}

/** A jump of a function. */
export interface Jump {
  /** How far off the values around it are. */
  off: number;
  /** How large it is, compared with that. */
  part: number;
  /** The two places it is between. */
  from: number;
  to: number;
  /** What it is a jump of: g without any |x| in it. */
  g: Fn;
  /** Everything else around it is smooth. */
  isAlone: boolean;
  /**
   * There is no jump, only a corner. The digits run out in jumps to both sides of what is right, and
   * |f - 1| and (f - 1)² are the same on both sides: that leaves nothing but corners.
   */
  isCorner: boolean;
}

/**
 * A jump of g from one number to the very next, found between u and u + 8 `step` where g is least
 * smooth, if it is more than `part` of `size`, or of how far off g is there from `value`: everything that is
 * rounded has them. What is smooth from close by has none, however quickly it goes up and down.
 * Numbers closer together than `close` are as good as next to each other.
 */
export function jumps(g: Fn, u: number, step: number, value: number, part: number, close = 0, size?: number): Jump | undefined {
  const x = Array.from({ length: 9 }, (_, k) => u + k * step);
  let seen: number[] = [];
  const flat = unfolded(g, () => (seen = x.map(g)));
  /** The one in the middle. */
  const middle = (s: number[]): number => s.sort((a, b) => a - b)[s.length >> 1];
  const offFrom = (value: number) => middle(seen.map((y) => Math.abs(y - value)).filter((d) => d > 0 && d < Infinity));
  const off = offFrom(value);
  if (!(off > 0)) return undefined;
  if (size) part *= size / off;
  if (flat) {
    const then = x.map(flat);
    if (then.every((y, k) => y === y || seen[k] !== seen[k])) {
      [g, seen] = [flat, then];
      value = [value, -value].find((v) => offFrom(v) <= 2 * off) ?? middle(then.filter(Number.isFinite));
    }
  }
  const place = (y: number) => (y - value) / off;
  const isOver = (l: number, m: number, r: number) => r - l <= close || m <= l || m >= r;
  const y = seen.map(place);
  const bends = bendsOf(y, 1);
  // the one next to it can have the same jump in it
  const jump = (part: number, from: number, to: number, isCorner = false): Jump => {
    const at = bends.indexOf(Math.max(...bends));
    const isAlone = bends.every((d, k) => Math.abs(k - at) < 2 || d < part / 8);
    return { off, part, from, to, g, isAlone, isCorner };
  };

  /** One value is enough for every halving when there is nothing but the jump. */
  const narrow = (l: number, r: number, p: number, q: number): Jump | undefined => {
    for (;;) {
      const by = apart(p, q);
      if (!(by > part)) return undefined;
      const m = l + (r - l) / 2;
      if (isOver(l, m, r)) return jump(by, l, r);
      const y = place(g(m));
      if (apart(p, y) > apart(y, q)) [r, q] = [m, y];
      else [l, p] = [m, y];
    }
  };

  /** Goes to where it is least smooth. It can also say where to have another look. */
  const zoom = (x: readonly number[], y: readonly number[], size = 1): Jump | { at: number; around: number } | undefined => {
    const bends = bendsOf(y, size);
    let by = Math.max(...bends);
    if (!(by > part)) return undefined;
    const at = bends.indexOf(by);
    let [a, m, b] = x.slice(at, at + 3);
    let [p, q, r] = y.slice(at, at + 3);
    const sharp = [by];
    for (let wait = 1; ; wait--) {
      const [l, n] = [a + (m - a) / 2, m + (b - m) / 2];
      if (isOver(a, l, m) && isOver(m, n, b)) return by > part ? jump(by, a, b) : undefined;
      const [s, t] = [place(g(l)), place(g(n))];
      // of these three one always is at least a quarter of what it was, and with a jump in it, all of it
      const [left, middle, right] = bendsOf([p, s, q, t, r], size);
      const before = by;
      by = Math.max(left, middle, right);
      if (by === middle) [a, p, b, r] = [l, s, n, t];
      else if (by === left) [b, r, m, q] = [m, q, l, s];
      else [a, p, m, q] = [m, q, n, t];
      sharp.push(by);
      const last = sharp.length - 1;
      const isHalved = halves(sharp, last);
      if (last >= 8 && isHalved && halves(sharp, last - 4)) return jump(atMost4(sharp[last - 8]), a, b, true);
      if (!(by > part)) {
        if (isHalved) continue;
        // up and down from close by and still smooth, but there can be a corner right next to it
        const since = last - sharp.findLastIndex((d, k) => k > 0 && d > sharp[k - 1] / 2);
        return last - since > 3 ? { at: m, around: (b - a) * 2 ** (since + 1) } : undefined;
      }
      if (wait > 0 || !(by > before / 2)) continue;
      const isLeft = apart(p, q) > apart(q, r);
      const found = isLeft ? narrow(a, m, p, q) : narrow(m, b, q, r);
      if (found) return found;
      // between two jumps it goes back just as much, and that has led away from them
      wait = 4;
    }
  };

  const first = zoom(x, y);
  if (!first || 'g' in first) return first;
  const again = Array.from({ length: 33 }, (_, k) => first.at + (k / 16 - 1) * first.around);
  const there = again.map((x) => place(g(x)));
  // here it can be a lot larger than anywhere else
  const second = zoom(again, there, Math.max(1, 4 * middle(there.map(Math.abs).filter(Number.isFinite))));
  return second && 'g' in second ? second : undefined;
}

/** For values that are about as large as `size`. */
const bendsOf = (y: readonly number[], size: number): number[] =>
  y.slice(2).map((r, k) => size * bend(y[k] / size, y[k + 1] / size, r / size));

/**
 * Whether the last few halvings have made it half as sharp each time: that is a corner. What is smooth
 * gets four times as smooth, and a jump stays as it is.
 */
function halves(sharp: readonly number[], last: number): boolean {
  const n = Math.min(4, last);
  const off = Math.log2(sharp[last] / sharp[last - n]) + n;
  return off > -1.5 && (off < 1.5 || n < 3);
}

const atMost4 = (d: number): number => (d < 4 ? d : 4);

/** How far apart two values are, when it is not far from one to the other through ∞ either. */
function apart(p: number, q: number): number {
  return p !== p || q !== q ? 0 : Math.min(atMost4(Math.abs(p - q)), atMost4(Math.abs(1 / p - 1 / q)));
}

/**
 * How far three values in a row are from a line, or from 1 over a line. Between two jumps rounding
 * leaves nothing but lines, and what is divided by it goes to and fro through ∞, which is no jump.
 */
function bend(p: number, q: number, r: number): number {
  // where there is no value nobody can tell
  if (p !== p || q !== q || r !== r) return 0;
  return Math.min(atMost4(Math.abs(p - 2 * q + r)), atMost4(Math.abs(1 / p - 2 / q + 1 / r)));
}

/**
 * Whether g really has steps, as ⌊u⌋ and ⌊u²⌋ do. Further out those are as close together as here, or
 * closer, compared with u. The steps that rounding makes become wider and wider: 1 + 1/u stays the
 * same number for longer with every octave, and in the end for ever.
 */
export function hasSteps(g: Fn, u: number): boolean {
  const [here, there] = [widestFor(g, u), widestFor(g, 256 * u)];
  return here > 2 ** -36 && there < WIDEST && there <= 2 * here;
}

const WIDEST = 2 ** -5;

/** How far apart values from u on can be, as a part of u, without a jump in between. About. */
function widestFor(g: Fn, u: number): number {
  const places = [1, 1.13, 1.29, 1.47, 1.71].map((part) => part * u);
  const size = Math.max(...places.map((x) => Math.abs(g(x))));
  const all = places.map((x) => {
    let [jumps, none] = [4, 45];
    while (none - jumps > 1) {
      const k = (jumps + none) >> 1;
      if (jitter(g, x, x * 2 ** -k) < size / 300) none = k;
      else jumps = k;
    }
    return none;
  });
  return 2 ** -all.sort((s, t) => s - t)[2];
}

/** Where ⌊x⌋ or ⌊3x⌋ could jump, and ⌊√x⌋ or ⌊x²⌋. */
function isSimple(x: number): boolean {
  // the last digits may be off, because x is often 1/(1/x). Of large numbers nobody can tell
  const isWhole = (y: number) => y > 0.5 && y < 2 ** 39 && Math.abs(y - Math.round(y)) <= 8 * EPS * y;
  const isExact = (y: number) => x < 2 ** 50 && Number.isInteger(y);
  return [1, 3, 4, 5, 7, 9, 11].some((k) => isWhole(k * x) || isExact(k * x)) || isWhole(x * x);
}
