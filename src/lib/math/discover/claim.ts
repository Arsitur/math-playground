/** An equation or inequality, tried out at one point after another. */

import type { CmpOp, Node } from '../ast';
import { within } from '../clock';
import { timesApproached } from '../num/calculus';
import { compare, same, truthy } from '../num/ops';
import {
  isComplex,
  isList,
  isMatrix,
  isNumber,
  isShape,
  isVector,
  MathError,
  NotFound,
  type Value
} from '../value';
import type { Verdict } from '../world-types';
import type { Rounding } from './rounding';

export interface Claim {
  op: CmpOp;
  /** Both sides, for values of the open names in the order of `names`. */
  left: (at: readonly number[]) => Value;
  right: (at: readonly number[]) => Value;
  /** Names nobody gave a value. Empty when everything is known. */
  names: readonly string[];
  /** The two sides as formulas, when there are any: for a proof and for exact solutions. */
  trees?: { left: Node; right: Node };
  /** The right side was typed with this many decimals: 85.33 stands for 85.3333… */
  digits?: number;
  /** The open names that stand for whole numbers. */
  whole?: readonly string[];
  /** What can be said about these two values when one of them is too large for a computer. */
  large?: (left: Value, right: Value) => Verdict | undefined;
}

/** Below, equal, above. Undefined where one of the sides has no value. */
export type Sign = -1 | 0 | 1 | undefined;

export interface Outcome {
  readonly at: readonly number[];
  readonly left: Value;
  readonly right: Value;
  /**
   * Left minus right. For what has no order, such as vectors, how far apart they are. NaN where
   * one of the sides has no value.
   */
  readonly gap: number;
  /** How large the two sides are, against which a gap is large or small. */
  readonly size: number;
  /** How much of the gap may be nothing but rounding, where that is known. */
  readonly rest?: number;
  /** There is nothing else left of it, and too much to tell anything from. */
  readonly isLost?: boolean;
  /**
   * The sign of the gap when one side is infinite. Close to `1/0` that means nothing, but where a
   * side has merely become too large for a computer it is the answer.
   */
  readonly beyond?: -1 | 1;
  /** There may be a value, but nobody could tell. */
  readonly isUnknown?: boolean;
}

/** How close two sides have to be to count as equal. Sums and integrals are not known any better. */
export const CLOSE = 1e-9;

export function signOf({ gap, size, rest = 0 }: Pick<Outcome, 'gap' | 'size' | 'rest'>, tolerance: number): Sign {
  if (Number.isNaN(gap)) return undefined;
  const room = tolerance && Math.max(tolerance * size, rest);
  return Math.abs(gap) <= room ? 0 : gap < 0 ? -1 : 1;
}

/** What counts as "about equal": one percent. */
export const ABOUT = 0.01;

const HOLDS: Readonly<Record<CmpOp, (sign: number) => boolean>> = {
  '=': (s) => s === 0,
  '!=': (s) => s !== 0,
  '<': (s) => s < 0,
  '<=': (s) => s <= 0,
  '>': (s) => s > 0,
  '>=': (s) => s >= 0,
  '~': (s) => s <= 0,
  in: (s) => s <= 0
};

/** Trying may cost this many evaluations. */
const MOST_TRIES = 6000;
/** Fewer than this say little. */
const ENOUGH = 40;
/** It takes this many times as long when a computer is busy with other things. */
const MORE_TIME = 6;
/** How many times as long as the ones before a try may take. After that it was not the claim. */
const LONGER = 10;

/** Puts numbers into a claim, until that has taken long enough. */
export class Trial {
  /** Why it could not be worked out at some point, in words for the person who wrote it. */
  problem: string | undefined;
  /** How often both sides had a value. */
  defined = 0;
  /** Whether areas, limits or endless sums are a part of it. Then there is more time. */
  isApproached = false;
  private tries = 0;
  private readonly started = performance.now();
  /** Milliseconds that went into trying. */
  private spent = 0;
  /** Yes or no is all there is to say, as for `x in [0, 3]`: no gap to follow. */
  private isYesOrNo = false;
  /** What came out for a single number. The same ones are asked for again and again. */
  private readonly known = new Map<number, Outcome>();

  constructor(
    private readonly claim: Claim,
    /** Milliseconds that may go into trying. */
    private readonly patience: number,
    /** Milliseconds by the clock when areas, limits or endless sums are a part of it. */
    private readonly longest?: number,
    private readonly rounding?: Rounding
  ) {}

  /** Whether it is known how much of a gap may be rounding. */
  get isMeasured(): boolean {
    return !!this.rounding;
  }

  /** Whether this share of what there is to spend has been spent. */
  isPast(share: number): boolean {
    if (this.tries >= share * MOST_TRIES) return true;
    const past = performance.now() - this.started;
    if (this.isApproached && this.longest) return past > share * this.longest;
    if (past > share * MORE_TIME * this.patience) return true;
    return this.tries >= share * ENOUGH && this.spent > share * this.patience;
  }

  holds(sign: Sign): boolean {
    if (sign === undefined) return false;
    return this.isYesOrNo ? sign <= 0 : HOLDS[this.claim.op](sign);
  }

