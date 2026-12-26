/**
 * Where a sequence is heading.
 *
 * Limits, sums that never end, integrals up to a singularity: in all of them one can only walk
 * part of the way. If every step halves the step size, what is left over shrinks by a fixed
 * factor each time (or is a mix of a few such parts), and that pattern can be continued to its
 * end. This is what turns ten terms of (1 + 1/n)^n into fifteen digits of e.
 */

export interface Guess {
  value: number;
  /** How far off it may be. Infinity when nothing can be said. */
  error: number;
  /** The number of the last entry it was made from. */
  last?: number;
}

const EPS = Number.EPSILON;
export const LOST: Guess = { value: NaN, error: Infinity };

const better = (a: Guess, b: Guess): Guess => (b.error < a.error ? b : a);

/**
 * The best guess for the limit of `s`, whose entries come from steps that halve every time. Works
 * for a remainder like c h + d h² + …, for one like h^a (c + d h + …) with any a > 0, and for
 * mixtures. Early entries may be useless, late ones may be noisy: every stretch is considered.
 * `upToLast`: only those that go up to the last entry, because nothing is wrong with that one. When
 * it does not go on as before, then something new has begun.
 */
export function heading(s: readonly number[], upToLast = false): Guess {
  if (s.length < 3) return LOST;
  let best = better(eliminate(s, 0.5, 0.5, upToLast), eliminate(s, 0.25, 0.25, upToLast));
  best = better(best, wynn(s, upToLast));
  const first = firstFactor(s);
  if (first > 0 && first < 0.9999 && Math.abs(first - 0.5) > 1e-6) {
    best = better(best, eliminate(s, first, 0.5, upToLast));
  }
  return best;
}

/** How far three guesses in a row, and the one they were made from, are apart. */
function spread(now: readonly number[], n: number, from: number): number {
  const value = now[n];
  return Math.max(
    Math.abs(value - now[n - 1]),
    Math.abs(value - now[n - 2]),
    Math.abs(value - from)
  );
}

/**
 * What rounding in the entries up to `m` does to a guess. The further it leaps ahead compared
 * with the last step, the more every wrong digit is magnified.
 */
function rounding(s: readonly number[], m: number, value: number): number {
  const step = Math.abs(s[m] - s[m - 1]);
  const leap = step > 0 ? Math.abs(value - s[m]) / step : 0;
  return EPS * Math.max(Math.abs(value), Math.abs(s[m])) * (1 + leap * leap);
}

/**
 * Richardson: takes out a remainder that shrinks by `factor`, then one that shrinks by `next`
 * times that, and so on.
 */
function eliminate(s: readonly number[], factor: number, next: number, upToLast = false): Guess {
  let best = LOST;
  let before = s;
  let r = factor;
  for (let j = 1; j + 2 < s.length && j <= 12; j++, r *= next) {
    const now = new Array<number>(before.length - 1);
    for (let n = 1; n < before.length; n++) {
      now[n - 1] = before[n] + ((before[n] - before[n - 1]) * r) / (1 - r);
    }
    for (let n = upToLast ? now.length - 1 : 2; n < now.length; n++) {
      const apart = spread(now, n, before[n + 1]);
      if (!(apart < best.error)) continue;
      const error = Math.max(apart, rounding(s, n + j, now[n]));
      if (error < best.error) best = { value: now[n], error, last: n + j };
    }
    before = now;
  }
  return best;
}

/** Wynn's epsilon algorithm: any mix of remainders that shrink by constant factors. */
export function wynn(s: readonly number[], upToLast = false): Guess {
  let best = LOST;
  let older: readonly number[] = new Array<number>(s.length + 1).fill(0);
  let old = s;
  let guesses = s;
  for (let k = 1; k < s.length && k <= 24; k++) {
    const now = new Array<number>(old.length - 1);
    for (let n = 0; n + 1 < old.length; n++) now[n] = older[n + 1] + 1 / (old[n + 1] - old[n]);
    if (k % 2 === 0) {
      for (let n = Math.max(2, upToLast ? now.length - 1 : 2); n < now.length; n++) {
        const apart = spread(now, n, guesses[n + 2]);
        if (!(apart < best.error)) continue;
        const error = Math.max(apart, rounding(s, n + k, now[n]));
        if (error < best.error) best = { value: now[n], error, last: n + k };
      }
      guesses = now;
    }
    older = old;
    old = now;
  }
  return best;
}

/**
 * For a sequence whose remainder is `size[k]` (c + d h + e h² + …), where only c, d, e … are
 * unknown: every entry divided by its size, the polynomial falls out of the differences (Sidi's
 * W-algorithm). For the sums of 1, 2, 4 … terms of a series the size is n times the last term, and
 * that covers 1/n², 1/(n + 5000)² and 0.9999ⁿ alike.
 */
export function measured(s: readonly number[], size: readonly number[], upToLast = false): Guess {
  let best = LOST;
  const over = s.map((y, k) => y / size[k]);
  const under = size.map((w) => 1 / w);
  let guesses = s;
  for (let j = 1; j < s.length && j <= 12; j++) {
    const now = new Array<number>(s.length - j);
    for (let n = 0; n < now.length; n++) {
      const step = 2 ** -(n + j) - 2 ** -n;
      over[n] = (over[n + 1] - over[n]) / step;
      under[n] = (under[n + 1] - under[n]) / step;
      now[n] = over[n] / under[n];
    }
    for (let n = Math.max(2, upToLast ? now.length - 1 : 2); n < now.length; n++) {
      const apart = spread(now, n, guesses[n + 1]);
      if (!(apart < best.error)) continue;
      const error = Math.max(apart, rounding(s, n + j, now[n]));
      if (error < best.error) best = { value: now[n], error };
    }
    guesses = now;
  }
  return best;
}

/** What the largest remainder is multiplied by from one entry to the next. */
function firstFactor(s: readonly number[]): number {
  const ratios: number[] = [];
  for (let n = 2; n < s.length; n++) {
    ratios.push((s[n] - s[n - 1]) / (s[n - 1] - s[n - 2]));
  }
  if (ratios.length < 4 || !ratios.every(Number.isFinite)) return NaN;
  return eliminate(ratios, 0.5, 0.5).value;
}

/**
 * Drops digits that are only rounding: 11.999999999999998 ± 10⁻¹⁴ is 12. The result never moves
 * by more than the error it already has. `size` is how large the numbers were that it came from.
 */
export function neat({ value, error }: Guess, size = Math.abs(value)): number {
  if (!Number.isFinite(value)) return value;
  const room = Math.max(2 * error, 4 * EPS * size);
  // -7 · 10⁻¹⁴ in the place of a 0 looks like something: more doubt here than elsewhere
  if (Math.abs(value) <= Math.max(8 * error, room)) return 0;
  // up to six digits, but not when any number would have been close to one with that many
  for (let digits = 1; digits < 7 && room * 10 ** digits <= 1e-3 * Math.abs(value); digits++) {
    const short = Number(value.toPrecision(digits));
    if (Math.abs(short - value) <= room) return short;
  }
  const whole = Math.round(value);
  return room <= 1e-9 * Math.abs(value) && Math.abs(whole - value) <= room ? whole : value;
}
