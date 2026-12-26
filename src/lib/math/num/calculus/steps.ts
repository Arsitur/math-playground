import { MathError, TooMany } from '../../value';
import { isMeant } from '../choices';
import { jitter, jumps, type Jump } from './digits';

type Fn = (x: number) => number;

/** How to get to the place where a limit is. */
export interface Way {
  /** The place at distance `h` from the goal. */
  at: (h: number) => number;
  /** One close to it that is not special in any way. The first of them is odd when that means anything. */
  beside: (h: number, i: number) => number;
  /** Where to begin, a power of two. */
  far: number;
  /** Any closer, and different places become the same number. */
  close: number;
  /** How far off the goal itself may be, because it is rounded: π is. */
  grain: number;
  /** Outwards, where numbers can become too large for the computer. */
  isEndless: boolean;
  /** Only for whole numbers, and those begin at 1. */
  isWhole?: boolean;
}

/** After so many halvings everything that has a pattern has shown it. */
export const STEPS = 48;

/** Factors for places in between, to see whether they agree. */
export const BETWEEN = [1.3717, 1.7093, 1.1291];

export const largest = (s: readonly number[]): number => s.reduce((m, y) => Math.max(m, Math.abs(y)), 0);

/** Values at a dozen places without any system, between `from` and `to` halvings of the way. */
export const sprinkle = (f: Fn, way: Way, from: number, to: number): number[] =>
  Array.from({ length: 12 }, (_, i) =>
    f(way.at(way.far * 2 ** -(from + (to - from) * ((0.31 + i * 0.6180339887) % 1))))
  );

/** Too large for the computer is not the same as without an end. */
const turn = (y: number): number => (Math.abs(y) === Infinity ? NaN : 1 / y);

/**
 * The values on the way in steps that halve, each worked out when it is needed: they may be sums of
 * ever more terms. The first step is number 0, and those before that are further out. With `plain`
 * steps it is 1 over those, because what grows without an end is 1 over something that goes to 0.
 */
export class Steps {
  private readonly known = new Map<number, number>();
  /** What is in between, three places for every step. */
  private readonly beside = new Map<number, number>();
  private readonly crumbs = new Map<number, number>();
  private readonly row: number[] = [];
  private readonly top: number;
  /** There are too many terms from here on. */
  refusal: TooMany | undefined;
  /** How many there are to look for a pattern in. */
  most: number;
  /** The number of the last step there can be. */
  readonly last: number;
  readonly isTurned: boolean;

  constructor(
    readonly f: Fn,
    readonly way: Way,
    private readonly plain?: Steps
  ) {
    this.isTurned = !!plain;
    this.top = Math.round(Math.log2(way.far));
    this.last = Math.floor(this.top - Math.log2(way.close));
    this.most = plain?.most ?? Math.min(STEPS, this.last + 1);
  }

  /** How far step k is from the goal. */
  h(k: number): number {
    return 2 ** (this.top - k);
  }

  value(x: number): number {
    return this.isTurned ? turn(this.f(x)) : this.f(x);
  }

  /** The value at step k, whichever it is. */
  ask(k: number): number {
    if (this.plain) {
      const y = this.plain.ask(k);
      this.refusal = this.plain.refusal;
      return turn(y);
    }
    let y = this.known.get(k);
    if (y === undefined) {
      try {
        y = this.f(this.way.at(this.h(k)));
      } catch (e) {
        if (!(e instanceof TooMany)) throw e;
        this.refusal = e;
        y = NaN;
      }
      this.known.set(k, y);
    }
    return y;
  }

  /** The value a bit before step k, at a place that is not special in any way. */
  near(k: number, i: number): number {
    if (this.plain) return turn(this.plain.near(k, i));
    const key = BETWEEN.length * k + i;
    let y = this.beside.get(key);
    if (y === undefined) this.beside.set(key, (y = this.f(this.way.beside(this.h(k) * BETWEEN[i], i))));
    return y;
  }

  /** How far off it is, where it does not matter when there is none. */
  off(k: number, value: number): number {
    try {
      return Math.abs(this.ask(k) - value);
    } catch (e) {
      if (e instanceof MathError) return NaN;
      throw e;
    }
  }

  /** The first `n` of them, or as many as there are. */
  first(n: number): readonly number[] {
    const { row } = this;
    while (row.length < Math.min(n, this.most)) {
      const y = this.ask(row.length);
      if (this.refusal) this.most = row.length;
      else row.push(y);
    }
    return row.slice(0, Math.min(n, this.most));
  }

  /** About how much the values jump about at step k because they are rounded. */
  grain(k: number): number {
    let y = this.crumbs.get(k);
    if (y === undefined) {
      const { way } = this;
      // of a sequence every value may be a long sum
      y = way.isWhole ? 0 : jitter((part) => this.value(way.at(part * this.h(k))), 1, 0.0071) || 0;
      this.crumbs.set(k, y);
    }
    return y;
  }

  /** What is only rounding around step k, if that is more than `part` of `size`, or of how far off the values are. */
  noise(k: number, value: number, part: number, size?: number): Jump | undefined {
    const { f, way } = this;
    // a power of two has no digits to lose
    const u = BETWEEN[0] / this.h(k);
    // compared with how large it is, 1 over something is rounded just as much
    const from = this.isTurned ? 0 : value;
    const isWhole = way.isWhole || (way.isEndless && Number.isNaN(f(way.at(1 / u))));
    // from one whole number to the next anything can happen as long as there are few of them
    if (isWhole && u < 2 ** 20) return undefined;
    const g = isWhole ? (u: number) => f(way.beside(1 / u, 0)) : (u: number) => f(way.at(1 / u));
    const jump = jumps(g, u, u / 8, from, part, isWhole ? 8 : 0, size);
    return jump && isMeant(jump.g, jump.from, jump.to, [u, 1.5 * u, 2 * u]) ? undefined : jump;
  }
}
