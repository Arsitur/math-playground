/**
 * x to the y, the way it is taught.
 *
 * Fractions with an odd denominator have a root for negative numbers too, so the graph of x^(1/3)
 * goes on to the left; and a root that comes out whole is exactly whole: 64^(1/3) is 4, not
 * 3.9999999999999996.
 */

import { complex, type Value } from '../value';
import { cpow, lower } from './complex';

interface Fraction {
  y: number;
  p: number;
  q: number;
}

/** Graphs ask for the same exponent a thousand times in a row. */
let last: Fraction = { y: 0.5, p: 1, q: 2 };

/** `y` as p/q in lowest terms when it is a fraction people write, else q = 0. */
function fractionOf(y: number): Fraction {
  if (y === last.y) return last;
  last = { y, p: 0, q: 0 };
  for (let q = 1; q <= 99; q++) {
    const p = Math.round(y * q);
    if (p / q === y || (Math.abs(y * q - p) <= 2e-16 * Math.abs(p) && p !== 0)) {
      last = { y, p, q };
      break;
    }
  }
  return last;
}

/** The q-th root of a positive number, exact when it is whole. */
function rootOf(x: number, q: number): number {
  if (q === 2) return Math.sqrt(x);
  const r = q === 3 ? Math.cbrt(x) : x ** (1 / q);
  const n = Math.round(r);
  return n > 0 && Math.abs(r - n) <= 1e-13 * n && n ** q === x ? n : r;
}

export function power(x: number, y: number): number {
  if (x !== x) return NaN;
  if (x === Math.E) return Math.exp(y);
  if (Number.isInteger(y) || y !== y || x === 0 || !Number.isFinite(x)) return x ** y;
  const { p, q } = fractionOf(y);
  // 0.24 is 6/25, but someone dragging an exponent through it did not mean a 25th root
  if (q === 0 || q % 25 === 0) return x ** y;
  if (x < 0 && q % 2 === 0) return NaN;
  const size = Math.abs(x);
  const root = rootOf(size, q);
  // rounding the root first only pays off when it is exact
  const value = root ** q === size ? root ** p : size ** y;
  return x < 0 && p % 2 !== 0 ? -value : value;
}

/** The n-th root of x: real for odd n and negative x. */
export function nthRoot(x: number, n: number): number {
  if (!Number.isInteger(n) || n === 0) return power(x, 1 / n);
  if (n < 0) return 1 / nthRoot(x, -n);
  if (x < 0) return n % 2 === 0 ? NaN : -rootOf(-x, n);
  return x === 0 || !Number.isFinite(x) ? x ** (1 / n) : rootOf(x, n);
}

/** The same, but where real numbers have no answer the complex ones do: (-4)^0.5 = 2i. */
export function powerAnywhere(x: number, y: number): Value {
  const real = power(x, y);
  return real !== real && x === x && y === y ? lower(cpow(complex(x, 0), complex(y, 0))) : real;
}
