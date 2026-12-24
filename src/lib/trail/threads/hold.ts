import { areaOf, centreOf, contains, grow } from '../../board/geometry';
import type { BoardObject, Point } from '../../board/types';

/** Something that has things in it, so that its empty middle may as well be the paper. */
const isFrame = (o: BoardObject): boolean =>
  o.type === 'idea' || (o.type === 'shape' && !o.fill && (o.kind === 'rect' || o.kind === 'ellipse'));

/** Strokes and lines are drawings on the paper, not things one could tie something to. */
const isDrawing = (o: BoardObject): boolean =>
  o.type === 'ink' ||
  o.type === 'thread' ||
  (o.type === 'shape' && (o.kind === 'line' || o.kind === 'arrow'));

/**
 * What an arrow with an end at this place holds on to: the topmost thing there, or else the
 * innermost frame around it. `objects` come back to front.
 */
export function holdAt(
  objects: readonly BoardObject[],
  at: Point,
  reach: number
): BoardObject | null {
  let frame: BoardObject | null = null;
  for (let i = objects.length - 1; i >= 0; i--) {
    const o = objects[i];
    if (isDrawing(o) || !contains(grow(o, reach), at)) continue;
    if (!isFrame(o)) return o;
    if (!frame || areaOf(o) < areaOf(frame)) frame = o;
  }
  return frame;
}

/**
 * Whether an arrow between these two ties them together. It does not when it stays within one of
 * them: from a remark on a plane to a place on the same plane, or around inside of an idea.
 */
export const ties = (a: BoardObject | null, b: BoardObject | null): boolean =>
  a !== null && b !== null && a.id !== b.id && !holds(a, b) && !holds(b, a);

const holds = (outer: BoardObject, inner: BoardObject): boolean =>
  areaOf(outer) > areaOf(inner) && contains(outer, centreOf(inner));
