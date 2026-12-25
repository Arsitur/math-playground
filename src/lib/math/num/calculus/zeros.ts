/**
 * Where a function is 0.
 *
 * The interval is looked at in a few hundred places. A change of sign is narrowed down until no
 * number is left in between, and what is still large by then was a pole or a jump. Where the
 * function only comes close to 0, its lowest point decides: x² touches, x² + 1 does not.
 */

import { beat } from '../../clock';
import { derivative } from './derivative';
import { precisely } from './accuracy';
import { neat } from './heading';
import { limit } from './limit';

type Fn = (x: number) => number;

const EPS = Number.EPSILON;
const PLACES = 512;
/** How far to look when there is no end, or as good as none. */
const FAR = 1e6;
const ENDLESS = 1e300;
const GOLDEN = (3 - Math.sqrt(5)) / 2;

/**
 * The zeros from `lo` to `hi` in order, at most `max` of them. A whole stretch of zeros, as in
 * floor(x), counts once: with its place closest to 0.
 */
export function zeros(f: Fn, lo: number, hi: number, max = 200): number[] {
  if (lo === hi) return f(lo) === 0 ? [lo] : [];
  return lo < hi ? precisely(() => zerosIn(f, lo, hi, max)) : [];
}

function zerosIn(f: Fn, lo: number, hi: number, max: number): number[] {
  beat();
  const from = lo < -ENDLESS ? Math.min(-FAR, hi - FAR) : lo;
  const to = hi > ENDLESS ? Math.max(FAR, lo + FAR) : hi;
  const xs = places(from, to);
  const ys = xs.map(f);
  const found: number[] = [];
  const keep = (x: number | undefined) => {
    if (x === undefined) return;
    const last = found.at(-1);
    // the same one again, reached from the other side
    if (last !== undefined && Math.abs(x - last) <= 1e-12 * (to - from)) return;
    found.push(x);
  };

  for (let i = 0; i < xs.length && found.length < max; i++) {
    const y = ys[i];
    if (y === 0) {
      let end = i;
      while (ys[end + 1] === 0) end++;
      if (end === i) around(f, xs, ys, i).forEach(keep);
      else keep(nearest(f, xs, i, end));
      i = end;
      continue;
    }
    if (i === 0 || i === xs.length - 1) keep(atEnd(f, xs, ys, i));
    if (i > 0 && ys[i - 1] !== 0) {
      const before = ys[i - 1];
      if (before * y < 0) keep(crossing(f, xs[i - 1], xs[i]));
      else if (before !== before && y === y) keep(atEdge(f, xs[i - 1], xs[i], y));
      else if (before === before && y !== y) keep(atEdge(f, xs[i], xs[i - 1], before));
    }
    if (isLow(ys, i)) touching(f, xs, ys, i).forEach(keep);
  }
  return found;
}

const known = new Map<string, number[]>();

/**
 * Evenly spread but slightly out of step, so that no wave can hide between them. Whole numbers are
 * among them, because zeros like to be there, and so are places closer and closer to 0.
 */
function places(lo: number, hi: number): number[] {
  const key = `${lo} ${hi}`;
  const made = known.get(key);
  if (made) return made;
  const width = hi - lo;
  const xs = new Set<number>([lo, hi]);
  for (let k = 1; k < PLACES; k++) {
    xs.add(lo + (width * (k + 0.21 * Math.sin(12.9898 * k))) / PLACES);
  }
  if (width <= PLACES && Math.max(-lo, hi) < 1e15) {
    for (let k = Math.ceil(lo); k <= hi; k++) xs.add(k + 0);
  }
  if (lo <= 0 && hi >= 0) {
    xs.add(0);
    for (let x = width / PLACES; x > 1e-9 * width; x /= 2) {
      if (x < hi) xs.add(x);
      if (-x > lo) xs.add(-x);
    }
  }
  const sorted = [...xs].sort((a, b) => a - b);
  // the inverse of a function asks for the same interval again and again
  if (known.size >= 8) known.clear();
  known.set(key, sorted);
  return sorted;
}

/** The number itself, or a rounder one that is just as good. */
function tidy(f: Fn, x: number, error: number): number {
  const round = neat({ value: x, error });
  return Math.abs(f(round)) <= Math.abs(f(x)) ? round : x;
}

/** Between two places with different signs. */
function crossing(f: Fn, lo: number, hi: number): number | undefined {
  let [a, b, fa, fb] = [lo, hi, f(lo), f(hi)];
  let wide = b - a;
  for (let k = 0; k < 400; k++) {
    const middle = a + (b - a) / 2;
    if (middle <= a || middle >= b) break;
    // where the line through both ends crosses, or the middle when that does not help enough
    let x = a - (fa * (b - a)) / (fb - fa);
    if (k % 3 === 2 && b - a > wide / 4) x = middle;
    if (k % 3 === 2) wide = b - a;
    const least = EPS * Math.max(Math.abs(a), Math.abs(b));
    if (!(x > a && x < b)) x = middle;
    else if (x - a < least && middle - a > least) x = a + least;
    else if (b - x < least && b - middle > least) x = b - least;
    const y = f(x);
    if (y === 0) return tidy(f, x, EPS * Math.abs(x));
    if (y !== y) return undefined;
    if (y < 0 === fa < 0) [a, fa] = [x, y];
    else [b, fb] = [x, y];
  }
  const x = Math.abs(fa) < Math.abs(fb) ? a : b;
  return isTorn(f, x, hi - lo) ? undefined : tidy(f, x, b - a);
}

