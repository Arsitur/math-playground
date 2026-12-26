/** Is it true? Is it the same? */

import type { CmpOp } from '../ast';
import {
  isComplex,
  isFn,
  isList,
  isMatrix,
  isShape,
  isVector,
  list,
  MathError,
  type P,
  type Shape,
  type Value
} from '../value';
import { chose } from './choices';
import { capital, kindOf } from './say';
import { contains } from './shapes';

/**
 * Rounding must not decide: 0.1 + 0.2 equals 0.3. Two numbers this close, relative to their size,
 * count as equal, and then neither is less than the other.
 */
const CLOSE = 1e-12;
/** What counts as "about": 1 percent. */
const ABOUT = 0.01;

function near(a: number, b: number, tolerance: number): boolean {
  if (a === b) return true;
  const size = Math.max(Math.abs(a), Math.abs(b));
  // nothing is close to infinity
  return size < Infinity && Math.abs(a - b) <= tolerance * size;
}

/** For plain numbers. Nothing that is undefined compares as true. */
export function compareNumbers(op: Exclude<CmpOp, 'in'>, a: number, b: number): boolean {
  return chose(isSo(op, a, b), a - b);
}

function isSo(op: Exclude<CmpOp, 'in'>, a: number, b: number): boolean {
  if (a !== a || b !== b) return false;
  switch (op) {
    case '=':
      return near(a, b, CLOSE);
    case '!=':
      return !near(a, b, CLOSE);
    case '<':
      return a < b && !near(a, b, CLOSE);
    case '<=':
      return a <= b || near(a, b, CLOSE);
    case '>':
      return a > b && !near(a, b, CLOSE);
    case '>=':
      return a >= b || near(a, b, CLOSE);
    case '~':
      return near(a, b, ABOUT) || Math.abs(a - b) <= CLOSE;
  }
}

/** Yes or no, or a list of answers when a list is involved. */
export function compare(op: CmpOp, a: Value, b: Value): Value {
  if (op === 'in') return isIn(a, b);
  if (typeof a === 'number' && typeof b === 'number') return compareNumbers(op, a, b);
  if (isList(a) || isList(b)) return eachPair(op, a, b);
  if (op === '=') return same(a, b, CLOSE);
  if (op === '!=') return !same(a, b, CLOSE) && !hasUndefined(a) && !hasUndefined(b);
  if (op === '~') return same(a, b, ABOUT);

  const [x, y] = [asNumber(a), asNumber(b)];
  if (x !== null && y !== null) return compareNumbers(op, x, y);
  const odd = x === null ? a : b;
  if (isVector(odd)) {
    throw new MathError('Vectors have no order. Compare their lengths: |v| < |w|.');
  }
  if (isComplex(odd)) {
    throw new MathError('Complex numbers have no order. Compare their sizes: |z| < |w|.');
  }
  throw new MathError(`${capital(kindOf(a))} is neither smaller nor larger than ${kindOf(b)}.`);
}

function eachPair(op: CmpOp, a: Value, b: Value): Value {
  if (isList(a) && isList(b)) {
    if (a.items.length !== b.items.length) {
      throw new MathError(
        `These lists have different lengths (${a.items.length} and ${b.items.length}).`
      );
    }
    return list(a.items.map((x, i) => compare(op, x, b.items[i])));
  }
  if (isList(a)) return list(a.items.map((x) => compare(op, x, b)));
  return isList(b) ? list(b.items.map((y) => compare(op, a, y))) : NaN;
}

const asNumber = (v: Value): number | null =>
  typeof v === 'number' ? v : typeof v === 'boolean' ? Number(v) : null;

/** `[0, 3]` is everything from 0 to 3, `(0, 3)` the same without its ends. */
function isIn(a: Value, b: Value): Value {
  if (isList(b)) {
    const [from, to] = b.items;
    const interval = b.items.length === 2 && typeof from === 'number' && typeof to === 'number';
    if (isList(a)) return list(a.items.map((x) => isIn(x, b)));
    if (!interval) return b.items.some((x) => same(a, x, CLOSE));
    return everyNumber(a, (x) => within(x, from, to, '<='));
  }
  if (isList(a)) return list(a.items.map((x) => isIn(x, b)));
  if (isShape(b)) {
    const p = placeOf(a);
    if (p) return chose(contains(b, p));
    throw new MathError(`Only a point can be in ${kindOf(b)}, and this is ${kindOf(a)}.`);
  }
  if (isVector(b) && b.v.length === 2) {
    return everyNumber(a, (x) => within(x, b.v[0], b.v[1], '<'));
  }
  throw new MathError(`Something can be in an interval, a list or a shape, not in ${kindOf(b)}.`);
}

