/**
 * Slopes from values alone.
 *
 * A tiny step loses digits, because two nearly equal numbers are subtracted; a large one misses
 * how the function bends. Stencils over nine points allow steps so large that almost all digits
 * survive. Which step is best depends on the function, so every answer comes with an estimate of
 * its own error, and corners and vertical tangents are looked at separately.
 */

import { beat } from '../../clock';
import { closely } from './accuracy';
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
  /**
   * The highest differences, almost 0 for whatever is smooth. A formula that is the same on both sides
   * finds nothing wrong with |x| at 0, but one of these does.
   */
  bends: readonly (readonly number[])[];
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
  const weights = weightsFor(nodes, order);
  const all = (some: readonly number[]) => some.reduce((sum, w) => sum + Math.abs(w), 0);
  const bends = [1, 2].map((k) => {
    const bend = weightsFor(nodes, nodes.length - k);
    // made as sensitive to rounding as the formula itself
    return bend.map((w) => (w * all(weights)) / all(bend));
  });
  return (known[side][order] = { nodes, weights, rough, bends });
}

interface Slope extends Guess {
  /** The step it was measured with. */
  h: number;
  /** Size of the values it was made from, and how different they are. */
  size: number;
  change: number;
  /** The part of the error that comes from rounding, which no better formula could avoid. */
  lost: number;
}

function slopeWith(f: Fn, x: number, h: number, order: number, side: Side): Slope {
  const { nodes, weights, rough, bends } = stencil(order, side);
  const values = nodes.map((node) => f(x + node * h));
  const here = values[0];
  let [fine, coarse, even, odd] = [0, 0, 0, 0];
  let [noise, slant, size, change] = [0, 0, 0, 0];
  for (let i = 0; i < nodes.length; i++) {
    const y = values[i];
    const apart = y - here;
    fine += weights[i] * y;
    coarse += rough[i] * y;
    even += bends[0][i] * apart;
    odd += bends[1][i] * apart;
    noise += Math.abs(weights[i] * y);
    slant += Math.abs(weights[i] * apart);
    size = Math.max(size, Math.abs(y));
    change = Math.max(change, Math.abs(apart));
  }
  const unit = h ** order;
  // what is lost to rounding: in the values, and in x on the way into the function
  const lost = (EPS * (noise + (slant * Math.abs(x)) / h)) / unit;
  const error = (Math.abs(fine - coarse) + Math.abs(even) + Math.abs(odd)) / unit + lost;
  return { h, value: fine / unit, error: error === error ? error : Infinity, size, change, lost };
}

const isSame = (a: Slope, b: Slope): boolean => Math.abs(a.value - b.value) <= 4 * (a.error + b.error);
/** As exact as rounding allows. */
const isSettled = ({ error, lost }: Slope): boolean => error <= 8 * lost;

/**
 * Asked once more a bit closer by. To whoever asks at regular places a fast wave looks like a slow one,
 * and rounding may look like a line, but not twice. Null when it was something like that.
 */
function confirmed(f: Fn, x: number, order: number, side: Side, found: Slope): Slope | null {
  const other = slopeWith(f, x, found.h / 1.618, order, side);
  if (!(other.error < Infinity) || !isSame(other, found)) return null;
  return { ...found, error: Math.max(found.error, other.error / 1.618 ** order) };
}

const powerOfTwo = (x: number): number => 2 ** Math.floor(Math.log2(x));
const unitAt = (x: number): number => powerOfTwo(Math.max(1, Math.abs(x)));

/** The derivative of f at x. NaN at a corner, ±Infinity where the tangent is vertical. */
export function derivative(f: Fn, x: number, order = 1): number {
  return order === 0 ? f(x) : closely(() => slopeAt(f, x, order));
}

function slopeAt(f: Fn, x: number, order: number): number {
  beat();
  const here = f(x);
  if (!Number.isFinite(x) || !Number.isFinite(here)) return NaN;
  let unit = unitAt(x);
  let found = byFormula(f, x, here, order, unit);
  if (!found?.value || !found.isClear) {
    // nothing to be seen from here, or not clearly, but f may change on another scale than x does
    const own = ownUnit(f, x, order, unit);
    const other = own && byFormula(f, x, here, order, own);
    // the more exact one, unless they contradict each other: then the first has overlooked something
    if (other && !(found && found.room <= other.room && isNear(found, other.value, other.room))) {
      found = other;
      unit = own;
    }
  }
  if (!found) return order > 1 ? fromBothSides(f, x, order, unit) : bySteps(f, x, here);
  if (order > 1 || found.isClear) return found.value;
  // where two formulas meet only one-sided slopes are exact
  const exact = bySteps(f, x, here);
  if (!Number.isFinite(exact)) return found.value;
  // of a fast wave on top of something slow the limit may have seen nothing but noise
  return unit < unitAt(x) && !isNear(found, exact, 100 * found.room) ? found.value : exact;
}

