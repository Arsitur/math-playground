import { sameDeep, shifted, type Snapshot } from './changes';
import type { BoardObject } from './types';

/**
 * Brings together two versions of a board that were changed separately, starting from the same
 * `base` (two windows, or a save that was cut short). Works per object and per key; nothing that
 * was made or changed on either side is lost, and a deletion only counts when the other side left
 * the object alone.
 *
 * Where both changed the same thing, the side that was changed last wins: `later` is true when
 * that is `mine`. Returns the objects of the resulting board, back to front.
 */
export function merge(
  base: Snapshot,
  mine: Snapshot,
  theirs: Snapshot,
  later = true
): BoardObject[] {
  const result = new Map<string, BoardObject>(theirs.objects);
  const added: string[] = [];

  for (const id of mine.order) {
    const is = mine.objects.get(id)!;
    const was = base.objects.get(id);
    const other = theirs.objects.get(id);
    if (!was) {
      if (!other) added.push(id);
      if (!other || later) result.set(id, is);
    } else if (!sameDeep(was, is)) {
      if (!other) added.push(id);
      const both = other && (later ? shifted(other, was, is) : shifted(is, was, reuse(was, other)));
      result.set(id, both ?? is);
    }
  }
  for (const [id, was] of base.objects) {
    if (mine.objects.has(id)) continue;
    const other = theirs.objects.get(id);
    if (other && sameDeep(other, was)) result.delete(id);
  }

  const order = [...theirs.order.filter((id) => result.has(id)), ...added];
  return order
    .map((id) => result.get(id)!)
    .filter((o) => o.type !== 'thread' || (result.has(o.a) && result.has(o.b)))
    .map((o) => (o.idea === null || result.has(o.idea) ? o : { ...o, idea: null }));
}

/** `object` with the values of `was` wherever they are equal, so that only real changes differ. */
function reuse(was: BoardObject, object: BoardObject): BoardObject {
  const old = was as unknown as Record<string, unknown>;
  const entries = Object.entries(object).map(([key, value]) => [
    key,
    sameDeep(old[key], value) ? old[key] : value
  ]);
  return Object.fromEntries(entries) as BoardObject;
}
