/**
 * Arithmetic on everything that can stand in a formula.
 *
 * Plain numbers come first and allocate nothing: they are most of what happens in a frame. After
 * them every operation goes the same way: conditions count as 0 and 1, lists are taken member by
 * member, functions are combined into a new function, and what is left is decided by the kinds of
 * the two sides.
 */

import type { BinOp } from '../ast';
import {
  complex,
  isComplex,
  isFn,
  isList,
  isMatrix,
  isShape,
  isVector,
  list,
  MathError,
  matrix,
  vector,
  type Complex,
  type FnValue,
  type Matrix,
  type P,
  type Shape,
  type Value,
  type Vector
} from '../value';
import { placeOf } from './compare';
import { cabs, cadd, carg, cdiv, cmul, cneg, cpow, csub, lower, ONE } from './complex';
import { det, dotOf, expm, filled, mapMatrix, matMul, matPow, matVec, transpose } from './linalg';
import { power, powerAnywhere } from './power';
import { capital, kindOf, textOf } from './say';
import { group, move, perimeter, point, rotate, scale, transform } from './shapes';
import { cgamma, factorial as factorialOf, whole } from './special';
import { minus, plus, settle } from './total';

export { compare, compareNumbers, same, truthy } from './compare';
export { entry } from './entry';

type Op = (a: Value, b: Value) => Value;

// ---------------------------------------------------------------------------------------------
// what all operations have in common
// ---------------------------------------------------------------------------------------------

/** Handles conditions, lists and functions; undefined when neither side is one of those. */
function spread(a: Value, b: Value, op: Op): Value | undefined {
  if (typeof a === 'boolean') return op(a ? 1 : 0, b);
  if (typeof b === 'boolean') return op(a, b ? 1 : 0);
  if (isList(a) || isList(b)) return members(a, b, op);
  if (isFn(a) || isFn(b)) return pointwise(a, b, op);
  // a vector with a single entry is as good as a number
  if (isVector(a) && a.v.length === 1 && !isMatrix(b)) return op(a.v[0], single(b));
  if (isVector(b) && b.v.length === 1 && !isMatrix(a)) return op(a, b.v[0]);
  return undefined;
}

const single = (v: Value): Value => (isVector(v) && v.v.length === 1 ? v.v[0] : v);

function members(a: Value, b: Value, op: Op): Value {
  if (isList(a) && isList(b)) {
    const [n, m] = [a.items.length, b.items.length];
    if (n !== m) throw new MathError(`These lists have different lengths (${n} and ${m}).`);
    return list(a.items.map((x, i) => op(x, b.items[i])));
  }
  if (isList(a)) return list(a.items.map((x) => op(x, b)));
  return isList(b) ? list(b.items.map((y) => op(a, y))) : op(a, b);
}

/** f + g is the function x ↦ f(x) + g(x). */
function pointwise(a: Value, b: Value, op: Op): FnValue {
  const at = (v: Value, xs: Value[]) => (isFn(v) ? v.call(...xs) : v);
  const [n, m] = [a, b].map((v) => (isFn(v) ? v.arity : 0));
  if (n && m && n !== m) {
    throw new MathError(`These functions take different numbers of inputs (${n} and ${m}).`);
  }
  return { t: 'fn', arity: n || m, call: (...xs) => op(at(a, xs), at(b, xs)) };
}

const asComplex = (v: Value): Complex | null =>
  typeof v === 'number' ? complex(v, 0) : isComplex(v) ? v : null;

/** A matrix that is only one row or one column. */
const asLine = (m: Matrix): Vector | null =>
  m.cols === 1 ? vector(m.d, true) : m.rows === 1 ? vector(m.d) : null;

const isScalar = (v: Value): v is number | Complex => typeof v === 'number' || isComplex(v);

const isTable = (v: Value): v is Vector | Matrix => isVector(v) || isMatrix(v);

const onlyReal = () =>
  new MathError('Vectors and matrices hold real numbers here, not complex ones.');

const sizeOf = (m: Matrix): string => `${m.rows} by ${m.cols}`;

// ---------------------------------------------------------------------------------------------
// plus and minus
// ---------------------------------------------------------------------------------------------

export function add(a: Value, b: Value): Value {
  if (typeof a === 'number' && typeof b === 'number') return plus(a, b);
  if (typeof a === 'string' || typeof b === 'string') return textOf(a) + textOf(b);
  return spread(a, b, add) ?? combine(a, b, 1);
}

