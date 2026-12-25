/**
 * How large the things are that a function is about.
 *
 * e^(-x²) is over after a few steps, but the light of the sun, as a function of its frequency, only
 * after 10¹⁵ of them, and an electron is somewhere within 10⁻¹⁰. From close by the one is as good as
 * constant, and from far away the other is not there at all. Measured in steps of their own size
 * both of them are as simple as e^(-x²).
 */

import { jitter, ranOut } from './digits';

type Fn = (x: number) => number;

/** A part of the way from 0 on, and how large the things are that happen there. */
export interface Stretch {
  from: number;
  to: number;
  size: number;
}

/** Octaves to look at, further and further apart. */
const FAR = [6, 9, 13, 19, 27, 38, 53, 75, 105, 147, 206, 288, 403, 564, 790, 1000];
const AROUND = [...FAR.map((k) => -k).reverse(), 0, ...FAR];
/** So close to 0 that nobody has been there. */
const CLOSEST = AROUND.filter((k) => k <= -53);
/** So many octaves around 1 everything is as large as one expects. */
const ORDINARY = 9;
/** Not a whole number, because that is where things like ⌊x⌋ are special. */
const PLACE = 1.2917;
/** What adds less than this to everything else does not matter. */
const LITTLE = 1e-14;

/**
 * The way from `o` to `o` + `end` in stretches, each with a size of its own, where g(0) is at `o`.
 * Null when everything there is about as large as 1, or when nobody can tell. `sofar`: how much has
 * been found on it, if that was an answer.
 */
export function stretches(g: Fn, o: number, end: number, sofar: number | undefined): Stretch[] | null {
  // closer to it there are no more numbers
  const least = 2 ** -48 * Math.abs(o);
  const isThere = (k: number) => PLACE * 2 ** k > least && PLACE * 2 ** k < end;
  const height = (k: number) => Math.abs(g(PLACE * 2 ** k)) * 2 ** k;
  if (sofar !== undefined && !CLOSEST.some((k) => isThere(k) && height(k) > LITTLE * sofar)) return null;

  // most likely things are as large as 1, or as the number where it all begins
  const own = o ? Math.round(Math.log2(Math.abs(o))) : 0;
  const all = own ? [...AROUND, ...AROUND.map((k) => k + own)].sort((j, k) => j - k) : AROUND;
  const octaves = all.filter((k, i) => isThere(k) && k !== all[i - 1]);
  const heights = octaves.map(height);
  const known = octaves.filter((_, i) => Number.isFinite(heights[i]));
  if (!known.length) return null;
  // sin(ln x)/x is the same again and again, as close to 0 and as far out as one likes
  const much = Math.max(...heights.filter(Number.isFinite)) / 1000;
  const [first, last] = [known[0], known[known.length - 1]];
  const ends = [first, first + 1, first + 2, last, last - 1, last - 2];
  if (ends.some((k) => height(k) > much && isSmooth(g, k))) return null;
  const found = hillsOf(g, octaves, heights);
  const tops = found.map(({ top, foot, valley }) => ({ top: topOf(height, foot, top), valley }));
  // from too far away waves look like hills as well
  const hills = tops.filter(({ top }) => isSmooth(g, top));
  if (!hills.length || hills[0] !== tops[0]) return null;
  if (hills.every(({ top }) => Math.abs(top) <= ORDINARY)) return null;
  return hills.map(({ top, valley }, i) => ({
    from: i ? 2 ** valley : 0,
    to: i + 1 < hills.length ? 2 ** hills[i + 1].valley : end,
    size: Math.abs(top) <= ORDINARY ? 1 : 2 ** top
  }));
}

/** An octave with more in it than before and after. */
interface Hill {
  top: number;
  /** The last one before that where there is much less. */
  foot: number;
  /** The one with the least in it since the hill before. */
  valley: number;
}

function hillsOf(g: Fn, octaves: readonly number[], heights: readonly number[]): Hill[] {
  const most = Math.max(...heights.filter(Number.isFinite));
  const hills: Hill[] = [];
  let top = 0;
  let valley = 0;
  let isRising = true;
  for (let i = 0; i < heights.length; i++) {
    const y = heights[i];
    if (!Number.isFinite(y)) {
      if (octaves[i] > 0) break;
      // up to here it was too much for the computer, and whatever comes now is on the way down
      [top, valley, isRising] = [i + 1, i + 1, true];
      hills.length = 0;
    } else if (isRising && y > heights[top]) {
      top = i;
    } else if (isRising && y < heights[top] / 2) {
      // that there is nothing may only be because the digits have run out
      if (y === 0 && ranOut(g, PLACE * 2 ** octaves[i])) break;
      let foot = top - 1;
      while (foot > valley && heights[foot] > heights[top] / 8) foot--;
      if (top > valley && heights[top] > LITTLE * most) {
        hills.push({ top: octaves[top], foot: octaves[foot], valley: octaves[valley] });
      }
      [isRising, valley] = [false, i];
    } else if (!isRising && y < heights[valley]) {
      valley = i;
    } else if (!isRising && y > 2 * heights[valley] && y > LITTLE * most) {
      [isRising, top] = [true, i];
    }
  }
  return hills;
}

/** Where it first goes down again on the way up. For waves that is the only place that says anything. */
function topOf(height: (k: number) => number, foot: number, top: number): number {
  const much = height(top) / 8;
  for (let k = foot + 1; k < top; k++) if (height(k) >= much && height(k) > height(k + 1)) return k;
  // the highest place may be a little further
  let best = top;
  while (height(best + 1) > height(best) && height(best + 1) < Infinity) best++;
  return best;
}

/** Steps to look at it with. With only one of them it could keep pace with a wave. */
const STEPS = [1e-3, 1.37e-3, 0.61e-3];

const isSmooth = (g: Fn, octave: number): boolean => {
  const u = PLACE * 2 ** octave;
  return STEPS.every((step) => jitter(g, u, step * u) <= 1e-3 * Math.abs(g(u)));
};
