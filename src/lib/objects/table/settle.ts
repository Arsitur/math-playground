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
  if (xs.length < FEWEST || !xs.every(Number.isFinite)) return null;
  const last = xs.slice(-FEWEST);
  const [a, b, c] = last;
  if ((b - a) * (c - b) <= 0) return null;
  const to = goalOf(a, b, c);
  if (to !== null) return isSettling(xs, to) ? { to, from: a } : null;
  // on and on: whole numbers stay whole when they are multiplied
  return Math.abs(c) > Math.abs(a) && c * a > 0 ? { to: 'far', from: Math.sign(c) * Math.max(1, Math.abs(a)) } : null;
}

/**
 * What three numbers come closer and closer to. Nobody types them in exact proportions: 0.1, 0.05,
 * 0.01 go to 0 as well. So it is the first number that is rounder than they are and can be meant.
 */
function goalOf(a: number, b: number, c: number): number | null {
  const isGoal = (to: number): boolean =>
    (to - c) * (c - b) > 0 &&
    Math.abs(b - to) <= FAST * Math.abs(a - to) * (1 + 1e-9) &&
    Math.abs(c - to) <= FAST * Math.abs(b - to) * (1 + 1e-9);
  if (isGoal(0)) return 0;
  // 3.1, 3.14, 3.141: more and more digits of a number everybody knows
  const digits = digitsOf(c);
  const last = 10 ** (Math.floor(Math.log10(Math.abs(c))) - digits + 1);
  const known = [...KNOWN, Math.round(c / PART) * PART].find((x) => Math.abs(x - c) < last);
  if (known !== undefined && digits > 2 && isGoal(known)) return known;

  const q = (c - b) / (b - a);
  // whatever comes closer that fast is no further away than this
  const reach = ((c - b) * FAST) / (1 - FAST);
  // steps that are all the same go past every number
  for (let n = 1; q < SLOWER && n < Math.min(digits, 7); n++) {
    const found = rounded(c, reach, n).find(isGoal);
    if (found !== undefined) return found;
  }
  // 0.3, 0.33, 0.333: in exact proportions after all
  return q <= FAST ? Number((c + ((c - b) * q) / (1 - q)).toPrecision(9)) : null;
}
const PART = Math.PI / 12;
const KNOWN = [Math.E, Math.SQRT2, Math.sqrt(3), (1 + Math.sqrt(5)) / 2];
const SLOWER = 0.85;

const digitsOf = (x: number): number => x.toExponential().replace(/e.*$|\D/g, '').length;

/** The numbers with so many digits between `from` and `from + way`, those in the middle first. */
function rounded(from: number, way: number, digits: number): number[] {
  const [low, high] = [Math.min(from, from + way), Math.max(from, from + way)];
  const size = Math.floor(Math.log10(Math.max(Math.abs(low), Math.abs(high))));
  const step = 10 ** (size - digits + 1);
  const all: number[] = [];
  for (let k = Math.ceil(low / step); k * step <= high && all.length < 100; k++) {
    all.push(Number((k * step).toPrecision(digits)));
  }
  const middle = from + way / 2;
  return all.sort((s, t) => Math.abs(s - middle) - Math.abs(t - middle));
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
