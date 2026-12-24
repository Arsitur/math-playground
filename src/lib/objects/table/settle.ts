import { shrink } from '../../math/discover';
import type { Hint } from '../../math/world-types';

/** Where the numbers of a column are going, when that is plain to see. Pure. */

export interface End {
  value: number;
  /** What it looks like: `e`, `\pi/4`. */
  hint?: Hint;
}

/** Where the values in the first column are going: to a number, or on and on. */
export type Way = { to: number; from: number } | { to: 'far'; from: number };

/** At least so many values show a direction. */
const FEWEST = 3;
/** Values that get closer to something do so at least this fast. */
const FAST = 0.55;

export function wayOf(xs: readonly number[]): Way | null {
  const n = xs.length;
  if (n < FEWEST || !xs.every(Number.isFinite)) return null;
  const last = xs.slice(-FEWEST);
  const [a, b, c] = last;
  const [d1, d2] = [b - a, c - b];
  if (d1 * d2 <= 0) return null;
  const q = d2 / d1;
  if (q <= FAST) {
    const to = c + (d2 * q) / (1 - q);
    // 1, 0.1, 0.01 goes to 0, and what is left of rounding is not a number of its own
    const isNothing = Math.abs(to) < 1e-6 * Math.abs(a - to);
    return { to: isNothing ? 0 : Number(to.toPrecision(9)), from: a };
  }
  // on and on: whole numbers stay whole when they are multiplied
  return Math.abs(c) > Math.abs(a) && c * a > 0 ? { to: 'far', from: Math.sign(c) * Math.max(1, Math.abs(a)) } : null;
}

/** Closer than this to where they go, as a part of all they have done, the numbers have settled. */
const CLOSE = 0.08;

/** Whether one can see that numbers are going to `end`: they come closer, and are almost there. */
export function isSettling(ys: readonly number[], end: number): boolean {
  if (ys.length < FEWEST || !Number.isFinite(end)) return false;
  const off = ys.map((y) => Math.abs(y - end)).filter(Number.isFinite);
  const last = off.slice(-FEWEST);
  const [a, b, c] = last;
  const all = Math.max(...off);
  return last.length === FEWEST && all > 0 && b <= a && c <= b && c <= CLOSE * all;
}

/**
 * What `f` settles at, for the values `xs` that lead there and the results `ys`. `pieces` says how
 * much has to be added up for one result, when that is a lot. Null when nothing is plain to see.
 */
export function endOf(
  f: (x: number) => number,
  xs: readonly number[],
  ys: readonly number[],
  pieces?: (x: number) => number
): End | null {
  const way = wayOf(xs);
  if (!way || !ys.slice(-FEWEST).every(Number.isFinite)) return null;
  const { to, from } = way;
  const back = (h: number): number => (to === 'far' ? 1 / h : to + h);
  const start = to === 'far' ? 1 / from : from - to;
  const { limit, hint } = shrink((h) => f(tidy(back(h))), start, 'h', pieces && ((h) => pieces(back(h))));
  if (limit === undefined || !isSettling(ys, limit)) return null;
  return hint ? { value: limit, hint } : { value: limit };
}

const tidy = (x: number): number => Number(x.toPrecision(15));