  run(at: readonly number[]): Outcome {
    if (at.length > 1) return this.tryOut(at);
    const known = this.known.get(at[0]);
    if (known) return known;
    const outcome = this.tryOut(at);
    this.known.set(at[0], outcome);
    return outcome;
  }

  private tryOut(at: readonly number[]): Outcome {
    const before = performance.now();
    const approached = timesApproached();
    const usual = this.spent / (this.tries || 1);
    this.tries++;
    let left: Value = NaN;
    let right: Value = NaN;
    try {
      // a single one that takes very long would leave no time for the others
      within((this.longest ?? Infinity) / 10, () => {
        left = this.claim.left(at);
        right = this.claim.right(at);
      });
      const outcome = { at, left, right, ...this.gapBetween(left, right) };
      const { gap, size } = outcome;
      if (Number.isNaN(gap)) return outcome;
      const rest = this.claim.op === '~' ? 0 : (this.rounding?.(at) ?? 0);
      const isLost = gap !== 0 && Math.abs(gap) <= rest && rest > 1e-3 * size;
      if (!isLost) this.defined++;
      return { ...outcome, rest, isLost };
    } catch (e) {
      if (!(e instanceof MathError) && !(e instanceof RangeError)) throw e;
      this.problem ??= e instanceof MathError ? e.message : 'This is too much to work out.';
      const isUnknown = !(e instanceof MathError) || e instanceof NotFound;
      return { at, left, right, gap: NaN, size: 0, isUnknown };
    } finally {
      this.isApproached ||= timesApproached() !== approached;
      this.spent += Math.min(performance.now() - before, LONGER * usual + 0.1);
    }
  }

  private gapBetween(left: Value, right: Value): Pick<Outcome, 'gap' | 'size' | 'beyond'> {
    const { op } = this.claim;
    const [a, b] = alike(left, right);
    if (typeof a === 'number' && typeof b === 'number' && op !== 'in') {
      const gap = a - b;
      if (Math.abs(gap) === Infinity) {
        return { gap: NaN, size: 0, beyond: gap > 0 || op === '~' ? 1 : -1 };
      }
      const size = Math.max(Math.abs(a), Math.abs(b));
      return op === '~' ? { gap: Math.abs(gap) - ABOUT * size, size } : { gap, size };
    }
    if (isUndefined(a) || isUndefined(b)) return { gap: NaN, size: 0 };
    if (op === '=' || op === '!=') {
      const far = distance(a, b);
      if (far !== null) return { gap: far, size: Math.max(lengthOf(a), lengthOf(b)) };
      return { gap: same(a, b) ? 0 : 1, size: 1 };
    }
    this.isYesOrNo = true;
    return { gap: truthy(compare(op, a, b)) ? -1 : 1, size: 1 };
  }
}

/** `AB - BA = 0`: next to a vector or a matrix, 0 is the one with nothing but zeros in it. */
export function alike(a: Value, b: Value): [Value, Value] {
  if (a === 0) return [nothingLike(b), b];
  return b === 0 ? [a, nothingLike(a)] : [a, b];
}

function nothingLike(v: Value): Value {
  if (isVector(v)) return { ...v, v: v.v.map(() => 0) };
  return isMatrix(v) ? { ...v, d: v.d.map(() => 0) } : 0;
}

/** The numbers something is made of. */
export function entriesOf(v: Value): readonly number[] | null {
  if (typeof v === 'number') return [v, 0];
  if (isComplex(v)) return [v.re, v.im];
  if (isVector(v)) return v.v;
  if (isMatrix(v)) return v.d;
  if (isList(v) && v.items.every(isNumber)) return v.items;
  return isShape(v) && v.k === 'point' ? v.p : null;
}
/** Like Math.hypot, which cannot take a very long list. */
function hypot(xs: readonly number[]): number {
  const largest = xs.reduce((most, x) => Math.max(most, Math.abs(x)), 0);
  if (largest === 0 || !Number.isFinite(largest)) return largest;
  return largest * Math.sqrt(xs.reduce((sum, x) => sum + (x / largest) ** 2, 0));
}
const lengthOf = (v: Value): number => hypot(entriesOf(v) ?? []);

/** How far apart two things are that consist of equally many numbers. */
export function distance(a: Value, b: Value): number | null {
  const off = differences(a, b);
  return off && hypot(off);
}

/** The same one by one. Null when they are not made of numbers in the same way. */
export function differences(left: Value, right: Value): readonly number[] | null {
  const [a, b] = alike(left, right);
  if (isVector(a) !== isVector(b) || isMatrix(a) !== isMatrix(b) || isList(a) !== isList(b)) return null;
  if (isMatrix(a) && isMatrix(b) && a.cols !== b.cols) return null;
  const [p, q] = [entriesOf(a), entriesOf(b)];
  return p && q && p.length === q.length ? p.map((x, i) => x - q[i]) : null;
}

export function isUndefined(v: Value): boolean {
  if (isList(v)) return v.items.some(isUndefined);
  return entriesOf(v)?.some(Number.isNaN) ?? false;
}
