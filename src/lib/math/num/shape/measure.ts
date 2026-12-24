/**
 * Measuring shapes.
 *
 * Areas follow the rule of small changes: a rectangle with a negative width or height counts
 * negatively, and so does a ring with a negative `dr` or a sector that goes backwards. That is
 * what makes sums of thin pieces work below the axis and for steps to the left.
 */

import { MathError, type P, type Shape } from '../../value';
import { boxCorners, outline } from './outline';
import {
  between,
  cross3,
  direction,
  distance,
  dotP,
  isFlat,
  minus,
  plus,
  size,
  TAU,
  times
} from './points';
import { solid } from './solid';

/** Twice the area as a vector at right angles to the plane of the points. */
export function twiceArea(pts: readonly P[]): P {
  if (isFlat(pts)) return [0, 0, 2 * signedArea(pts)];
  let sum: P = [0, 0, 0];
  const o = pts[0];
  for (let i = 1; i + 1 < pts.length; i++) {
    sum = plus(sum, cross3(minus(pts[i], o), minus(pts[i + 1], o)));
  }
  return sum;
}

/** Counter-clockwise is positive. Only for points in the plane. */
export function signedArea(pts: readonly P[]): number {
  if (pts.length < 3) return 0;
  let sum = 0;
  const [ox, oy] = pts[0];
  let ax = pts[1][0] - ox;
  let ay = pts[1][1] - oy;
  for (let i = 2; i < pts.length; i++) {
    const bx = pts[i][0] - ox;
    const by = pts[i][1] - oy;
    sum += ax * by - ay * bx;
    ax = bx;
    ay = by;
  }
  return sum / 2;
}

const polygonArea = (pts: readonly P[]): number => size(twiceArea(pts)) / 2;

const isClosed = (pts: readonly P[]): boolean =>
  pts.length > 3 && distance(pts[0], pts[pts.length - 1]) <= 1e-12 * (1 + size(pts[0]));

/** Area, or volume for solids. 0 for anything thin. */
export function area(s: Shape): number {
  switch (s.k) {
    case 'rect':
      return s.w * s.h;
    case 'polygon':
      return polygonArea(s.pts);
    case 'path':
      return isClosed(s.pts) ? polygonArea(s.pts) : 0;
    case 'circle':
    case 'disk':
      return Math.PI * s.r * s.r;
    case 'ring':
      return Math.PI * s.dr * (2 * s.r + s.dr);
    case 'sector':
      return ((s.to - s.from) * s.r * s.r) / 2;
    case 'box':
      return s.w * s.h * s.d;
    case 'ball':
      return (4 / 3) * Math.PI * Math.abs(s.r) ** 3;
    case 'group':
      return solid(s.items)?.volume ?? s.items.reduce((sum, item) => sum + area(item), 0);
    default:
      return 0;
  }
}

/** Whether it fills a part of space, so that `area` gives its volume. */
export const isBody = (s: Shape): boolean =>
  s.k === 'box' || s.k === 'ball' || (s.k === 'group' && !!solid(s.items));

const pathLength = (pts: readonly P[]): number => {
  let sum = 0;
  for (let i = 1; i < pts.length; i++) sum += distance(pts[i - 1], pts[i]);
  return sum;
};

/** The size of the angle at `o`, between 0 and π. */
export function opening(a: P, o: P, b: P): number {
  const u = minus(a, o);
  const v = minus(b, o);
  return Math.atan2(size(cross3(u, v)), dotP(u, v));
}

/** Length of a line, distance around anything that has an edge. */
export function perimeter(s: Shape): number {
  switch (s.k) {
    case 'segment':
    case 'arrow':
    case 'brace':
      return distance(s.a, s.b);
    case 'line':
    case 'ray':
      return Infinity;
    case 'rect':
      return 2 * (Math.abs(s.w) + Math.abs(s.h));
    case 'polygon':
      return s.pts.length < 2 ? 0 : pathLength(s.pts) + distance(s.pts[s.pts.length - 1], s.pts[0]);
    case 'path':
      return pathLength(s.pts);
    case 'circle':
    case 'disk':
      return TAU * Math.abs(s.r);
    case 'ring':
      return TAU * (Math.abs(s.r) + Math.abs(s.r + s.dr));
    case 'arc':
      return Math.abs(s.r * (s.to - s.from));
    case 'sector':
      return Math.abs(s.r * (s.to - s.from)) + 2 * Math.abs(s.r);
    case 'angle':
      return opening(s.a, s.o, s.b);
    case 'point':
    case 'label':
      return 0;
    case 'box':
      return 4 * (Math.abs(s.w) + Math.abs(s.h) + Math.abs(s.d));
    case 'ball':
      throw new MathError('A ball has no length. area(S) gives its volume.');
    case 'group':
      return s.items.reduce((sum, item) => sum + perimeter(item), 0);
  }
}

const average = (pts: readonly P[]): P =>
  pts.length ? times(pts.reduce(plus), 1 / pts.length) : [NaN, NaN];

/** Middle of an open line, by length. */
function pathCenter(pts: readonly P[]): P {
  const total = pathLength(pts);
  if (!(total > 0)) return average(pts);
  let sum: P = [0, 0];
  for (let i = 1; i < pts.length; i++) {
    const weight = distance(pts[i - 1], pts[i]) / total;
    sum = plus(sum, times(between(pts[i - 1], pts[i], 0.5), weight));
  }
  return sum;
}

