import { withContents } from '../../board/ideas';
import type { BoardObject } from '../../board/types';

/** What goes along when something branches off. Pure. */

type Objects = ReadonlyMap<string, BoardObject>;

/**
 * The given things, everything that was made to show them (and to show that again), and what the
 * ideas among all of these hold. Without threads.
 */
export function wholeOf(ids: Iterable<string>, objects: Objects): Set<string> {
  const shows = new Map<string, string[]>();
  for (const o of objects.values()) {
    if (o.type !== 'thread' || o.kind !== 'view') continue;
    const all = shows.get(o.a);
    if (all) all.push(o.b);
    else shows.set(o.a, [o.b]);
  }
  let whole = withContents(ids, objects.values());
  for (let size = -1; size !== whole.size; ) {
    size = whole.size;
    const more = [...whole].flatMap((id) => shows.get(id) ?? []);
    whole = withContents([...whole, ...more], objects.values());
  }
  return new Set([...whole].filter((id) => (objects.get(id)?.type ?? 'thread') !== 'thread'));
}

/** The ones among them that no idea among them holds. */
export const rootsOf = (whole: ReadonlySet<string>, objects: Objects): BoardObject[] =>
  [...whole]
    .map((id) => objects.get(id)!)
    .filter(({ idea }) => idea === null || !whole.has(idea));

/** The idea that all of these are in, or null. */
export function homeOfAll(roots: readonly BoardObject[]): string | null {
  const [first] = roots;
  return first && roots.every((o) => o.idea === first.idea) ? first.idea : null;
}

/**
 * The branch that these things are all of, or null. Whoever wants to try something else with
 * everything in a branch means the branch, and not another frame inside of it.
 */
export function branchOfAll(whole: ReadonlySet<string>, objects: Objects): string | null {
  const home = homeOfAll(rootsOf(whole, objects));
  if (home === null) return null;
  let isBranch = false;
  for (const o of objects.values()) {
    if (o.type === 'thread') isBranch ||= o.kind === 'branch' && o.b === home;
    else if (o.idea === home && !whole.has(o.id)) return null;
  }
  return isBranch ? home : null;
}
