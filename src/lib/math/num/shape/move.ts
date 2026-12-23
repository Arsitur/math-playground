/**
 * Moving shapes: every point goes through a matrix or a function.
 *
 * The result is the simplest kind that is still true. A scaled circle stays a circle, a sheared
 * one becomes a polygon with the same area as the real thing.
 */

import { MathError, matrix, type Matrix, type P, type Shape, type ShapeKind } from '../../value';
import { turn } from '../complex';
import {
  angle,
  arc,
  ball,
  box,
  brace,
  circle,
  disk,
  ends,
  group,
  label,
  path,
  point,
  polygon,
  rect,
  ring,
  sector,
  type Of
} from './make';
import { bounds, reach } from './measure';
import { outline, ROUND } from './outline';
import { between, distance, dotP, minus, times } from './points';
import { ballFaces, boxFaces } from './solid';

/** Entries this small, compared with the largest, are rounding. */
const FLAT = 1e-12;

/** p ↦ m p + b. Points without a third coordinate are in the plane z = 0. */
interface Affine {
  m: Matrix;
  b: P;
}

const plane = (a: number, b: number, c: number, d: number): Matrix => matrix(2, 2, [a, b, c, d]);

function send({ m, b }: Affine, p: P): P {
  const out: number[] = [];
  for (let i = 0; i < m.rows; i++) {
    let sum = b[i] ?? 0;
    for (let j = 0; j < m.cols; j++) sum += m.d[i * m.cols + j] * (p[j] ?? 0);
    out.push(sum);
  }
  if (out.length === 1) out.push(0);
  // a matrix of the plane leaves the height alone
  if (m.cols === 2 && m.rows === 2 && p.length === 3) out.push(p[2] + (b[2] ?? 0));
  return out;
}

/**
 * What a flat map does to round things: `turned` when it only turns, mirrors and scales, `k` being
 * the scale.
 */
interface Look {
  a: number;
  b: number;
  c: number;
  d: number;
  straight: boolean;
  swapped: boolean;
  turned: boolean;
  mirrored: boolean;
  k: number;
}

function look({ rows, cols, d: m }: Matrix): Look | null {
  if (rows !== 2 || cols !== 2) return null;
  const [a, b, c, d] = m;
  const tiny = FLAT * Math.max(Math.abs(a), Math.abs(b), Math.abs(c), Math.abs(d));
  const zero = (x: number) => Math.abs(x) <= tiny;
  const rotates = zero(a - d) && zero(b + c);
  const mirrors = zero(a + d) && zero(b - c);
  return {
    a,
    b,
    c,
    d,
    straight: zero(b) && zero(c),
    swapped: zero(a) && zero(d),
    turned: rotates || mirrors,
    mirrored: mirrors && !rotates,
    k: Math.hypot(a, c)
  };
}

