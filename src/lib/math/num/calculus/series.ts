/**
 * Adding up, also without an end.
 *
 * Terms are taken in order and none of them twice, because each may be expensive. Most sums settle
 * by themselves: 1/n! needs twenty terms. For the slow ones the way so far is continued: waves like
 * (-1)ⁿ/n are seen through after two dozen terms, and 1/n² after a few hundred, by looking at the
 * sums of the first 1, 2, 4, 8 … terms.
 */

import { beat } from '../../clock';
import { Total } from '../total';
import { precisely } from './accuracy';
import { heading, LOST, measured, neat, wynn, type Guess } from './heading';

type Term = (n: number) => number;

const EPS = Number.EPSILON;
/** Terms to look at before giving up. */
const MOST = 2 ** 14;
/** Sums it takes to see through a wave. */
const SAMPLES = 32;
/** Where to look for what comes after a gap, in lengths of the way so far. */
const AHEAD = [1.3, 2, 3.1, 4, 7.3, 16, 33];

/**
 * The sum of term(n) for whole steps of n, both ends included. NaN when an endless one never
 * settles.
 */
export function series(term: Term, from: number, to: number): number {
  if (from !== from || to !== to) return NaN;
  if (to === Infinity) return precisely(() => new Endless(term, from).total());
  const count = Math.floor(to - from + 1e-9) + 1;
  const total = new Total();
  for (let k = 0; k < count; k++) {
    if (k % 256 === 0) beat();
    total.add(term(from + k));
  }
  return total.value;
}

class Endless {
  /** What has been added so far. */
  private readonly terms: number[] = [];
  /** sums[k]: the first k + 1 terms together. */
  private readonly sums: number[] = [];
  /** Terms that were needed before it was their turn. */
  private readonly early = new Map<number, number>();
  /** The largest sum on the way: rounding is measured against that. */
  private scale = 0;

  constructor(
    private readonly term: Term,
    private readonly from: number
  ) {}

  total(): number {
    const { terms, sums } = this;
    const total = new Total();
    let quiet = 0;
    let look = 24;
    let best = LOST;
    while (terms.length < MOST) {
      if (terms.length % 256 === 0) beat();
      const x = this.at(terms.length);
      if (!Number.isFinite(x)) return this.burst(x);
      total.add(x);
      const { value } = total;
      terms.push(x);
      sums.push(value);
      this.scale = Math.max(this.scale, Math.abs(value));
      if (!Number.isFinite(value)) return this.burst(value);

      quiet = Math.abs(x) <= (EPS / 4) * Math.abs(value) ? quiet + 1 : 0;
      if (quiet >= 4 && this.isOver(quiet)) return this.tidy({ value, error: 0 });
      const n = terms.length;
      if (n < look) continue;
      look = nextLook(n);
      // sums that stand still point at themselves, whatever is still to come
      if (quiet >= 8) continue;

      best = [best, this.waves(), this.halves(), this.tails()]
        .filter((guess) => guess.error < Infinity && this.arrives(guess.value))
        .reduce((a, b) => (b.error < a.error ? b : a), LOST);
      if (best.error <= roomAt(n) * this.scale) return this.tidy(best);
      const lost = n >= 256 ? this.escapes() : undefined;
      if (lost !== undefined) return lost;
    }
    return NaN;
  }

  private at(k: number): number {
    const known = this.early.get(k);
    return known === undefined ? this.term(this.from + k) : known;
  }

  private tidy(guess: Guess): number {
    return neat(guess, this.scale);
  }

  /**
   * The last `quiet` terms no longer change anything. When they fade away nothing will come after
   * them. When they are exactly 0 this may be a gap, so look further ahead every now and then.
   */
  private isOver(quiet: number): boolean {
    const { terms } = this;
    const n = terms.length;
    if (terms.slice(-4).every((x) => x !== 0)) return true;
    if (quiet < n / 2 || quiet < 8 || !Number.isInteger(Math.log2(quiet))) return false;
    return AHEAD.every((k) => {
      const place = Math.round(n * k);
      const x = this.at(place);
      this.early.set(place, x);
      return Math.abs(x) <= (EPS / 4) * this.scale;
    });
  }

  /** A term too large for a number: endless when they were growing, or when it is the first. */
  private burst(x: number): number {
    const last = this.terms.at(-1) ?? Infinity;
    return x === x && Math.abs(last) > 1e280 && last * x > 0 ? x : NaN;
  }

  /**
   * Continues a mix of waves and of parts that shrink by a constant factor. Short waves show in the
   * last sums one by one, everything else only from further away.
   */
  private waves(): Guess {
    const { sums, terms } = this;
    const step = Math.max(1, Math.floor(sums.length / SAMPLES));
    const some: number[] = [];
    for (let k = step - 1; k < sums.length; k += step) some.push(sums[k]);
    const long = wynn(some);
    const last = terms.slice(-SAMPLES);
    if (step === 1 || !last.some((x) => x > 0) || !last.some((x) => x < 0)) return long;
    const short = wynn(sums.slice(-SAMPLES));
    return long.error < short.error ? long : short;
  }

