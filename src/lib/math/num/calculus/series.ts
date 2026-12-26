/**
 * Adding up, also without an end.
 *
 * Terms are taken in order, because each may be expensive. Most sums settle by themselves: 1/n!
 * needs twenty terms. For the slow ones the way so far is continued: waves like (-1)ⁿ/n are seen
 * through after a few dozen terms, and 1/n² after a few hundred, by looking at the sums of the first
 * 1, 2, 4, 8 … terms. What takes longer than that is an area (see `restOf`), or it has no pattern.
 *
 * Nothing is said for ever without a look at terms far away (see `Ahead`).
 */

import { beat } from '../../clock';
import { NotFound } from '../../value';
import { folded, wayOf } from '../choices';
import { Total } from '../total';
import { approaching, isRough } from './accuracy';
import { Ahead, signOf } from './ahead';
import { heading, LOST, measured, neat, wynn, type Guess } from './heading';
import { restOf } from './rest';

type Term = (n: number) => number;

const EPS = Number.EPSILON;
/** Terms to look at before giving up on a pattern. */
const MOST = 2 ** 14;
/** So many of them are added when that is as good as all. */
const LONGEST = 2 ** 21;
/** For how much a rest may count then, as a part of the sum. */
const LITTLE = 4e-6;
/** So many terms make a pattern. */
const FIRST = 24;
/** As good as this at least, as a part of the sum, a guess from the last sums alone has to be. */
const SURE = 1e-6;
/** Sums it takes to see through a wave. */
const SAMPLES = 32;
/** Where to look for what comes after a gap, in lengths of the way so far. */
const GAPS = [1.3, 2, 3.1, 4, 7.3, 16, 33];
/** So many terms are 0 before all of them are. */
const EMPTY = 1024;
/** When it is worth it to look at the rest as an area. */
const PATIENCE = 1024;

/**
 * The sum of term(n) for whole steps of n, both ends included. NaN when an endless one never
 * settles, and a MathError when nobody can tell.
 */
export function series(term: Term, from: number, to: number): number {
  if (from !== from || to !== to) return NaN;
  if (to === Infinity) {
    const isPicture = isRough();
    return approaching(() => new Endless((k) => term(from + k), isPicture).sum());
  }
  const count = Math.floor(to - from + 1e-9) + 1;
  const total = new Total();
  for (let k = 0; k < count; k++) {
    if (k % 256 === 0) beat();
    total.add(term(from + k));
  }
  return total.value;
}

/** The product of factor(n) for n = from, from + 1 … without an end: the logarithms add up to its own. */
export function product(factor: Term, from: number): number {
  let next = from;
  let hasZero = false;
  let isNegative = false;
  /** The last one that was negative. */
  let last = -Infinity;
  const logarithm = (n: number) => {
    const x = factor(n);
    if (n === next) {
      next++;
      if (x === 0) hasZero = true;
      if (x < 0) {
        isNegative = !isNegative;
        last = n;
      }
    }
    return Math.log(folded(x));
  };
  const sum = series(logarithm, from, Infinity);
  if (hasZero || sum === -Infinity) return 0;
  // as long as the sign changes it leads nowhere
  if (next - last <= Math.min(16, (next - from) / 2)) return NaN;
  const size = Math.exp(sum);
  return neat({ value: isNegative ? -size : size, error: 4 * EPS * size * (1 + Math.abs(sum)) });
}

/** Some terms in a row, and the sums up to each of them. */
interface Stretch {
  terms: readonly number[];
  sums: readonly number[];
}

/**
 * Where sums are heading. `late`: how far off the last ones alone would be with that. `isWave`: from
 * one sum to the next, so it sees through waves even while those are growing.
 */
interface Heading extends Guess {
  late: number;
  isWave?: true;
}

class Endless {
  /** What has been added so far. */
  private readonly terms: number[] = [];
  /** sums[k]: the first k + 1 terms together. */
  private readonly sums: number[] = [];
  private readonly total = new Total();
  /** The largest sum on the way: rounding is measured against that. */
  private scale = 0;
  /** Which way the last term went, how many of them in a row, and how often that has changed. */
  private way = 0;
  private alike = 0;
  private turns = 0;
  /** The most of them in a row before that. */
  private mostAlike = 0;
  private readonly ahead: Ahead;
  private isLeft: number | undefined;