/** Whether both sides stay apart, however close they come: a pole or a jump. */
function isTorn(f: Fn, x: number, width: number): boolean {
  const close = Math.max(width * 2 ** -36, 4 * EPS * Math.abs(x), Number.MIN_VALUE);
  const gaps: number[] = [];
  for (let d = close; d < width / 8; d *= 64) {
    const [left, right] = [f(x - d), f(x + d)];
    if (!(left * right < 0)) return false;
    gaps.push(Math.min(Math.abs(left), Math.abs(right)));
  }
  return gaps.length > 1 && gaps[0] >= 0.5 * gaps[gaps.length - 1];
}

/** A place that is exactly 0, and others right next to it: (x - 3)(x - 3.01) has two. */
function around(f: Fn, xs: readonly number[], ys: readonly number[], i: number): number[] {
  const x = xs[i];
  const out = [x];
  for (const side of [-1, 1]) {
    const next = xs[i + side];
    if (next === undefined) continue;
    const near = x + 1e-6 * (next - x);
    if (!(f(near) * ys[i + side] < 0)) continue;
    const other = side < 0 ? crossing(f, next, near) : crossing(f, near, next);
    if (other !== undefined) out.push(other);
  }
  return out.sort((a, b) => a - b);
}

/** 0 at the end of the interval, but for the last digit, like sin x at x = π. */
function atEnd(f: Fn, xs: readonly number[], ys: readonly number[], i: number): number | undefined {
  const outwards = i ? 1 : -1;
  const beyond = f(xs[i] + outwards * 4 * EPS * Math.abs(xs[i]));
  if (beyond * ys[i] > 0 || beyond !== beyond) return undefined;
  const inside = Math.abs(ys[i - outwards]);
  return Math.abs(ys[i]) <= 1e-9 * inside ? xs[i] : undefined;
}

/**
 * Where the function begins or ends, like √(x - 2): between `out`, where it has no value, and
 * `at`.
 */
function atEdge(f: Fn, out: number, at: number, y: number): number | undefined {
  let [no, yes] = [out, at];
  for (let k = 0; k < 100; k++) {
    const middle = (no + yes) / 2;
    if (middle === no || middle === yes) break;
    if (f(middle) === f(middle)) yes = middle;
    else no = middle;
  }
  // ever closer to 0 without arriving: x ln x has no value there
  if (Math.abs(yes - no) > 1e-9 * Math.abs(yes)) return undefined;
  const x = tidy(f, yes, Math.abs(yes - no));
  const value = f(x);
  if (value === 0) return x;
  if (!(Math.abs(value) <= 1e-3 * Math.abs(y))) return undefined;
  return limit(f, x, at > out ? 1 : -1) === 0 ? x : undefined;
}

/** The place closest to 0 in a stretch of zeros. */
function nearest(
  f: Fn,
  xs: readonly number[],
  start: number,
  end: number
): number | undefined {
  if (xs[start] <= 0 && xs[end] >= 0) return 0;
  let [yes, no] = xs[start] > 0 ? [xs[start], xs[start - 1]] : [xs[end], xs[end + 1]];
  if (no === undefined) return yes;
  for (let k = 0; k < 100; k++) {
    const middle = (yes + no) / 2;
    if (middle === yes || middle === no) break;
    if (f(middle) === 0) yes = middle;
    else no = middle;
  }
  // e^x is never 0, but beyond -745 there are no numbers small enough for it
  return Math.abs(f(no)) < 1e-290 ? undefined : tidy(f, yes, Math.abs(yes - no));
}

/** Closer to 0 than its neighbours, on the same side of it. */
function isLow(ys: readonly number[], i: number): boolean {
  const [before, y, after] = [ys[i - 1], ys[i], ys[i + 1]];
  if (!(before * y > 0 && y * after > 0)) return false;
  return Math.abs(y) <= Math.abs(before) && Math.abs(y) < Math.abs(after);
}

/** Around a low point: nothing, one place where it touches 0, or two where it goes through. */
function touching(f: Fn, xs: readonly number[], ys: readonly number[], i: number): number[] {
  const sign = Math.sign(ys[i]);
  let [a, x, b] = [xs[i - 1], xs[i], xs[i + 1]];
  let low = Math.abs(ys[i]);
  const rim = Math.max(Math.abs(ys[i - 1]), Math.abs(ys[i + 1]));
  const width = b - a;
  for (let k = 1; k <= 96; k++) {
    // golden section: always in the longer half
    const next = b - x > x - a ? x + GOLDEN * (b - x) : x - GOLDEN * (x - a);
    if (next <= a || next >= b || next === x) break;
    const value = sign * f(next);
    // less than that below 0 is only rounding
    if (value < -1e-11 * rim) {
      return [crossing(f, xs[i - 1], next), crossing(f, next, xs[i + 1])].filter(
        (zero) => zero !== undefined
      );
    }
    const y = Math.abs(value);
    if (y < low) {
      if (next > x) a = x;
      else b = x;
      [x, low] = [next, y];
    } else if (next > x) b = next;
    else a = next;
    if (low === 0) break;
    // the closer to a zero, the smaller, even for something as steep as ⁴√|x|
    if (k % 12 === 0 && low > rim * ((b - a) / width) ** 0.2) return [];
  }

  const wobble = (reach: number) =>
    Math.max(...[-2, -1, 1, 2].map((k) => Math.abs(Math.abs(f(x + k * reach * width)) - low)));
  if (!(low <= 4 * wobble(1e-9) + 1e-14 * rim)) return [];
  // Among values that all look like 0 the lowest one is only right to half of the digits. The
  // slope changes its sign there, and that can be seen clearly.
  const turn = crossing((u) => derivative(f, u), x - 1e-4 * width, x + 1e-4 * width);
  if (turn !== undefined && Math.abs(f(turn)) <= Math.max(low, wobble(1e-6))) x = turn;
  return [tidy(f, x, 1e-13 * width)];
}
