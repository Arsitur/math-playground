/**
 * Arithmetic and functions on complex numbers.
 *
 * Inverse functions use the usual branch cuts (the ones of C99 and Python), written so that they
 * stay accurate close to the cuts.
 */

import { complex, type Complex, type Value } from '../value';
import { angleOf, turnedBy } from './angle';

export const ONE = complex(1, 0);
export const I = complex(0, 1);

/**
 * Rounding leaves crumbs: e^(iπ) is -1 + 1.2e-16 i in floating point. A part this small compared
 * with the whole number carries no information.
 */
const CRUMB = 1e-15;

/** A plain number when there is no imaginary part to speak of. */
export function lower(z: Complex): Value {
  if (z.im === 0) return z.re;
  if (z.re !== z.re || z.im !== z.im) return NaN;
  const size = Math.max(Math.abs(z.re), Math.abs(z.im));
  if (Math.abs(z.im) <= CRUMB * size) return z.re;
  return Math.abs(z.re) <= CRUMB * size && z.re !== 0 ? complex(0, z.im) : z;
}

export const cabs = (z: Complex): number => Math.hypot(z.re, z.im);
export const carg = (z: Complex): number => angleOf(z.im, z.re);
export const conj = (z: Complex): Complex => complex(z.re, -z.im);
export const cneg = (z: Complex): Complex => complex(-z.re, -z.im);
export const cadd = (a: Complex, b: Complex): Complex => complex(a.re + b.re, a.im + b.im);
export const csub = (a: Complex, b: Complex): Complex => complex(a.re - b.re, a.im - b.im);
export const cscale = (a: Complex, k: number): Complex => complex(a.re * k, a.im * k);

export const cmul = (a: Complex, b: Complex): Complex =>
  complex(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);

/** Smith's method: no overflow when the parts are large. */
export function cdiv(a: Complex, b: Complex): Complex {
  if (b.re === 0 && b.im === 0) {
    // like 1/0 for real numbers: infinitely large, unless the top is zero too
    return a.re === 0 && a.im === 0 ? complex(NaN, NaN) : complex(Infinity, 0);
  }
  if (Math.abs(b.re) >= Math.abs(b.im)) {
    const r = b.im / b.re;
    const d = b.re + b.im * r;
    return complex((a.re + a.im * r) / d, (a.im - a.re * r) / d);
  }
  const r = b.re / b.im;
  const d = b.re * r + b.im;
  return complex((a.re * r + a.im) / d, (a.im * r - a.re) / d);
}

/**
 * cos and sin of an angle that has itself been rounded. When the angle is as good as a multiple of
 * π/2, the answer is exactly 0: what is left is the rounding of π.
 */
export function turn(angle: number): [cos: number, sin: number] {
  const noise = turnedBy(angle);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  if (Math.abs(s) <= noise && angle !== 0) return [Math.sign(c), 0];
  if (Math.abs(c) <= noise) return [0, Math.sign(s)];
  return [c, s];
}

export function cexp(z: Complex): Complex {
  const m = Math.exp(z.re);
  if (z.im === 0) return complex(m, 0);
  if (m === 0) return complex(0, 0);
  const [c, s] = turn(z.im);
  // an exact zero stays zero even when the size has overflowed to infinity
  return complex(c === 0 ? 0 : m * c, s === 0 ? 0 : m * s);
}

export function cln(z: Complex): Complex {
  const a = Math.abs(z.re);
  const b = Math.abs(z.im);
  const big = Math.max(a, b);
  const small = Math.min(a, b);
  // near the unit circle ln|z| is tiny: work it out from |z|² - 1 without losing digits
  const re =
    big > 0.5 && big < 2
      ? 0.5 * Math.log1p((big - 1) * (big + 1) + small * small)
      : Math.log(Math.hypot(a, b));
  return complex(re, carg(z));
}

export function csqrt(z: Complex): Complex {
  if (z.re === 0 && z.im === 0) return complex(0, 0);
  const m = Math.sqrt((Math.abs(z.re) + Math.hypot(z.re, z.im)) / 2);
  const other = Math.abs(z.im) / (2 * m);
  const re = z.re >= 0 ? m : other;
  const im = z.re >= 0 ? other : m;
  // -0 is the lower side of the cut; the inverse functions below rely on it
  return complex(re, z.im < 0 || Object.is(z.im, -0) ? -im : im);
}

