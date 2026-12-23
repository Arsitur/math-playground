import { boundsOf } from './geometry';
import { endOf } from './resize';
import type { BoardObject, Color, InkObject, ObjectType } from './types';

/** A tiny picture of a board for the list of boards: boxes and simplified ink. */
export interface Sketch {
  w: number;
  h: number;
  marks: Mark[];
}
export interface Mark {
  t: ObjectType;
  c: Color;
  /** x, y, w, h; for ink, and for straight lines, which are kept as ink, x, y, x, y … */
  p: number[];
  /** Width of the stroke for ink, height of a line for writing. */
  s?: number;
  /** An ellipse and not a box. */
  o?: 1;
}

/** The longer side of a sketch. Everything in it is a whole number. */
export const SKETCH = 480;
/** What a sketch shows at least, in board units, so that a single word does not fill all of it. */
const LEAST = 640;
const MOST = 500;
const INK_POINTS = 14;

const bones = new WeakMap<number[], number[]>();

/** A few points that keep the shape of a stroke, relative to it, without pressure. */
function bonesOf(ink: InkObject): number[] {
  let few = bones.get(ink.pts);
  if (!few) {
    const n = ink.pts.length / 3;
    const count = Math.min(n, INK_POINTS);
    few = [];
    for (let i = 0; i < count; i++) {
      const at = count === 1 ? 0 : Math.round((i * (n - 1)) / (count - 1));
      few.push(ink.pts[at * 3], ink.pts[at * 3 + 1]);
    }
    bones.set(ink.pts, few);
  }
  return few;
}

export function sketchOf(objects: readonly BoardObject[]): Sketch {
  const seen = objects.filter((o) => o.type !== 'thread');
  const box = boundsOf(seen);
  if (!box) return { w: 0, h: 0, marks: [] };
  const k = SKETCH / Math.max(box.w, box.h, LEAST);
  const x = (v: number) => Math.round((v - box.x) * k);
  const y = (v: number) => Math.round((v - box.y) * k);

  // with too many, the large ones tell more about a board than the first ones
  const chosen =
    seen.length <= MOST
      ? seen
      : new Set([...seen].sort((a, b) => b.w + b.h - a.w - a.h).slice(0, MOST));
  const marks: Mark[] = [];
  for (const o of seen) {
    if (chosen instanceof Set && !chosen.has(o)) continue;
    const c = 'color' in o ? o.color : 'gray';
    if (o.type === 'ink') {
      const sx = o.of[0] ? o.w / o.of[0] : 1;
      const sy = o.of[1] ? o.h / o.of[1] : 1;
      const p = bonesOf(o).map((v, i) => (i % 2 ? y(o.y + v * sy) : x(o.x + v * sx)));
      marks.push({ t: 'ink', c, p, s: Math.max(1, Math.round(o.size * k)) });
    } else if (o.type === 'shape' && (o.kind === 'line' || o.kind === 'arrow')) {
      const [a, b] = [endOf(o, 'a'), endOf(o, 'b')];
      const p = [x(a.x), y(a.y), x(b.x), y(b.y)];
      marks.push({ t: 'ink', c, p, s: Math.max(1, Math.round(o.size * k)) });
    } else {
      const p = [x(o.x), y(o.y), Math.round(o.w * k), Math.round(o.h * k)];
      const mark: Mark = { t: o.type, c, p };
      if (o.type === 'note') mark.s = Math.max(1, Math.round(o.size * 1.5 * k));
      if (o.type === 'shape' && o.kind === 'ellipse') mark.o = 1;
      marks.push(mark);
    }
  }
  return { w: Math.round(box.w * k), h: Math.round(box.h * k), marks };
}
