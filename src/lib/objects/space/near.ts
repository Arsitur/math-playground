/** What somebody points at in a space. All places are in the measure of the box. */
import type { Shape } from '../../math/value';
import type { ViewOf } from '../../math/world-types';
import { partsOf } from '../../draw/shapes';
import { inBox, type Lens, type Ray, type V3 } from './lens';
import type { Blocks, Skin } from './model';

/** A place on something, with how close to it somebody points, in board units on the picture. */
export interface Found<What> {
  at: V3;
  off: number;
  what: What;
}

export const alongRay = ({ from, way }: Ray, t: number): V3 => [
  from[0] + t * way[0],
  from[1] + t * way[1],
  from[2] + t * way[2]
];

/** Where a line of sight first meets a surface inside the box, as its `t`, or Infinity. */
export function meetsSkin({ at, index }: Skin, { from, way }: Ray): number {
  let first = Infinity;
  const [ox, oy, oz] = from;
  const [dx, dy, dz] = way;
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [3 * index[i], 3 * index[i + 1], 3 * index[i + 2]];
    const [ax, ay, az] = [at[a], at[a + 1], at[a + 2]];
    const [ux, uy, uz] = [at[b] - ax, at[b + 1] - ay, at[b + 2] - az];
    const [vx, vy, vz] = [at[c] - ax, at[c + 1] - ay, at[c + 2] - az];
    const [px, py, pz] = [dy * vz - dz * vy, dz * vx - dx * vz, dx * vy - dy * vx];
    const det = ux * px + uy * py + uz * pz;
    if (det === 0) continue;
    const [sx, sy, sz] = [ox - ax, oy - ay, oz - az];
    const u = (sx * px + sy * py + sz * pz) / det;
    // a hair more than the triangle, so that nobody looks through between two of them
    if (u < -1e-6 || u > 1 + 1e-6) continue;
    const [qx, qy, qz] = [sy * uz - sz * uy, sz * ux - sx * uz, sx * uy - sy * ux];
    const v = (dx * qx + dy * qy + dz * qz) / det;
    if (v < -1e-6 || u + v > 1 + 1e-6) continue;
    const t = (vx * qx + vy * qy + vz * qz) / det;
    if (t > 0 && t < first) first = t;
  }
  return first;
}

/** How high surfaces are over a place on the floor of the box: the highest of them, or NaN. */
export function heightOf(skins: readonly { skin: Skin }[], x: number, y: number): number {
  const above = 2;
  const down: Ray = { from: [x, y, above], way: [0, 0, -1] };
  const t = Math.min(...skins.map(({ skin }) => meetsSkin(skin, down)));
  return t < Infinity ? above - t : NaN;
}

/** Which column a line of sight meets first, and where. */
export function meetsBlock({ n, from, size }: Blocks, ray: Ray): { i: number; t: number } | null {
  let best: { i: number; t: number } | null = null;
  for (let i = 0; i < n; i++) {
    let [enter, leave] = [-Infinity, Infinity];
    for (let k = 0; k < 3; k++) {
      const [a, long] = [from[3 * i + k], size[3 * i + k]];
      const p = (a - ray.from[k]) / ray.way[k];
      const q = (a + long - ray.from[k]) / ray.way[k];
      enter = Math.max(enter, Math.min(p, q));
      leave = Math.min(leave, Math.max(p, q));
    }
    if (enter <= leave && enter > 0 && enter < (best?.t ?? Infinity)) best = { i, t: enter };
  }
  return best;
}

/** Where a line of sight goes through a level plane inside the box. */
export function meetsLevel(ray: Ray, height: number): V3 | null {
  const t = (height - ray.from[2]) / ray.way[2];
  const inside = inBox(ray, 1 + 1e-9);
  return inside && t >= inside[0] && t <= inside[1] ? alongRay(ray, t) : null;
}

const SAMPLES = 400;

/** How far from a pointer a place is on the picture. */
function offFrom(at: V3, lens: Lens, x: number, y: number): number {
  if (!at.every((u) => Math.abs(u) <= 1 + 1e-6)) return Infinity;
  const [px, py] = lens.project(at);
  return Math.hypot(px - x, py - y);
}

