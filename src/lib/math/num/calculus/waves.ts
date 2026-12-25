/**
 * Waves that go on for ever while they get smaller, like cos(3x)/(1 + x²).
 *
 * Each of them adds a little and takes a little less away again. So the areas up to the places
 * where they cross 0 go back and forth around the area of all of it, and a few dozen of them give
 * away where that ends, to the last digit. No other way needs so few values.
 */

import { Area, type Singular, type Work } from './area';
import type { Doubt } from './digits';
import { LOST, wynn, type Guess } from './heading';

type Fn = (x: number) => number;

/** How the waves are at some place, and what becomes of them. */
export interface Waves {
  /** From one place where they cross 0 to the next, on average. */
  gap: number;
  /** The gaps grow like this power of the distance: 0 for sin x, -1 for sin x². */
  power: number;
  /** One gap is like the next. Several waves on top of each other cross 0 wherever they want. */
  isRegular: boolean;
}

/** Where g crosses 0 between `from` and `from + width`, as far as `n` places tell. */
function crossings(g: Fn, from: number, width: number, n: number): { count: number; gap: number } {
  let count = 0;
  let first = 0;
  let last = 0;
  let sign = 0;
  for (let k = 0; k <= n; k++) {
    const next = Math.sign(g(from + (width * k) / n));
    if (next && sign && next !== sign) {
      if (!count++) first = k;
      last = k;
    }
    sign = next || sign;
  }
  return { count, gap: ((last - first) * width) / n / (count - 1) };
}

/** So many crossings say how far apart they are. */
const FEWEST = 5;
const PLACES = 72;

/**
 * From one crossing to the next, on average, and how much that differs over a short and a long
 * way. Looks at `width` first, where there should be only a few of them, and then further: from
 * too far away fast waves look like slow ones. Undefined when there are none to speak of.
 */
function gapAt(g: Fn, from: number, width: number): { gap: number; off: number } | undefined {
  for (; width <= 4 * from; width *= 4) {
    const { count, gap } = crossings(g, from, width, PLACES);
    if (count < FEWEST) continue;
    const again = crossings(g, from, width / 2, PLACES);
    return { gap, off: Math.abs(again.gap / gap - 1) };
  }
  return undefined;
}

/** Where to look at them once more, to see whether they get longer or shorter. */
const LATER = 8;

/** Undefined when g does not go up and down around 0 beyond `from`. `width`: surely not many waves. */
export function wavesBeyond(g: Fn, from: number, width: number): Waves | undefined {
  const now = gapAt(g, from, width);
  // those of sin(x³) are 64 times shorter there
  const later = now && gapAt(g, from * LATER, now.gap / 16);
  if (!later) return undefined;
  const off = Math.max(now.off, later.off);
  const power = Math.log(later.gap / now.gap) / Math.log(LATER);
  // an average over a few of them is not known any better
  const isEven = Math.abs(power) < (off <= 0.1 ? 0.05 : 0.3);
  return { gap: now.gap, power: isEven ? 0 : power, isRegular: off <= 0.25 };
}

/** How many octaves ahead to look for what is left of them. */
const AHEAD = [6, 24, 96, 384, 900];
/** So much less that there is no doubt about it. */
const LESS = 0.6;

/**
 * Whether there is nearly nothing left of them in the end. The waves of (1 + 1/x) sin x get
 * smaller as well, but never smaller than those of sin x, so there is no area.
 */
export function fades(g: Fn, from: number, last: number, waves: Waves | undefined, isRounded: Doubt): boolean {
  if (!waves) return dwindles(g, from, last, isRounded);
  const now = height(g, from) * waves.gap;
  const left: number[] = [];
  let { gap, power } = waves;
  let before = 0;
  for (const k of AHEAD) {
    const u = from * 2 ** k;
    if (2 * u >= last) break;
    gap *= 2 ** (power * (k - before));
    before = k;
    // a small mistake in the power is a large one so far away; but there every number is a wave
    // of its own if they do not get longer
    const there = power && gap > 1e-12 * u ? gapAt(g, u, gap / 8) : undefined;
    if (there) [gap, power] = [there.gap, Math.log2(there.gap / waves.gap) / k];
    // too large for the computer is what a wave gets that grows
    const part = (height(g, u) * gap) / now;
    if (part === part) left.push(part);
  }
  const small = left.findIndex((part) => part <= LESS);
  // without a place to look at: so close to a singular point that nobody can go any further
  return !left.length || (small >= 0 && left.slice(small).every((part) => part <= LESS));
}