/** `room`: how far off the value may be. */
interface Found {
  value: number;
  room: number;
  /** Not off by anything worth mentioning. */
  isClear: boolean;
}

const isNear = (a: Found, value: number, room: number): boolean =>
  Math.abs(a.value - value) <= a.room + room;

/**
 * From stencils alone. Null at corners, and where no step gives a clear answer. `unit`: how far f has
 * to be followed to see it change.
 */
function byFormula(f: Fn, x: number, here: number, order: number, unit: number): Found | null {
  const quick = slopeWith(f, x, unit / (order > 1 ? 64 : 256), order, 0);
  const isSmall = Math.abs(quick.value) <= 4 * quick.error;
  const size = isSmall ? plain(quick, order, unit) : Math.abs(quick.value);
  if (quick.error < Infinity && quick.error <= 1e-12 * size && holds(f, x, here, order, unit, quick)) {
    return { value: neat(quick, usual(quick, order, unit)), room: 8 * quick.error, isClear: true };
  }
  const side = openSide(f, x, leastStep(x, unit, order));
  return side === null ? null : fromSide(f, x, order, unit, side);
}

/** A cheap look from much closer: does the slope hold up, and is it the same on both sides? */
function holds(f: Fn, x: number, here: number, order: number, unit: number, found: Slope): boolean {
  if (order > 1) return confirmed(f, x, order, 0, found) !== null;
  const close = x && Math.abs(x) < unit ? Math.max(Math.abs(x) / 16, unit * 2 ** -36) : unit;
  const h = Math.min(unit * 2 ** -20, close);
  const [left, right] = [(here - f(x - h)) / h, (f(x + h) - here) / h];
  const room = 1e-4 * Math.max(Math.abs(found.value), found.size / unit);
  return Math.abs(left - found.value) <= room && Math.abs(right - found.value) <= room;
}

/** How large slopes are for values of this size. */
const usual = (s: Slope, order: number, unit: number): number => s.size / Math.max(unit, s.h) ** order;
const plain = (s: Slope, order: number, unit: number): number =>
  Math.max(Math.abs(s.value), usual(s, order, unit), 1e-300);

/** The best that can be had from both sides (0), or from one side only. */
function fromSide(f: Fn, x: number, order: number, unit: number, side: Side): Found | null {
  const best = climb(f, x, order, unit, side);
  const careful = best && confirmed(f, x, order, side, best);
  if (!careful) return null;
  const off = careful.error / plain(careful, order, unit);
  // as exact as rounding allows is good enough, also when little is left of a slope close to 0
  if (!(off <= 1e-7 * 4 ** (order - 1)) && !isSettled(careful)) return null;
  const value = neat(careful, usual(careful, order, unit));
  return { value, room: 8 * careful.error, isClear: off <= 1e-11 * 64 ** (order - 1) };
}

/**
 * From the smallest step upwards. Small steps are noisy but cannot be fooled; larger ones are
 * believed as long as they agree with them.
 */
function climb(f: Fn, x: number, order: number, unit: number, side: Side): Slope | null {
  let best: Slope | null = null;
  let flat: Slope | null = null;
  /** From where on it did not fit any more, and how far off the values were there. */
  let doubt: { h: number; off: number } | null = null;
  const start = leastStep(x, unit, order);
  /**
   * What the values are off by, whatever that comes from: rounding on the way to them, or a jump. That
   * does not get better further away, even if it may look like it: floor(x) is a line for whole steps.
   */
  const offBy = ({ error, h }: Slope) => (error < Infinity ? error * h ** order : 0);
  let level = offBy(slopeWith(f, x, start / 1.618, order, side));
  let isBetter = false;
  // even further out only as long as there are more digits to be had
  const goesOn = (h: number) => best && isBetter && isSettled(best) && h <= unit * 2 ** 60;
  const stride = (h: number) => (h > unit ? 64 : order > 2 ? 2 : 4);
  for (let h = start; h <= 4 * unit || goesOn(h); h *= stride(h)) {
    const now = slopeWith(f, x, h, order, side);
    // that may be true, or it is too close to see anything
    if (!now.change) {
      flat = now;
      continue;
    }
    const off = offBy(now);
    level = Math.max(level, off);
    now.error = Math.max(now.error, level / h ** order);
    const isFine =
      now.error < Infinity &&
      (isSettled(now) ||
        now.error <= Math.max(1e-2 * Math.abs(now.value), 1e-6 * plain(now, order, unit)));
    if (!best) {
      if (isFine) best = now;
      else flat = null;
      isBetter = isFine;
      continue;
    }
    if (doubt && now.error < Infinity) {
      // the edge of where f is smooth shows more and more from further out, rounding on the way to
      // the values does not: then the steps before have only been lucky
      if (off > 8 * doubt.off) break;
      if (!isFine || h < 16 * doubt.h) continue;
      best.error = Math.max(best.error, doubt.off / best.h ** order);
      doubt = null;
    }
    isBetter = now.error < best.error;
    if (now.error === Infinity) break;
    if (!isFine && !isBetter) doubt = { h, off };
    else if (!isSame(now, best)) break;
    else if (isBetter) best = now;
  }
  return best ?? flat;
}

