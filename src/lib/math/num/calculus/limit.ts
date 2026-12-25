/**
 * Limits, found by walking towards the goal in steps that halve, and working out where that leads.
 *
 * Going as close as possible is not the best way: (1 - cos x)/x² is 0 at x = 10⁻⁹, because the
 * digits have run out. So the first part of the way that already points somewhere decides, and
 * places in between have to agree with it. Only what never settles is followed to the very end.
 */

import { beat, ifQuick } from '../../clock';
import { MathError, TooMany } from '../../value';
import { precisely } from './accuracy';
import { heading, LOST, neat, type Guess } from './heading';

type Fn = (x: number) => number;

/** `size` is how large the values were on the way: rounding is measured against that. */
interface Arrival extends Guess {
  size: number;
}

interface Way {
  /** The place at distance `h` from the goal. */
  at: (h: number) => number;
  /** One close to it that is not special in any way. The first of them is odd when that means anything. */
  beside: (h: number, i: number) => number;
  far: number;
  /** Any closer, and different places become the same number. */
  close: number;
  /** Outwards, where numbers can become too large for the computer. */
  isEndless: boolean;
}

/** Factors for places in between, to see whether they agree. */
const BETWEEN = [1.3717, 1.7093, 1.1291];

const odd = (x: number): number => 2 * Math.floor(x / 2) + 1;

/** From the right when `side` is 1, from the left when it is -1, otherwise both have to agree. */
export function limit(f: Fn, a: number, side?: 1 | -1): number {
  return a === a ? precisely(() => limitAt(f, a, side)) : NaN;
}

function limitAt(f: Fn, a: number, side?: 1 | -1): number {
  beat();
  if (Math.abs(a) === Infinity) {
    const sign = Math.sign(a);
    const at = (h: number) => sign / h;
    const beside = (h: number, i: number) => (i ? at(h) : sign * odd(1 / h));
    return follow(f, { at, beside, far: 1, close: 2 ** -1022, isEndless: true })?.value ?? NaN;
  }
  const far = 2 ** Math.floor(Math.log2(Math.max(1, Math.abs(a))) - 1);
  const close = a === 0 ? 2 ** -1022 : 2 ** Math.max(-1022, Math.ceil(Math.log2(Math.abs(a)) - 50));
  const from = (sign: 1 | -1) => {
    const at = (h: number) => a + sign * h;
    return follow(f, { at, beside: at, far, close, isEndless: false });
  };
  if (side) return from(side)?.value ?? NaN;

  const [left, right] = [from(-1), from(1)];
  // at the end of a domain there is only one way to go: √x tends to 0
  if (!left || !right) return (left ?? right)?.value ?? NaN;
  if (left.value === right.value) return left.value;
  if (!Number.isFinite(left.value) || !Number.isFinite(right.value)) return NaN;
  const size = Math.max(left.size, right.size);
  const room = 8 * (left.error + right.error) + 1e-9 * Math.abs(left.value);
  if (!(Math.abs(left.value - right.value) <= room)) return NaN;
  const best = left.error < right.error ? left : right;
  return best.error > 4e-16 * size ? sharpen(f, a, far, best, size) : best.value;
}

/** The average of both sides loses its odd powers of h and half of its noise. */
function sharpen(f: Fn, a: number, far: number, known: Guess, size: number): number {
  const s: number[] = [];
  for (let k = 0; k < 16; k++) s.push((f(a + far / 2 ** k) + f(a - far / 2 ** k)) / 2);
  const guess = heading(s.slice(1 + s.findLastIndex((y) => !Number.isFinite(y))));
  const agree = Math.abs(guess.value - known.value) <= 8 * known.error;
  return agree && guess.error < known.error ? neat(guess, size) : known.value;
}

/**
 * The limit of a sequence that only exists for whole n. `last` is the largest n that can be asked
 * for, which matters when every term is made from the one before.
 */
export function limitOfTerms(term: (n: number) => number, last = 2 ** 52): number {
  beat();
  const way: Way = {
    at: (h) => Math.round(1 / h),
    // (-1)ⁿ looks constant at 2, 4, 8, 16 …
    beside: (h) => odd(1 / h),
    far: 1,
    close: 1 / last,
    isEndless: true
  };
  return precisely(() => follow(term, way))?.value ?? NaN;
}

