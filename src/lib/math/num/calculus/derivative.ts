/**
 * Slopes from values alone.
 *
 * A tiny step loses digits, because two nearly equal numbers are subtracted; a large one misses
 * how the function bends. Stencils over nine points allow steps so large that almost all digits
 * survive. Which step is best depends on the function, so every answer comes with an estimate of
 * its own error, and corners and vertical tangents are looked at separately.
 */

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
}

function slopeWith(f: Fn, x: number, h: number, order: number, s: Stencil): Slope {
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
    noise += Math.abs(weights[i] * y);
    slant += Math.abs(weights[i] * (y - here));
    size = Math.max(size, Math.abs(y));
  }
  const unit = h ** order;
  // what is lost to rounding: in the values, and in x on the way into the function
  const lost = EPS * (noise + (slant * Math.abs(x)) / h);
  const error = (Math.abs(fine - coarse) + lost) / unit;
  return { value: fine / unit, error: error === error ? error : Infinity, size };
}

const powerOfTwo = (x: number): number => 2 ** Math.floor(Math.log2(x));

/** The derivative of f at x. NaN at a corner, ±Infinity where the tangent is vertical. */
export function derivative(f: Fn, x: number, order = 1): number {
  if (order === 0) return f(x);
  const here = f(x);
  if (!Number.isFinite(x) || !Number.isFinite(here)) return NaN;

  const unit = powerOfTwo(Math.max(1, Math.abs(x)));
  const plain = (s: Slope) => Math.max(Math.abs(s.value), s.size / unit ** order, 1e-300);
  const quick = slopeWith(f, x, unit / 64, order, stencil(order, 0));
  const small = Math.abs(quick.value) <= 4 * quick.error && quick.error <= 1e-12 * plain(quick);
  if (small || quick.error <= 1e-12 * Math.abs(quick.value)) {
    if (confirmed(f, x, here, order, unit, quick)) return neat(quick, quick.size / unit ** order);
  }

  const careful = climb(f, x, order, unit);
  const off = careful ? careful.error / plain(careful) : Infinity;
  if (!(off <= 1e-7 * 4 ** (order - 1)) || corner(f, x, here, order, unit)) {
    return bySteps(f, x, here, order);
  }
  const { size } = careful as Slope;
  const value = neat(careful as Slope, size / unit ** order);
  if (order > 1 || off <= 1e-11) return value;
  // where two formulas meet only one-sided slopes are exact
  const exact = bySteps(f, x, here, order);
  return Math.abs(exact - value) <= 8 * off * Math.max(Math.abs(value), size / unit) ? exact : value;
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
    return apart <= 8 * (closer.error + found.error) && !corner(f, x, here, order, unit);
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
function climb(f: Fn, x: number, order: number, unit: number): Slope | null {
  const least = x === 0 ? unit : powerOfTwo(Math.min(1, Math.abs(x)));
  const start = least * 2 ** -Math.round(26 / order);
  const side = openSide(f, x, start);
  if (side === null) return null;
  const s = stencil(order, side);
  let best: Slope | null = null;
  for (let h = start; h <= 4 * unit; h *= order > 2 ? 2 : 4) {
    const now = slopeWith(f, x, h, order, s);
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
function corner(f: Fn, x: number, here: number, order: number, unit: number): boolean {
  const gap = (h: number) => oneSided(f, x, here, h, order) - oneSided(f, x, here, -h, order);
  const h = unit * 2 ** -Math.round(24 / order);
  const near = Math.abs(gap(h));
  if (near !== near) return false;
  const noise = (2 ** order * 8 * EPS * Math.max(Math.abs(here), Math.abs(f(x + h)))) / h ** order;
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
    const slope = (u: number) => derivative(f, u, order - 1);
    const at = slope(x);
    return Number.isFinite(at) ? limit((h) => (slope(x + h) - at) / h, 0) : NaN;
  }
  // measure with the step that was really made, x + h is rounded
  const quotient = (h: number) => (f(x + h) - here) / (x + h - x);
  const found = limit(quotient, 0);
  if (Math.abs(found) !== Infinity) return found;
  // a vertical tangent, unless f jumps here
  const arrives = limit(f, x);
  return Math.abs(arrives - here) <= 1e-9 * Math.max(1, Math.abs(here)) ? found : NaN;
}