/** Centre of mass of the inside. */
function polygonCenter(pts: readonly P[]): P {
  if (pts.length < 3) return pathCenter(pts);
  const around = pathLength(pts) + distance(pts[pts.length - 1], pts[0]);
  const normal = twiceArea(pts);
  const twice = size(normal);
  // no inside to speak of: use the edge
  if (!(twice > 1e-13 * around * around)) return pathCenter([...pts, pts[0]]);
  if (isFlat(pts)) return flatCenter(pts, normal[2]);
  const o = pts[0];
  let sum: P = [0, 0];
  for (let i = 1; i + 1 < pts.length; i++) {
    const a = minus(pts[i], o);
    const b = minus(pts[i + 1], o);
    const weight = dotP(cross3(a, b), normal) / (twice * twice);
    sum = plus(sum, times(plus(a, b), weight / 3));
  }
  return plus(o, sum);
}

function flatCenter(pts: readonly P[], twice: number): P {
  const [ox, oy] = pts[0];
  let x = 0;
  let y = 0;
  let ax = pts[1][0] - ox;
  let ay = pts[1][1] - oy;
  for (let i = 2; i < pts.length; i++) {
    const bx = pts[i][0] - ox;
    const by = pts[i][1] - oy;
    const weight = ax * by - ay * bx;
    x += (ax + bx) * weight;
    y += (ay + by) * weight;
    ax = bx;
    ay = by;
  }
  return [ox + x / (3 * twice), oy + y / (3 * twice)];
}

/** sin(x)/x */
export const sinc = (x: number): number =>
  Math.abs(x) < 1e-4 ? 1 - (x * x) / 6 : Math.sin(x) / x;

/** The balance point of a shape. */
export function center(s: Shape): P {
  switch (s.k) {
    case 'point':
      return s.p;
    case 'segment':
    case 'line':
    case 'ray':
    case 'arrow':
    case 'brace':
      return between(s.a, s.b, 0.5);
    case 'rect':
      return [s.x + s.w / 2, s.y + s.h / 2];
    case 'polygon':
      return polygonCenter(s.pts);
    case 'path':
      return isClosed(s.pts) ? polygonCenter(s.pts.slice(0, -1)) : pathCenter(s.pts);
    case 'circle':
    case 'disk':
    case 'ring':
    case 'ball':
      return s.c;
    case 'arc':
    case 'sector': {
      const half = (s.to - s.from) / 2;
      const out = s.r * sinc(half) * (s.k === 'arc' ? 1 : 2 / 3);
      return plus(s.c, times(direction(s.from + half), out));
    }
    case 'angle':
      return s.o;
    case 'label':
      return s.at;
    case 'box':
      return [s.p[0] + s.w / 2, s.p[1] + s.h / 2, s.p[2] + s.d / 2];
    case 'group': {
      const whole = solid(s.items);
      if (whole) return whole.middle;
      const areas = s.items.map((item) => Math.abs(area(item)));
      const total = areas.reduce((a, b) => a + b, 0);
      const centers = s.items.map(center);
      if (!(total > 0)) return average(centers);
      return centers.map((c, i) => times(c, areas[i] / total)).reduce(plus);
    }
  }
}

export interface Bounds {
  min: P;
  max: P;
}

/**
 * The smallest box around a shape, or null when there is nothing. An endless line counts with the
 * two points it was made from.
 */
export function bounds(s: Shape): Bounds | null {
  const pts = reach(s).filter((p) => p.every(Number.isFinite));
  if (!pts.length) return null;
  const n = Math.max(...pts.map((p) => p.length));
  const along = (i: number, pick: (...xs: number[]) => number) =>
    pts.reduce((m, p) => pick(m, p[i] ?? 0), pts[0][i] ?? 0);
  const axes = Array.from({ length: n }, (_, i) => i);
  return { min: axes.map((i) => along(i, Math.min)), max: axes.map((i) => along(i, Math.max)) };
}

/** Points that decide how far a shape reaches. */
export function reach(s: Shape): readonly P[] {
  switch (s.k) {
    case 'circle':
    case 'disk':
    case 'ring':
    case 'ball': {
      const r = s.k === 'ring' ? Math.max(Math.abs(s.r), Math.abs(s.r + s.dr)) : Math.abs(s.r);
      const d = s.c.map(() => r);
      return [minus(s.c, d), plus(s.c, d)];
    }
    case 'arc':
    case 'sector': {
      const out = [s.from, s.to].map((a) => plus(s.c, times(direction(a), s.r)));
      const [lo, hi] = [Math.min(s.from, s.to), Math.max(s.from, s.to)];
      for (let q = Math.ceil(lo / (Math.PI / 2)); q * (Math.PI / 2) < hi && out.length < 8; q++) {
        out.push(plus(s.c, times(direction(q * (Math.PI / 2)), s.r)));
      }
      return s.k === 'sector' ? [...out, s.c] : out;
    }
    case 'box':
      return boxCorners(s);
    case 'angle':
      return [s.a, s.o, s.b];
    case 'group':
      return s.items.flatMap(reach);
    default:
      return outline(s);
  }
}