/** After so many halvings everything that has a pattern has shown it. */
const STEPS = 48;
const WINDOWS = [8, 11, 14, 18, 22, 27, 33, 40, STEPS];
/** How exactly the way has to point somewhere. Less will do when the function itself is noisy. */
const STRICT = [1e-11, 1e-9, 1e-7];
/** What has stood still for fewer steps than this may just not have begun: max(0, x - 200). */
const STILL = 14;

/** The values on the way, each worked out when it is needed: they may be sums of ever more terms. */
class Steps {
  private readonly known: number[] = [];
  /** There are too many terms from here on. */
  refusal: TooMany | undefined;
  most: number;

  constructor(
    private readonly f: Fn,
    private readonly way: Way
  ) {
    this.most = Math.min(STEPS, Math.floor(Math.log2(way.far / way.close)) + 1);
  }

  /** The first `n` of them, or as many as there are. */
  first(n: number): readonly number[] {
    const { known } = this;
    while (known.length < Math.min(n, this.most)) {
      const y = this.ask(known.length);
      if (!this.refusal) known.push(y);
      else this.most = known.length;
    }
    return known.slice(0, n);
  }

  /** There is nothing at the other end of the way. */
  isLost(): boolean {
    for (let k = Math.max(0, this.most - 8); k < this.most; k++) {
      const y = this.ask(k);
      if (y === y) return false;
    }
    return !this.ranOut();
  }

  /**
   * Close to the goal both sides of a fraction can be 0, because the digits have run out: of
   * x - sin x nothing is left below 10⁻⁸. Shortly before that the values jump about, which they do
   * not where a function simply ends.
   */
  private ranOut(): boolean {
    const { f, way } = this;
    const s = this.first(this.most);
    const end = s.findLastIndex(Number.isFinite);
    if (end < 10) return false;
    const size = largest(s.slice(0, end).filter(Number.isFinite));
    return [end - 2, end - 1, end].some((k) => {
      const h = way.far / 2 ** k;
      return NEARLY.some((near) => !(Math.abs(f(way.at(h * near)) - s[k]) <= 1e-3 * size));
    });
  }

  private ask(k: number): number {
    try {
      return this.f(this.way.at(this.way.far / 2 ** k));
    } catch (e) {
      if (!(e instanceof TooMany)) throw e;
      this.refusal = e;
      return NaN;
    }
  }
}

/** Null when there is nothing on this side at all. */
function follow(f: Fn, way: Way): Arrival | null {
  const steps = new Steps(f, way);
  if (!way.isEndless && steps.isLost()) return null;

  interface Try extends Guess {
    n: number;
    run: readonly number[];
  }
  const tries: Try[] = [];
  const tryAt = (i: number): Try => {
    if (tries[i]) return tries[i];
    const seen = steps.first(WINDOWS[i]);
    // the numbers can become too large or too small to work with, and then what came before counts
    const known = seen.slice(0, seen.findLastIndex(Number.isFinite) + 1);
    const run = known.slice(1 + known.findLastIndex((y) => !Number.isFinite(y)));
    return (tries[i] = { ...(run.length < 6 ? LOST : heading(run)), n: known.length, run });
  };
  const isThere = (i: number) => i < WINDOWS.length && (i === 0 || WINDOWS[i - 1] < steps.most);

  for (const strict of STRICT) {
    for (let i = 0; isThere(i); i++) {
      const { n, run, ...guess } = tryAt(i);
      const size = Math.max(largest(run.slice(-8)), Math.abs(guess.value));
      if (!(guess.error <= strict * size) || !settles(run, guess.value, size)) continue;
      if (n < STILL && run.every((y) => y === run[0])) continue;
      if (!agrees(f, way, n, run, guess.value, size)) continue;
      const isMisled = way.isEndless && ifQuick(GLANCE, () => leaves(steps.first(STEPS), size), () => false);
      if (isMisled) break;
      // later values may sharpen the answer, but not contradict it
      let best: Guess = guess;
      for (let j = i + 1; j < i + 4 && isThere(j); j++) {
        // a sum of a million terms only for one more digit is not worth it
        if (best.error <= (WINDOWS[j] > 14 ? 1e-13 : 4e-16) * size) break;
        const next = tryAt(j);
        const apart = Math.abs(next.value - guess.value);
        if (next.error < best.error && apart <= 16 * guess.error) best = next;
      }
      return { value: neat(best, size), error: best.error, size };
    }
  }
  const s = steps.first(STEPS);
  if (way.isEndless && !steps.refusal && !Number.isFinite(s[s.length - 1])) return before(s);
  const found = fades(f, way, s) ?? endless(f, way, s);
  if (found || !steps.refusal) return found ?? crawl(f, way);
  if (goesOn(s)) return { value: Math.sign(s[s.length - 1]) * Infinity, error: 0, size: Infinity };
  throw steps.refusal;
}

