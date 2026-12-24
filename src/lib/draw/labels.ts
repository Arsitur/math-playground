import type { Frame } from './frame';
import type { Path } from './sample';

/** A place where a name can stand: it ends or begins at `x`, and is above or below `y`. */
export interface Spot {
  x: number;
  y: number;
  /** On which side of `x` the name is. */
  side: 'left' | 'right';
  below?: boolean;
}

/** Room for one line of text, in board units. */
const HIGH = 27;
/** This close to the edge, a line goes on outside. */
const EDGE = 2;

type Size = Pick<Frame, 'w' | 'h'>;

/** Places for the name of some lines, the best one first. */
export function spotsFor(paths: readonly Path[], frame: Size): Spot[] {
  const { w, h } = frame;
  const leaves = paths.some((p) => {
    for (let k = 0; k < p.length; k += 2) {
      if (p[k] < EDGE || p[k] > w - EDGE || p[k + 1] < EDGE || p[k + 1] > h - EDGE) return true;
    }
    return false;
  });
  return [...(leaves ? atTheEnds(paths, frame) : around(paths)), ...alongside(paths, frame)];
}

/** In how many places along a line there is something to choose from when its ends are taken. */
const BETWEEN = 15;

/** Next to the lines, on both sides, from the right to the left. */
function alongside(paths: readonly Path[], { w, h }: Size): Spot[] {
  const spots: Spot[] = [];
  for (let i = BETWEEN; i > 0; i--) {
    const at = (w * i) / (BETWEEN + 1);
    for (const p of paths) {
      for (let k = 0; k + 3 < p.length; k += 2) {
        const [ax, ay, bx, by] = [p[k], p[k + 1], p[k + 2], p[k + 3]];
        if ((ax - at) * (bx - at) > 0 || ax === bx) continue;
        const y = ay + ((by - ay) * (at - ax)) / (bx - ax);
        if (y < 0 || y > h) break;
        const falls = (by - ay) / (bx - ax) > 0;
        spots.push(
          { x: at, y, side: falls ? 'right' : 'left', below: false },
          { x: at, y, side: falls ? 'left' : 'right', below: true }
        );
        break;
      }
    }
  }
  return spots;
}

/** Next to where the lines are seen last, or first, going from left to right. */
function atTheEnds(paths: readonly Path[], { w, h }: Size): Spot[] {
  let last: Spot | undefined;
  let first: Spot | undefined;
  for (const p of paths) {
    for (let k = 0; k < p.length; k += 2) {
      const [x, y] = [p[k], p[k + 1]];
      if (x < 0 || x > w) continue;
      const others = [k - 2, k + 2].filter((i) => i >= 0 && i < p.length);
      // where the line is on that side of the place: the name goes to the other side
      const towards = (way: 1 | -1) => {
        const i = others.find((i) => (p[i] - x) * way > 0);
        return i === undefined ? y : p[i + 1];
      };
      const fits = (below: boolean) => (below ? y >= 0 && y <= h - HIGH : y >= HIGH && y <= h);
      const falls = towards(-1) < y;
      if (x > (last?.x ?? -1) && fits(falls)) last = { x, y, side: 'left', below: falls };
      const rises = towards(1) < y;
      if (x < (first?.x ?? w + 1) && fits(rises)) first = { x, y, side: 'right', below: rises };
    }
  }
  return [last, first].filter((spot) => spot !== undefined);
}

/** At the four corners of something that is seen as a whole. */
function around(paths: readonly Path[]): Spot[] {
  const corner = (right: 1 | -1, down: 1 | -1): Spot | undefined => {
    let best: Spot | undefined;
    let most = -Infinity;
    for (const p of paths) {
      for (let k = 0; k < p.length; k += 2) {
        const far = p[k] * right + p[k + 1] * down;
        if (far <= most) continue;
        most = far;
        best = { x: p[k], y: p[k + 1], side: right > 0 ? 'right' : 'left', below: down > 0 };
      }
    }
    return best;
  };
  return [corner(1, -1), corner(1, 1), corner(-1, -1), corner(-1, 1)].filter((s) => s !== undefined);
}

