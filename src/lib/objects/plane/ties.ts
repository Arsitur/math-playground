import { board } from '../../board/current.svelte';
import { newId } from '../../board/ids';
import type { Gesture } from '../../board/store.svelte';
import type { PlaneObject } from '../../board/types';
import { allPlanes, lookAt } from './explorer';
import { windowOf } from './window';

/** What planes can share: the range of an axis, or how long one unit is. */
export type Shared = 'x' | 'y' | 'scale';

export const LABELS: Readonly<Record<Shared, string>> = {
  x: 'Same range across',
  y: 'Same range upright',
  scale: 'Same scale'
};

/** The other planes that share this with one. */
export const partnersOf = ({ id, tie }: PlaneObject, key: Shared): PlaneObject[] =>
  tie?.[key] === undefined
    ? []
    : [...allPlanes()].filter((plane) => plane.id !== id && plane.tie?.[key] === tie[key]);

/** True when all of them share it with one another. */
export const areTied = (planes: readonly PlaneObject[], key: Shared): boolean => {
  const name = planes[0]?.tie?.[key];
  return name !== undefined && planes.every((plane) => plane.tie?.[key] === name);
};

/**
 * A name for a tie: the id of one of the planes. Copies of all of them are then tied to one
 * another, and no longer to the originals.
 */
function nameFor(planes: readonly PlaneObject[], key: Shared): string {
  const known = planes.find((plane) => plane.tie?.[key] !== undefined);
  if (known) return known.tie![key]!;
  const taken = new Set([...allPlanes()].map((plane) => plane.tie?.[key]));
  return planes.find(({ id }) => !taken.has(id))?.id ?? newId();
}

/** What is written in the history when planes stop sharing something. */
const OWN: Readonly<Record<Shared, string>> = {
  x: 'A range of its own across',
  y: 'A range of its own upright',
  scale: 'A scale of its own'
};

function withTie({ tie }: PlaneObject, key: Shared, name: string | undefined): PlaneObject['tie'] {
  const next = { ...tie, [key]: name };
  if (name === undefined) delete next[key];
  return Object.keys(next).length ? next : undefined;
}

/** Makes planes share something, or stop doing so. The first one keeps what it shows. */
export function toggleTie(planes: readonly PlaneObject[], key: Shared): void {
  const [first] = planes;
  if (!first) return;
  const name = areTied(planes, key) ? undefined : nameFor(planes, key);
  const gesture = board.gesture(name === undefined ? OWN[key] : LABELS[key]);
  for (const plane of planes) gesture.update(plane.id, { tie: withTie(plane, key, name) });
  const leader = board.objects.get(first.id) as PlaneObject | undefined;
  if (leader && name !== undefined) lookAt(leader, windowOf(leader), gesture);
  gesture.commit();
}

/**
 * A plane has another size. When it shares its scale with one that has not, it shows more or less
 * than before instead of stretching what it shows. The side that was not pulled stays in place.
 */
export function keepScale(
  plane: PlaneObject,
  before: PlaneObject,
  gesture: Gesture,
  along: ReadonlySet<string>
): void {
  if (partnersOf(plane, 'scale').every(({ id }) => along.has(id))) return;
  const { x0, x1, y0, y1 } = windowOf(before);
  const [w, h] = [((x1 - x0) / before.w) * plane.w, ((y1 - y0) / before.h) * plane.h];
  const [fromLeft, fromTop] = [plane.x !== before.x, plane.y !== before.y];
  const view = {
    ...(fromLeft ? { x0: x1 - w, x1 } : { x0, x1: x0 + w }),
    ...(fromTop ? { y0, y1: y0 + h } : { y0: y1 - h, y1 })
  };
  lookAt(plane, view, gesture);
}