/** The place on a curve that is closest on the picture. `what` is where on its way it is. */
export function onCurve(
  place: (t: number) => V3,
  [from, to]: readonly [number, number],
  lens: Lens,
  x: number,
  y: number
): Found<number> | null {
  const off = (t: number): number => offFrom(place(t), lens, x, y);
  const step = (to - from) / SAMPLES;
  let [best, least] = [NaN, Infinity];
  for (let k = 0; k <= SAMPLES; k++) {
    const d = off(from + k * step);
    if (d < least) [best, least] = [from + k * step, d];
  }
  if (least === Infinity) return null;
  // closer and closer between its two neighbours
  let [a, b] = [Math.max(Math.min(from, to), best - Math.abs(step)), Math.min(Math.max(from, to), best + Math.abs(step))];
  for (let round = 0; round < 24; round++) {
    const [p, q] = [a + (b - a) * 0.382, a + (b - a) * 0.618];
    if (off(p) < off(q)) b = q;
    else a = p;
  }
  const t = (a + b) / 2;
  const isBetter = off(t) <= least;
  return { at: place(isBetter ? t : best), off: Math.min(off(t), least), what: isBetter ? t : best };
}

/** The same for a curve whose places take long to work out: the closest of those that are known. */
export function amongKnown(
  all: Iterable<readonly [t: number, p: readonly number[]]>,
  place: (p: readonly number[]) => V3,
  lens: Lens,
  x: number,
  y: number
): Found<number> | null {
  let best: Found<number> | null = null;
  for (const [t, p] of all) {
    const at = place(p);
    const off = offFrom(at, lens, x, y);
    if (off < (best?.off ?? Infinity)) best = { at, off, what: t };
  }
  return best;
}

/** More of them than this are not looked at one by one. */
const MOST = 4000;

/** What a shape is about, when it is about one place. */
export function middleOf(shape: Shape): readonly number[] | null {
  switch (shape.k) {
    case 'point':
      return shape.p;
    case 'arrow':
      return shape.b;
    case 'circle':
    case 'disk':
    case 'ball':
      return shape.c;
    case 'box':
      return [shape.p[0] + shape.w / 2, shape.p[1] + shape.h / 2, (shape.p[2] ?? 0) + shape.d];
    default:
      return null;
  }
}

/** The closest of some points, or of other shapes that are about one place. */
export function onShapes(
  { n, at }: ViewOf<'shapes'>,
  place: (p: readonly number[]) => V3,
  lens: Lens,
  x: number,
  y: number
): Found<{ i: number; shape: Shape; p: readonly number[] }> | null {
  let best: Found<{ i: number; shape: Shape; p: readonly number[] }> | null = null;
  const step = Math.max(1, Math.ceil(n / MOST));
  for (let i = 0; i < n; i += step) {
    for (const shape of partsOf(at(i))) {
      const p = middleOf(shape);
      if (!p) continue;
      const u = place(p);
      const off = offFrom(u, lens, x, y);
      if (off < (best?.off ?? Infinity)) best = { at: u, off, what: { i, shape, p } };
    }
  }
  return best;
}

/** How high a place would have to be, straight above or below `at`, to be right under a pointer. */
export function heightUnder(lens: Lens, { from, way }: Ray, at: V3): number {
  const { size } = lens.room;
  // the two lines where they come closest to each other, in the box as it looks
  const real = (p: V3): V3 => [p[0] * size[0], p[1] * size[1], p[2] * size[2]];
  const [o, d, p] = [real(from), real(way), real(at)];
  const w = [o[0] - p[0], o[1] - p[1], o[2] - p[2]];
  const [dd, dz, dw] = [d[0] ** 2 + d[1] ** 2 + d[2] ** 2, d[2], d[0] * w[0] + d[1] * w[1] + d[2] * w[2]];
  const under = dd - dz * dz;
  // from straight above every height is under the pointer
  if (under < 1e-9 * dd) return at[2];
  return at[2] + (dd * w[2] - dz * dw) / under / size[2];
}