/** The one place where kinds are kept or given up. */
function affine(s: Shape, f: Affine): Shape {
  const at = (p: P) => send(f, p);
  switch (s.k) {
    case 'point':
      return point(at(s.p));
    case 'segment':
    case 'line':
    case 'ray':
    case 'arrow':
      return ends(s.k, at(s.a), at(s.b));
    case 'brace':
      return brace(at(s.a), at(s.b), s.text);
    case 'angle':
      return angle(at(s.a), at(s.o), at(s.b));
    case 'label':
      return label(s.text, at(s.at));
    case 'polygon':
      return polygon(s.pts.map(at));
    case 'path':
      return path(s.pts.map(at));
    case 'group':
      return group(s.items.map((item) => affine(item, f)));
    case 'box':
      return affineBox(s, f);
    case 'ball': {
      const k = evenly(f.m);
      if (k !== null) return ball(at(s.c), s.r * k);
      return group(ballFaces(s.c, s.r).map((face) => polygon(face.map(at))));
    }
  }

  const l = look(f.m);
  if (s.k === 'rect') {
    const [e = 0, g = 0] = f.b;
    if (l?.straight) {
      // the corner may change places, but a mirror image does not turn an area negative
      const x = (l.a < 0 ? l.a * (s.x + s.w) : l.a * s.x) + e;
      const y = (l.d < 0 ? l.d * (s.y + s.h) : l.d * s.y) + g;
      return rect(x, y, Math.abs(l.a) * s.w, Math.abs(l.d) * s.h);
    }
    if (l?.swapped) {
      const x = (l.b < 0 ? l.b * (s.y + s.h) : l.b * s.y) + e;
      const y = (l.c < 0 ? l.c * (s.x + s.w) : l.c * s.x) + g;
      return rect(x, y, Math.abs(l.b) * s.h, Math.abs(l.c) * s.w);
    }
    return polygon(outline(s).map(at));
  }

  if (!l?.turned) return loosen(s, at);
  const c = at(s.c);
  const { k } = l;
  if (s.k === 'ring') return ring(c, s.r * k, s.dr * k);
  if (s.k === 'arc' || s.k === 'sector') {
    const by = Math.atan2(l.c, l.a);
    const make = s.k === 'arc' ? arc : sector;
    return l.mirrored
      ? make(c, s.r * k, by - s.to, by - s.from)
      : make(c, s.r * k, s.from + by, s.to + by);
  }
  return s.k === 'circle' ? circle(c, s.r * k) : disk(c, s.r * k);
}

/** Round shapes as points, sent one by one. */
function loosen(
  s: Of<'ring' | 'circle' | 'disk' | 'arc' | 'sector'>,
  at: (p: P) => P,
  exact = false
): Shape {
  const pts = outline(s, ROUND, exact).map(at);
  if (s.k === 'arc') return path(pts);
  return s.k === 'circle' ? path([...pts, pts[0]]) : polygon(pts);
}

function affineBox(s: Of<'box'>, f: Affine): Shape {
  const m = spaceMatrix(f.m);
  if (!m) return group(boxFaces(s).map((face) => polygon(face.map((p) => send(f, p)))));
  const straight = m.every((x, i) => i % 4 === 0 || Math.abs(x) <= FLAT);
  if (!straight) return group(boxFaces(s).map((face) => polygon(face.map((p) => send(f, p)))));
  const sizes = [s.w, s.h, s.d];
  const p = s.p.map((x, i) => {
    const k = m[4 * i];
    return (k < 0 ? k * (x + sizes[i]) : k * x) + (f.b[i] ?? 0);
  });
  return box(p, Math.abs(m[0]) * s.w, Math.abs(m[4]) * s.h, Math.abs(m[8]) * s.d);
}

/** The matrix as it acts on space, or null when it leads somewhere else. */
function spaceMatrix({ rows, cols, d }: Matrix): readonly number[] | null {
  if (rows === 3 && cols === 3) return d;
  return rows === 2 && cols === 2 ? [d[0], d[1], 0, d[2], d[3], 0, 0, 0, 1] : null;
}

/** The scale when a matrix of space keeps balls round, else null. */
function evenly(a: Matrix): number | null {
  const m = spaceMatrix(a);
  if (!m) return null;
  const k = Math.hypot(m[0], m[3], m[6]);
  const tiny = 1e-11 * Math.max(k * k, ...m.map((x) => x * x));
  for (let i = 0; i < 3; i++) {
    for (let j = i; j < 3; j++) {
      const p = m[i] * m[j] + m[3 + i] * m[3 + j] + m[6 + i] * m[6 + j];
      if (!(Math.abs(p - (i === j ? k * k : 0)) <= tiny)) return null;
    }
  }
  return k;
}

const STAY = plane(1, 0, 0, 1);