export function sub(a: Value, b: Value): Value {
  if (typeof a === 'number' && typeof b === 'number') return minus(a, b);
  return spread(a, b, sub) ?? combine(a, b, -1);
}

/** a + sign · b */
function combine(a: Value, b: Value, sign: 1 | -1): Value {
  const word = sign === 1 ? 'added' : 'subtracted';
  if (isShape(a) || isShape(b)) return combineShapes(a, b, sign);

  if (isVector(a) && isVector(b)) {
    const [p, q] = [a.v, b.v];
    if (p.length !== q.length) {
      throw new MathError(
        `These vectors have ${p.length} and ${q.length} entries, so they cannot be ${word}.`
      );
    }
    return vector(p.map((x, i) => plus(x, sign * q[i])), a.col && b.col);
  }
  if (isMatrix(a) && isMatrix(b)) {
    if (a.rows !== b.rows || a.cols !== b.cols) {
      throw new MathError(
        `These matrices are ${sizeOf(a)} and ${sizeOf(b)}, so they cannot be ${word}.`
      );
    }
    return matrix(a.rows, a.cols, a.d.map((x, i) => plus(x, sign * b.d[i])));
  }
  if (isMatrix(a) && isVector(b)) {
    const line = asLine(a);
    if (line) return combine(line, b, sign);
  }
  if (isVector(a) && isMatrix(b)) {
    const line = asLine(b);
    if (line) return combine(a, line, sign);
  }

  const [p, q] = [asComplex(a), asComplex(b)];
  if (p && q) {
    const { re, im } = sign === 1 ? cadd(p, q) : csub(p, q);
    const size = cabs(p);
    return lower(complex(settle(re, size), settle(im, size)));
  }
  // a number next to a vector is added to every entry, the way biases are
  if (typeof b === 'number') {
    if (isVector(a)) return vector(a.v.map((x) => plus(x, sign * b)), a.col);
    if (isMatrix(a)) return mapMatrix(a, (x) => plus(x, sign * b));
  }
  if (typeof a === 'number') {
    if (isVector(b)) return vector(b.v.map((x) => plus(a, sign * x)), b.col);
    if (isMatrix(b)) return mapMatrix(b, (x) => plus(a, sign * x));
  }
  if ((isComplex(a) && isTable(b)) || (isTable(a) && isComplex(b))) throw onlyReal();
  throw new MathError(`${capital(kindOf(a))} and ${kindOf(b)} cannot be ${word}.`);
}

/** Points behave like vectors; every other shape is moved by one. */
function combineShapes(a: Value, b: Value, sign: 1 | -1): Value {
  if (a === 0 && isShape(b)) return sign === 1 ? b : mul(-1, b);
  if (b === 0 && isShape(a)) return a;

  const [p, q] = [placeOf(a), placeOf(b)];
  if (p && q) {
    const [n, m] = [p.length, q.length];
    const sum = Array.from({ length: Math.max(n, m) }, (_, i) => plus(p[i] ?? 0, sign * (q[i] ?? 0)));
    // a point moved by a vector is a point, the way from one point to another is a vector
    const isPoint = isShape(a) !== isShape(b) && (sign === 1 || isShape(a));
    return isPoint ? point(sum) : vector(sum);
  }
  if (isShape(a) && q) return move(a, sign === 1 ? q : q.map((x) => -x));
  if (isShape(b) && p) return move(sign === 1 ? b : scale(b, -1), p);
  if (isShape(a) && isShape(b)) {
    if (sign === 1) return group([a, b]);
    throw new MathError('Shapes can be put together with +, but not taken apart with -.');
  }
  throw new MathError('To move a shape, add a vector to it: S + (1, 0).');
}

export function neg(a: Value): Value {
  if (typeof a === 'number') return -a;
  if (isComplex(a)) return cneg(a);
  if (isVector(a)) return vector(a.v.map((x) => -x), a.col);
  if (isMatrix(a)) return mapMatrix(a, (x) => -x);
  return mul(-1, a);
}

// ---------------------------------------------------------------------------------------------
// times
// ---------------------------------------------------------------------------------------------

