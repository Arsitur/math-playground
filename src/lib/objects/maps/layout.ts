import type { Range } from './ranges';

/** Everything here is in board units from the corner of the object. */

export interface Look {
  w: number;
  h: number;
  /** How many lines, the first one included. */
  n: number;
  /** How wide the widest text is that stands to the left of a line. */
  text: number;
  /** Between the lines it says how much a step was stretched. */
  ratios: boolean;
  /** What stands under the last line. */
  under: 'nothing' | 'product' | 'mover';
  /** How far the magnified part has slid in, from 0 to 1. */
  lens: number;
}

/** A piece of every line, one under the other: from the first to the last number that is on it. */
export interface Strip {
  left: number;
  right: number;
}

export interface Layout {
  /** The heights of the lines. */
  ys: number[];
  gap: number;
  /** Where the texts on the left end. */
  column: number;
  main: Strip;
  lens: Strip | null;
  /** The middle of what stands under everything. */
  foot: number;
}

/** A line goes on a little beyond its last number. */
export const AIR = 14;
/** Room between the left side of the object and what is written there. */
export const EDGE = 8;
/** Room above the first line for what stands over it, and below each for its numbers. */
const ABOVE = 32;
const BELOW = 24;
const FOOT = { nothing: 0, product: 48, mover: 42 };
/** Between the texts on the left and the lines, and between the lines and the magnified ones. */
const APART = 14;
const BETWEEN = 62;
/** Enough for `dg/dh = −0.4825 → −0.6536`. */
const RATIO = 184;
/** The texts never get more than this part of the width. */
const TEXTS = 0.44;
/** Lines shorter than this say nothing. */
const SHORTEST = 96;

/** How much room there is for the text on the left of a line. */
export const roomForText = (w: number): number => Math.max(24, w * TEXTS - APART - EDGE);

/** Where everything is. */
export function layoutOf({ w, h, n, text, ratios, under, lens }: Look): Layout {
  const wanted = Math.max(text, ratios ? RATIO : 0);
  const column = EDGE + Math.min(wanted, roomForText(w));
  const left = column + APART + AIR;
  const free = Math.max(w - AIR - left, 24);

  const small = Math.min(Math.max(0.36 * free, SHORTEST), 230);
  const hasLens = lens > 0 && free - small - BETWEEN >= SHORTEST;
  const right = w - AIR - (hasLens ? lens * (small + BETWEEN) : 0);

  const foot = Math.min(FOOT[under], h / 3);
  const top = Math.min(ABOVE, h / 4);
  const bottom = Math.max(h - foot - BELOW, top);
  const gap = n > 1 ? (bottom - top) / (n - 1) : 0;
  const ys = Array.from({ length: n }, (_, k) => (n > 1 ? top + gap * k : (top + bottom) / 2));
  return {
    ys,
    gap,
    column,
    main: { left, right: Math.max(right, left + 24) },
    lens: hasLens ? { left: w - AIR - small, right: w - AIR } : null,
    foot: h - foot / 2
  };
}

/** Height that suits a number of lines. */
export const heightFor = (n: number, under: Look['under'], gap = GAP): number =>
  ABOVE + Math.max(0, n - 1) * gap + BELOW + FOOT[under];

/** The comfortable distance between two lines. */
export const GAP = 96;

/**
 * Closer together than this, or in less width, the words of one line would stand on those of
 * another. What is smaller is drawn at this size and then made smaller as a whole.
 */
const LEAST_GAP = { steps: 66, words: 54, nothing: 44 };
const LEAST_WIDTH = { steps: 400, words: 260, nothing: 260 };

/** How large number lines are drawn, when they can have this much room. 1 is life size. */
export function scaleFor(w: number, h: number, n: number, under: Look['under'], says: keyof typeof LEAST_GAP): number {
  const needed = heightFor(n, under, LEAST_GAP[says]);
  return Math.max(0.05, Math.min(1, w / LEAST_WIDTH[says], h / needed));
}

// ——— numbers on a line ———

/** Where the numbers of a line are. */
export class Axis {
  /** Board units for one unit of the line. */
  readonly k: number;

  constructor(
    readonly range: Range,
    readonly left: number,
    readonly right: number
  ) {
    this.k = (right - left) / (range[1] - range[0]);
  }

  x(u: number): number {
    return this.left + (u - this.range[0]) * this.k;
  }
  u(x: number): number {
    return this.range[0] + (x - this.left) / this.k;
  }
  /** Whether a place is on the line, its ends included. */
  has(x: number): boolean {
    return x >= this.left - AIR && x <= this.right + AIR;
  }
}

/** How small steps are shown so that all of them can be seen, each as long as the others allow. */
export interface Zoom {
  /** Board units for one unit, the same on every line. */
  k: number;
  /** Where the point itself is on each of them. */
  zero: number;
}

/** The smallest a step may look before the largest runs off the end instead. */
const LEAST = 9;

/** One scale for all steps from the same place, for the magnified lines. */
export function zoomOf(steps: readonly number[], first: number, { left, right }: Strip): Zoom | null {
  const real = steps.filter(Number.isFinite);
  const ahead = Math.max(0, ...real);
  const back = Math.max(0, ...real.map((d) => -d));
  if (!(ahead + back > 0) || !(Math.abs(first) > 0)) return null;
  const k = Math.max((right - left) / (ahead + back), LEAST / Math.abs(first));
  // what does not fit runs out on both sides alike
  const part = back / (ahead + back);
  return { k, zero: left + part * (right - left) };
}