  /** `term`: the k-th one, counted from 0. */
  constructor(
    private readonly term: Term,
    private readonly isPicture: boolean
  ) {
    this.ahead = new Ahead(term);
  }

  sum(): number {
    const { terms, sums, total } = this;
    let quiet = 0;
    let start = 0;
    let look = FIRST;
    let best = LOST;
    let before = LOST;
    let hasArea = false;
    while (terms.length < MOST) {
      if (terms.length % 256 === 0) beat();
      const x = this.next(terms.length);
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
      if (this.alike === FIRST && n > FIRST) {
        // the pattern of {n < 1000: 1, 1/n²} begins at 1000
        start = n - FIRST;
        this.mostAlike = 0;
        look = n;
        best = before = LOST;
        hasArea = false;
      }
      const many = n - start;
      if (n < look || this.mostAlike > many / 4) continue;
      look = start + nextLook(many);
      // sums that stand still point at themselves, whatever is still to come
      if (quiet >= 8) continue;

      const last: Stretch = start ? { terms: terms.slice(start), sums: sums.slice(start) } : { terms, sums };
      const now = [waves(last), halves(last), tails(last)]
        .filter((guess) => guess.late <= SURE * this.scale && this.arrives(last, guess))
        .reduce((a: Guess, b) => (b.error < a.error ? b : a), LOST);
      if (now.error < best.error) best = now;
      // in Σ sin(n²x)/n² there is a pattern every now and then, and a little later it is another one
      const room = Math.max(roomAt(many), this.isPicture ? 1e-9 : 0);
      const isKnown = [before, best].every(({ value }) => (Math.abs(value - now.value) / this.scale) ** 1.5 <= room);
      before = now;
      if (best.error <= room * this.scale && isKnown) {
        if (this.staysAlike(last)) return this.tidy(best);
        best = LOST;
      }

      const lost = many >= 256 ? this.escapes(last) : undefined;
      if (Number.isNaN(lost)) return NaN;
      if (many === PATIENCE || (lost !== undefined && !hasArea && !this.isPicture)) {
        hasArea = true;
        const all = this.withArea(start, last);
        if (all !== undefined) return all;
      }
      if (lost !== undefined && this.isEndless(last)) return lost;
      if (this.isPicture && many >= 1024) {
        const { times, most } = left(last.terms);
        if (most <= 1e-3 * this.scale) return value + times * (value - sums[n - 1 - (many >> 1)]);
      }
    }
    return this.withoutPattern();
  }

  private next(k: number): number {
    let x = NaN;
    const way = wayOf(() => (x = this.term(k)));
    if (way === this.way) this.alike++;
    else {
      this.mostAlike = Math.max(this.mostAlike, this.alike);
      this.way = way;
      this.alike = 1;
      this.turns++;
    }
    return x;
  }

  /** The rest after the last ones of the terms as the area under them. Undefined when that says nothing. */
  private withArea(start: number, last: Stretch): number | undefined {
    const rest = restOf((k) => this.term(start + k), last.terms, this.scale);
    if (!rest) return undefined;
    if (!Number.isFinite(rest.value)) return this.isEndless(last) ? rest.value : undefined;
    return this.tidy({ value: last.sums[rest.from - 1] + rest.value, error: rest.error });
  }

  /**
   * Sums over primes and Σ sin(n²x)/n² have none. But when their terms get smaller soon enough, as
   * many as there is time for are as good as all of them.
   */
  private withoutPattern(): number {
    const { terms, total, scale } = this;
    let { part, times, most } = left(terms);
    let half = total.value;
    if (most * part ** Math.log2(LONGEST / MOST) <= LITTLE * scale) {
      let before = Infinity;
      for (let n = MOST; n < LONGEST; n *= 2) {
        half = total.value;
        let size = 0;
        for (let k = n; k < 2 * n; k++) {
          if (k % 256 === 0) beat();
          const x = this.next(k);
          total.add(x);
          size += Math.abs(x);
        }
        part = size ? size / before : 0;
        times = part < 0.9 ? part / (1 - part) : Infinity;
        most = size * times;
        before = size;
      }
      if (most <= LITTLE * scale && !this.turnsLater(LONGEST)) return total.value + times * (total.value - half);
    }
    throw new NotFound('This settles too slowly to tell where it ends.');
  }