export const move = (s: Shape, by: P): Shape => {
  if (s.k === 'rect' && by.length === 2) return rect(s.x + by[0], s.y + by[1], s.w, s.h);
  const lift = by.length > 2 && by[2] !== 0;
  if (!lift || s.k === 'box' || s.k === 'ball') return affine(s, { m: STAY, b: by });
  // flat things that leave the ground: rectangles and round shapes have no height of their own
  return affine(s, { m: matrix(3, 3, [1, 0, 0, 0, 1, 0, 0, 0, 1]), b: by });
};

/** A map that keeps the point `c` where it is. */
const around = (m: Matrix, c: P): Affine => ({ m, b: minus(c, send({ m, b: [] }, c)) });

/** Turned by `a` around `c`. In space the axis points up. */
export function rotate(s: Shape, a: number, c: P = [0, 0]): Shape {
  const [x, y] = turn(a);
  return affine(s, around(plane(x, -y, y, x), c));
}

/** `k` times larger as seen from `c`. A list of factors stretches every axis by its own. */
export function scale(s: Shape, k: number | P, c: P = [0, 0]): Shape {
  const [x, y, z = 1] = typeof k === 'number' ? [k, k, k] : k;
  const m = is3d(s) ? matrix(3, 3, [x, 0, 0, 0, y, 0, 0, 0, z]) : plane(x, 0, 0, y);
  return affine(s, around(m, c));
}

const is3d = (s: Shape): boolean => reach(s).some((p) => p.length > 2);

/** Reflected in the line through `p` and `q`. In space this is half a turn around that line. */
export function mirror(s: Shape, p: P, q: P): Shape {
  const d = minus(q, p);
  const size = dotP(d, d);
  const n = d.length > 2 || is3d(s) ? 3 : 2;
  const m: number[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      m.push((2 * (d[i] ?? 0) * (d[j] ?? 0)) / size - (i === j ? 1 : 0));
    }
  }
  return affine(s, around(matrix(n, n, m), p));
}

export type PointMap = (p: P) => P;

const FEW_PLACES: ReadonlySet<ShapeKind> = new Set([
  'point',
  'label',
  'arrow',
  'brace',
  'angle',
  'group'
]);

/** Every point of the shape sent through a matrix or a function. */
export function transform(s: Shape, f: Matrix | PointMap): Shape {
  if (typeof f !== 'function') return throughMatrix(s, f);
  // what is only a few places goes straight through; everything else may turn out to stay straight
  const exact = FEW_PLACES.has(s.k) ? null : asAffine(s, f);
  return exact ? affine(s, exact) : bent(s, f);
}

function throughMatrix(s: Shape, m: Matrix): Shape {
  if (s.k === 'group') return group(s.items.map((item) => throughMatrix(item, m)));
  const deep = is3d(s);
  if (deep && m.cols === 2 && m.rows !== 2) {
    throw new MathError(
      `This matrix is ${m.rows} by 2, so it needs something flat, not something in space.`
    );
  }
  if (m.cols !== 2 && m.cols !== 3) {
    throw new MathError(
      `This matrix is ${m.rows} by ${m.cols}. To move shapes it needs 2 or 3 columns.`
    );
  }
  if (m.rows > 3) {
    throw new MathError(`This matrix is ${m.rows} by ${m.cols}: it leads out of space.`);
  }
  if (!deep && m.cols === 3 && m.rows === 3 && m.d[6] === 0 && m.d[7] === 0) {
    // a matrix of space that keeps this plane in place
    return affine(s, { m: plane(m.d[0], m.d[1], m.d[3], m.d[4]), b: [0, 0] });
  }
  return affine(s, { m, b: [] });
}

