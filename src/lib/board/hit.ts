import { inkNear, inkWithin } from '../objects/ink/stroke';
import { contains, distanceToSegment, encloses, grow, overlaps } from './geometry';
import { endOf } from './resize';
import type { BoardObject, Box, ObjectType, Point, ShapeObject } from './types';

/**
 * Whether a point is on an object, give or take `reach` board units. Kinds that are not a plain
 * box say so with `registerHit`.
 */
export type HitTest = (object: BoardObject, at: Point, reach: number) => boolean;

const tests = new Map<ObjectType, HitTest>([
  ['ink', (o, at, reach) => o.type === 'ink' && inkNear(o, at, reach)],
  ['shape', (o, at, reach) => o.type === 'shape' && onShape(o, at, reach)],
  // only its border: what is inside an idea is for the things in it. Its title is an element of
  // its own and is found through that
  ['idea', (o, at, reach) => contains(grow(o, reach), at) && !contains(grow(o, -reach), at)],
  ['thread', () => false]
]);

export function registerHit(type: ObjectType, test: HitTest): void {
  tests.set(type, test);
}

export function hits(object: BoardObject, at: Point, reach: number): boolean {
  const test = tests.get(object.type);
  return test ? test(object, at, reach) : contains(object, at);
}

function onShape(o: ShapeObject, at: Point, reach: number): boolean {
  const slack = reach + o.size / 2;
  if (!contains(grow(o, slack), at)) return false;
  if (o.kind === 'line' || o.kind === 'arrow') {
    return distanceToSegment(at, endOf(o, 'a'), endOf(o, 'b')) <= slack;
  }
  if (o.kind === 'rect') return o.fill || !contains(grow(o, -slack), at);
  // an ellipse, measured as if it were a circle: good enough for a click
  const rx = Math.max(o.w / 2, 1e-6);
  const ry = Math.max(o.h / 2, 1e-6);
  const far = Math.hypot((at.x - o.x - rx) / rx, (at.y - o.y - ry) / ry);
  const slackness = slack / Math.min(rx, ry);
  return o.fill ? far <= 1 + slackness : Math.abs(far - 1) <= slackness;
}

/**
 * The topmost object at a point, or null. `objects` come back to front. Ink lies on top of
 * everything because that is how it is painted, ideas lie underneath.
 */
export function pick(
  objects: readonly BoardObject[],
  at: Point,
  reach: number
): BoardObject | null {
  let thing: BoardObject | null = null;
  let idea: BoardObject | null = null;
  for (let i = objects.length - 1; i >= 0; i--) {
    const o = objects[i];
    if (o.type === 'ink') {
      if (hits(o, at, reach)) return o;
    } else if (o.type === 'idea') {
      if ((!idea || o.w * o.h < idea.w * idea.h) && hits(o, at, reach)) idea = o;
    } else if (!thing && hits(o, at, reach)) thing = o;
  }
  return thing ?? idea;
}

/** What a box dragged around things selects: what it touches, but ideas only when all in it. */
export function within(objects: readonly BoardObject[], box: Box): string[] {
  const found: string[] = [];
  for (const o of objects) {
    if (o.type === 'thread') continue;
    const chosen =
      o.type === 'ink'
        ? inkWithin(o, box)
        : o.type === 'idea'
          ? encloses(box, o)
          : overlaps(o, box) && touches(o, box);
    if (chosen) found.push(o.id);
  }
  return found;
}

/** The box may overlap the box of a diagonal line, or lie inside an outline, without touching it. */
function touches(o: BoardObject, box: Box): boolean {
  if (o.type !== 'shape') return true;
  if (o.kind === 'line' || o.kind === 'arrow') {
    const a = endOf(o, 'a');
    const b = endOf(o, 'b');
    return contains(box, a) || contains(box, b) || crosses(a, b, box);
  }
  return o.fill || !encloses(grow(o, -o.size), box);
}

/** Whether the segment `ab` passes through a box. */
function crosses(a: Point, b: Point, box: Box): boolean {
  let from = 0;
  let to = 1;
  for (const [p, q, low, high] of [
    [a.x, b.x, box.x, box.x + box.w],
    [a.y, b.y, box.y, box.y + box.h]
  ]) {
    const d = q - p;
    if (d === 0) {
      if (p < low || p > high) return false;
      continue;
    }
    const t0 = (low - p) / d;
    const t1 = (high - p) / d;
    from = Math.max(from, Math.min(t0, t1));
    to = Math.min(to, Math.max(t0, t1));
  }
  return from <= to;
}
