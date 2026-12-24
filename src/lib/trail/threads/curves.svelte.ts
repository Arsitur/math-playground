import { board, live } from '../../board/current.svelte';
import type { BoardObject, ThreadObject } from '../../board/types';
import { curveBetween, type Curve, type End } from './path';

/** The threads on the board. */
class Threads {
  readonly #ids = $derived(board.order.filter((id) => board.objects.get(id)?.type === 'thread'));

  /** All of them, back to front. */
  readonly all = $derived(this.#ids.flatMap((id) => (board.get(id) as ThreadObject) ?? []));

  /** What was made to show a thing, by its id. */
  readonly shows = $derived.by(() => {
    const shows = new Map<string, string[]>();
    for (const { kind, a, b } of this.all) {
      if (kind !== 'view') continue;
      const made = shows.get(a);
      if (made) made.push(b);
      else shows.set(a, [b]);
    }
    return shows;
  });
}

export const threads = new Threads();

/** The sides that each thread took last. */
const habits = new Map<string, Curve['sides']>();

/** More things than this are not looked at to find where a branch had best start. */
const MOST = 24;

/** The curve of a thread as its ends are now. Reactive; null when an end is not there. */
export function curveOf(thread: ThreadObject): Curve | null {
  const b = board.get(thread.b);
  if (!b) return null;
  const end = endOf(b);
  let best: Curve | null = null;
  for (const start of startsOf(thread)) {
    const curve = curveBetween(endOf(start), end, habits.get(thread.id));
    if (!best || curve.cost < best.cost) best = curve;
  }
  if (best) habits.set(thread.id, best.sides);
  return best;
}

/** What went along into a branch was several things: it starts at the one that is best placed. */
function startsOf(thread: ThreadObject): BoardObject[] {
  const a = board.get(thread.a);
  if (!a) return [];
  if (thread.kind !== 'branch' || a.type === 'idea') return [a];
  const ids = new Set([a.id]);
  for (const [was] of thread.lines ?? []) {
    const owner = live.whereIs(was);
    if (owner !== undefined) ids.add(owner);
    if (ids.size >= MOST) break;
  }
  for (const id of ids) {
    if (ids.size < MOST) for (const made of threads.shows.get(id) ?? []) ids.add(made);
  }
  return [...ids].flatMap((id) => board.get(id) ?? []).filter((o) => o.idea !== thread.b);
}

/** The title of an idea stands on its frame, about as wide as this. */
function endOf(o: BoardObject): End {
  const { x, y, w, h } = o;
  if (o.type !== 'idea') return { x, y, w, h };
  const size = Math.max(21, 14 / board.camera.rest);
  const letters = (o.title || 'Idea').length * 0.5 + (o.mood === 'none' ? 1 : 2.4);
  return { x, y, w, h, crown: Math.min(letters * size, w) };
}