/** The same without waves, where every octave counts as a whole. */
function dwindles(g: Fn, from: number, last: number, isRounded: Doubt): boolean {
  const octaves = Math.min(900, Math.log2(last / from) - 1);
  const first = Math.abs(g(from));
  const sizes: number[] = [];
  const places: number[] = [];
  let isFalling = true;
  for (let k = 1; k < octaves; k = 1.05 * k + 0.31) {
    const u = from * 2 ** k;
    const size = Math.abs(g(u)) * 2 ** k;
    // at the last digits of a singular point nothing can be known any more
    if (!(size < Infinity)) continue;
    const before = sizes.length ? sizes[sizes.length - 1] : first;
    if (size > before * (1 + 1e-9 + u / last / 16)) {
      // what comes after the last digits says nothing any more
      if (isRounded(u)) break;
      isFalling = false;
    }
    sizes.push(size);
    places.push(k);
  }
  if (!sizes.length) return true;
  const middle = places.findLastIndex((k) => k < 0.6 * places[places.length - 1]);
  // sin(ln x)/x comes back again and again, and only seems to be gone every now and then
  const most = Math.max(height(g, from), ...sizes.slice(0, Math.max(0, middle)));
  if (sizes.slice(Math.max(0, middle)).every((size) => size <= LESS * most)) return true;
  // hardly less, but always: x^-1.001
  return isFalling && sizes[sizes.length - 1] < 0.98 * first;
}

/** About how high the waves are in the octave from `from` on. NaN when nobody can tell. */
function height(g: Fn, from: number): number {
  let most = NaN;
  for (let k = 0; k < 24; k++) {
    const y = Math.abs(g(from * (1 + (k + 0.37) / 24.1)));
    if (y > most || (most !== most && y === y)) most = y;
  }
  return most;
}

/** More of them than this do not tell anything new. */
const ENOUGH = 60;

/** The area from `from` on, on top of `before`. */
export function swinging(g: Fn, from: number, { gap }: Waves, before: number, work: Work, singular: Singular): Guess {
  const area = new Area(g, work, singular);
  const sums: number[] = [];
  let best = LOST;
  let l = from;
  while (sums.length < ENOUGH && work.left > 0) {
    const r = nextCrossing(g, l, gap);
    if (r !== r) break;
    area.over([l, r]);
    if (work.lost) {
      work.lost = false;
      break;
    }
    sums.push(before + area.value);
    // the first one is only a part of a wave
    const n = sums.length;
    if (n > 2) gap = r - l;
    l = r;
    if (n < 8 || n % 2) continue;
    const guess = wynn(sums);
    if (guess.error < best.error) best = guess;
    if (best.error <= (work.room / 2) * work.scale) break;
  }
  return { value: best.value, error: best.error + area.error };
}

/** The next place beyond `l` where g crosses 0. NaN when it is not where one expects it. */
function nextCrossing(g: Fn, l: number, gap: number): number {
  let a = l + gap / 4;
  let ya = g(a);
  for (let k = 0; k < 24; k++) {
    const b = a + gap / 5;
    const yb = g(b);
    if (yb === 0) return b;
    if (ya * yb < 0) return crossing(g, a, ya, b, yb, 1e-9 * gap);
    [a, ya] = [b, yb];
  }
  return NaN;
}

/** Regula falsi, where the end that stays put counts for less and less. */
function crossing(g: Fn, a: number, ya: number, b: number, yb: number, near: number): number {
  for (let k = 0; k < 40 && Math.abs(b - a) > near; k++) {
    const c = b - (yb * (b - a)) / (yb - ya);
    const yc = g(c);
    if (yc === 0) return c;
    if (yc * yb < 0) [a, ya] = [b, yb];
    else ya /= 2;
    [b, yb] = [c, yc];
  }
  return b;
}
