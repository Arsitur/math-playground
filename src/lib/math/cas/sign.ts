/**
 * What can be said about the sign of an expression for every value of its names. "No" always means
 * "cannot promise": `positive(x)` is false and so is `positive(-x)`.
 */

import { baseOf, equal, exponentOf, factorsOf, isEven, small, type Add, type Ex, type Q } from './ex';
import { approximate } from './numeric';
import { constant } from './tree';

const POSITIVE = new Set(['cosh', 'sigmoid', 'softplus', 'gauss', 'gausscdf', 'sech']);
const NOT_NEGATIVE = new Set(['abs', 'arccos', 'arccosh', 'relu', 'step', 'isprime', 'norm']);
/** Real whatever goes in. */
const ALWAYS_REAL = new Set(['abs', 're', 'im', 'arg', 'norm']);

let assumed: ReadonlySet<string> = new Set();

/**
 * Works something out as if these names stood for positive numbers. The answer may be wrong for
 * negative ones, so it has to be checked.
 */
export function assumingPositive<T>(names: Iterable<string>, run: () => T): T {
  const before = assumed;
  assumed = new Set([...before, ...names]);
  try {
    return run();
  } finally {
    assumed = before;
  }
}

/** No imaginary unit anywhere it could matter. Names stand for real numbers. */
export function real(x: Ex): boolean {
  switch (x.t) {
    case 'q':
      return true;
    case 's':
      return x.name !== 'i';
    case '+':
      return x.terms.every(real);
    case '*':
      return x.fs.every(real);
    case '^':
      return real(x.b) && real(x.e);
    case 'f':
      return (ALWAYS_REAL.has(x.name) && !x.own) || x.args.every(real);
    case 'x':
      return x.kids.every(real);
  }
}

/** Greater than zero wherever it is defined. */
export function positive(x: Ex): boolean {
  switch (x.t) {
    case 'q':
      return x.n > 0n;
    case 's':
      return x.name === 'pi' || x.name === 'e' || x.name === 'infinity' || assumed.has(x.name);
    case '+':
      return (
        (x.terms.every(nonNegative) && x.terms.some(positive)) ||
        numericSign(x) > 0 ||
        isAboveZero(x) ||
        room(x) > 0
      );
    case '*':
      return (x.c.n > 0n && x.fs.every(positive)) || numericSign(x) > 0;
    case '^': {
      if (positive(x.b) && real(x.e)) return true;
      // a square is never negative, and one over it cannot be zero
      return x.e.t === 'q' && x.e.n < 0n && nonNegative(x);
    }
    case 'f':
      return (!x.own && POSITIVE.has(x.name) && x.args.every(real)) || numericSign(x) > 0;
    case 'x':
      return false;
  }
}

/** Zero or more wherever it is defined. */
export function nonNegative(x: Ex): boolean {
  switch (x.t) {
    case 'q':
      return x.n >= 0n;
    case 's':
      return positive(x);
    case '+':
      return x.terms.every(nonNegative) || numericSign(x) > 0 || isAboveZero(x) || room(x) >= 0;
    case '*':
      return (x.c.n >= 0n && x.fs.every(nonNegative)) || numericSign(x) > 0;
    case '^': {
      if (!real(x.b) || !real(x.e)) return false;
      if (x.e.t === 'q' && (x.e.n % 2n === 0n || x.e.d % 2n === 0n)) return true;
      return nonNegative(x.b);
    }
    case 'f':
      return (
        (!x.own && (NOT_NEGATIVE.has(x.name) || POSITIVE.has(x.name)) && x.args.every(real)) ||
        numericSign(x) > 0
      );
    case 'x':
      return x.node.k === 'bars' && x.scalar;
  }
}

/** Functions that never leave the space between -1 and 1. */
const BOUNDED = new Set(['sin', 'cos', 'tanh', 'erf', 'sign', 'sigmoid', 'gausscdf', 'step']);

/** What is left of the constant in 2 + sin x when everything else pulls down: 1. */
function room(x: Add): number {
  if (!real(x)) return NaN;
  let left = 0;
  for (const t of x.terms) {
    if (constant(t)) {
      left += approximate(t).v;
      continue;
    }
    const fs = factorsOf(t);
    const swinging = fs.filter((f) => !constant(f));
    const bounded = swinging.every((f) => {
      const [b, e] = [baseOf(f), exponentOf(f)];
      return b.t === 'f' && !b.own && BOUNDED.has(b.name) && (small(e) ?? 0) > 0;
    });
    if (!bounded) return NaN;
    left -= Math.abs(prodAll(fs.filter(constant)));
  }
  // 1 + cos x touches zero, and rounding must not turn that into a promise
  return Math.abs(left) < 1e-12 ? 0 : left;
}

/** a u^2 + b u + c for some real u, with a negative discriminant: x^2 + x + 1. */
function isAboveZero(x: Add): boolean {
  let [a, b, c] = [0, 0, 0];
  const moving = x.terms.filter((t) => !constant(t));
  if (moving.length > 2 || !real(x)) return false;
  const parts = moving.map((t) => {
    const fs = factorsOf(t);
    const front = prodAll(fs.filter(constant));
    return { front, u: fs.filter((f) => !constant(f)) };
  });
  const square = parts.find(({ u }) => u.length === 1 && isEven(exponentOf(u[0])));
  if (!square) return false;
  const base = baseOf(square.u[0]);
  const half = Number((exponentOf(square.u[0]) as Q).n) / 2;
  for (const { front, u } of parts) {
    if (u.length !== 1 || !equal(baseOf(u[0]), base)) return false;
    const e = small(exponentOf(u[0]));
    if (e === 2 * half) a = front;
    else if (e === half) b = front;
    else return false;
  }
  for (const t of x.terms) if (constant(t)) c += approximate(t).v;
  return a > 0 && 4 * a * c - b * b > 1e-9 * (4 * Math.abs(a * c) + b * b);
}
const prodAll = (fs: readonly Ex[]): number => fs.reduce((v, f) => v * approximate(f).v, 1);

/** The sign of something without names, worked out in decimals; 0 when it is too close to call. */
export function numericSign(x: Ex): number {
  if (!constant(x) || !real(x)) return 0;
  const { v, off } = approximate(x);
  return Math.abs(v) > 10 * off ? Math.sign(v) : 0;
}
