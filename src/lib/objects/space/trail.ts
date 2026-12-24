import type { V3 } from './lens';

/** Where a curve is, in the measure of the box, or null where it is not. */
export type Course = (t: number) => V3 | null;

export interface How {
  /** Equal parts to begin with. Each of them is halved as often as it needs. */
  parts?: number;
  /** How far the curve may be from the line that is drawn for it. */
  close?: number;
}

const DEEPEST = 8;
/** Two neighbours this far apart, however close together they are on the way, are a jump. */
const JUMP = 0.12;

/** A curve as places that follow one another, with a gap (null) wherever it stops or jumps. */
export function trail(at: Course, from: number, to: number, { parts = 120, close = 0.0012 }: How = {}): (V3 | null)[] {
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
    if (depth >= DEEPEST) {
      if (!a || !b || apart(a, b) > JUMP) gap();
      if (b) places.push(b);
      return;
    }
    const m = at(middle);
    if (a && b && m && strays(a, m, b) <= close && (depth > 0 || apart(a, b) < 0.5)) {
      places.push(m, b);
      return;
    }
    go(ta, a, middle, m, depth + 1);
    go(middle, m, tb, b, depth + 1);
  }

  let last = at(from);
  if (last) places.push(last);
  for (let k = 1; k <= parts; k++) {
    const [ta, tb] = [from + ((to - from) * (k - 1)) / parts, from + ((to - from) * k) / parts];
    const next = at(tb);
    go(ta, last, tb, next, 0);
    last = next;
  }
  return places;
}

const apart = (a: V3, b: V3): number =>
  Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));

/** Both are outside of the box, on the same side: nobody sees what happens between them. */
const isBeyond = (a: V3, b: V3): boolean =>
  [0, 1, 2].some((k) => (a[k] > 1 && b[k] > 1) || (a[k] < -1 && b[k] < -1));

/** How far the place in the middle is from the straight line between the other two. */
function strays(a: V3, m: V3, b: V3): number {
  const [x, y, z] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const [p, q, r] = [m[0] - a[0], m[1] - a[1], m[2] - a[2]];
  const long = x * x + y * y + z * z;
  const t = long > 0 ? Math.min(1, Math.max(0, (p * x + q * y + r * z) / long)) : 0;
  return Math.max(Math.abs(p - t * x), Math.abs(q - t * y), Math.abs(r - t * z));
}