/** Close to 0 functions may change on a much smaller scale, like ln x. But x + h has to be another number. */
function leastStep(x: number, unit: number, order: number): number {
  const least = x === 0 ? unit : Math.min(unit, Math.max(powerOfTwo(Math.abs(x)), 1e-280));
  const digits = Math.min(26, Math.round(36 / order));
  return Math.max(least * 2 ** -digits, x && powerOfTwo(Math.abs(x)) * 2 ** -42);
}

/** 0 when f exists on both sides of x, ±1 when only on one, null when on neither. */
function openSide(f: Fn, x: number, h: number): Side | null {
  const open = (side: number) => [1, 2, 3].every((j) => Number.isFinite(f(x + side * j * h)));
  const [left, right] = [open(-1), open(1)];
  if (left && right) return 0;
  return right ? 1 : left ? -1 : null;
}

/**
 * How far one has to go to see f change where it is not about as far as x is from 0, for e^(x/10¹²) or
 * sin(10⁹ x): there the slope is clearest. Undefined when there is no such place.
 */
function ownUnit(f: Fn, x: number, order: number, unit: number): number | undefined {
  const isClear = (now: Slope) =>
    now.error < Infinity && now.error <= 1e-4 * Math.abs(now.value) && confirmed(f, x, order, 0, now);
  const first = slopeWith(f, x, unit / 64, order, 0);
  // smooth from here, for more than half of the digits: what is different from closer by is rounding
  const isSeen = first.error * first.h ** order <= 2 ** -26 * first.size;
  const least = Math.max(Math.abs(x) * 2 ** -46, 2 ** (-1000 / order));
  const stride = 2 ** Math.round((x ? 10 : 24) / order);
  /** Where it is surely 0, unless something else shows from even closer by. */
  let flat: number | undefined;
  let before = first;
  for (let h = unit / 64 / stride; h > least; h /= stride) {
    beat();
    const now = slopeWith(f, x, h, order, 0);
    if (!now.change) break;
    if (isClear(now) && (!isSeen || isSame(now, first))) return 64 * h;
    if (!flat && now.error * h ** order <= 1e-6 * now.change && confirmed(f, x, order, 0, now)) flat = 64 * h;
    // only rounding is left, and from closer by there would be more of it
    if (isSettled(now) && now.error >= before.error) break;
    before = now;
  }
  before = first;
  for (let h = (unit / 64) * stride; isSettled(before) && h <= unit * 2 ** 60; h *= stride) {
    beat();
    const now = slopeWith(f, x, h, order, 0);
    if (!(now.error < before.error && isSame(now, before))) break;
    if (isClear(now)) return 64 * h;
    before = now;
  }
  return flat;
}

/** Where two formulas meet, all slopes up to this one have to be the same on both sides. */
function fromBothSides(f: Fn, x: number, order: number, unit: number): number {
  const before = slopeAt(f, x, order - 1);
  if (!Number.isFinite(before)) return NaN;
  if (!before && !slopeWith(f, x, leastStep(x, unit, order), order, 0).change) return 0;
  const [left, right] = [fromSide(f, x, order, unit, -1), fromSide(f, x, order, unit, 1)];
  if (!left || !right) return NaN;
  const apart = Math.abs(left.value - right.value);
  const size = Math.max(Math.abs(left.value), Math.abs(right.value));
  return apart <= left.room + right.room + 1e-7 * size ? (left.value + right.value) / 2 : NaN;
}

/** Straight from the definition: the limit of the difference quotient, from both sides. */
function bySteps(f: Fn, x: number, here: number): number {
  // measure with the step that was really made, x + h is rounded
  const quotient = (h: number) => (f(x + h) - here) / (x + h - x);
  const found = limit(quotient, 0);
  if (Math.abs(found) !== Infinity) return found;
  // a vertical tangent, unless f jumps here
  const arrives = limit(f, x);
  return Math.abs(arrives - here) <= 1e-9 * Math.max(1, Math.abs(here)) ? found : NaN;
}
