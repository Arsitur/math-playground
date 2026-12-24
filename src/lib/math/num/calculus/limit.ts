/**
 * Limits, found by walking towards the goal in steps that halve, and working out where that leads.
 *
 * Going as close as possible is not the best way: (1 - cos x)/x² is 0 at x = 10⁻⁹, because the
 * digits have run out. So the first part of the way that already points somewhere decides, and
 * places in between have to agree with it. Only what never settles is followed to the very end.
 */

import { heading, LOST, neat, type Guess } from './heading';

type Fn = (x: number) => number;

/** `size` is how large the values were on the way: rounding is measured against that. */
interface Arrival extends Guess {
  size: number;
}

interface Way {
  /** The place at distance `h` from the goal. */
  at: (h: number) => number;
  far: number;
  /** Any closer, and different places become the same number. */
  close: number;
  /** Factors for places in between, to see whether they agree. */
  between: readonly number[];
}

const BETWEEN = [1.3717, 1.7093, 1.1291];

/** From the right when `side` is 1, from the left when it is -1, otherwise both have to agree. */
export function limit(f: Fn, a: number, side?: 1 | -1): number {
  if (a !== a) return NaN;
  if (Math.abs(a) === Infinity) {
    const sign = Math.sign(a);
    const way: Way = { at: (h) => sign / h, far: 1, close: 2 ** -1022, between: BETWEEN };
    return follow(f, way)?.value ?? NaN;
  }
  const far = 2 ** Math.floor(Math.log2(Math.max(1, Math.abs(a))) - 1);
  const close = a === 0 ? 2 ** -1022 : 2 ** Math.max(-1022, Math.ceil(Math.log2(Math.abs(a)) - 50));
  const from = (sign: 1 | -1) =>
    follow(f, { at: (h) => a + sign * h, far, close, between: BETWEEN });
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
  const way: Way = {
    // an odd number in between: (-1)^n looks constant at 2, 4, 8, 16 …
    at: (h) => (Number.isInteger(1 / h) ? 1 / h : 2 * Math.floor(0.5 / h) + 1),
    far: 1,
    close: 1 / last,
    between: BETWEEN
  };
  return follow(term, way)?.value ?? NaN;
}

const WINDOWS = [8, 11, 14, 18, 22, 27, 33, 40, 48];
/** How exactly the way has to point somewhere. Less will do when the function itself is noisy. */
const STRICT = [1e-11, 1e-9, 1e-7];

/** Null when there is nothing on this side at all. */
function follow(f: Fn, way: Way): Arrival | null {
  const s: number[] = [];
  for (let h = way.far; h >= way.close && s.length < 48; h /= 2) s.push(f(way.at(h)));
  if (s.slice(-8).every((y) => y !== y)) return null;

  const tries = WINDOWS.filter((_, i) => i === 0 || WINDOWS[i - 1] < s.length).map((n) => {
    const seen = s.slice(0, n);
    return { n: seen.length, run: seen.slice(1 + seen.findLastIndex((y) => !Number.isFinite(y))) };
  });
  const guesses = new Map<number, Guess>();
  const guessAt = (i: number): Guess => {
    const known = guesses.get(i);
    if (known) return known;
    const guess = tries[i].run.length < 6 ? LOST : heading(tries[i].run);
    guesses.set(i, guess);
    return guess;
  };

  for (const strict of STRICT) {
    for (let i = 0; i < tries.length; i++) {
      const { n, run } = tries[i];
      const guess = guessAt(i);
      const size = Math.max(largest(run.slice(-8)), Math.abs(guess.value));
      if (!(guess.error <= strict * size) || !settles(run, guess.value, size)) continue;
      if (!agrees(f, way, n, run, guess.value, size)) continue;
      // later values may sharpen the answer, but not contradict it
      let best = guess;
      for (let j = i + 1; j < Math.min(tries.length, i + 4) && best.error > 4e-16 * size; j++) {
        const next = guessAt(j);
        const apart = Math.abs(next.value - guess.value);
        if (next.error < best.error && apart <= 16 * guess.error) best = next;
      }
      return { value: neat(best, size), error: best.error, size };
    }
  }
  return fades(f, way, s) ?? endless(f, way, s) ?? crawl(f, way);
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
  return way.between.every((k, i) => {
    const y = f(way.at(way.far * 2 ** (i + 1 - n) * k));
    return y !== y || Math.abs(y - value) <= 4 * near + 1e-8 * size;
  });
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
    if (probe !== probe || Math.abs(probe - guess.value) <= 4 * near + 1e-6 * size) {
      return { value: neat(guess, size), error: guess.error, size };
    }
  }
  // not settling: is it on its way to infinity?
  const steps = s.slice(1).map((y, i) => y - s[i]);
  const [before, after] = steps.slice(-2);
  const sameWay = steps.slice(-3).every((d) => d * after > 0);
  const away = after * s[n - 1] > 0;
  const grows = sameWay && away && Math.abs(after) > 0.9 * Math.abs(before);
  const steady = sprinkle(f, way, 2 ** (n - 1), 2 ** n).every((y) => !(y * s[n - 1] <= 0));
  const value = Math.sign(s[n - 1]) * Infinity;
  return grows && steady ? { value, error: 0, size: Infinity } : lost;
}
