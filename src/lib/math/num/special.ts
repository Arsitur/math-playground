/**
 * Functions of numbers that JavaScript does not come with: gamma, erf, zeta, primes, chances.
 *
 * Outside its domain a function gives NaN, never an exception.
 */

import { complex, type Complex } from '../value';
import { cabs, cadd, cdiv, cexp, cln, cmul, cneg, cscale, csub, ONE } from './complex';

/** The nearest whole number when `x` is one up to rounding (2.9999999999999996), else NaN. */
export function whole(x: number): number {
  const n = Math.round(x);
  return Math.abs(x - n) <= 1e-9 * Math.max(1, Math.abs(n)) ? n : NaN;
}

/** sin(πx), exactly 0 at whole numbers however large. */
export function sinPi(x: number): number {
  const r = x % 2;
  if (r === 0 || r === 1 || r === -1) return 0;
  if (r === 0.5 || r === -1.5) return 1;
  if (r === -0.5 || r === 1.5) return -1;
  return Math.sin(Math.PI * r);
}

// ---------------------------------------------------------------------------------------------
// gamma and factorials
// ---------------------------------------------------------------------------------------------

/** 0! to 170!, each rounded once from the exact whole number. */
const FACTORIALS: readonly number[] = (() => {
  const out = [1];
  let f = 1n;
  for (let n = 1n; n <= 170n; n++) {
    f *= n;
    out.push(Number(f));
  }
  return out;
})();

/** Lanczos approximation, g = 607/128 (Godfrey's coefficients): about 1e-15. */
const LANCZOS_G = 607 / 128;
const LANCZOS = [
  0.99999999999999709182, 57.156235665862923517, -59.597960355475491248, 14.136097974741747174,
  -0.49191381609762019978, 0.33994649984811888699e-4, 0.46523628927048575665e-4,
  -0.98374475304879564677e-4, 0.15808870322491248884e-3, -0.21026444172410488319e-3,
  0.2174396181152126432e-3, -0.16431810653676389022e-3, 0.84418223983852743293e-4,
  -0.2619083840158140867e-4, 0.36899182659531627388e-5
];
const HALF_LN_TAU = 0.91893853320467274178;
const SQRT_TAU = 2.5066282746310005024;

/** Γ(x). Whole numbers are exact; NaN at the poles 0, -1, -2, … */
export function gamma(x: number): number {
  if (Number.isInteger(x)) {
    if (x <= 0) return NaN;
    return x <= 171 ? FACTORIALS[x - 1] : Infinity;
  }
  if (x < 0.5) {
    const s = sinPi(x) * gamma(1 - x);
    return Math.abs(s) === Infinity ? 0 : Math.PI / s;
  }
  if (x > 171.7) return x === x ? Infinity : NaN;
  const z = x - 1;
  let sum = LANCZOS[0];
  for (let k = 1; k < LANCZOS.length; k++) sum += LANCZOS[k] / (z + k);
  const t = z + LANCZOS_G + 0.5;
  // in two halves, because t^(z + 1/2) overflows before the product does
  const half = Math.pow(t, (z + 0.5) / 2);
  return SQRT_TAU * half * Math.exp(-t) * half * sum;
}

/** ln Γ(x) for x > 0, far beyond where Γ itself overflows. */
export function lnGamma(x: number): number {
  if (!(x > 0)) return x === 0 ? Infinity : NaN;
  if (x === 1 || x === 2) return 0;
  if (x < 100 && x > 1e-3) {
    const g = gamma(x);
    if (g > 0.1 && g < 1e300) return Math.log(g);
  }
  if (x < 12) return lnGamma(x + 1) - Math.log(x);
  const r = 1 / (x * x);
  const tail =
    (1 / 12 - r * (1 / 360 - r * (1 / 1260 - r * (1 / 1680 - r * (1 / 1188 - (r * 691) / 360360))))) /
    x;
  return (x - 0.5) * Math.log(x) - x + HALF_LN_TAU + tail;
}

/** x!, continued between the whole numbers: Γ(x + 1). */
export const factorial = (x: number): number => gamma(x + 1);