const within = (x: number, from: number, to: number, op: '<' | '<='): boolean =>
  compareNumbers(op, Math.min(from, to), x) && compareNumbers(op, x, Math.max(from, to));

function everyNumber(a: Value, f: (x: number) => boolean): boolean {
  if (typeof a === 'number') return f(a);
  if (isVector(a)) return a.v.every(f);
  if (isShape(a) && a.k === 'point') return a.p.every(f);
  throw new MathError(`An interval holds numbers, and this is ${kindOf(a)}.`);
}

/** The position something stands for, if it is one. */
export function placeOf(v: Value): P | null {
  if (isVector(v) && (v.v.length === 2 || v.v.length === 3)) return v.v;
  if (isShape(v) && v.k === 'point') return v.p;
  if (isComplex(v)) return [v.re, v.im];
  return null;
}

export function truthy(a: Value): boolean {
  if (typeof a === 'boolean') return a;
  if (typeof a === 'number') return a === a && a !== 0;
  if (isList(a)) return a.items.every(truthy);
  throw new MathError(`This has to be a condition, like x < 2, but it is ${kindOf(a)}.`);
}

/**
 * Whether two values are the same up to rounding. Entries of a vector or a matrix are compared
 * with the size of the whole: (1, 1e-17) is (1, 0).
 */
export function same(a: Value, b: Value, tolerance = 1e-10): boolean {
  if (typeof a === 'number' && typeof b === 'number') return near(a, b, tolerance);
  if (typeof a === 'string' || typeof b === 'string') return a === b;
  if (typeof a === 'boolean' || typeof b === 'boolean') return asNumber(a) === asNumber(b);
  if (isList(a) && isList(b)) {
    const [xs, ys] = [a.items, b.items];
    return xs.length === ys.length && xs.every((x, i) => same(x, ys[i], tolerance));
  }
  if (isMatrix(a) && isMatrix(b)) {
    return a.rows === b.rows && a.cols === b.cols && allNear(a.d, b.d, tolerance);
  }
  if (isFn(a) || isFn(b)) {
    if (a === b) return true;
    throw new MathError('Compare the values of functions, like f(x) = g(x).');
  }
  if (isShape(a) && isShape(b)) return sameShape(a, b, tolerance);
  const [p, q] = [entriesOf(a), entriesOf(b)];
  return !!p && !!q && p.length === q.length && allNear(p, q, tolerance);
}

function allNear(a: readonly number[], b: readonly number[], tolerance: number): boolean {
  let size = 0;
  for (const x of a) if (Number.isFinite(x)) size = Math.max(size, Math.abs(x));
  for (const x of b) if (Number.isFinite(x)) size = Math.max(size, Math.abs(x));
  return a.every((x, i) => x === b[i] || Math.abs(x - b[i]) <= tolerance * size);
}

/** Numbers and complex numbers can be equal, and so can a vector and a point. */
function entriesOf(v: Value): readonly number[] | null {
  if (typeof v === 'number') return [v, 0];
  if (isComplex(v)) return [v.re, v.im];
  if (isVector(v)) return v.v;
  return isShape(v) && v.k === 'point' ? v.p : null;
}

function sameShape(a: Shape, b: Shape, tolerance: number): boolean {
  if (a.k !== b.k) return false;
  if (a.k === 'group' && b.k === 'group') {
    return (
      a.items.length === b.items.length &&
      a.items.every((s, i) => sameShape(s, b.items[i], tolerance))
    );
  }
  const [p, q] = [numbersOf(a), numbersOf(b)];
  const words = (s: Shape) => ('text' in s ? s.text : '');
  return p.length === q.length && allNear(p, q, tolerance) && words(a) === words(b);
}

/** All numbers a shape is made of, always in the same order. */
const numbersOf = (s: Shape): number[] =>
  Object.entries(s)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .flatMap(([, x]) => [x].flat(2).filter((n): n is number => typeof n === 'number'));

function hasUndefined(v: Value): boolean {
  if (typeof v === 'number') return v !== v;
  if (isMatrix(v)) return v.d.some((x) => x !== x);
  return entriesOf(v)?.some((x) => x !== x) ?? false;
}
