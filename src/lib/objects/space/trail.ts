import type { V3 } from './lens';

/** Where a curve is, in the measure of the box, or null where it is not. */
export type Course = (t: number) => V3 | null;

export interface How {
  /** Equal parts to begin with, a power of two. Each of them is halved as often as it needs. */
  parts?: number;
  /** How far the curve may be from the line that is drawn for it. */
  close?: number;
  /** So many times coarser than that, for a first idea. It asks about some of the same places. */
  rough?: number;
}

const DEEPEST = 10;
/** Two neighbours this far apart, however close together they are on the way, are a jump. */
const JUMP = 0.03;
/** Shorter than this, nobody sees how a piece gets from one end to the other. */
const TINY = 0.008;

/** A curve as places that follow one another, with a gap (null) wherever it stops or jumps. */
export function trail(
  course: Course,
  from: number,
  to: number,
  { parts: most = 128, close: closest = 0.0012, rough = 1 }: How = {}
): (V3 | null)[] {
  const parts = Math.max(1, most / rough);
  const close = closest * rough;
  const deepest = Math.max(2, DEEPEST - Math.log2(rough));
  /** Where it is after a part of the way. */
  const at = (part: number): V3 | null => course(part === 1 ? to : from + (to - from) * part);
  const places: (V3 | null)[] = [];
  const gap = () => {
    if (places.length && places[places.length - 1]) places.push(null);
  };

  /** Everything after `a` until `b`. */
  function go(ta: number, a: V3 | null, tb: number, b: V3 | null, depth: number): void {
    if (!a && !b) return gap();
    if (a && b && isBeyond(a, b)) {
      places.push(b);
      return;
    }
    const middle = (ta + tb) / 2;
    if (depth >= deepest) {
      if (!a || !b || apart(a, b) > JUMP) gap();
      if (b) places.push(b);
      return;
    }
    const m = at(middle);
    if (a && b && m && (depth > 0 || apart(a, b) < 0.5) && isStraight(a, m, b, close)) {
      places.push(m, b);
      return;
    }
    go(ta, a, middle, m, depth + 1);
    go(middle, m, tb, b, depth + 1);
  }

  let last = at(0);
  if (last) places.push(last);
  for (let k = 1; k <= parts; k++) {
    const next = at(k / parts);
    go((k - 1) / parts, last, k / parts, next, 0);
    last = next;
  }
  return places;
}

const apart = (a: V3, b: V3): number =>
  Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));

/** Both are outside of the box, on the same side: nobody sees what happens between them. */
const isBeyond = (a: V3, b: V3): boolean =>
  [0, 1, 2].some((k) => (a[k] > 1 && b[k] > 1) || (a[k] < -1 && b[k] < -1));

/** Halfway from `a` to `b` it is at `m`, on the straight line, and about in the middle of it. */
function isStraight(a: V3, m: V3, b: V3, close: number): boolean {
  const [x, y, z] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const [p, q, r] = [m[0] - a[0], m[1] - a[1], m[2] - a[2]];
  const long = x * x + y * y + z * z;
  const t = long > 0 ? (p * x + q * y + r * z) / long : 0.5;
  // at one of the ends: it did not move at all, and then all at once
  if ((t < 0.15 || t > 0.85) && Math.sqrt(long) > TINY) return false;
  const s = Math.min(1, Math.max(0, t));
  return Math.max(Math.abs(p - s * x), Math.abs(q - s * y), Math.abs(r - s * z)) <= close;
}
