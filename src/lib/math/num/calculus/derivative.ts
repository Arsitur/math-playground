/**
 * Slopes from values alone.
 *
 * A tiny step loses digits, because two nearly equal numbers are subtracted; a large one misses
 * how the function bends. Stencils over nine points allow steps so large that almost all digits
 * survive. Which step is best depends on the function, so every answer comes with an estimate of
 * its own error, and corners and vertical tangents are looked at separately.
 */

import { beat } from '../../clock';
import { precisely } from './accuracy';
import { neat, type Guess } from './heading';
import { limit } from './limit';

type Fn = (x: number) => number;

const EPS = Number.EPSILON;

interface Stencil {
  /** Multiples of the step where the function is asked. */
  nodes: readonly number[];
  weights: readonly number[];
  /** Weights of a less exact version that uses fewer nodes. */
  rough: readonly number[];
}

/**
 * Fornberg's algorithm: weights so that Σ w f(node) is the derivative of the given order at 0 of
 * the polynomial through all points.
 */
function weightsFor(nodes: readonly number[], order: number): number[] {
  const n = nodes.length;
  const c = Array.from({ length: n }, () => new Array<number>(order + 1).fill(0));
  c[0][0] = 1;
  let c1 = 1;
  for (let i = 1; i < n; i++) {
    let c2 = 1;
    for (let j = 0; j < i; j++) {
      const c3 = nodes[i] - nodes[j];
      c2 *= c3;
      if (j === i - 1) {
        for (let k = Math.min(i, order); k >= 0; k--) {
          c[i][k] = (c1 * ((k ? k * c[i - 1][k - 1] : 0) - nodes[i - 1] * c[i - 1][k])) / c2;
        }
      }
      for (let k = Math.min(i, order); k >= 0; k--) {
        c[j][k] = (nodes[i] * c[j][k] - (k ? k * c[j][k - 1] : 0)) / c3;
      }
    }
    c1 = c2;
  }
  return c.map((row) => row[order]);
}

type Side = -1 | 0 | 1;
const known: Record<Side, Stencil[]> = { [-1]: [], 0: [], 1: [] };

/** Around the point for side 0, otherwise only to the right (1) or to the left (-1) of it. */
function stencil(order: number, side: Side): Stencil {
  const found = known[side][order];
  if (found) return found;
  // from the middle outwards, so that the rough version is simply the first few
  const nodes: number[] = [0];
  const reach =
    side === 0 ? Math.floor((order + 1) / 2) + (order > 2 ? 5 : 3) : order + 6;
  for (let j = 1; j <= reach; j++) nodes.push(...(side === 0 ? [-j, j] : [side * j]));
  const fewer = nodes.length - (side === 0 ? 2 : 1);
  const rough = [...weightsFor(nodes.slice(0, fewer), order)];
  while (rough.length < nodes.length) rough.push(0);
  const made = { nodes, weights: weightsFor(nodes, order), rough };
  known[side][order] = made;
  return made;
}

interface Slope extends Guess {
  /** Size of the values it was made from, per unit of h^order. */
  size: number;
  /** The part of the error that comes from rounding, which no better formula could avoid. */
  lost: number;
}

/** `hidden`: rounding in the values that is larger than they look. */
function slopeWith(
  f: Fn,
  x: number,
  h: number,
  order: number,
  s: Stencil,
  hidden = 0
): Slope {
  const { nodes, weights, rough } = s;
  let fine = 0;
  let coarse = 0;
  let noise = 0;
  let slant = 0;
  let size = 0;
  let here = 0;
  for (let i = 0; i < nodes.length; i++) {
    const y = f(x + nodes[i] * h);
    if (i === 0) here = y;
    fine += weights[i] * y;
    coarse += rough[i] * y;
    noise += Math.abs(weights[i]) * (Math.abs(y) + hidden / EPS);
    slant += Math.abs(weights[i] * (y - here));
    size = Math.max(size, Math.abs(y));
  }
  const unit = h ** order;
  // what is lost to rounding: in the values, and in x on the way into the function
  const lost = (EPS * (noise + (slant * Math.abs(x)) / h)) / unit;
  const error = Math.abs(fine - coarse) / unit + lost;
  return { value: fine / unit, error: error === error ? error : Infinity, size, lost };
}

