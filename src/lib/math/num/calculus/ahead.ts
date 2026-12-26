/**
 * What the terms of a sum do far away.
 *
 * A pattern in the first hundred terms says nothing about the millionth one: n e^(-n/10⁶) looks like
 * n for a long time, {n < 1000: 1/n, 0} like 1/n, and the waves of sin(n²/1000) only get shorter
 * little by little. A few looks at numbers far out are enough to know better.
 */

import { ifQuick } from '../../clock';
import { MathError } from '../../value';
import { wayOf } from '../choices';

/** The k-th term, counted from 0. */
export type Term = (k: number) => number;

/** How long to look. Some terms take many steps to get to (ms). */
const PATIENCE = 30;
/** Further out whole numbers have no neighbours any more. */
const FARTHEST = 2 ** 50;
/** So many terms in a row show how long the waves are. */
const STRETCH = 16;
/** Much further out sin(1000n) is only rounding. */
const STEADY = 2 ** 32;
/** So many places between one power of two and the next, to see what rises to a peak there. */
const PLACES = 8;

export class Ahead {
  /** Nobody gets far enough out in time. */
  private isSlow = false;

  constructor(private readonly term: Term) {}

  /**
   * Looks at twice, four, eight … times as many terms as there are until one of those places says
   * something. Undefined when none does, or when there is nothing to be had: a sequence that is built
   * step by step does not get that far.
   */
  private look<T>(n: number, says: (k: number) => T | undefined, farthest = FARTHEST): T | undefined {
    const all = () => {
      try {
        for (let k = 2 * n; k < farthest; k *= 2) {
          const said = says(k);
          if (said !== undefined) return said;
        }
      } catch (e) {
        if (!(e instanceof MathError)) throw e;
      }
      return undefined;
    };
    if (this.isSlow) return undefined;
    // a computer that is busy for a moment does not make a term slow
    return ifQuick(PATIENCE, all, () =>
      ifQuick(4 * PATIENCE, all, () => {
        this.isSlow = true;
        return undefined;
      })
    );
  }

  /** The largest one of some terms in a row. */
  private sizeAt(k: number, many: number): number {
    let size = 0;
    for (let i = 0; i < many; i++) size = Math.max(size, Math.abs(this.term(k + i)));
    return size;
  }

  /** Whether the terms after the n-th one go another way at some time (see `wayOf`). */
  turns(n: number, way: number): boolean {
    const isOther = (k: number) => wayOf(() => this.term(k)) !== way;
    return this.look(n, (k) => (isOther(k) && isOther(k + 1)) || undefined) ?? false;
  }

  /**
   * Whether the terms go up and down as they did in the `last` ones before the n-th. As soon as waves
   * are as short as the steps from one term to the next, those look like long waves again. And in
   * cos(n/10⁵)/n² there is none to be seen for a long time. All that does not matter any more once
   * the terms add less than `least`.
   */
  isSteady(n: number, last: readonly number[], least: number): boolean {
    const usual = alike(last.slice(-STRETCH));
    const sign = signOf(last);
    const says = (k: number) => {
      const y = this.around(k);
      const now = alike(y);
      // short waves take away again most of what they add
      const many = now > 0.9 ? k : Math.sqrt(k);
      if (Math.max(...y.map(Math.abs)) * many <= least) return true;
      const isOther = Math.abs(now - usual) > 0.2 || y.some((x) => x * sign < 0);
      return isOther && !areCrumbs(y) ? false : undefined;
    };
    return (this.look(n, says, STEADY) ?? true) && (sign !== 0 || !this.hasPole(n, usual));
  }

  private readonly around = (k: number): number[] => Array.from({ length: STRETCH }, (_, i) => this.term(k + i));

  /**
   * Whether waves are not alike any more somewhere on the way, where the terms rise to a peak: next to
   * 1000 those of (-1)ⁿ/(n - 1000.3) are large, but one is not about as large as the next.
   */
  private hasPole(n: number, usual: number): boolean {
    const sizes: number[] = [];
    const says = (k: number) => {
      for (let i = 0; i < PLACES; i++) {
        const place = Math.round(k * 2 ** (i / PLACES));
        const size = this.sizeAt(place, 4);
        if (size > 2 * Math.max(...sizes.slice(-PLACES))) {
          const y = this.around(this.peakAt(place) - STRETCH / 2);
          if (Math.abs(alike(y) - usual) > 0.2) return true;
        }
        sizes.push(size);
      }
      return undefined;
    };
    return this.look(n >> 1, says, STEADY) ?? false;
  }

  /** Where the terms around the k-th one are largest. */
  private peakAt(k: number): number {
    let best = k;
    let size = this.sizeAt(k, 1);
    for (let step = Math.ceil(k / PLACES); step >= 1; step = step === 1 ? 0 : Math.ceil(step / 2)) {
      for (const place of [best - step, best + step]) {
        const next = this.sizeAt(place, 1);
        if (next > size) [best, size] = [place, next];
      }
    }
    return best;
  }

  /** Which part of the size of the terms is left in the end. All of it when nobody can get there. */
  leaves(n: number, last: readonly number[]): number {
    const sizes: number[] = [];
    this.look(n, (k) => void sizes.push(this.sizeAt(k, 4)));
    const first = Math.max(...last.slice(-4).map(Math.abs));
    return sizes.length > 5 ? Math.max(...sizes.slice(-5)) / first : 1;
  }

  /**
   * Whether the terms from the k-th to the 2k-th add at least about as much as `most`, for every k,
   * and always with this `sign`.
   */
  goesOn(n: number, most: number, sign: number): boolean {
    const says = (k: number) => {
      // enough of them not to meet sin² only where it is next to nothing
      const y = [1, 1.13, 1.41, 1.78].flatMap((place) => [0, 1].map((step) => this.term(Math.floor(k * place) + step)));
      // so far it did, and then the digits ran out, as in √(n² + 1) - n
      if (y.every((x) => x === 0)) return true;
      const adds = Math.max(...y.map(Math.abs)) * k;
      // too large to go on, or not even a number
      if (!(adds < Infinity)) return true;
      if (adds < most / 10 || y.some((x) => x * sign < 0)) return false;
      most = Math.max(most, adds);
      return undefined;
    };
    return this.look(n, says) ?? true;
  }
}

/** The one that all of them have, 0 when there is none. */
export const signOf = (y: readonly number[]): number =>
  y.every((x) => x >= 0) ? 1 : y.every((x) => x <= 0) ? -1 : 0;

/** 1 when every term is about the same as the next one, -1 when they take turns, and between for waves. */
function alike(y: readonly number[]): number {
  let [both, all] = [0, 0];
  for (let k = 1; k < y.length; k++) {
    both += y[k] * y[k - 1];
    all += (y[k] ** 2 + y[k - 1] ** 2) / 2;
  }
  return all ? both / all : 1;
}

/** Whether these are the last digits of something, a few of them at a time. */
function areCrumbs(y: readonly number[]): boolean {
  const least = Math.min(...y.filter((x) => x !== 0).map(Math.abs));
  return y.every((x) => {
    const times = x / least;
    return Math.abs(times) < 1000 && Math.abs(times - Math.round(times)) < 1e-9;
  });
}