/** The affine map `f` coincides with around the shape, if it is one. */
function asAffine(s: Shape, f: PointMap): Affine | null {
  const room = bounds(s);
  if (!room) return null;
  const n = room.min.length;
  const size = Math.max(1e-6, ...room.max.map((x, i) => x - room.min[i]));
  // odd places, so that something symmetric does not look straight by accident
  const spot = (...u: number[]): P => room.min.map((x, i) => x + size * (u[i] ?? 0));
  const o = spot(0.1, 0.13, 0.07);
  const fo = f(o);
  const columns = Array.from({ length: n }, (_, j) => {
    const step = o.map((x, i) => (i === j ? x + 0.8 * size : x));
    return times(minus(f(step), fo), 1 / (0.8 * size));
  });
  const rows = fo.length;
  const m = matrix(
    rows,
    n,
    Array.from({ length: rows * n }, (_, k) => columns[k % n][Math.floor(k / n)])
  );
  const b = minus(fo, send({ m, b: [] }, o));
  const map = { m, b };
  const slack =
    1e-9 * size * Math.max(...m.d.map(Math.abs)) + 1e-13 * Math.max(...fo.map(Math.abs));
  const probes = [
    [0, 0, 0],
    [1, 1, 1],
    [1, 0, 0.5],
    [0, 1, 0.2],
    [0.5, 0.5, 0.5],
    [0.31, 0.77, 0.9],
    [0.62, 0.21, 0.4]
  ];
  return probes.every((u) => {
    const p = spot(...u);
    return distance(f(p), send(map, p)) <= slack;
  })
    ? map
    : null;
}

/** Through a map that bends: edges become curves, so they are followed point by point. */
function bent(s: Shape, f: PointMap): Shape {
  switch (s.k) {
    case 'point':
      return point(f(s.p));
    case 'label':
      return label(s.text, f(s.at));
    case 'arrow':
      return ends('arrow', f(s.a), f(s.b));
    case 'brace':
      return brace(f(s.a), f(s.b), s.text);
    case 'angle':
      return angle(f(s.a), f(s.o), f(s.b));
    case 'segment':
      return curve(dense([s.a, s.b], false).map(f));
    case 'line':
    case 'ray': {
      // endless, so follow it far out with longer and longer steps
      const far = Math.max(100, 100 / Math.max(distance(s.a, s.b), 1e-9));
      const steps = Array.from({ length: 401 }, (_, i) => {
        const u = s.k === 'line' ? i / 200 - 1 : i / 400;
        return far * u * u * u;
      });
      return curve(steps.map((t) => f(between(s.a, s.b, t))));
    }
    case 'path':
      return curve(dense(s.pts, false).map(f));
    case 'rect':
    case 'polygon':
      return polygon(dense(outline(s), true).map(f).filter(isPlace));
    case 'circle':
    case 'disk':
    case 'ring':
    case 'arc':
    case 'sector': {
      const out = loosen(s, f, true);
      if (out.k === 'polygon') return polygon(out.pts.filter(isPlace));
      return out.k === 'path' ? curve(out.pts) : out;
    }
    case 'box':
      return group(boxFaces(s, 6).map((face) => polygon(face.map(f))));
    case 'ball':
      return group(ballFaces(s.c, s.r).map((face) => polygon(face.map(f))));
    case 'group':
      return group(s.items.map((item) => transform(item, f)));
  }
}

const isPlace = (p: P): boolean => p.every(Number.isFinite);

/** A path, broken where the function is not defined. */
function curve(pts: readonly P[]): Shape {
  const parts: P[][] = [[]];
  for (const p of pts) {
    if (isPlace(p)) parts[parts.length - 1].push(p);
    else if (parts[parts.length - 1].length) parts.push([]);
  }
  const paths = parts.filter((part) => part.length > 1).map((part) => path(part));
  return paths.length === 1 ? paths[0] : paths.length ? group(paths) : path([]);
}

/** Extra points along straight edges. */
function dense(pts: readonly P[], closed: boolean): P[] {
  const edges = closed ? pts.length : pts.length - 1;
  const n = Math.max(1, Math.min(64, Math.ceil(ROUND / Math.max(1, edges))));
  const out: P[] = [];
  for (let i = 0; i < edges; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    for (let j = 0; j < n; j++) out.push(between(a, b, j / n));
  }
  if (!closed && pts.length) out.push(pts[pts.length - 1]);
  return out;
}