const powerOfTwo = (x: number): number => 2 ** Math.floor(Math.log2(x));
const unitAt = (x: number): number => powerOfTwo(Math.max(1, Math.abs(x)));
/** Close to 0 functions may change on a much smaller scale, like ln x. */
const leastStep = (x: number): number =>
  x === 0 ? 1 : powerOfTwo(Math.min(1, Math.max(Math.abs(x), 1e-280)));

/** The largest power of two that y is a multiple of. */
function grain(y: number): number {
  let q = powerOfTwo(Math.abs(y)) * EPS;
  while ((y / q) % 2 === 0) q *= 2;
  return q;
}

/**
 * Rounding that the values do not show. Near π/2 those of 1 - sin x are tiny, but made from numbers
 * close to 1, and so they only change by multiples of 10⁻¹⁶. `size` tells it apart from steps that
 * are meant, as in floor(x).
 */
function hiddenNoise(f: Fn, x: number, here: number, size: number): number {
  // no round step: j h itself would be a multiple of a large power of two
  const h = unitAt(x) * 1.234567 * 2 ** -26;
  let common = Infinity;
  for (const j of [-3, -2, -1, 1, 2, 3]) {
    const change = f(x + j * h) - here;
    if (change !== 0 && Number.isFinite(change)) common = Math.min(common, grain(change));
  }
  return common <= 1e-9 * size ? common : 0;
}

/** The derivative of f at x. NaN at a corner, ±Infinity where the tangent is vertical. */
export function derivative(f: Fn, x: number, order = 1): number {
  return order === 0 ? f(x) : precisely(() => slopeAt(f, x, order));
}

function slopeAt(f: Fn, x: number, order: number): number {
  beat();
  const here = f(x);
  if (!Number.isFinite(x) || !Number.isFinite(here)) return NaN;
  const found = byFormula(f, x, here, order);
  if (!found) return bySteps(f, x, here, order);
  if (order > 1 || found.room === 0) return found.value;
  // where two formulas meet only one-sided slopes are exact
  const exact = bySteps(f, x, here, order);
  return Math.abs(exact - found.value) <= found.room ? exact : found.value;
}

/** `room`: how far off the value may be, 0 when that is not worth mentioning. */
interface Found {
  value: number;
  room: number;
}

/** From stencils alone. Null at corners, and where no step gives a clear answer. */
function byFormula(f: Fn, x: number, here: number, order: number): Found | null {
  const unit = unitAt(x);
  const plain = (s: Slope) => Math.max(Math.abs(s.value), s.size / unit ** order, 1e-300);
  const quick = slopeWith(f, x, unit / 64, order, stencil(order, 0));
  const small = Math.abs(quick.value) <= 4 * quick.error && quick.error <= 1e-12 * plain(quick);
  if (small || quick.error <= 1e-12 * Math.abs(quick.value)) {
    if (confirmed(f, x, here, order, unit, quick)) {
      return { value: neat(quick, quick.size / unit ** order), room: 0 };
    }
  }

  const noise = hiddenNoise(f, x, here, quick.size);
  const careful = climb(f, x, order, noise);
  if (!careful || corner(f, x, here, order, noise)) return null;
  const off = careful.error / plain(careful);
  // as exact as rounding allows is good enough, also when little is left of a slope close to 0
  const settled = careful.error <= 8 * careful.lost;
  if (!(off <= 1e-7 * 4 ** (order - 1)) && !settled) return null;
  const value = neat(careful, careful.size / unit ** order);
  const size = Math.max(Math.abs(value), careful.size / unit);
  return { value, room: off <= 1e-11 ? 0 : 8 * off * size };
}

