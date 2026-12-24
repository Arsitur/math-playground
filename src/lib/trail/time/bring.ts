import type { Snapshot } from '../../board/changes';
import { copiesOf, gathered } from '../../board/copies';
import { boundsOf, overlaps } from '../../board/geometry';
import type { Draft } from '../../board/store.svelte';
import type { BoardObject, Point, ThreadObject } from '../../board/types';
import { freePlace } from '../../objects/beside';
import { findKind } from '../../objects/registry';

/**
 * Things from an earlier board, ready to be put on the one of today. What is no longer there comes
 * back as itself, so that whatever still points to it finds it again. Of what is still there, a
 * copy is made. At its old place when that is free, otherwise next to it.
 */
export function broughtBack(
  ids: readonly string[],
  past: Snapshot,
  now: Snapshot,
  /** Whether a line of math is on the board of today. */
  hasLine: (line: string) => boolean
): Draft[] {
  const things = gathered(ids, past.order, past.objects);
  const solid = things.filter((o) => o.type !== 'thread');
  const box = boundsOf(solid);
  if (!box) return [];

  const linesOf = (o: BoardObject) => findKind(o.type)?.lines?.(o) ?? [];
  const isGone = things.every((o) => !now.objects.has(o.id) && !linesOf(o).some(({ id }) => hasLine(id)));

  const others = [...now.objects.values()].filter((o) => o.type !== 'thread' && o.type !== 'idea');
  const isFree = !others.some((o) => overlaps(o, box));
  const at = isFree ? box : freePlace(box, box, others);
  const by: Point = { x: at.x - box.x, y: at.y - box.y };
  if (!isGone) return copiesOf(things, by);

  const mine = new Set(things.map((o) => o.id));
  const back = things.map(
    (o): Draft => ({
      ...o,
      x: o.x + by.x,
      y: o.y + by.y,
      // the idea that it was in may be gone, or not be around it any more
      idea: o.idea !== null && mine.has(o.idea) ? o.idea : null
    })
  );
  return [...back, ...tiesOf(mine, past, now)];
}

/** The threads between what comes back and what is still there. */
function tiesOf(mine: ReadonlySet<string>, past: Snapshot, now: Snapshot): ThreadObject[] {
  return [...past.objects.values()].filter((o): o is ThreadObject => {
    if (o.type !== 'thread' || now.objects.has(o.id) || mine.has(o.a) === mine.has(o.b)) return false;
    return now.objects.has(mine.has(o.a) ? o.b : o.a);
  });
}