export function mul(a: Value, b: Value): Value {
  if (typeof a === 'number' && typeof b === 'number') return a * b;
  const inner = spread(a, b, mul);
  if (inner !== undefined) return inner;
  if (arrowOf(a) && arrowOf(b)) {
    throw new MathError(
      'Vectors can be multiplied in more than one way. ' +
        'Write v · w or v × w, or v ⊙ w for entry by entry.'
    );
  }
  if (isShape(a) || isShape(b)) return mulShape(a, b);

  if (isMatrix(a)) {
    if (isMatrix(b)) return matrixTimesMatrix(a, b);
    if (isVector(b)) return matrixTimesVector(a, b);
  }
  if (isVector(a) && isMatrix(b)) return vectorTimesMatrix(a, b);
  if (isScalar(a)) {
    if (isScalar(b)) return lower(cmul(asComplex(a) ?? ONE, asComplex(b) ?? ONE));
    return stretch(b, a);
  }
  if (isScalar(b)) return stretch(a, b);
  throw new MathError(`${capital(kindOf(a))} and ${kindOf(b)} cannot be multiplied.`);
}

/** A number times a vector or a matrix. */
function stretch(a: Value, k: number | Complex): Value {
  if (typeof k !== 'number') {
    if (isTable(a)) throw onlyReal();
  } else {
    if (isVector(a)) return vector(a.v.map((x) => x * k), a.col);
    if (isMatrix(a)) return mapMatrix(a, (x) => x * k);
  }
  throw new MathError(`${capital(kindOf(a))} and ${kindOf(k)} cannot be multiplied.`);
}

/** A 1 by 1 matrix that comes out of a product is the number people expect. */
const collapse = (m: Matrix): Value => (m.rows === 1 && m.cols === 1 ? m.d[0] : m);

function matrixTimesMatrix(a: Matrix, b: Matrix): Value {
  if (a.cols !== b.rows) {
    throw new MathError(
      `A ${sizeOf(a)} matrix needs a matrix with ${a.cols} rows after it, not ${b.rows}.`
    );
  }
  return collapse(matMul(a, b));
}

function matrixTimesVector(a: Matrix, b: Vector): Value {
  if (a.cols !== b.v.length) {
    // a single column times a single row: every product there is
    if (a.cols === 1 && !b.col) return matMul(a, matrix(1, b.v.length, b.v));
    throw new MathError(
      `A ${sizeOf(a)} matrix needs a vector with ${a.cols} entries, not ${b.v.length}.`
    );
  }
  const v = matVec(a, b.v);
  return v.length === 1 ? v[0] : vector(v, b.col);
}

function vectorTimesMatrix(a: Vector, b: Matrix): Value {
  if (b.rows === a.v.length) {
    const v = matVec(transpose(b), a.v);
    return v.length === 1 ? v[0] : vector(v);
  }
  if (b.rows === 1) return matMul(matrix(a.v.length, 1, a.v), b);
  throw new MathError(
    `A vector in front of a ${sizeOf(b)} matrix needs ${b.rows} entries, not ${a.v.length}.` +
      (b.cols === a.v.length ? ' Write the matrix first.' : '')
  );
}

function mulShape(a: Value, b: Value): Value {
  if (isShape(b)) {
    if (typeof a === 'number') return scale(b, a);
    if (isMatrix(a)) return transform(b, a);
    // multiplying by a complex number turns and stretches
    if (isComplex(a)) return scale(rotate(b, carg(a)), cabs(a));
    if (isShape(a)) throw new MathError('Shapes can be added, but not multiplied.');
    throw new MathError(`${capital(kindOf(a))} and a shape cannot be multiplied. To move it, add.`);
  }
  if (isMatrix(b)) throw new MathError('Write the matrix first, then the shape: A S.');
  return mul(b, a);
}

export function dot(a: Value, b: Value): Value {
  if (typeof a === 'number' && typeof b === 'number') return a * b;
  const inner = spread(a, b, dot);
  if (inner !== undefined) return inner;
  const [p, q] = [arrowOf(a), arrowOf(b)];
  if (!p || !q) return mul(a, b);
  if (p.length !== q.length) {
    throw new MathError(
      `These vectors have ${p.length} and ${q.length} entries, so they have no dot product.`
    );
  }
  return dotOf(p, q);
}

/** The entries of a vector or a point. */
const arrowOf = (v: Value): P | null =>
  isVector(v) ? v.v : isShape(v) && v.k === 'point' ? v.p : null;