  /** Continues the sums of the first … n/8, n/4, n/2, n terms. */
  private halves(): Guess {
    return heading(this.sumsBeforeHalving());
  }

  /** The same, for a remainder that goes with the size of the terms. */
  private tails(): Guess {
    const sums = this.sumsBeforeHalving();
    const first = this.sums.length / 2 ** (sums.length - 1);
    const sizes = sums.map((_, k) => 2 ** k * this.terms[first * 2 ** k - 1]);
    return measured(sums, sizes);
  }

  private sumsBeforeHalving(): number[] {
    const out: number[] = [];
    for (let n = this.sums.length; Number.isInteger(n); n /= 2) out.unshift(this.sums[n - 1]);
    return out;
  }

  /** The largest distance from `value` among the last quarter, half … of the way. */
  private distances(value: number): [late: number, middle: number, early: number] {
    const { sums } = this;
    const n = sums.length;
    const most = (from: number, to: number) => {
      let far = 0;
      for (let k = from; k < to; k++) far = Math.max(far, Math.abs(sums[k] - value));
      return far;
    };
    return [most(n >> 1, n), most(n >> 2, n >> 1), most(n >> 3, n >> 2)];
  }

  /**
   * The sums themselves have to get there. 1 - 1 + 1 - 1 … points at 1/2 without ever coming
   * closer.
   */
  private arrives(value: number): boolean {
    const n = this.terms.length;
    const ahead = value - this.sums[n - 1];
    // steps in one direction towards something that lies ahead can only come closer
    if (this.terms.slice(n >> 1).every((x) => x * ahead > 0)) return true;
    const [late, middle, early] = this.distances(value);
    if (late <= 1e-12 * this.scale) return true;
    if (!(late < 0.98 * middle)) return false;
    if (late <= 0.3 * early) return true;
    // what they are left with in the end, if they go on like this (Aitken)
    const left = late - (middle - late) ** 2 / (early - 2 * middle + late);
    return left <= (this.sums.length >= 512 ? 0.7 : 0.1) * late;
  }

  /** ±Infinity or NaN once it is clear that there is no sum, undefined while there may be one. */
  private escapes(): number | undefined {
    const { terms } = this;
    const n = terms.length;
    const sign = Math.sign(terms[n - 1]);
    for (let k = n >> 1; k < n; k++) {
      if (sign === 0 || Math.sign(terms[k]) !== sign) return this.keepsSwinging() ? NaN : undefined;
    }
    // Every time the number of terms doubles, this many times more is added than the last time:
    // 2 for 1 + 1 + 1 …, 1 for 1 + 1/2 + 1/3 … and less than 1 in the end when there is a sum.
    const s = this.sumsBeforeHalving();
    const added = s.slice(1).map((y, i) => y - s[i]);
    const growth = added.slice(1).map((y, i) => y / added[i]);
    if (growth.length < 6 || !(growth[growth.length - 1] > 0.9999)) return undefined;
    const [a, b, c] = growth.slice(-4, -1).map((r, i) => r - growth[growth.length - 3 + i]);
    if (Math.max(a, b, c) <= 1e-12) return sign * Infinity;
    // while it falls faster and faster, as in 0.999ⁿ, nothing is settled yet
    if (!(Math.abs(c) < Math.abs(b) && Math.abs(b) < Math.abs(a))) return undefined;
    const { value, error } = heading(growth);
    if (error > 1e-3) return n >= MOST ? sign * Infinity : undefined;
    return value >= 1 - 4 * error - 1e-6 ? sign * Infinity : undefined;
  }

  /** Terms of both signs that do not become smaller, like 1 - 1 + 1 - 1 … or sin n. */
  private keepsSwinging(): boolean {
    const { terms } = this;
    const n = terms.length;
    const most = (from: number, to: number) =>
      terms.slice(from, to).reduce((m, x) => Math.max(m, Math.abs(x)), 0);
    const [late, middle, early] = [most(n >> 1, n), most(n >> 2, n >> 1), most(n >> 3, n >> 2)];
    const stays = late >= 0.98 * middle && middle >= 0.98 * early;
    if (!stays || most(n - 16, n) < 0.9 * late) return false;
    return n >= 512 || late <= 1.02 * early;
  }
}

/** Every now and then: 24, 32, 48, 64, 96, 128 … */
const nextLook = (n: number): number =>
  Number.isInteger(Math.log2(n)) ? (n * 3) / 2 : (n * 4) / 3;

/** How exact an answer has to be to stop here. After many terms less will do. */
const roomAt = (n: number): number =>
  n < 256 ? 2e-15 : n < 1024 ? 1e-14 : n < 4096 ? 1e-12 : n < MOST ? 1e-10 : 1e-8;