/** Around one point, first on the side that `dx`, `dy` lead to. */
export function spotsAt(x: number, y: number, dx = 1, dy = -1): Spot[] {
  const away = 5;
  const [right, down] = [dx >= 0 ? 1 : -1, dy > 0 ? 1 : -1];
  const spot = (r: number, d: number): Spot => ({
    x: x + r * away,
    y: y + d * away * 0.4,
    side: r > 0 ? 'right' : 'left',
    below: d > 0
  });
  return [spot(right, down), spot(right, -down), spot(-right, down), spot(-right, -down)];
}

/** A name with its size and the places where it could stand. */
export interface Label {
  spots: readonly Spot[];
  w: number;
  h: number;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const boxAt = ({ x, y, side, below }: Spot, { w, h }: Label): Box => ({
  x: side === 'left' ? x - w : x,
  y: below ? y : y - h,
  w,
  h
});

const meet = (a: Box, b: Box): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** How much of these lines a box covers: their length inside it. */
function covered(paths: readonly Path[], { x, y, w, h }: Box): number {
  let length = 0;
  for (const p of paths) {
    for (let k = 0; k + 3 < p.length; k += 2) {
      const [ax, ay, bx, by] = [p[k], p[k + 1], p[k + 2], p[k + 3]];
      if (Math.max(ax, bx) < x || Math.min(ax, bx) > x + w) continue;
      if (Math.max(ay, by) < y || Math.min(ay, by) > y + h) continue;
      // which part of the piece is inside, first from side to side and then from top to bottom
      let [from, to] = [0, 1];
      for (const [a, b, low, high] of [
        [ax, bx, x, x + w],
        [ay, by, y, y + h]
      ]) {
        if (a === b) continue;
        const [s, t] = [(low - a) / (b - a), (high - a) / (b - a)];
        from = Math.max(from, Math.min(s, t));
        to = Math.min(to, Math.max(s, t));
      }
      if (from < to) length += (to - from) * Math.hypot(bx - ax, by - ay);
    }
  }
  return length;
}

/** What a name should keep clear of. */
export interface InTheWay {
  paths?: readonly Path[];
  /** Whether a place is filled with colour. */
  covers?: (x: number, y: number) => boolean;
}

/** How many places in a box are looked at to see how much of it is filled. */
const [ACROSS, DOWN] = [6, 2];

/** How much of a box is filled with colour, from 0 to 1. */
function filled(covers: (x: number, y: number) => boolean, { x, y, w, h }: Box): number {
  let count = 0;
  for (let i = 0; i < ACROSS; i++) {
    for (let j = 0; j < DOWN; j++) {
      if (covers(x + (w * (i + 0.5)) / ACROSS, y + (h * (j + 0.5)) / DOWN)) count++;
    }
  }
  return count / (ACROSS * DOWN);
}

/**
 * Gives every name a place on the picture where it covers none of the others, and as little as
 * possible of what is drawn. A whole name on a filled place is as bad as a line through all of it.
 */
export function place<T extends Label>(
  labels: readonly T[],
  frame: Size,
  { paths = [], covers }: InTheWay = {}
): (T & Pick<Box, 'x' | 'y'>)[] {
  const taken: Box[] = [];
  const isFree = (box: Box) => !taken.some((other) => meet(box, other));
  const isInside = ({ x, y, w, h }: Box) => x >= 0 && y >= 0 && x + w <= frame.w && y + h <= frame.h;
  return labels.map((label) => {
    const boxes = label.spots.map((spot) => boxAt(spot, label));
    let box: Box | undefined;
    let least = Infinity;
    for (const it of boxes) {
      if (!isInside(it) || !isFree(it)) continue;
      const hidden = covered(paths, it) + (covers ? filled(covers, it) * it.w : 0);
      if (hidden < least) [box, least] = [it, hidden];
      if (hidden === 0) break;
    }
    if (!box) {
      // nowhere is good: the first one, inside, and below whatever is there already
      const { w, h } = label;
      const inside = (x: number, most: number) => Math.max(0, Math.min(x, most));
      box = { x: inside(boxes[0].x, frame.w - w), y: inside(boxes[0].y, frame.h - h), w, h };
      const start = box.y;
      while (!isFree(box) && box.y + 2 * h <= frame.h) box = { ...box, y: box.y + h / 2 };
      if (!isFree(box)) box = { ...box, y: start };
    }
    taken.push(box);
    return { ...label, x: box.x, y: box.y };
  });
}