export function cgamma(z: Complex): Complex {
  if (z.im === 0) return complex(gamma(z.re), 0);
  if (z.re < 0.5) {
    // Γ(z) Γ(1 - z) = π / sin πz
    const s = csinPi(z);
    return cdiv(complex(Math.PI, 0), cmul(s, cgamma(csub(ONE, z))));
  }
  const w = csub(z, ONE);
  let sum = complex(LANCZOS[0], 0);
  for (let k = 1; k < LANCZOS.length; k++) {
    sum = cadd(sum, cdiv(complex(LANCZOS[k], 0), complex(w.re + k, w.im)));
  }
  const t = complex(w.re + LANCZOS_G + 0.5, w.im);
  const power = csub(cmul(complex(w.re + 0.5, w.im), cln(t)), t);
  return cscale(cmul(cexp(power), sum), SQRT_TAU);
}

function csinPi(z: Complex): Complex {
  const y = Math.PI * z.im;
  return complex(sinPi(z.re) * Math.cosh(y), sinPi(z.re + 0.5) * Math.sinh(y));
}

// ---------------------------------------------------------------------------------------------
// the bell curve
// ---------------------------------------------------------------------------------------------

const TWO_OVER_SQRT_PI = 1.1283791670955125739;

export function erf(x: number): number {
  const a = Math.abs(x);
  if (a >= 2) return a > 6 ? Math.sign(x) : Math.sign(x) * (1 - erfcTail(a));
  // this form of the series only adds positive terms, so nothing cancels
  let term = a;
  let sum = a;
  for (let n = 1; term > sum * 1e-17; n++) {
    term *= (2 * a * a) / (2 * n + 1);
    sum += term;
  }
  const y = TWO_OVER_SQRT_PI * Math.exp(-a * a) * sum;
  return x < 0 ? -y : y;
}

/** 1 - erf(x), accurate also where erf(x) is almost 1. */
export function erfc(x: number): number {
  if (x < 1) return 1 - erf(x);
  return x > 27.3 ? 0 : erfcTail(x);
}

/** Continued fraction, evaluated from the inside out. For x ≥ 1. */
function erfcTail(x: number): number {
  const terms = Math.ceil(12 + 190 / (x * x));
  let f = x;
  for (let k = terms; k > 0; k--) f = x + k / 2 / f;
  // x² rounds; its last bits matter once they are in an exponent
  const hi = Math.fround(x);
  const lo = x - hi;
  return (Math.exp(-hi * hi) * Math.exp(-lo * (x + hi))) / (f * Math.sqrt(Math.PI));
}

/** Height of the bell curve with middle `m` and spread `s`. */
export function gauss(x: number, m = 0, s = 1): number {
  if (!(s > 0)) return NaN;
  const z = (x - m) / s;
  return Math.exp(-0.5 * z * z) / (s * SQRT_TAU);
}

/** Area under the bell curve to the left of x. */
export function gausscdf(x: number, m = 0, s = 1): number {
  if (!(s > 0)) return NaN;
  return 0.5 * erfc((m - x) / (s * Math.SQRT2));
}

// ---------------------------------------------------------------------------------------------
// whole numbers
// ---------------------------------------------------------------------------------------------

export function gcd(a: number, b: number): number {
  let x = Math.abs(whole(a));
  let y = Math.abs(whole(b));
  if (!Number.isFinite(x) || !Number.isFinite(y)) return NaN;
  while (y > 0) [x, y] = [y, x % y];
  return x;
}

export function lcm(a: number, b: number): number {
  const g = gcd(a, b);
  return g === 0 ? 0 : (Math.abs(whole(a)) / g) * Math.abs(whole(b));
}

const SMALL_PRIMES = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37];

