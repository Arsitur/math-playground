/** An equation or inequality, tried out at one point after another. */

import type { CmpOp, Node } from '../ast';
import { compare, same, truthy } from '../num/ops';
import {
  isComplex,
  isList,
  isMatrix,
  isNumber,
  isShape,
  isVector,
  MathError,
  type Value
} from '../value';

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
  /**
   * The sign of the gap when one side is infinite. Close to `1/0` that means nothing, but where a
   * side has merely become too large for a computer it is the answer.
   */
  readonly beyond?: -1 | 1;
}

export const signOf = ({ gap, size }: Pick<Outcome, 'gap' | 'size'>, tolerance: number): Sign =>
  Number.isNaN(gap) ? undefined : Math.abs(gap) <= tolerance * size ? 0 : gap < 0 ? -1 : 1;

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
  private tries = 0;
  private readonly started = performance.now();
  /** Milliseconds that went into trying. */
  private spent = 0;
  /** Yes or no is all there is to say, as for `x in [0, 3]`: no gap to follow. */
  private isYesOrNo = false;

  constructor(
    private readonly claim: Claim,
    /** Milliseconds. */
    private readonly patience: number
  ) {}

  /** Whether this share of what there is to spend has been spent. */
  isPast(share: number): boolean {
    if (this.tries >= share * MOST_TRIES) return true;
    if (performance.now() - this.started > share * MORE_TIME * this.patience) return true;
    return this.tries >= share * ENOUGH && this.spent > share * this.patience;
  }

  holds(sign: Sign): boolean {
    if (sign === undefined) return false;
    return this.isYesOrNo ? sign <= 0 : HOLDS[this.claim.op](sign);
  }

  run(at: readonly number[]): Outcome {
    const before = performance.now();
    const usual = this.spent / (this.tries || 1);
    this.tries++;
    let left: Value = NaN;
    let right: Value = NaN;
    try {
      left = this.claim.left(at);
      right = this.claim.right(at);
      const outcome = { at, left, right, ...this.gapBetween(left, right) };
      if (!Number.isNaN(outcome.gap)) this.defined++;
      return outcome;
    } catch (e) {
      if (!(e instanceof MathError) && !(e instanceof RangeError)) throw e;
      this.problem ??= e instanceof MathError ? e.message : 'This is too much to work out.';
      return { at, left, right, gap: NaN, size: 0 };
    } finally {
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