  /**
   * Whether the terms go another way later, as in {n < 1000: 1/n, 0}. Then nothing follows from the
   * first ones, unless they take turns all the time.
   */
  private turnsLater(n = this.terms.length): boolean {
    const { way, alike } = this;
    return way !== 0 && alike >= Math.min(FIRST, n) && this.ahead.turns(n, way);
  }

  private staysAlike({ terms }: Stretch): boolean {
    return !this.turnsLater() && this.ahead.isSteady(this.terms.length, terms, 1e-10 * this.scale);
  }

  /** Whether the terms add at least as much as the last ones did for ever. */
  private isEndless({ terms, sums }: Stretch): boolean {
    const n = sums.length;
    // that many more when there are twice as many
    const adds = (Math.abs(sums[n - 1] - sums[(n >> 1) - 1]) / (n >> 1)) * this.terms.length;
    return !this.turnsLater() && this.ahead.goesOn(this.terms.length, adds, signOf(terms.slice(n >> 1)));
  }

  /** Which part of the terms is left in the end, even if that takes long. */
  private leaves(): number {
    return (this.isLeft ??= this.ahead.leaves(this.terms.length, this.terms));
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
    if (terms.slice(-4).every((x) => x !== 0)) return !this.turnsLater();
    if (quiet < (this.scale ? 8 : EMPTY) || !Number.isInteger(Math.log2(quiet))) return false;
    // in {n < 1000: 1/n, 0} it is no gap when nothing else is chosen later
    const isEnd = this.way !== 0 && this.turns < 5;
    if ((quiet < n / 2 && !isEnd) || this.turnsLater()) return false;
    return GAPS.every((k) => Math.abs(this.term(Math.round(n * k))) <= (EPS / 4) * this.scale);
  }

  /** A term too large for a number: endless when they were growing, or when it is the first. */
  private burst(x: number): number {
    const last = this.terms.at(-1) ?? Infinity;
    return x === x && Math.abs(last) > 1e280 && last * x > 0 ? x : NaN;
  }

  /**
   * The sums themselves have to get there. 1 - 1 + 1 - 1 … points at 1/2 without ever coming
   * closer.
   */
  private arrives({ terms, sums }: Stretch, { value, isWave }: Heading): boolean {
    const n = terms.length;
    const ahead = value - sums[n - 1];
    // steps in one direction towards something that lies ahead can only come closer
    if (terms.slice(n >> 1).every((x) => x * ahead > 0)) return true;
    // the largest distance among the last quarter, half … of the way
    const [late, middle, early] = octavesOf(sums.map((y) => y - value));
    if (late <= 1e-12 * this.scale) return true;
    // or waves around it that stay for a long time, and disappear only much later
    if (!(late < 0.98 * middle)) return !!isWave && isAmong(sums.slice(n >> 1), value) && this.leaves() < 1e-5;
    if (late <= 0.3 * early) return true;
    // what they are left with in the end, if they go on like this (Aitken)
    const left = late - (middle - late) ** 2 / (early - 2 * middle + late);
    return left <= (n >= 512 ? 0.7 : 0.1) * late;
  }

  /** ±Infinity or NaN once it is clear that there is no sum, undefined while there may be one. */
  private escapes({ terms, sums }: Stretch): number | undefined {
    const n = terms.length;
    const sign = signOf(terms.slice(n >> 1));
    if (!sign) return this.keepsSwinging(terms) ? NaN : undefined;
    // Every time the number of terms doubles, this many times more is added than the last time:
    // 2 for 1 + 1 + 1 …, 1 for 1 + 1/2 + 1/3 … and less than 1 in the end when there is a sum.
    const s = whenDoubling(sums);
    const added = s.slice(1).map((y, i) => y - s[i]);
    const growth = added.slice(1).map((y, i) => y / added[i]);
    if (growth.length < 6 || !(growth[growth.length - 1] > 0.9999)) return undefined;
    const [a, b, c] = growth.slice(-4, -1).map((r, i) => r - growth[growth.length - 3 + i]);
    if (Math.max(a, b, c) <= 1e-12) return sign * Infinity;
    // while it falls faster and faster, as in 0.999ⁿ, nothing is settled yet
    if (!(Math.abs(c) < Math.abs(b) && Math.abs(b) < Math.abs(a))) return undefined;
    const { value, error } = heading(growth);
    if (error > 1e-3) return n >= MOST ? sign * Infinity : undefined;
    return value >= 1 - 4 * error - 1e-9 ? sign * Infinity : undefined;
  }

