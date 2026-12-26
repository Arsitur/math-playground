/**
 * Functions of numbers, sent through everything that is made of numbers: vectors and matrices
 * entry by entry, lists member by member, functions pointwise. Complex numbers where there is a
 * version for them.
 */

import type { Name } from '../../names';
import {
  complex,
  isComplex,
  isFn,
  isList,
  isMatrix,
  isVector,
  MathError,
  matrix,
  vector,
  type Complex,
  type FnValue,
  type Matrix,
  type Value,
  type Vector
} from '../../value';
import {
  cabs,
  cacos,
  cacosh,
  cadd,
  carg,
  casin,
  casinh,
  catan,
  catanh,
  ccos,
  ccosh,
  cdiv,
  cexp,
  cln,
  cneg,
  conj,
  cpow,
  cscale,
  csin,
  csinh,
  csqrt,
  ctan,
  ctanh,
  lower,
  ONE
} from '../complex';
import { cgamma } from '../special';
import { throughLists, type Args } from './args';
import { real } from './real';

type ComplexFn = (z: Complex, w?: Complex) => Complex | number;

const TEN = complex(10, 0);
const over = (z: Complex): Complex => cdiv(ONE, z);

const COMPLEX: Readonly<Record<string, ComplexFn>> = {
  sqrt: csqrt,
  cbrt: (z) => cpow(z, complex(1 / 3, 0)),
  root: (z, n = ONE) => cpow(z, over(n)),
  exp: cexp,
  ln: cln,
  log: (z, base = TEN) => cdiv(cln(z), cln(base)),
  abs: cabs,
  sign: (z) => cscale(z, 1 / cabs(z)),
  round: (z, digits) => {
    const to = digits?.re ?? 0;
    return complex(real.round(z.re, to), real.round(z.im, to));
  },
  gamma: cgamma,

  sin: csin,
  cos: ccos,
  tan: ctan,
  cot: (z) => over(ctan(z)),
  sec: (z) => over(ccos(z)),
  csc: (z) => over(csin(z)),
  arcsin: casin,
  arccos: cacos,
  arctan: (z, w) => (w ? NaN : catan(z)),
  sinh: csinh,
  cosh: ccosh,
  tanh: ctanh,
  coth: (z) => over(ctanh(z)),
  sech: (z) => over(ccosh(z)),
  csch: (z) => over(csinh(z)),
  arcsinh: casinh,
  arccosh: cacosh,
  arctanh: catanh,

  sigmoid: (z) => over(cadd(ONE, cexp(cneg(z)))),

  re: (z) => z.re,
  im: (z) => z.im,
  conj,
  arg: carg
};

export function each(a: Args): Value {
  const { info, all, ctx } = a;
  const f = real[info.name];
  if (all.every((x) => typeof x === 'number')) return ofNumbers(info.name, all, ctx.complex);
  return through(a, f, (xs) => {
    if (xs.every((x) => typeof x === 'number')) return ofNumbers(info.name, xs, ctx.complex);
    const odd = xs.findIndex((x) => typeof x !== 'number' && !isComplex(x));
    if (odd >= 0) return a.with(xs).wrong(odd, 'a number');
    const g = COMPLEX[info.name];
    if (!g) return a.with(xs).wrong(xs.findIndex(isComplex), 'a real number');
    return ofComplex(g, xs);
  });
}

function ofNumbers(name: string, xs: readonly number[], anywhere = false): Value {
  const y = real[name](...xs);
  // where real numbers have no answer complex ones may
  const none = anywhere && y !== y && xs.every((x) => x === x);
  return none && COMPLEX[name] ? ofComplex(COMPLEX[name], xs) : y;
}

function ofComplex(f: ComplexFn, xs: readonly Value[]): Value {
  const [z, w] = xs.map((x) => (isComplex(x) ? x : complex(x as number, 0)));
  const y = f(z, w);
  return typeof y === 'number' ? y : lower(y);
}

/**
 * Takes everything apart that has parts, all arguments in step: `f` gets the numbers in vectors
 * and matrices, `single` whatever cannot be taken apart.
 */
export function through(
  a: Args,
  f: (...xs: number[]) => number,
  single: (xs: readonly Value[]) => Value
): Value {
  const again = (xs: readonly Value[]) => through(a.with(xs), f, single);
  if (a.all.some(isFn)) return pointwise(a.all, again);
  if (a.all.some(isList)) return throughLists(a.all, again);
  const xs = a.all.map((x) => plain(x, a.info));
  return xs.some(hasEntries) ? entrywise(a.with(xs), f) : single(xs);
}

/**
 * Conditions count as 0 and 1, points as vectors. For `re`, `im`, `conj` and `arg` a vector in the
 * plane is as good as a complex number: entry by entry they would be pointless.
 */
function plain(x: Value, { group }: Name): Value {
  if (typeof x === 'boolean') return Number(x);
  if (typeof x !== 'object') return x;
  const v = x.t === 'shape' && x.k === 'point' ? vector(x.p) : x;
  if (!isVector(v)) return v;
  if (group === 'complex' && v.v.length === 2) return complex(v.v[0], v.v[1]);
  return v.v.length === 1 ? v.v[0] : v;
}

/** sin(f) is the function x ↦ sin(f(x)). */
function pointwise(args: readonly Value[], f: (args: readonly Value[]) => Value): FnValue {
  const { arity } = args.find(isFn)!;
  return {
    t: 'fn',
    arity,
    call: (...xs) => f(args.map((x) => (isFn(x) ? x.call(...xs) : x)))
  };
}

const hasEntries = (x: Value): x is Vector | Matrix => isVector(x) || isMatrix(x);
const sizeOf = (x: Vector | Matrix): string =>
  isVector(x) ? `a vector with ${x.v.length} entries` : `a ${x.rows} by ${x.cols} matrix`;

/** Vectors or matrices of the same size pair up, and a number goes with every entry. */
function entrywise(a: Args, f: (...xs: number[]) => number): Value {
  const first = a.all.find(hasEntries)!;
  const parts = a.all.map((x, i): number | readonly number[] => {
    if (typeof x === 'number') return x;
    if (!hasEntries(x)) return a.wrong(i, 'a real number');
    if (sizeOf(x) !== sizeOf(first)) {
      throw new MathError(
        `${a.info.name} pairs up entries, but these do not match: ` +
          `${sizeOf(first)} and ${sizeOf(x)}.`
      );
    }
    return isVector(x) ? x.v : x.d;
  });
  const entries = (isVector(first) ? first.v : first.d).map((_, i) =>
    f(...parts.map((x) => (typeof x === 'number' ? x : x[i])))
  );
  if (isVector(first)) return vector(entries, first.col);
  return matrix(first.rows, first.cols, entries);
}