export function isPrime(x: number): boolean {
  const n = whole(x);
  if (!(n >= 2) || n > Number.MAX_SAFE_INTEGER) return false;
  for (const p of SMALL_PRIMES) if (n % p === 0) return n === p;
  if (n < 1369) return true;
  if (n < 1e7) {
    for (let d = 41; d * d <= n; d += 2) if (n % d === 0) return false;
    return true;
  }
  // Miller–Rabin with these bases is a proof for every n below 3.3e24, not a guess
  const big = BigInt(n);
  let odd = big - 1n;
  let twos = 0;
  while ((odd & 1n) === 0n) {
    odd >>= 1n;
    twos++;
  }
  for (const p of SMALL_PRIMES) {
    let r = powMod(BigInt(p), odd, big);
    if (r === 1n || r === big - 1n) continue;
    let passes = false;
    for (let k = 1; k < twos && !passes; k++) {
      r = (r * r) % big;
      passes = r === big - 1n;
    }
    if (!passes) return false;
  }
  return true;
}

function powMod(base: bigint, exponent: bigint, mod: bigint): bigint {
  let out = 1n;
  let b = base % mod;
  for (let e = exponent; e > 0n; e >>= 1n) {
    if ((e & 1n) === 1n) out = (out * b) % mod;
    b = (b * b) % mod;
  }
  return out;
}

/** Ways to pick k out of n. Also for n that is not whole, as in the binomial series. */
export function choose(n: number, k: number): number {
  const kk = whole(k);
  if (kk !== kk) {
    if (!Number.isFinite(k)) return NaN;
    return gamma(n + 1) / (gamma(k + 1) * gamma(n - k + 1));
  }
  if (kk < 0) return 0;
  const nn = whole(n);
  const exact = nn === nn;
  const top = exact ? nn : n;
  if (exact && nn >= 0 && kk > nn) return 0;
  // from the short side: 100 choose 98 is 100 choose 2
  const steps = exact && nn >= 0 ? Math.min(kk, nn - kk) : kk;
  if (steps > 5000) return Math.exp(lnGamma(n + 1) - lnGamma(k + 1) - lnGamma(n - k + 1));
  let out = 1;
  for (let j = 1; j <= steps; j++) out = (out * (top - steps + j)) / j;
  return exact && Math.abs(out) < Number.MAX_SAFE_INTEGER ? Math.round(out) : out;
}

/** Chance of exactly k successes in n tries that each succeed with chance p. */
export function binom(k: number, n: number, p: number): number {
  const nn = whole(n);
  const kk = whole(k);
  if (!(nn >= 0) || !(p >= 0 && p <= 1) || k !== k) return NaN;
  if (!(kk >= 0 && kk <= nn)) return 0;
  if (p === 0) return kk === 0 ? 1 : 0;
  if (p === 1) return kk === nn ? 1 : 0;
  if (nn <= 60) return choose(nn, kk) * Math.pow(p, kk) * Math.pow(1 - p, nn - kk);
  const ways = lnGamma(nn + 1) - lnGamma(kk + 1) - lnGamma(nn - kk + 1);
  return Math.exp(ways + kk * Math.log(p) + (nn - kk) * Math.log1p(-p));
}

/** Chance of exactly k events when m are expected. */
export function poisson(k: number, m: number): number {
  const kk = whole(k);
  if (!(m >= 0) || k !== k) return NaN;
  if (!(kk >= 0)) return 0;
  if (m === 0) return kk === 0 ? 1 : 0;
  if (kk <= 60 && m <= 100) return (Math.pow(m, kk) * Math.exp(-m)) / FACTORIALS[kk];
  return Math.exp(kk * Math.log(m) - m - lnGamma(kk + 1));
}

// ---------------------------------------------------------------------------------------------
// zeta
// ---------------------------------------------------------------------------------------------

/** B₂ₖ/(2k)!: the weights of the Euler–Maclaurin corrections. */
const EULER_MACLAURIN: readonly number[] = [
  1 / 6,
  -1 / 30,
  1 / 42,
  -1 / 30,
  5 / 66,
  -691 / 2730,
  7 / 6,
  -3617 / 510,
  43867 / 798,
  -174611 / 330,
  854513 / 138,
  -236364091 / 2730,
  8553103 / 6,
  -23749461029 / 870,
  8615841276005 / 14322
].map((b, i) => b / FACTORIALS[2 * (i + 1)]);

const LN_TAU = Math.log(2 * Math.PI);

/** How many terms to add by hand before the corrections for the rest shrink fast. */
const zetaTerms = (size: number): number => Math.ceil(10 + 0.7 * size);

