import { board } from '../board/current.svelte';
import { contains, centreOf, grow, overlaps } from '../board/geometry';
import type { Gesture } from '../board/store.svelte';
import type { BoardObject, Box, IdeaObject, Point } from '../board/types';

/** Room between something and what is put next to it. */
const GAP = 48;
/** Room that is kept to everything else. */
const CLEAR = 16;
/** Room between things and the frame of the idea they are in. */
const EDGE = 28;

interface Size {
  w: number;
  h: number;
}

/**
 * As large as wanted, or as large as can be seen at once: on a phone nothing new should be wider
 * than the screen. Both sides become smaller alike, unless only the width can.
 */
export function fitting({ w, h }: Size, seen: Size, least: Size, keepHeight = false): Size {
  const k = Math.min(1, seen.w / w, keepHeight ? 1 : seen.h / h);
  return { w: Math.max(w * k, Math.min(w, least.w)), h: keepHeight ? h : Math.max(h * k, Math.min(h, least.h)) };
}

/**
 * A free place for something of this size next to `near`: to its right when there is room there,
 * below it otherwise, and never on top of anything. `seen` is what can be seen of the board at
 * once: both of them, if possible.
 */
export function freePlace(near: Box, size: Size, others: readonly Box[], seen?: Size): Point {
  const right = near.x + near.w + GAP;
  const below = near.y + near.h + GAP * 0.75;
  // next to whatever is in the way there can be room again
  const xs = [right, near.x, ...others.map((o) => o.x + o.w + GAP)].filter((x) => x >= near.x);
  const ys = [near.y, below, ...others.map((o) => o.y + o.h + GAP * 0.75)].filter((y) => y >= near.y);
  let best: Point = { x: right, y: near.y };
  let least = Infinity;
  for (const x of new Set(xs)) {
    for (const y of new Set(ys)) {
      let away = Math.max(0, x - right) + 1.3 * Math.max(0, y - near.y) + (x < right ? 60 : 0);
      if (seen) {
        const w = Math.max(near.x + near.w, x + size.w) - near.x;
        const h = Math.max(near.y + near.h, y + size.h) - near.y;
        away += 3 * (Math.max(0, w - seen.w) + Math.max(0, h - seen.h));
      }
      if (away >= least) continue;
      const spot = grow({ ...size, x, y }, CLEAR);
      if (overlaps(spot, near) || others.some((o) => overlaps(spot, o))) continue;
      best = { x, y };
      least = away;
    }
  }
  return best;
}

/** What something new may not cover, near an object: everything but the frame it is in. */
export function neighbours(of: BoardObject): Box[] {
  const middle = centreOf(of);
  return [...board.objects.values()].filter((o) => {
    if (o.id === of.id || o.type === 'thread') return false;
    // an idea is only in the way for those who are not in it
    return o.type !== 'idea' || !contains(o, middle);
  });
}

/** Makes the frames around an object large enough for a new neighbour of it. */
export function makeRoom(gesture: Gesture, near: BoardObject, box: Box): void {
  for (let id = near.idea; id !== null; ) {
    const idea = board.objects.get(id) as IdeaObject | undefined;
    if (!idea) return;
    const w = Math.max(idea.w, box.x + box.w + EDGE - idea.x);
    const h = Math.max(idea.h, box.y + box.h + EDGE - idea.y);
    if (w > idea.w || h > idea.h) gesture.update(id, { w, h });
    id = idea.idea;
  }
}
