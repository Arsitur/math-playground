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

const MAX_CANDIDATES = 40;
const INK_BUCKET_THRESHOLD = 80;
const INK_BUCKET_SIZE = 128;

/** Picks the closest `limit` unique numbers to `anchor`. */
function nearestCoords(values: readonly number[], anchor: number, limit: number): number[] {
  const unique = [...new Set(values)];
  if (unique.length <= limit) return unique;
  unique.sort((a, b) => Math.abs(a - anchor) - Math.abs(b - anchor));
  return unique.slice(0, limit);
}

/**
 * A free place for something of this size next to `near`: to its right when there is room there,
 * below it otherwise, and never on top of anything. `seen` is what can be seen of the board at
 * once: both of them, if possible.
 */
export function freePlace(near: Box, size: Size, others: readonly Box[], seen?: Size): Point {
  const right = near.x + near.w + GAP;
  const below = near.y + near.h + GAP * 0.75;
  const fitsAt = (x: number, y: number): boolean => {
    const spot = grow({ ...size, x, y }, CLEAR);
    return !overlaps(spot, near) && !others.some((o) => overlaps(spot, o));
  };

  // Fast path when viewport fit isn't constraining right vs. below.
  if (!seen && fitsAt(right, near.y)) return { x: right, y: near.y };
  if (!seen && fitsAt(near.x, below)) return { x: near.x, y: below };

  // Bound candidate search on huge boards so placement stays strictly O(K) even with many boxes.
  const xs = nearestCoords(
    [right, near.x, ...others.map((o) => o.x + o.w + GAP)].filter((x) => x >= near.x),
    right,
    MAX_CANDIDATES
  );
  const ys = nearestCoords(
    [near.y, below, ...others.map((o) => o.y + o.h + GAP * 0.75)].filter((y) => y >= near.y),
    near.y,
    MAX_CANDIDATES
  );
  let best: Point = { x: right, y: near.y };
  let least = Infinity;
  for (const x of xs) {
    for (const y of ys) {
      let away = Math.max(0, x - right) + 1.3 * Math.max(0, y - near.y) + (x < right ? 60 : 0);
      if (seen) {
        const w = Math.max(near.x + near.w, x + size.w) - near.x;
        const h = Math.max(near.y + near.h, y + size.h) - near.y;
        away += 3 * (Math.max(0, w - seen.w) + Math.max(0, h - seen.h));
      }
      if (away >= least) continue;
      if (!fitsAt(x, y)) continue;
      best = { x, y };
      least = away;
    }
  }
  return best;
}

/** Merges dense ink strokes into coarse bounding boxes so placement never stalls on 20k strokes. */
function bucketInk(strokes: readonly Box[]): Box[] {
  const buckets = new Map<string, { x0: number; y0: number; x1: number; y1: number }>();
  for (const s of strokes) {
    const cx = Math.floor((s.x + s.w / 2) / INK_BUCKET_SIZE);
    const cy = Math.floor((s.y + s.h / 2) / INK_BUCKET_SIZE);
    const key = `${cx},${cy}`;
    const b = buckets.get(key);
    if (!b) {
      buckets.set(key, { x0: s.x, y0: s.y, x1: s.x + s.w, y1: s.y + s.h });
    } else {
      if (s.x < b.x0) b.x0 = s.x;
      if (s.y < b.y0) b.y0 = s.y;
      if (s.x + s.w > b.x1) b.x1 = s.x + s.w;
      if (s.y + s.h > b.y1) b.y1 = s.y + s.h;
    }
  }
  return [...buckets.values()].map((b) => ({
    x: b.x0,
    y: b.y0,
    w: b.x1 - b.x0,
    h: b.y1 - b.y0
  }));
}

/** What something new may not cover, near an object: everything in its neighborhood except enclosing ideas. */
export function neighbours(of: BoardObject, radius = 2400): Box[] {
  const middle = centreOf(of);
  const solids: Box[] = [];
  const inks: Box[] = [];
  for (const id of board.spatial.query(grow(of, radius))) {
    if (id === of.id) continue;
    const o = board.objects.get(id);
    if (!o || o.type === 'thread') continue;
    // an idea is only in the way for those who are not in it
    if (o.type === 'idea' && contains(o, middle)) continue;
    if (o.type === 'ink') inks.push(o);
    else solids.push(o);
  }
  if (inks.length > INK_BUCKET_THRESHOLD) {
    return [...solids, ...bucketInk(inks)];
  }
  return [...solids, ...inks];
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