/** How long to look whether something else comes later, in milliseconds. */
const GLANCE = 50;

/** Factors for places that are as good as the same. */
const NEARLY = [1.0001, 0.9997, 1.0007];

/**
 * Something is hardly there at first, and in the end it is all that counts: eˣ/x¹⁰⁰, or
 * 1/x + x/10¹². What only rounding does is not that regular, or never gets larger than `size`.
 */
function leaves(s: readonly number[], size: number): boolean {
  const end = s.findLastIndex(Number.isFinite) + 1;
  const late = s.slice(Math.max(0, end - 8), end);
  const growth = late.slice(1).map((y, i) => y / late[i]);
  if (end < s.length) return Math.abs(s[end]) === Infinity && growth.slice(-2).every((r) => r > 1.2);
  const isRegular = growth.every((r, i) => r > 1.5 && (!i || Math.abs(r / growth[i - 1] - 1) < 0.01));
  return isRegular && Math.abs(s[end - 1]) > size;
}

/** Every step is as long as the one before, in the same direction: 1 + 1/2 + 1/3 … */
function goesOn(s: readonly number[]): boolean {
  const steps = s.slice(-8).map((y, i, late) => (i ? y - late[i - 1] : NaN)).slice(1);
  const isAway = steps.length > 6 && steps[0] * s[s.length - 1] > 0;
  return isAway && steps.every((d, i) => !i || d / steps[i - 1] > 0.9999);
}

/**
 * A part of it can be too large for the computer long before it is there, as in n!/nⁿ or in the nth
 * root of n!. What came before that still tells when it was going somewhere quickly enough. Null
 * when there never was anything.
 */
function before(s: readonly number[]): Arrival | null {
  const known = s.slice(0, s.findLastIndex(Number.isFinite) + 1);
  const then = s[known.length];
  const away: Arrival = { value: Math.sign(then) * Infinity, error: 0, size: Infinity };
  if (!known.length) return then === then && s.every((y) => y === then) ? away : null;
  const run = known.slice(1 + known.findLastIndex((y) => !Number.isFinite(y)));
  const size = largest(run);
  const last = run[run.length - 1];
  const [c, b, a] = run.slice(-3).toReversed().map(Math.abs);
  if (then === then) {
    const grows = run.length < 3 ? c > 1e3 : c > 1.2 * b && b > 1.2 * a;
    if (grows && last * then > 0) return away;
  } else if (run.length > 5) {
    if (c <= 1e-20 * size && c < b && b < a) return { value: 0, error: c, size };
    if (c >= 1e20 && c / b > b / a) return { ...away, value: Math.sign(last) * Infinity };
  }
  throw new MathError('There are no values far enough out to tell where this goes.');
}

const largest = (s: readonly number[]): number => s.reduce((m, y) => Math.max(m, Math.abs(y)), 0);
const distances = (s: readonly number[], value: number): number[] => s.map((y) => y - value);

/**
 * The values themselves have to get closer. Without this 2, 4, 8, 16 … would lead to 0: that is
 * where it comes from, not where it goes.
 */
function settles(run: readonly number[], value: number, size: number): boolean {
  const before = largest(distances(run.slice(-6, -3), value));
  return largest(distances(run.slice(-3), value)) <= Math.max(before, 1e-8 * size);
}