export function cross(a: Value, b: Value): Value {
  if (typeof a === 'number' && typeof b === 'number') return a * b;
  const inner = spread(a, b, cross);
  if (inner !== undefined) return inner;
  const [p, q] = [arrowOf(a), arrowOf(b)];
  if (!p || !q) return mul(a, b);
  // in the plane: the signed area of the parallelogram, so counter-clockwise is positive
  if (p.length === 2 && q.length === 2) return dotOf([p[0], p[1]], [q[1], -q[0]]);
  if (p.length !== 3 || q.length !== 3) {
    throw new MathError(
      `The cross product needs two vectors with 3 entries, not ${p.length} and ${q.length}.`
    );
  }
  const part = (i: number, j: number) => dotOf([p[i], p[j]], [q[j], -q[i]]);
  const col = isVector(a) && isVector(b) && a.col && b.col;
  return vector([part(1, 2), part(2, 0), part(0, 1)], col);
}

/** Entry by entry. */
export function odot(a: Value, b: Value): Value {
  if (typeof a === 'number' && typeof b === 'number') return a * b;
  const inner = spread(a, b, odot);
  if (inner !== undefined) return inner;
  if (isVector(a) && isVector(b)) {
    const [p, q] = [a.v, b.v];
    if (p.length !== q.length) {
      throw new MathError(
        `These vectors have ${p.length} and ${q.length} entries, so they do not pair up.`
      );
    }
    return vector(p.map((x, i) => x * q[i]), a.col && b.col);
  }
  if (isMatrix(a) && isMatrix(b)) {
    if (a.rows !== b.rows || a.cols !== b.cols) {
      throw new MathError(
        `These matrices are ${sizeOf(a)} and ${sizeOf(b)}, so their entries do not pair up.`
      );
    }
    return matrix(a.rows, a.cols, a.d.map((x, i) => x * b.d[i]));
  }
  if (isScalar(a) || isScalar(b)) return mul(a, b);
  throw new MathError(`${capital(kindOf(a))} and ${kindOf(b)} do not pair up entry by entry.`);
}

// ---------------------------------------------------------------------------------------------
// divided by, to the power of, remainder
// ---------------------------------------------------------------------------------------------

/** 0 has no sign here: 1/(-0) is infinity too. */
const divide = (a: number, b: number): number => (b === 0 ? a / 0 : a / b);

export function div(a: Value, b: Value): Value {
  if (typeof a === 'number' && typeof b === 'number') return divide(a, b);
  const inner = spread(a, b, div);
  if (inner !== undefined) return inner;
  if (typeof b === 'number') {
    if (isVector(a)) return vector(a.v.map((x) => divide(x, b)), a.col);
    if (isMatrix(a)) return mapMatrix(a, (x) => divide(x, b));
    if (isShape(a)) return scale(a, 1 / b);
  }
  const [p, q] = [asComplex(a), asComplex(b)];
  if (p && q) return lower(cdiv(p, q));
  if (isVector(b)) {
    throw new MathError('Dividing by a vector is not possible. Did you mean its length, |v|?');
  }
  if (isMatrix(b)) {
    throw new MathError('Instead of dividing by a matrix, multiply by its inverse: A^-1.');
  }
  if (isShape(a) && q) return mul(cdiv(ONE, q), a);
  if (isTable(a) && isComplex(b)) throw onlyReal();
  throw new MathError(`${capital(kindOf(a))} cannot be divided by ${kindOf(b)}.`);
}

/** `anywhere` allows complex answers where real numbers have none: (-1)^0.5 = i. */
export function pow(a: Value, b: Value, anywhere = false): Value {
  if (typeof a === 'number' && typeof b === 'number') {
    return anywhere ? powerAnywhere(a, b) : power(a, b);
  }
  const again: Op = (x, y) => pow(x, y, anywhere);
  if (!isFn(a) && !isFn(b)) {
    const inner = spread(a, b, again);
    if (inner !== undefined) return inner;
  }
  const [p, q] = [asComplex(a), asComplex(b)];
  if (p && q) return lower(cpow(p, q));
  if (isMatrix(a)) return matrixPower(a, b);
  if (typeof a === 'number') {
    if (isVector(b)) return vector(b.v.map((x) => power(a, x)), b.col);
    if (isMatrix(b)) {
      square(b, 'can be an exponent');
      return expm(a === Math.E ? b : mapMatrix(b, (x) => x * Math.log(a)));
    }
  }
  if (isVector(a)) {
    throw new MathError(
      'A vector has no power. Write v · v for |v|², or v ⊙ v to square every entry.'
    );
  }
  if (isFn(a)) throw new MathError('Give the function its input first: f(x)^2.');
  throw new MathError(`${capital(kindOf(a))} cannot be raised to ${kindOf(b)}.`);
}

