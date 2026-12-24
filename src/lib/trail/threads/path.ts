import { boundsOf, clamp, contains, encloses, grow } from '../../board/geometry';
import type { Box, Point } from '../../board/types';

/**
 * How a thread runs from the edge of one thing to the edge of another: one calm curve that leaves
 * and arrives at right angles. Pure, in board units.
 */

export type Side = 'right' | 'left' | 'bottom' | 'top';

/** What a thread is tied to. */
export interface End extends Box {
  /** How far from the left something stands on its upper edge, like the title of an idea. */
  crown?: number;
}

/** A Bézier curve, with the directions in which it leaves its start and looks back from its end. */
export interface Curve {
  from: Point;
  near: Point;
  far: Point;
  to: Point;
  leaves: Point;
  /** Out of the thing it arrives at, so against the way it is going. */
  arrives: Point;
  sides: readonly [Side, Side];
  /** How far it is from being short and straight. For comparing ways. */
  cost: number;
}

const OUT: Readonly<Record<Side, Point>> = {
  right: { x: 1, y: 0 },
  left: { x: -1, y: 0 },
  bottom: { x: 0, y: 1 },
  top: { x: 0, y: -1 }
};
const SIDES = Object.keys(OUT) as Side[];

/** Room between the thread and what it is tied to. */
const GAP = 6;
/** Corners are round, and a thread that hangs on one looks torn off. */
const CORNER = 36;
/** What it costs to run through one of its own ends, for each place where it does. */
const THROUGH = 500;
/** What changing to other sides has to save, so that a thread does not tremble between two ways. */
const HABIT = 24;

/** The best of all ways from `a` to `b`. `last` is the way it took before, which it likes to keep. */
export function curveBetween(a: End, b: End, last?: Curve['sides']): Curve {
  let best: Curve | null = null;
  let least = Infinity;
  const [aInB, bInA] = [encloses(b, a), encloses(a, b)];
  for (const s of SIDES) {
    for (const t of SIDES) {
      const way = along(a, b, s, t, bInA, aInB);
      let cost = costOf(way, a, b, bInA, aInB);
      if (last && last[0] === s && last[1] === t) cost -= HABIT;
      if (cost >= least) continue;
      least = cost;
      best = { ...way, cost };
    }
  }
  return best!;
}

type Way = Omit<Curve, 'cost'>;

function along(a: End, b: End, s: Side, t: Side, bInA: boolean, aInB: boolean): Way {
  // what is inside something is reached from the inside of its edge
  const leaves = bInA ? back(OUT[s]) : OUT[s];
  const arrives = aInB ? back(OUT[t]) : OUT[t];
  const from = moved(edge(a, s, b), leaves, GAP);
  const to = moved(edge(b, t, a), arrives, GAP);
  const pull = clamp(Math.hypot(to.x - from.x, to.y - from.y) * 0.42, 14, 260);
  return {
    from,
    near: moved(from, leaves, pull),
    far: moved(to, arrives, pull),
    to,
    leaves,
    arrives,
    sides: [s, t]
  };
}

/** The place on a side that faces the other thing, away from the corners. */
function edge(box: End, side: Side, other: Box): Point {
  if (side === 'left' || side === 'right') {
    const y = facing(box.y, box.h, other.y, other.h);
    return { x: side === 'left' ? box.x : box.x + box.w, y };
  }
  const x = facing(box.x, box.w, other.x, other.w);
  if (side === 'bottom') return { x, y: box.y + box.h };
  // the title stands there
  const free = Math.min(box.x + (box.crown ?? 0), box.x + box.w - Math.min(CORNER, box.w / 2));
  return { x: Math.max(x, free), y: box.y };
}

