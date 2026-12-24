import type { SpaceObject } from '../../board/types';
import { ticksFor, type Ticks } from '../../draw/ticks';
import { nameOf } from '../../math/format';
import type { Lens, V3 } from './lens';

/** Sizes in board units. */
export const NUMBER = 13;
export const NAME = 17;
/** How far an axis goes on after the last number, for its tip and its name. */
const BEYOND = 0.085;
/** From an axis to its numbers, and from its tip to its name. */
const ASIDE = 7;
const AHEAD = 11;
/** Shorter than this on screen, an axis points at whoever looks: it has nothing to say. */
const SHORT = 22;

/** Text on the picture, around its middle. */
export interface Placed {
  text: string;
  /** What it stands next to. */
  at: V3;
  x: number;
  y: number;
  /** Half of the room it takes. */
  w: number;
  h: number;
  isName: boolean;
  /** Which axis it belongs to. */
  axis: number;
}

/** A short mark across an axis, in the measure of the box. */
export type Mark = readonly [from: V3, to: V3];

export interface Axes {
  /** From where to where each axis goes. */
  lines: readonly (readonly [V3, V3])[];
  marks: Mark[];
  words: Placed[];
}

const withAt = (base: V3, axis: number, u: number): V3 =>
  base.map((x, k) => (k === axis ? u : x)) as unknown as V3;

const ends = (lens: Lens, axis: number): readonly [V3, V3] => {
  const { base, size } = lens.room;
  return [withAt(base, axis, -1), withAt(base, axis, 1 + BEYOND / size[axis])];
};

/** The numbers along an axis, as many as there is room for from where it is seen. */
export function ticksAlong(lens: Lens, axis: number): Ticks {
  const [a, b] = [-1, 1].map((u) => lens.project(withAt(lens.room.base, axis, u)));
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const long = Math.hypot(dx, dy);
  const [from, to] = [lens.room.out(axis, -1), lens.room.out(axis, 1)];
  if (long < SHORT) return ticksFor(0, 0, 1);
  // next to each other they need more room than above each other
  const gap = 24 + 18 * (Math.abs(dx) / long);
  return ticksFor(from, to, (gap * (to - from)) / long);
}

/** The three axes from here: their lines, marks, numbers and names. None of them overlap. */
export function axesOf(
  lens: Lens,
  names: SpaceObject['names'],
  measure: (text: string, isName: boolean) => number
): Axes {
  const { room } = lens;
  const lines = [0, 1, 2].map((k) => ends(lens, k));
  const seen = lines.map(([a, b]) => [lens.project(a), lens.project(b)] as const);
  const marks: Mark[] = [];
  const words: Placed[] = [];

  /** Nothing is written over something else, nor outside of the picture. */
  const put = (word: Placed, isFree: boolean): void => {
    const { x, y, w, h } = word;
    if (x - w < 0 || y - h < 0 || x + w > lens.w || y + h > lens.h) return;
    const meets = (o: Placed) => Math.abs(o.x - x) < o.w + w + 3 && Math.abs(o.y - y) < o.h + h + 1;
    if (words.some(meets)) return;
    if (!isFree && seen.some(([a, b], k) => k !== word.axis && passes(a, b, word))) return;
    words.push(word);
  };

  seen.forEach(([a, b], axis) => {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const long = Math.hypot(dx, dy);
    if (long < SHORT) return;
    const { text } = nameOf(names[axis]);
    const [w, h] = [measure(text, true) / 2, NAME * 0.42];
    const ahead = AHEAD + Math.abs(dx / long) * (w - 4);
    // at the edge of the picture rather than not at all
    const x = Math.min(Math.max(b[0] + (dx / long) * ahead, w + 2), lens.w - w - 2);
    const y = Math.min(Math.max(b[1] + (dy / long) * ahead, h + 2), lens.h - h - 2);
    put({ text, at: lines[axis][1], x, y, w, h, isName: true, axis }, true);
  });

  const isOrigin = room.base.map((_, axis) =>
    room.base.every((u, k) => k === axis || Math.abs(room.out(k, u)) < 1e-9 * room.half[k])
  );
  seen.forEach(([a, b], axis) => {
    const { major, write } = ticksAlong(lens, axis);
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const long = Math.hypot(dx, dy);
    // below an axis that lies, to the left of one that stands
    let [nx, ny] = [-dy / long, dx / long];
    if (axis === 2 ? nx > 0 : ny - 0.85 * nx < 0) [nx, ny] = [-nx, -ny];
    for (const t of major) {
      const at = withAt(room.base, axis, room.into(axis, t));
      const [x, y, near] = lens.project(at);
      if (t === 0 && isOrigin[axis]) continue;
      marks.push(markAt(lens, at, near, nx, ny));
      const text = write(t);
      const [w, h] = [measure(text, false) / 2, NUMBER * 0.4];
      const away = ASIDE + Math.abs(nx) * w + Math.abs(ny) * h;
      put({ text, at, x: x + nx * away, y: y + ny * away, w, h, isName: false, axis }, false);
    }
  });
  return { lines, marks, words };
}