function matrixPower(a: Matrix, b: Value): Matrix {
  square(a, 'can be raised to a power');
  if (typeof b !== 'number') {
    throw new MathError(`A matrix can be raised to a whole power, not to ${kindOf(b)}.`);
  }
  if (b !== b) return filled(a.rows, a.cols, NaN);
  const n = whole(b);
  if (n !== n) throw new MathError('A matrix can only be raised to a whole power.');
  return matPow(a, n);
}

function square(a: Matrix, what: string): void {
  if (a.rows !== a.cols) {
    throw new MathError(`Only a square matrix ${what}, and this one is ${sizeOf(a)}.`);
  }
}

/** What is left over, with the sign of the divisor: -1 mod 3 = 2. */
function remainder(a: number, b: number): number {
  if (b === 0) return NaN;
  if (!Number.isFinite(b)) return a === 0 || a > 0 === b > 0 ? a : NaN;
  const r = a % b;
  const out = r !== 0 && r > 0 !== b > 0 ? r + b : r;
  // 0.3 mod 0.1 is 0: the difference is only how 0.1 is stored
  const noise = 4 * Number.EPSILON * Math.max(Math.abs(a), Math.abs(b));
  return Math.abs(out) <= noise || Math.abs(out - b) <= noise ? 0 : out;
}

export function mod(a: Value, b: Value): Value {
  if (typeof a === 'number' && typeof b === 'number') return remainder(a, b);
  const inner = spread(a, b, mod);
  if (inner !== undefined) return inner;
  if (typeof b === 'number') {
    if (isVector(a)) return vector(a.v.map((x) => remainder(x, b)), a.col);
    if (isMatrix(a)) return mapMatrix(a, (x) => remainder(x, b));
  }
  throw new MathError(`A remainder needs two numbers, not ${kindOf(a)} and ${kindOf(b)}.`);
}

export const OPS: Record<BinOp, Op> = {
  '+': add,
  '-': sub,
  '*': mul,
  '/': div,
  '^': (a, b) => pow(a, b),
  dot,
  cross,
  odot,
  mod
};

// ---------------------------------------------------------------------------------------------
// one thing at a time
// ---------------------------------------------------------------------------------------------

const norm = (v: readonly number[]): number => Math.hypot(...v);

/** The length of something drawn as a line. For anything else `|S|` could mean too many things. */
function lineLength(s: Shape): number {
  if (s.k === 'point') return norm(s.p);
  if (s.k === 'segment' || s.k === 'arrow' || s.k === 'path' || s.k === 'arc') return perimeter(s);
  throw new MathError('For the size of a shape, write area(S) or length(S).');
}

/** |a|: absolute value, length of a vector, determinant of a matrix. */
export function size(a: Value): Value {
  if (typeof a === 'number') return Math.abs(a);
  if (isComplex(a)) return cabs(a);
  if (isVector(a)) return norm(a.v);
  if (isMatrix(a)) {
    square(a, 'has a determinant');
    return det(a);
  }
  return sizeOfRest(a, size, lineLength);
}

/** ||a||: like |a|, but for a matrix the square root of the sum of all squares. */
export function length(a: Value): Value {
  if (typeof a === 'number') return Math.abs(a);
  if (isComplex(a)) return cabs(a);
  if (isVector(a)) return norm(a.v);
  if (isMatrix(a)) return norm(a.d);
  return sizeOfRest(a, length, perimeter);
}

function sizeOfRest(a: Value, again: (v: Value) => Value, shape: (s: Shape) => number): Value {
  if (typeof a === 'boolean') return Number(a);
  if (isList(a)) return list(a.items.map(again));
  if (isFn(a)) return { t: 'fn', arity: a.arity, call: (...xs) => again(a.call(...xs)) };
  if (isShape(a)) return shape(a);
  throw new MathError(`${capital(kindOf(a))} has no size.`);
}

/** n!, and Γ(x + 1) between the whole numbers. */
export function factorial(a: Value): Value {
  if (typeof a === 'number') return factorialOf(a);
  if (typeof a === 'boolean') return 1;
  if (isList(a)) return list(a.items.map(factorial));
  if (isVector(a)) return vector(a.v.map(factorialOf), a.col);
  if (isMatrix(a)) return mapMatrix(a, factorialOf);
  if (isComplex(a)) return lower(cgamma(cadd(a, ONE)));
  if (isFn(a)) return { t: 'fn', arity: a.arity, call: (...xs) => factorial(a.call(...xs)) };
  throw new MathError(`${capital(kindOf(a))} has no factorial.`);
}