/** Where two things are next to each other, both ends are at the same height: a straight line. */
function facing(from: number, size: number, otherFrom: number, otherSize: number): number {
  const corner = Math.min(CORNER, size * 0.3);
  const [low, high] = [Math.max(from, otherFrom), Math.min(from + size, otherFrom + otherSize)];
  const wanted = low < high ? (low + high) / 2 : otherFrom + otherSize / 2;
  return clamp(wanted, from + corner, from + size - corner);
}

const STEPS = [0.06, 0.16, 0.28, 0.42, 0.58, 0.72, 0.84, 0.94];

function costOf(c: Way, a: End, b: End, bInA: boolean, aInB: boolean): number {
  const straight = apart(c.from, c.to);
  let cost = (straight + apart(c.from, c.near) + apart(c.near, c.far) + apart(c.far, c.to)) / 2;
  // it should set off towards the other one, not turn around
  const way = { x: c.to.x - c.from.x, y: c.to.y - c.from.y };
  const ahead = (d: Point) => (straight === 0 ? 0 : (d.x * way.x + d.y * way.y) / straight);
  cost += (2 - ahead(c.leaves) - ahead(back(c.arrives))) * (30 + 0.25 * straight);
  if (a.crown !== undefined && c.sides[0] === 'top') cost += 60;
  if (b.crown !== undefined && c.sides[1] === 'top') cost += 60;
  const [inA, inB] = [grow(a, -2), grow(b, -2)];
  for (const t of STEPS) {
    const p = pointOn(c, t);
    if (bInA ? !contains(a, p) : contains(inA, p)) cost += THROUGH;
    if (aInB ? !contains(b, p) : contains(inB, p)) cost += THROUGH;
  }
  return cost;
}

const apart = (p: Point, q: Point): number => Math.hypot(p.x - q.x, p.y - q.y);
const back = (d: Point): Point => ({ x: -d.x, y: -d.y });
const moved = (p: Point, d: Point, by: number): Point => ({ x: p.x + d.x * by, y: p.y + d.y * by });

/** A place on the curve, from 0 at its start to 1 at its end. */
export function pointOn({ from, near, far, to }: Way, t: number): Point {
  const s = 1 - t;
  const [i, j, k, l] = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t];
  return {
    x: i * from.x + j * near.x + k * far.x + l * to.x,
    y: i * from.y + j * near.y + k * far.y + l * to.y
  };
}

/** A box that surely has all of the curve in it. */
export const boxOfCurve = ({ from, near, far, to }: Curve): Box =>
  boundsOf([from, near, far, to].map((p) => ({ ...p, w: 0, h: 0 })))!;

const say = (p: Point): string => `${round(p.x)} ${round(p.y)}`;
const round = (v: number): number => Math.round(v * 100) / 100;

export const lineOf = ({ from, near, far, to }: Curve): string =>
  `M${say(from)}C${say(near)} ${say(far)} ${say(to)}`;

/** The two strokes of an arrow head at the end, `size` long. */
export function tipOf({ to, arrives: d }: Curve, size: number): string {
  const [along, across] = [size * 0.88, size * 0.48];
  const side = (turn: 1 | -1): Point => ({
    x: to.x + d.x * along - d.y * across * turn,
    y: to.y + d.y * along + d.x * across * turn
  });
  return `M${say(side(1))}L${say(to)}L${say(side(-1))}`;
}

/** The road not taken: a short prong that parts from the start of a branch, to the other side. */
export function forkOf(c: Curve, size: number): { line: string; end: Point } {
  const { from, leaves: d } = c;
  const middle = pointOn(c, 0.6);
  const turn = d.x * (middle.y - from.y) - d.y * (middle.x - from.x) > 1 ? -1 : 1;
  const place = (along: number, across: number): Point => ({
    x: from.x + (d.x * along - d.y * across * turn) * size,
    y: from.y + (d.y * along + d.x * across * turn) * size
  });
  const end = place(1.9, 0.95);
  return { line: `M${say(from)}C${say(place(0.9, 0))} ${say(place(1, 0.95))} ${say(end)}`, end };
}