/** Places in between must be about as close to the limit as their neighbours. */
function agrees(
  f: Fn,
  way: Way,
  n: number,
  run: readonly number[],
  value: number,
  size: number
): boolean {
  const near = largest(distances(run.slice(-4), value));
  const there = BETWEEN.map((k, i) => f(way.beside(way.far * 2 ** (i + 1 - n) * k, i))).filter((y) => y === y);
  return there.length > 0 && largest(distances(there, value)) <= 4 * near + 1e-8 * size;
}

/** Squeezed to nothing without any pattern, like x sin(1/x). */
function fades(f: Fn, way: Way, s: readonly number[]): Arrival | null {
  const late = largest(s.slice(-4));
  const early = largest(s.slice(3, 12));
  if (!(late <= 1e-9 * early) || late === Infinity || !settles(s, 0, 0)) return null;
  return agrees(f, way, s.length, s, 0, 0) ? { value: 0, error: late, size: early } : null;
}

/** Growing beyond everything, always with the same sign, and quickly enough to be sure. */
function endless(f: Fn, way: Way, s: readonly number[]): Arrival | null {
  const n = s.length;
  const late = [...s.slice(-4), ...sprinkle(f, way, n - 6, n - 1)].filter((y) => y === y);
  const sign = Math.sign(late[0]);
  if (sign === 0 || late.length < 8 || !late.every((y) => Math.sign(y) === sign)) return null;
  const least = Math.min(...late.map(Math.abs));
  const early = s.slice(-20, -14).filter(Number.isFinite);
  const grows = least === Infinity || (early.length > 3 && least > 4 * largest(early) && least > 1);
  return grows ? { value: sign * Infinity, error: 0, size: Infinity } : null;
}

/** Values at a dozen places without any system, between `from` and `to` halvings of the way. */
const sprinkle = (f: Fn, way: Way, from: number, to: number): number[] =>
  Array.from({ length: 12 }, (_, i) =>
    f(way.at(way.far * 2 ** -(from + (to - from) * ((0.31 + i * 0.6180339887) % 1))))
  );

/**
 * Slow things like 1/ln x change only when the distance goes from h to h². From here on every
 * step squares it.
 */
function crawl(f: Fn, way: Way): Arrival {
  const lost: Arrival = { ...LOST, size: 0 };
  const s: number[] = [];
  const h0 = way.far;
  // far away all numbers are whole and even. What is between them has to be seen before that:
  // cos(2πx) is 1 at every power of two
  const reach = Math.min(46, Math.floor(Math.log2(h0 / way.close)) - 1);
  const inside = [0, 1].map((k) => f(way.at(h0 * 2 ** -(reach + k))));
  const between = BETWEEN.map((k, i) => f(way.beside(h0 * 2 ** -reach * k, i))).filter((y) => y === y);
  if (!between.length) return lost;
  for (let power = 2; ; power *= 2) {
    const h = h0 * 2 ** -power;
    if (!(h >= way.close)) break;
    s.push(f(way.at(h)));
  }
  const n = s.length;
  if (n < 4 || !s.slice(-4).every((y) => y === y)) return lost;
  const guess = heading(s);
  const size = largest(s);
  if (guess.error <= 1e-7 * size && settles(s, guess.value, size)) {
    const probe = f(way.at(h0 * 2 ** -(1.4 * 2 ** (n - 1))));
    const near = largest(distances(s.slice(-3), guess.value));
    const isLike = (ys: readonly number[], room: number) =>
      largest(distances(ys, guess.value)) <= 4 * room + 1e-6 * size;
    const isSmooth = isLike(between, largest(distances(inside, guess.value)));
    if (isSmooth && (probe !== probe || isLike([probe], near))) {
      return { value: neat(guess, size), error: guess.error, size };
    }
  }
  // not settling: is it on its way to infinity?
  const steps = s.slice(1).map((y, i) => y - s[i]);
  const [before, after] = steps.slice(-2);
  const sameWay = steps.slice(-3).every((d) => d * after > 0);
  const away = after * s[n - 1] > 0;
  const grows = sameWay && away && Math.abs(after) > 0.9 * Math.abs(before);
  const steady = [...between, ...sprinkle(f, way, 2 ** (n - 1), 2 ** n)].every((y) => !(y * s[n - 1] <= 0));
  const value = Math.sign(s[n - 1]) * Infinity;
  return grows && steady ? { value, error: 0, size: Infinity } : lost;
}