/** ζ(s). Infinite at s = 1, exactly 0 at -2, -4, … */
export function zeta(s: number): number {
  if (s !== s) return NaN;
  if (s === 1) return Infinity;
  if (s > 60) return 1 + Math.pow(2, -s);
  if (s < 0) {
    const wave = sinPi(s / 2);
    if (wave === 0) return 0;
    // ζ(s) = 2 (2π)^(s-1) sin(πs/2) Γ(1-s) ζ(1-s)
    return 2 * wave * Math.exp((s - 1) * LN_TAU + lnGamma(1 - s)) * zeta(1 - s);
  }
  const n = zetaTerms(s);
  let sum = 0;
  for (let k = n - 1; k >= 1; k--) sum += Math.pow(k, -s);
  const edge = Math.pow(n, -s);
  let rest = edge / 2 + (edge * n) / (s - 1);
  let rising = s;
  let power = edge / n;
  for (let k = 0; k < EULER_MACLAURIN.length; k++) {
    rest += EULER_MACLAURIN[k] * rising * power;
    rising *= (s + 2 * k + 1) * (s + 2 * k + 2);
    power /= n * n;
  }
  return sum + rest;
}

export function czeta(s: Complex): Complex {
  if (s.im === 0) return complex(zeta(s.re), 0);
  if (s.re < 0) {
    const mirror = csub(ONE, s);
    // the sine grows like e^(π|t|/2) and Γ shrinks as fast: multiply them as exponents
    const factor = cexp(
      cadd(
        cadd(cscale(csub(s, ONE), LN_TAU), clnSinHalfPi(s)),
        clnGamma(mirror)
      )
    );
    return cscale(cmul(factor, czeta(mirror)), 2);
  }
  const n = zetaTerms(cabs(s));
  const minus = cneg(s);
  let sum = complex(0, 0);
  for (let k = n - 1; k >= 1; k--) sum = cadd(sum, cexp(cscale(minus, Math.log(k))));
  const edge = cexp(cscale(minus, Math.log(n)));
  let rest = cadd(cscale(edge, 0.5), cdiv(cscale(edge, n), csub(s, ONE)));
  let rising = cscale(cmul(s, edge), 1 / n);
  for (let k = 0; k < EULER_MACLAURIN.length; k++) {
    rest = cadd(rest, cscale(rising, EULER_MACLAURIN[k]));
    const step = cmul(complex(s.re + 2 * k + 1, s.im), complex(s.re + 2 * k + 2, s.im));
    rising = cscale(cmul(rising, step), 1 / (n * n));
  }
  return cadd(sum, rest);
}

/** ln Γ(z) for Re z > 0.5, up to a multiple of 2πi. */
function clnGamma(z: Complex): Complex {
  // climb to where Stirling's series is accurate
  let shift = complex(0, 0);
  let w = z;
  while (cabs(w) < 14) {
    shift = cadd(shift, cln(w));
    w = complex(w.re + 1, w.im);
  }
  const over = cdiv(ONE, w);
  const r = cmul(over, over);
  let tail = complex(-691 / 360360, 0);
  for (const c of [1 / 1188, -1 / 1680, 1 / 1260, -1 / 360, 1 / 12]) {
    tail = cadd(cmul(tail, r), complex(c, 0));
  }
  const main = csub(cmul(complex(w.re - 0.5, w.im), cln(w)), w);
  return csub(cadd(cadd(main, complex(HALF_LN_TAU, 0)), cmul(tail, over)), shift);
}

/** ln sin(πs/2) for Im s ≠ 0, up to a multiple of 2πi, without overflow far from the real axis. */
function clnSinHalfPi(s: Complex): Complex {
  const y = (Math.PI * s.im) / 2;
  const [c, d] = [sinPi((s.re + 1) / 2), sinPi(s.re / 2)];
  if (Math.abs(y) < 300) return cln(complex(d * Math.cosh(y), c * Math.sinh(y)));
  // sinh and cosh are both e^|y|/2 out here
  const angle = cln(complex(d, Math.sign(y) * c));
  return complex(angle.re + Math.abs(y) - Math.LN2, angle.im);
}