/** A cheap look from much closer: does the slope hold up, and is it the same on both sides? */
function confirmed(
  f: Fn,
  x: number,
  here: number,
  order: number,
  unit: number,
  found: Slope
): boolean {
  if (order > 1) {
    const closer = slopeWith(f, x, unit / 256, order, stencil(order, 0));
    const apart = Math.abs(closer.value - found.value);
    return apart <= 8 * (closer.error + found.error) && !corner(f, x, here, order, 0);
  }
  const h = unit * 2 ** -20;
  const [left, right] = [(here - f(x - h)) / h, (f(x + h) - here) / h];
  const room = 1e-4 * Math.max(Math.abs(found.value), found.size / unit);
  return Math.abs(left - found.value) <= room && Math.abs(right - found.value) <= room;
}

/**
 * From the smallest step upwards. Small steps are noisy but cannot be fooled; larger ones are
 * believed as long as they agree with them.
 */
function climb(f: Fn, x: number, order: number, noise: number): Slope | null {
  const start = leastStep(x) * 2 ** -Math.round(26 / order);
  const side = openSide(f, x, start);
  if (side === null) return null;
  const s = stencil(order, side);
  let best: Slope | null = null;
  const last = Math.min(4 * unitAt(x), 2 ** 1000);
  for (let h = start; h <= last; h *= order > 2 ? 2 : 4) {
    const now = slopeWith(f, x, h, order, s, noise);
    if (now.error === Infinity) {
      // the edge of where f is defined: larger steps only reach further beyond it
      if (best) break;
      continue;
    }
    if (best && Math.abs(now.value - best.value) > 4 * (now.error + best.error)) break;
    if (!best || now.error < best.error) best = now;
  }
  return best;
}

/** 0 when f exists on both sides of x, ±1 when only on one, null when on neither. */
function openSide(f: Fn, x: number, h: number): Side | null {
  const open = (side: number) => [1, 2, 3].every((j) => Number.isFinite(f(x + side * j * h)));
  const [left, right] = [open(-1), open(1)];
  if (left && right) return 0;
  return right ? 1 : left ? -1 : null;
}

/**
 * Whether the two sides disagree about the derivative. The difference between them shrinks along
 * with the step when f is smooth, and stays when there is a corner.
 */
function corner(f: Fn, x: number, here: number, order: number, hidden: number): boolean {
  const gap = (h: number) => oneSided(f, x, here, h, order) - oneSided(f, x, here, -h, order);
  const close = leastStep(x) * 2 ** -Math.round(24 / order);
  // For the first two a step that is a bit too large does no harm. Higher ones would jump over
  // whatever is next to x.
  const h = order > 2 ? close : Math.max(close, unitAt(x) * 2 ** -24);
  const near = Math.abs(gap(h));
  if (near !== near) return false;
  const size = Math.max(Math.abs(here), Math.abs(f(x + h)));
  const noise = (2 ** order * 8 * (EPS * size + hidden)) / h ** order;
  return near > noise && near > 0.5 * Math.abs(gap(8 * h));
}

/** The simplest difference quotient that only looks to one side. */
function oneSided(f: Fn, x: number, here: number, h: number, order: number): number {
  let sum = 0;
  let c = 1;
  for (let j = order; j >= 0; j--) {
    sum += c * (j === 0 ? here : f(x + j * h));
    c = (-c * j) / (order - j + 1);
  }
  return sum / h ** order;
}

/** Straight from the definition: the limit of the difference quotient, from both sides. */
function bySteps(f: Fn, x: number, here: number, order: number): number {
  if (order > 1) {
    const at = derivative(f, x, order - 1);
    if (!Number.isFinite(at)) return NaN;
    // formulas only: limits of limits of limits would never come to an end
    const slope = (u: number) => {
      const y = f(u);
      return Number.isFinite(y) ? (byFormula(f, u, y, order - 1)?.value ?? NaN) : NaN;
    };
    return limit((h) => (slope(x + h) - at) / h, 0);
  }
  // measure with the step that was really made, x + h is rounded
  const quotient = (h: number) => (f(x + h) - here) / (x + h - x);
  const found = limit(quotient, 0);
  if (Math.abs(found) !== Infinity) return found;
  // a vertical tangent, unless f jumps here
  const arrives = limit(f, x);
  return Math.abs(arrives - here) <= 1e-9 * Math.max(1, Math.abs(here)) ? found : NaN;
}