/** 3 units to either side on screen, whichever way the axis goes. */
function markAt(lens: Lens, at: V3, near: number, nx: number, ny: number): Mark {
  const long = 3 / lens.grain(near);
  const { size } = lens.room;
  const step = [0, 1, 2].map((k) => ((nx * lens.right[k] - ny * lens.up[k]) * long) / size[k]);
  const to = (side: number) => at.map((u, k) => u + step[k] * side) as unknown as V3;
  return [to(-1), to(1)];
}

/** Whether a line on the picture passes through the room that a word takes. */
function passes(a: V3, b: V3, { x, y, w, h }: Placed): boolean {
  let [enter, leave] = [0, 1];
  for (const [from, to, middle, half] of [
    [a[0], b[0], x, w],
    [a[1], b[1], y, h]
  ]) {
    const way = to - from;
    if (Math.abs(way) < 1e-9) {
      if (Math.abs(from - middle) > half) return false;
      continue;
    }
    const [p, q] = [(middle - half - from) / way, (middle + half - from) / way];
    enter = Math.max(enter, Math.min(p, q));
    leave = Math.min(leave, Math.max(p, q));
  }
  return enter < leave;
}

/** Lines on the floor, for both of its directions: where they are and how far apart. */
export interface FloorGrid {
  /** Whole numbers of `offset + scale · u` are lines. */
  strong: readonly [ox: number, oy: number, kx: number, ky: number];
  fine: readonly [ox: number, oy: number, kx: number, ky: number];
}

/** Fine lines are at least this many units apart, however the floor is turned. */
const CELL = 17;
/** How many of them make up a strong one, by the first digit of their step. */
const TOGETHER: Readonly<Record<number, number>> = { 1: 5, 2: 5, 5: 2 };

export function floorGrid(lens: Lens): FloorGrid {
  const { room } = lens;
  const steps = [0, 1].map((k) => {
    const long = lens.grain() * room.size[k];
    const { step } = ticksFor(0, 1, (CELL * room.half[k]) / long);
    const digit = Math.round(step / 10 ** Math.floor(Math.log10(step) + 1e-9));
    return { fine: step, strong: step * (TOGETHER[digit] ?? 5) };
  });
  const lines = (kind: 'fine' | 'strong') => {
    const [x, y] = [0, 1].map((k) => {
      const step = steps[k][kind];
      // from the first line on, or large numbers would lose their digits on the way
      const first = Math.ceil(room.out(k, -1) / step) * step;
      return [(room.mid[k] - first) / step, room.half[k] / step];
    });
    return [x[0], y[0], x[1], y[1]] as const;
  };
  return { strong: lines('strong'), fine: lines('fine') };
}
