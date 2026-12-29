import { boxBetween, distanceToSegment, grow } from '../../board/geometry';
import type { InkObject, Point } from '../../board/types';
import { inkFrom, type FreshInk } from './builder';

type Interval = [number, number];

function stretchOf(ink: InkObject): [x: number, y: number] {
  const x = ink.of[0] > 0 ? ink.w / ink.of[0] : null;
  const y = ink.of[1] > 0 ? ink.h / ink.of[1] : null;
  return [x ?? y ?? 1, y ?? x ?? 1];
}

function diskInterval(
  ax: number,
  ay: number,
  dx: number,
  dy: number,
  cx: number,
  cy: number,
  r: number
): Interval | null {
  const fx = ax - cx;
  const fy = ay - cy;
  const A = dx * dx + dy * dy;
  if (A < 1e-12) return fx * fx + fy * fy <= r * r ? [0, 1] : null;
  const B = 2 * (fx * dx + fy * dy);
  const C = fx * fx + fy * fy - r * r;
  const disc = B * B - 4 * A * C;
  if (disc < 0) return null;
  const root = Math.sqrt(disc);
  const t0 = Math.max(0, (-B - root) / (2 * A));
  const t1 = Math.min(1, (-B + root) / (2 * A));
  return t0 <= t1 ? [t0, t1] : null;
}

function clipSlab(val: number, vel: number, min: number, max: number, span: Interval): Interval | null {
  if (Math.abs(vel) < 1e-12) {
    return val >= min && val <= max ? span : null;
  }
  let a = (min - val) / vel;
  let b = (max - val) / vel;
  if (a > b) [a, b] = [b, a];
  const t0 = Math.max(span[0], a);
  const t1 = Math.min(span[1], b);
  return t0 <= t1 ? [t0, t1] : null;
}

/**
 * Exact O(1) intersection interval `[t0, t1] ⊆ [0, 1]` where line segment `a → b` lies inside
 * the convex capsule swept by a circle of radius `r` moving from `from` to `to`.
 */
export function segmentCapsuleInterval(
  a: Point,
  b: Point,
  from: Point,
  to: Point,
  r: number
): Interval | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let start = Infinity;
  let end = -Infinity;

  const take = (hit: Interval | null) => {
    if (!hit) return;
    if (hit[0] < start) start = hit[0];
    if (hit[1] > end) end = hit[1];
  };

  take(diskInterval(a.x, a.y, dx, dy, from.x, from.y, r));
  const sx = to.x - from.x;
  const sy = to.y - from.y;
  const len = Math.hypot(sx, sy);
  if (len > 1e-9) {
    take(diskInterval(a.x, a.y, dx, dy, to.x, to.y, r));
    const ux = sx / len;
    const uy = sy / len;
    const nx = -uy;
    const ny = ux;
    const rx = a.x - from.x;
    const ry = a.y - from.y;
    const u0 = rx * ux + ry * uy;
    const du = dx * ux + dy * uy;
    const v0 = rx * nx + ry * ny;
    const dv = dx * nx + dy * ny;
    const span = clipSlab(u0, du, 0, len, [0, 1]);
    if (span) take(clipSlab(v0, dv, -r, r, span));
  }

  return start <= end ? [start, end] : null;
}

function runLength(run: readonly number[]): number {
  let len = 0;
  for (let i = 3; i < run.length; i += 3) {
    len += Math.hypot(run[i] - run[i - 3], run[i + 1] - run[i - 2]);
  }
  return len;
}

/**
 * Splits an ink stroke by removing the section swept by a circle of radius `reach` from
 * `from` to `to`. Returns `{ changed: false, pieces: [] }` when missed, or the surviving
 * valid `FreshInk` sub-strokes when cut or trimmed.
 */
export function eraseInkSegment(
  ink: InkObject,
  from: Point,
  to: Point,
  reach: number,
  unit: number
): { changed: boolean; pieces: FreshInk[] } {
  const [sx, sy] = stretchOf(ink);
  const r = reach + ink.size * Math.max(sx, sy) * 0.25;
  const sweep = grow(boxBetween(from, to), r);
  if (
    ink.x > sweep.x + sweep.w ||
    ink.x + ink.w < sweep.x ||
    ink.y > sweep.y + sweep.h ||
    ink.y + ink.h < sweep.y
  ) {
    return { changed: false, pieces: [] };
  }

  const { pts } = ink;
  const count = pts.length / 3;
  if (count === 0) return { changed: false, pieces: [] };

  const world = (i: number): [number, number, number] => [
    ink.x + pts[i * 3] * sx,
    ink.y + pts[i * 3 + 1] * sy,
    pts[i * 3 + 2]
  ];

  if (count === 1) {
    const [x, y] = world(0);
    return distanceToSegment({ x, y }, from, to) <= r
      ? { changed: true, pieces: [] }
      : { changed: false, pieces: [] };
  }

  const runs: number[][] = [];
  const first = world(0);
  let current: number[] | null = segmentCapsuleInterval(
    { x: first[0], y: first[1] },
    { x: first[0], y: first[1] },
    from,
    to,
    r
  )
    ? null
    : [...first];
  let changed = current === null;

  const flushRun = () => {
    if (current && current.length >= 6) runs.push(current);
    current = null;
  };

  const EPS = 1e-6;
  for (let i = 0; i < count - 1; i++) {
    const a = world(i);
    const b = world(i + 1);
    const hit = segmentCapsuleInterval(
      { x: a[0], y: a[1] },
      { x: b[0], y: b[1] },
      from,
      to,
      r
    );

    if (!hit) {
      if (!current) current = [...a];
      current.push(b[0], b[1], b[2]);
      continue;
    }

    changed = true;
    const [t0, t1] = hit;
    if (t0 > EPS) {
      if (!current) current = [...a];
      current.push(
        a[0] + (b[0] - a[0]) * t0,
        a[1] + (b[1] - a[1]) * t0,
        a[2] + (b[2] - a[2]) * t0
      );
      flushRun();
    } else {
      flushRun();
    }

    if (t1 < 1 - EPS) {
      current = [
        a[0] + (b[0] - a[0]) * t1,
        a[1] + (b[1] - a[1]) * t1,
        a[2] + (b[2] - a[2]) * t1,
        b[0],
        b[1],
        b[2]
      ];
    }
  }
  flushRun();

  if (!changed) return { changed: false, pieces: [] };

  const minLen = Math.max(0.5, unit * 0.5);
  const how = { pen: ink.pen, color: ink.color, size: ink.size, unit };
  const pieces: FreshInk[] = [];
  for (const run of runs) {
    if (run.length < 6 || runLength(run) < minLen) continue;
    pieces.push(inkFrom(run, how));
  }
  return { changed: true, pieces };
}
