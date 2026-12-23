import { board } from '../../board/current.svelte';
import { newId } from '../../board/ids';
import type { PlaneObject } from '../../board/types';
import { allPlanes, lookAt } from './explorer';
import { windowOf } from './window';

/** What planes can share: the range of an axis, or how long one unit is. */
export type Shared = 'x' | 'y' | 'scale';

const LABELS: Readonly<Record<Shared, string>> = {
  x: 'Same range across',
  y: 'Same range upright',
  scale: 'Same scale'
};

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
  const gesture = board.gesture(name === undefined ? `Not the ${LABELS[key].toLowerCase()}` : LABELS[key]);
  for (const plane of planes) gesture.update(plane.id, { tie: withTie(plane, key, name) });
  const leader = board.objects.get(first.id) as PlaneObject | undefined;
  if (leader && name !== undefined) lookAt(leader, windowOf(leader), gesture);
  gesture.commit();
}
