import { pace, type Frame } from './frame';

/*
 * Nodes are about a quarter of a pixel apart. A function is first asked in cells of 8 pixels, then
 * where it matters in squares of 2, and only where it ends in smaller ones.
 */
export const UNIT = 0.25;
export const CELL = 32;
export const SQUARE = 8;

export type Corner = [i: number, j: number];

/** A value may be nothing but rounding when it is this much smaller than the largest there is. */
const CRUMB = 1e-9;
/** All of them may be, when they are this much smaller than what they are the difference of. */
const DUST = 1e-10;
/** How far to step aside to find out, as a part of the frame, and in which directions. */
const ASIDE = 1e-7;
const WAYS = [
  [1, 0.7],
  [-0.6, 1],
  [0.3, -0.9],
  [-1, -0.4],
  [0.8, -0.2],
  [0.1, 0.5]
] as const;

/** Close to a node, in board units, and as close to 0 as a number can be. */
const NEAR = 0.02;
const LEAST = Number.MIN_VALUE;

/**
 * A function of two numbers on a frame, asked at the nodes of a lattice, each of them once. It
 * reaches a little further than the frame, up to the next cell on every side.
 */
export class Lattice {
  readonly cols: number;
  readonly rows: number;
  /** From one node to the next, in the units of the axes, and how many it is from 0 to the first. */
  readonly #du: number;
  readonly #dv: number;
  readonly #left: number;
  readonly #top: number;
  /** Values at the corners of the squares, and which of them are known. */
  readonly #values: Float64Array;
  readonly #known: Uint8Array;
  readonly #between = new Map<number, number>();
  /** Values of this size are looked at twice. */
  #crumb = 0;

  /**
   * `size` tells how large the numbers are that `f` is the difference of. In an equation that is
   * always true, all that is left of `f` is what they were rounded by.
   */
  constructor(
    private readonly f: (x: number, y: number) => number,
    readonly frame: Frame,
    size: (x: number, y: number) => number = () => 1
  ) {
    const { x0, x1, y0, y1 } = frame.window;
    const side = CELL * UNIT * frame.grain;
    const [wide, high] = [pace(side / frame.kx), pace(side / frame.ky)];
    const [left, top] = [Math.floor(x0 / wide), Math.ceil(y1 / high)];
    this.cols = Math.max(1, Math.ceil(x1 / wide) - left) * CELL;
    this.rows = Math.max(1, top - Math.floor(y0 / high)) * CELL;
    [this.#du, this.#left] = [wide / CELL, left * CELL];
    [this.#dv, this.#top] = [high / CELL, top * CELL];
    const nodes = (this.cols / SQUARE + 1) * (this.rows / SQUARE + 1);
    this.#values = new Float64Array(nodes);
    this.#known = new Uint8Array(nodes);
    this.#weigh(size);
  }

  /** Finds out from which size on a value is certain to be more than rounding. */
  #weigh(size: (x: number, y: number) => number): void {
    const all: { v: number; i: number; j: number }[] = [];
    for (let j = 0; j <= this.rows; j += CELL) {
      for (let i = 0; i <= this.cols; i += CELL) {
        const v = this.value(i, j);
        if (v) all.push({ v, i, j });
      }
    }
    if (!all.length) return;
    all.sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
    const [{ v, i, j }] = all;
    this.#crumb = CRUMB * Math.abs(v);
    if (Math.abs(v) <= DUST * size(this.u(i), this.v(j))) {
      const top = all.slice(0, 5);
      const noises = top.filter(({ v, i, j }) => this.#isNoise(this.u(i), this.v(j), v));
      if (noises.length > top.length / 2) this.#crumb = Infinity;
    }
    for (const { v, i, j } of all) if (Math.abs(v) <= this.#crumb) this.#known[this.#node(i, j)] = 0;
  }

  /** The place of a corner of a square among all of them. */
  #node(i: number, j: number): number {
    return (j / SQUARE) * (this.cols / SQUARE + 1) + i / SQUARE;
  }

  // ——— places, in the units of the axes, and in board units from the corner of the frame ———

  u(i: number): number {
    return (this.#left + i) * this.#du;
  }

  v(j: number): number {
    return (this.#top - j) * this.#dv;
  }

  x(i: number): number {
    return this.frame.x(this.u(i));
  }

  y(j: number): number {
    return this.frame.y(this.v(j));
  }

  /** So many board units away from a place, given in the units of the axes. */
  #beside(u: number, v: number, [dx, dy]: readonly [number, number], far: number): readonly [number, number] {
    return [u + (dx * far) / this.frame.kx, v - (dy * far) / this.frame.ky];
  }

  key(i: number, j: number): number {
    return j * (this.cols + 1) + i;
  }

  // ——— values ———

  /** What there is at a node: NaN where it is not defined. */
  value(i: number, j: number): number {
    if (i % SQUARE || j % SQUARE) {
      const key = this.key(i, j);
      let v = this.#between.get(key);
      if (v === undefined) this.#between.set(key, (v = this.#ask(i, j)));
      return v;
    }
    const k = this.#node(i, j);
    if (!this.#known[k]) {
      this.#known[k] = 1;
      this.#values[k] = this.#ask(i, j);
    }
    return this.#values[k];
  }

  #ask(i: number, j: number): number {
    const [u, v] = [this.u(i), this.v(j)];
    const value = this.clean(u, v);
    // a node right on a place where it comes up to 0 and turns back: it is not above 0 at all
    if (value === 0 && WAYS.every((way) => this.clean(...this.#beside(u, v, way, NEAR)) < 0)) return -LEAST;
    return value;
  }

  /** What there is at a place, given in the units of the axes. */
  of(u: number, v: number): number {
    const value = this.f(u, v);
    return Number.isFinite(value) ? value : NaN;
  }

  /** The same, and exactly 0 where only rounding is left. */
  clean(u: number, v: number): number {
    const value = this.of(u, v);
    if (!(Math.abs(value) <= this.#crumb) || value === 0) return value;
    return this.#crumb === Infinity || this.#isNoise(u, v, value) ? 0 : value;
  }

  /** What there is at a place, given in board units. */
  at(x: number, y: number): number {
    return this.of(this.frame.u(x), this.frame.v(y));
  }

  /** A step this small hardly changes a function. What was lost in rounding is different every time. */
  #isNoise(u: number, v: number, value: number): boolean {
    const step = ASIDE * Math.max(this.frame.w, this.frame.h);
    return WAYS.some((way) => Math.abs(this.of(...this.#beside(u, v, way, step)) - value) > 0.3 * Math.abs(value));
  }

  /** Whether both sides are the same all over some area, and not only along a line. */
  get isFlat(): boolean {
    const isZero = (i: number, j: number) => {
      if (this.value(i, j) !== 0) return false;
      return WAYS.some((way) => this.clean(...this.#beside(this.u(i), this.v(j), way, 0.4)) === 0);
    };
    const half = CELL / 2;
    for (let j = 0; j <= this.rows; j += CELL) {
      for (let i = 0; i <= this.cols; i += CELL) {
        if (isZero(i, j) || (i < this.cols && j < this.rows && isZero(i + half, j + half))) return true;
      }
    }
    return false;
  }
}