/** Whole powers by repeated squaring, so that i² is exactly -1. */
export function cpowInt(z: Complex, n: number): Complex {
  let left = Math.abs(n);
  let base = z;
  let out = ONE;
  while (left > 0) {
    if (left % 2 === 1) out = cmul(out, base);
    left = Math.floor(left / 2);
    if (left > 0) base = cmul(base, base);
  }
  return n < 0 ? cdiv(ONE, out) : out;
}

export function cpow(a: Complex, b: Complex): Complex {
  if (b.im === 0) {
    if (Number.isInteger(b.re) && Math.abs(b.re) <= 1024) return cpowInt(a, b.re);
    if (b.re === 0.5) return csqrt(a);
  }
  if (a.re === 0 && a.im === 0) {
    if (b.re > 0) return complex(0, 0);
    return b.re < 0 && b.im === 0 ? complex(Infinity, 0) : complex(NaN, NaN);
  }
  // e is written as a number, so ln e has to be exactly 1 for e^(iπ) to come out as -1
  const ln = a.im === 0 && a.re === Math.E ? ONE : cln(a);
  return cexp(cmul(b, ln));
}

export function csin(z: Complex): Complex {
  const [c, s] = turn(z.re);
  return complex(s * Math.cosh(z.im), c * Math.sinh(z.im));
}

export function ccos(z: Complex): Complex {
  const [c, s] = turn(z.re);
  return complex(c * Math.cosh(z.im), -s * Math.sinh(z.im));
}

export function ctan(z: Complex): Complex {
  // far from the real axis sin and cos overflow while their ratio settles on ±i
  if (Math.abs(z.im) > 20) {
    const [c, s] = turn(z.re);
    const tiny = 4 * Math.exp(-2 * Math.abs(z.im));
    return complex(s * c * tiny, Math.sign(z.im));
  }
  return cdiv(csin(z), ccos(z));
}

/** Multiplying by i turns the circular functions into the hyperbolic ones. */
const timesI = (z: Complex): Complex => complex(-z.im, z.re);
const overI = (z: Complex): Complex => complex(z.im, -z.re);

export const csinh = (z: Complex): Complex => overI(csin(timesI(z)));
export const ccosh = (z: Complex): Complex => ccos(timesI(z));
export const ctanh = (z: Complex): Complex => overI(ctan(timesI(z)));

export function casinh(z: Complex): Complex {
  // Kahan: products of square roots instead of a square root of a product
  const p = csqrt(complex(1 - z.im, z.re));
  const q = csqrt(complex(1 + z.im, -z.re));
  return complex(
    Math.asinh(p.im * q.re - p.re * q.im) || 0,
    Math.atan2(z.im, p.re * q.re - p.im * q.im)
  );
}

export const casin = (z: Complex): Complex => overI(casinh(timesI(z)));

export function cacos(z: Complex): Complex {
  const p = csqrt(complex(1 - z.re, -z.im));
  const q = csqrt(complex(1 + z.re, z.im));
  return complex(2 * Math.atan2(p.re, q.re), Math.asinh(q.re * p.im - q.im * p.re));
}

export function cacosh(z: Complex): Complex {
  const p = csqrt(complex(z.re - 1, z.im));
  const q = csqrt(complex(z.re + 1, z.im));
  return complex(Math.asinh(p.re * q.re + p.im * q.im), 2 * Math.atan2(p.im, q.re));
}

export function catanh(z: Complex): Complex {
  if (z.im === 0 && Math.abs(z.re) === 1) return complex(z.re * Infinity, 0);
  // odd function: work with a positive real part, where the logarithm loses nothing
  const side = z.re < 0 ? -1 : 1;
  const x = Math.abs(z.re);
  const y = side * z.im;
  const re = 0.25 * Math.log1p((4 * x) / ((1 - x) * (1 - x) + y * y));
  const im = 0.5 * Math.atan2(2 * y, (1 - x) * (1 + x) - y * y);
  // on the cuts (real numbers beyond ±1) take the value from above
  return complex(side * re, z.im === 0 && x > 1 ? Math.PI / 2 : side * im);
}

export const catan = (z: Complex): Complex => overI(catanh(timesI(z)));
