import { centreOf, contains, overlaps } from '../../board/geometry';
import type { Box, Point } from '../../board/types';

/** Where a branch goes. Pure, in board units. */

/** Room between an original and its branch: enough to read what is written on the thread. */
const ASIDE = 150;
/** Room above a branch, for its title, and below the one before it. */
const APART = 72;
/** Room to whatever else is around. */
const CLEAR = 24;
/** A step sideways counts for more than one down: the branches of one thing stay in a column. */
const SIDEWAYS = 2.5;
/** What it costs to stretch the idea around it over something that is not in it. */
const SWALLOWS = 4000;
/** Room between a branch and the frame around it and its original. */
const EDGE = 40;
/** So many places are tried in each column. */
const TRIES = 3;

export interface Spot {
  /** What the branch is a copy of. */
  from: Box;
  size: { w: number; h: number };
  /** Everything that must not be covered. */
  others: readonly Box[];
  /** The branches that were made of the same thing before. */
  earlier: readonly Box[];
  /** The ideas around the original, each with the things that are not in it. */
  around: readonly { idea: Box; outside: readonly Box[] }[];
}

/**
 * A free place for a branch: to the right of what it is a copy of, or below the branch that was
 * made of the same thing before. Never on top of anything.
 */
export function placeFor({ from, size, others, earlier, around }: Spot): Point {
  const lowest = earlier.reduce<Box | null>((low, b) => (low && end(low) >= end(b) ? low : b), null);
  const right = lowest ? lowest.x : from.x + from.w + ASIDE;
  const top = lowest ? end(lowest) + APART : from.y;
  const obstacles = [from, ...others].sort((a, b) => a.y - b.y);
  const { w, h } = size;

  let best: Point | null = null;
  let least = Infinity;
  const columns = [right, ...obstacles.map((o) => o.x + o.w + ASIDE)].filter((x) => x >= right);
  // inside of an idea that has no room to its right there may still be some below
  if (around.length > 0 && !lowest) columns.push(from.x);
  for (const x of [...new Set(columns)].sort((a, b) => a - b)) {
    const below = x < right;
    const aside = Math.abs(x - right) * (below ? 1 : SIDEWAYS);
    if (!below && aside >= least) break;
    let y = below ? end(from) + APART : top;
    for (let i = 0; i < (around.length > 0 ? TRIES : 1); i++) {
      y = firstFree(obstacles, x, y, size);
      const cost = aside + (y - top) + SWALLOWS * swallowed({ x, y, w, h }, around);
      if (cost < least) {
        least = cost;
        best = { x, y };
      }
      y += APART;
    }
  }
  return best!;
}

const end = (b: Box): number => b.y + b.h;

/** The first place from `y` on down where it fits. The obstacles come from top to bottom. */
function firstFree(obstacles: readonly Box[], x: number, y: number, { w, h }: Spot['size']): number {
  for (const o of obstacles) {
    if (o.x > x + w + CLEAR || o.x + o.w < x - CLEAR) continue;
    if (o.y > y + h + CLEAR) break;
    if (end(o) > y - APART) y = end(o) + APART;
  }
  return y;
}

/** How many things the ideas around it would take in if they grew to hold this. */
const swallowed = (box: Box, around: Spot['around']): number =>
  around.reduce((count, { idea, outside }) => {
    const grown = grownFor(idea, box);
    if (!grown) return count;
    const next = { ...idea, ...grown };
    return count + outside.filter((o) => overlaps(next, o) && !overlaps(idea, o)).length;
  }, 0);

/** The idea, made large enough for something in it. Null when it already is. */
export function grownFor(idea: Box, box: Box): { w: number; h: number } | null {
  const w = Math.max(idea.w, box.x + box.w + EDGE - idea.x);
  const h = Math.max(idea.h, box.y + box.h + EDGE - idea.y);
  return w > idea.w || h > idea.h ? { w, h } : null;
}

/** Whether something is in the way of a branch: an idea that is around the original is not. */
export const inTheWay = (other: Box & { type: string }, from: Box): boolean =>
  other.type !== 'thread' && (other.type !== 'idea' || !contains(other, centreOf(from)));
