/**
 * The functions of numbers, for numbers only.
 *
 * This is the hot path: graphs and sums call these directly, thousands of times per frame.
 * Undefined is NaN.
 */

import { nthRoot } from '../power';
import {
  binom,
  choose,
  erf,
  gamma,
  gauss,
  gausscdf,
  gcd,
  isPrime,
  lcm,
  poisson
} from '../special';

/**
 * How far an angle is off, relative to its size, after π has been rounded and multiplied by
 * something. A sine smaller than that is 0: sin(π) is 0 and not 1.2 · 10⁻¹⁶.
 */
const OFF = 4.5e-16;

function sin(x: number): number {
  const y = Math.sin(x);
  return Math.abs(y) <= OFF * Math.abs(x) ? 0 : y;
}

function cos(x: number): number {
  const y = Math.cos(x);
  return Math.abs(y) <= OFF * Math.abs(x) ? 0 : y;
}

/** Infinite at the poles, the way 1/0 is. */
function tan(x: number): number {
  const y = Math.tan(x);
  const off = OFF * Math.abs(x);
  if (Math.abs(y) <= off) return 0;
  return Math.abs(y) * off >= 1 ? Math.sign(y) * Infinity : y;
}

/** 0 has no sign here: 1/(-0) is infinity too. */
const over = (x: number): number => (x === 0 ? Infinity : 1 / x);

/** A cosine that rounding has pushed to 1.0000000000000002 still belongs to an angle. */
const cosine = (x: number): number =>
  Math.abs(x) > 1 && Math.abs(x) <= 1 + 1e-15 ? Math.sign(x) : x;

/** The nearest whole number when only rounding keeps `x` from being it: 0.29 · 100 is 29. */
const settled = (x: number): number => {
  const n = Math.round(x);
  return Math.abs(x - n) <= 4 * Number.EPSILON * Math.abs(x) ? n : x;
};

export function logarithm(x: number, base = 10): number {
  if (base === 10) return Math.log10(x);
  if (base === 2) return Math.log2(x);
  if (base === Math.E) return Math.log(x);
  if (!(base > 0) || base === 1) return NaN;
  const y = Math.log(x) / Math.log(base);
  const n = Math.round(y);
  // log_3(243) is 5, not 4.999999999999999
  return Math.abs(y - n) <= 1e-13 * Math.abs(n) && base ** n === x ? n : y;
}

/** Halves go away from zero, and 2.675 counts as the decimal it was written as. */
function round(x: number, digits = 0): number {
  if (!Number.isFinite(x) || !Number.isInteger(digits)) return Number.isFinite(x) ? NaN : x;
  if (Math.abs(digits) > 300) return digits > 0 ? x : 0;
  const unit = 10 ** Math.abs(digits);
  const scaled = Math.abs(digits < 0 ? x / unit : x * unit);
  // beyond 2^52 there is nothing behind the point
  if (!(scaled < 2 ** 52)) return x;
  // 1.005 · 100 is 100.49999999999999, and its first 15 digits are 100.5. Writing them out is
  // slow, and makes a difference only next to a half.
  const isHalf = Math.abs(scaled - Math.floor(scaled) - 0.5) <= 1e-14 * scaled;
  const n = Math.round(isHalf && scaled < 1e15 ? Number(scaled.toPrecision(15)) : scaled);
  const size = digits < 0 ? n * unit : n / unit;
  return x < 0 && size !== 0 ? -size : size;
}

const sigmoid = (x: number): number => {
  if (x >= 0) return 1 / (1 + Math.exp(-x));
  const y = Math.exp(x);
  return y / (1 + y);
};

export const real: Record<string, (...xs: number[]) => number> = {
  sqrt: Math.sqrt,
  cbrt: Math.cbrt,
  root: nthRoot,
  exp: Math.exp,
  ln: Math.log,
  log: logarithm,
  abs: Math.abs,
  sign: (x) => Math.sign(x) + 0,
  floor: (x) => Math.floor(settled(x)) + 0,
  ceil: (x) => Math.ceil(settled(x)) + 0,
  round,
  gcd,
  lcm,
  clamp: (x, a, b) => Math.min(Math.max(x, Math.min(a, b)), Math.max(a, b)),
  isprime: (x) => (x === x ? Number(isPrime(x)) : NaN),
  gamma,
  erf,

  sin,
  cos,
  tan,
  cot: (x) => over(tan(x)),
  sec: (x) => over(cos(x)),
  csc: (x) => over(sin(x)),
  arcsin: (x) => Math.asin(cosine(x)),
  arccos: (x) => Math.acos(cosine(x)),
  arctan: (y, x) => (x === undefined ? Math.atan(y) : Math.atan2(y, x)),
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  arcsinh: Math.asinh,
  arccosh: Math.acosh,
  arctanh: Math.atanh,

  choose,
  gauss,
  gausscdf,
  binom,
  poisson,

  relu: (x) => Math.max(0, x),
  sigmoid,
  softplus: (x) => Math.max(0, x) + Math.log1p(Math.exp(-Math.abs(x))),
  gelu: (x) => (x === -Infinity ? 0 : x * gausscdf(x)),
  step: (x) => (x === x ? Number(x >= 0) : NaN),

  re: (x) => x,
  im: (x) => (x === x ? 0 : NaN),
  conj: (x) => x,
  arg: (x) => (x < 0 ? Math.PI : x >= 0 ? 0 : NaN)
};
