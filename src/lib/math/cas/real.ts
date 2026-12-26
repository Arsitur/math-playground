/** The built-in functions of real numbers, for checking. NaN where they are not defined. */

export function gamma(x: number): number {
  if (Number.isInteger(x)) {
    if (x <= 0) return NaN;
    if (x < 171) {
      let f = 1;
      for (let k = 2; k < x; k++) f *= k;
      return f;
    }
  }
  if (x < 0.5) return Math.PI / (Math.sin(Math.PI * x) * gamma(1 - x));
  const t = x + 6.5;
  let sum = LANCZOS[0];
  for (let i = 1; i < LANCZOS.length; i++) sum += LANCZOS[i] / (x - 1 + i);
  return Math.sqrt(2 * Math.PI) * t ** (x - 0.5) * Math.exp(-t) * sum;
}
const LANCZOS = [
  0.9999999999998099, 676.5203681218851, -1259.1392167224028, 771.3234287776531,
  -176.6150291621406, 12.507343278686905, -0.13857109526572012, 9.984369578019572e-6,
  1.5056327351493116e-7
];

export function erf(x: number): number {
  if (x < 0) return -erf(-x);
  if (x > 6) return 1;
  if (x < 2.5) {
    let term = x;
    let sum = x;
    for (let n = 1; Math.abs(term) > 1e-17 * sum; n++) {
      term *= (-x * x) / n;
      sum += term / (2 * n + 1);
    }
    return (2 / Math.sqrt(Math.PI)) * sum;
  }
  // continued fraction of the tail, from the inside out
  let tail = 0;
  for (let k = 60; k > 0; k--) tail = k / 2 / (x + tail);
  return 1 - Math.exp(-x * x) / (Math.sqrt(Math.PI) * (x + tail));
}

const hcf = (a: number, b: number): number => {
  if (!Number.isInteger(a) || !Number.isInteger(b)) return NaN;
  [a, b] = [Math.abs(a), Math.abs(b)];
  while (b) [a, b] = [b, a % b];
  return a;
};
const isPrime = (n: number): number => {
  if (!Number.isInteger(n) || n < 2) return 0;
  for (let k = 2; k * k <= n; k++) if (n % k === 0) return 0;
  return 1;
};
const choose = (n: number, k: number): number => {
  if (!Number.isInteger(k)) return gamma(n + 1) / (gamma(k + 1) * gamma(n - k + 1));
  if (k < 0) return 0;
  let c = 1;
  for (let i = 1; i <= k; i++) c *= (n - k + i) / i;
  return c;
};
const gauss = (x: number, m = 0, s = 1): number =>
  Math.exp(-(((x - m) / s) ** 2) / 2) / (s * Math.sqrt(2 * Math.PI));
const gausscdf = (x: number, m = 0, s = 1): number =>
  (1 + erf((x - m) / (s * Math.SQRT2))) / 2;
const sigmoid = (x: number): number => 1 / (1 + Math.exp(-x));
const softplus = (x: number): number =>
  x > 0 ? x + Math.log1p(Math.exp(-x)) : Math.log1p(Math.exp(x));
const ln = (x: number): number => (x < 0 ? NaN : Math.log(x));

export const REAL: Readonly<Record<string, (...args: number[]) => number>> = {
  ln,
  log: (x, base = 10) => ln(x) / ln(base),
  abs: Math.abs,
  sign: Math.sign,
  floor: Math.floor,
  ceil: Math.ceil,
  round: (x, digits = 0) => Math.round(x * 10 ** digits) / 10 ** digits,
  gcd: hcf,
  lcm: (a, b) => (a && b ? Math.abs(a * b) / hcf(a, b) : 0),
  clamp: (x, a, b) => Math.min(Math.max(x, a), b),
  isprime: isPrime,
  gamma,
  fact: (x) => gamma(x + 1),
  mod: (a, b) => a - b * Math.floor(a / b),
  erf,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  cot: (x) => 1 / Math.tan(x),
  sec: (x) => 1 / Math.cos(x),
  csc: (x) => 1 / Math.sin(x),
  arcsin: Math.asin,
  arccos: Math.acos,
  arctan: (y, x) => (x === undefined ? Math.atan(y) : Math.atan2(y, x)),
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  coth: (x) => 1 / Math.tanh(x),
  sech: (x) => 1 / Math.cosh(x),
  csch: (x) => 1 / Math.sinh(x),
  arcsinh: Math.asinh,
  arccosh: Math.acosh,
  arctanh: Math.atanh,
  max: Math.max,
  min: Math.min,
  choose,
  gauss,
  gausscdf,
  binom: (k, n, p) => choose(n, k) * p ** k * (1 - p) ** (n - k),
  poisson: (k, m) => (m ** k * Math.exp(-m)) / gamma(k + 1),
  relu: (x) => Math.max(0, x),
  sigmoid,
  softplus,
  gelu: (x) => x * gausscdf(x),
  step: (x) => (x >= 0 ? 1 : 0),
  re: (x) => x,
  im: () => 0,
  conj: (x) => x,
  arg: (x) => (x < 0 ? Math.PI : 0)
};
