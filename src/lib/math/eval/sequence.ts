import type { Entry } from './entry';
import type { World } from './world';

/** Where a sequence starts: at the earliest term somebody gave, otherwise at 1. */
export function firstTerm(world: World, entry: Entry): number {
  if (entry.st.k !== 'recur') return 1;
  const given = world.starts(entry.st.name, entry.line);
  return given.size ? Math.min(...given.keys()) : 1;
}