  /** Terms of both signs that do not become smaller, like 1 - 1 + 1 - 1 … or sin n. */
  private keepsSwinging(terms: readonly number[]): boolean {
    const [late, middle, early] = octavesOf(terms);
    const stays = late >= 0.98 * middle && middle >= 0.98 * early;
    if (!stays || largest(terms.slice(-16)) < 0.9 * late || this.leaves() < 0.1) return false;
    return terms.length >= 512 || late <= 1.02 * early;
  }
}

/**
 * Continues a mix of waves and of parts that shrink by a constant factor. Short waves show in the
 * last sums one by one, everything else only from further away.
 */
function waves({ terms, sums }: Stretch): Heading {
  const step = Math.max(1, Math.floor(sums.length / SAMPLES));
  const some = sums.filter((_, k) => (k + 1) % step === 0);
  const long: Heading = { ...upToNow((last) => wynn(some, last)), isWave: true };
  const late = terms.slice(-SAMPLES);
  if (step === 1 || !late.some((x) => x > 0) || !late.some((x) => x < 0)) return long;
  const short: Heading = { ...upToNow((last) => wynn(sums.slice(-SAMPLES), last)), isWave: true };
  return long.error < short.error ? long : short;
}

/** Continues the sums of the first … n/8, n/4, n/2, n terms. */
function halves({ sums }: Stretch): Heading {
  const some = whenDoubling(sums);
  return upToNow((last) => heading(some, last));
}

/** The same, for a remainder that goes with the size of the terms. */
function tails({ terms, sums }: Stretch): Heading {
  const some = whenDoubling(sums);
  const first = sums.length / 2 ** (some.length - 1);
  const sizes = some.map((_, k) => 2 ** k * terms[first * 2 ** k - 1]);
  return upToNow((last) => measured(some, sizes, last));
}

/**
 * The best guess, unless what it was made from is over: the one from the last sums has to be about
 * the same. The first five terms of 1 + 1/2 + 1/4 + 1/8 + 1/16 + 0 + 1/64 … would point at 2.
 */
function upToNow(guessed: (upToLast: boolean) => Guess): Heading {
  const [all, last] = [guessed(false), guessed(true)];
  return { ...(Math.abs(all.value - last.value) <= 4 * last.error ? all : last), late: last.error };
}

function whenDoubling(sums: readonly number[]): number[] {
  const out: number[] = [];
  for (let n = sums.length; Number.isInteger(n); n /= 2) out.unshift(sums[n - 1]);
  return out;
}

/**
 * How much may still come, even if none of it cancels out, when the terms go on getting smaller as
 * they do. `part`: what is left after twice as many of them. `times`: all of that together.
 */
function left(terms: readonly number[]): { part: number; times: number; most: number } {
  const n = terms.length;
  const size = (from: number, to: number) => terms.slice(from, to).reduce((sum, x) => sum + Math.abs(x), 0);
  const last = size(n >> 1, n);
  const part = last / size(n >> 2, n >> 1);
  const times = part < 0.9 ? part / (1 - part) : Infinity;
  return { part, times, most: last * times };
}

/** Whether they are on both sides of `value`. After an even number of terms 1 - 1 + 1 - 1 … is always 0. */
function isAmong(sums: readonly number[], value: number): boolean {
  const [above, below] = [largest(sums.map((y) => Math.max(0, y - value))), largest(sums.map((y) => Math.max(0, value - y)))];
  return Math.min(above, below) > 0.1 * Math.max(above, below);
}

const largest = (y: readonly number[]): number => y.reduce((most, x) => Math.max(most, Math.abs(x)), 0);

/** The largest ones in the last half, in the quarter before that, and in the eighth before that. */
function octavesOf(y: readonly number[]): [late: number, middle: number, early: number] {
  const n = y.length;
  return [largest(y.slice(n >> 1)), largest(y.slice(n >> 2, n >> 1)), largest(y.slice(n >> 3, n >> 2))];
}

/** Every now and then: 24, 32, 48, 64, 96, 128 … */
const nextLook = (n: number): number =>
  Number.isInteger(Math.log2(n)) ? (n * 3) / 2 : (n * 4) / 3;

/** How exact an answer has to be to stop here. After many terms less will do. */
const roomAt = (n: number): number =>
  n < 256 ? 2e-15 : n < 1024 ? 1e-14 : n < 4096 ? 1e-12 : n < MOST ? 1e-10 : 1e-8;
