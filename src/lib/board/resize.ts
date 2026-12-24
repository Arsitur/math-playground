import { findKind } from '../objects/registry';
import { boundsOf } from './geometry';
import type { BoardObject, Box, Point } from './types';

/** Compass points for boxes; `a` and `b` are the ends of a line. */
export type HandleName = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'a' | 'b';

const CORNERS: readonly HandleName[] = ['nw', 'ne', 'se', 'sw'];
const SIDES: readonly HandleName[] = ['n', 'e', 's', 'w'];

const isLine = (o: BoardObject): boolean =>
  o.type === 'shape' && (o.kind === 'line' || o.kind === 'arrow');

/** Which handles a selection has. */
export function handlesOf(objects: readonly BoardObject[]): readonly HandleName[] {
  if (objects.length === 0) return [];
  if (objects.length > 1) {
    return objects.some((o) => findKind(o.type)?.resize !== 'none') ? CORNERS : [];
  }
  const [only] = objects;
  if (isLine(only)) return ['a', 'b'];
  switch (findKind(only.type)?.resize) {
    case 'free':
      return [...CORNERS, ...SIDES];
    case 'keep':
      return CORNERS;
    case 'width':
      return ['e', 'w'];
    default:
      return [];
  }
}

/** Where a handle sits on a box, or on a line. */
export function handlePoint(box: Box, handle: HandleName, line?: BoardObject): Point {
  if (handle === 'a' || handle === 'b') return endOf(line!, handle);
  return {
    x: handle.includes('w') ? box.x : handle.includes('e') ? box.x + box.w : box.x + box.w / 2,
    y: handle.includes('n') ? box.y : handle.includes('s') ? box.y + box.h : box.y + box.h / 2
  };
}

/** The start (`a`) or the tip (`b`) of a line or an arrow. */
export function endOf(line: BoardObject, end: 'a' | 'b'): Point {
  const [fx, fy] = line.type === 'shape' ? line.flip : [false, false];
  const first = end === 'a';
  return {
    x: line.x + (first === fx ? line.w : 0),
    y: line.y + (first === fy ? line.h : 0)
  };
}

/** The box and direction of a line from `a` to `b`. */
export const lineBetween = (a: Point, b: Point): Box & { flip: [boolean, boolean] } => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  w: Math.abs(a.x - b.x),
  h: Math.abs(a.y - b.y),
  flip: [a.x > b.x, a.y > b.y]
});

export const CURSORS: Readonly<Record<HandleName, string>> = {
  nw: 'nwse-resize',
  se: 'nwse-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
  a: 'move',
  b: 'move'
};

/** The smallest an object may get. */
const least = (o: BoardObject) => findKind(o.type)?.min ?? { w: 8, h: 8 };

/** The box that `from` becomes when a handle is dragged by `d`, not smaller than `min`. */
export function dragged(
  from: Box,
  handle: HandleName,
  d: Point,
  min: { w: number; h: number },
  keep: boolean
): Box {
  const left = handle.includes('w');
  const top = handle.includes('n');
  const sideways = left || handle.includes('e');
  const upright = top || handle.includes('s');
  let w = sideways ? Math.max(min.w, from.w + (left ? -d.x : d.x)) : from.w;
  let h = upright ? Math.max(min.h, from.h + (top ? -d.y : d.y)) : from.h;
  if (keep && (from.w > 0 || from.h > 0)) {
    const kx = from.w > 0 ? w / from.w : 0;
    const ky = from.h > 0 ? h / from.h : 0;
    // follow whichever side was pulled further, and a side handle on its own
    let k = !upright ? kx : !sideways ? ky : Math.abs(kx - 1) > Math.abs(ky - 1) ? kx || ky : ky || kx;
    k = Math.max(k, Math.min(1, Math.max(ratio(min.w, from.w), ratio(min.h, from.h))));
    w = from.w * k;
    h = from.h * k;
  }
  return {
    x: left ? from.x + from.w - w : sideways || !keep ? from.x : from.x + (from.w - w) / 2,
    y: top ? from.y + from.h - h : upright || !keep ? from.y : from.y + (from.h - h) / 2,
    w,
    h
  };
}
const ratio = (a: number, b: number): number => (b > 0 ? a / b : 0);

/** What dragging a handle of a selection does to each object in it. */
export function resized(
  objects: readonly BoardObject[],
  handle: HandleName,
  d: Point,
  keep: boolean
): Map<string, Partial<BoardObject>> {
  const patches = new Map<string, Partial<BoardObject>>();
  if (objects.length === 1) {
    const [only] = objects;
    const kind = findKind(only.type)?.resize ?? 'none';
    if (kind === 'none') return patches;
    const box = dragged(only, handle, d, least(only), keep || kind === 'keep');
    // a note finds its own height once it knows its width
    if (kind === 'width') patches.set(only.id, { x: box.x, w: box.w, ...fixedWidth(only) });
    else patches.set(only.id, box);
    return patches;
  }

  const from = boundsOf(objects);
  if (!from) return patches;
  const to = dragged(from, handle, d, { w: 12, h: 12 }, true);
  const k = from.w > 0 ? to.w / from.w : from.h > 0 ? to.h / from.h : 1;
  for (const o of objects) {
    const patch: Partial<BoardObject> & { size?: number } = {
      x: to.x + (o.x - from.x) * k,
      y: to.y + (o.y - from.y) * k
    };
    if (findKind(o.type)?.resize !== 'none') {
      patch.w = o.w * k;
      patch.h = o.h * k;
      // text grows with everything else; the width of a pen line follows from the box
      if (o.type === 'note') patch.size = o.size * k;
    }
    patches.set(o.id, patch);
  }
  return patches;
}

const fixedWidth = (o: BoardObject): Partial<BoardObject> =>
  o.type === 'note' ? { fixed: true } : {};

/**
 * The frame around a selection, in CSS pixels: a little outside it, more so for tiny things. Text
 * fills its box to the last letter, and the handles at its sides should not touch it.
 */
export function frameOf(s: Box, objects: readonly BoardObject[]): Box {
  const text = objects.length === 1 && findKind(objects[0].type)?.resize === 'width';
  const least = 16;
  const x = Math.max(text ? 8 : 4, (least - s.w) / 2);
  const y = Math.max(4, (least - s.h) / 2);
  return { x: s.x - x, y: s.y - y, w: s.w + 2 * x, h: s.h + 2 * y };
}
