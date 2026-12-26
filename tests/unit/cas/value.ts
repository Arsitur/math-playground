/**
 * What a tree is worth, worked out as directly as possible: no simplifying, nothing shared with the
 * code under test. Undefined is NaN, 1/0 is Infinity.
 */

import { flatName, type CmpOp, type Node } from '../../../src/lib/math/ast';

export type Env = Readonly<Record<string, number>>;

const REAL: Readonly<Record<string, (...xs: number[]) => number>> = {
  sqrt: Math.sqrt,
  cbrt: Math.cbrt,
  root: (x, n) => (x < 0 && n % 2 ? -((-x) ** (1 / n)) : x ** (1 / n)),
  exp: Math.exp,
  ln: Math.log,
  log: (x, b = 10) => Math.log(x) / Math.log(b),
  abs: Math.abs,
  sign: Math.sign,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  cot: (x) => 1 / Math.tan(x),
  sec: (x) => 1 / Math.cos(x),
  csc: (x) => 1 / Math.sin(x),
  arcsin: Math.asin,
  arccos: Math.acos,
  arctan: (y, x = 1) => Math.atan2(y, x),
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  coth: (x) => 1 / Math.tanh(x),
  sech: (x) => 1 / Math.cosh(x),
  csch: (x) => 1 / Math.sinh(x),
  arcsinh: Math.asinh,
  arccosh: Math.acosh,
  arctanh: Math.atanh,
  sigmoid: (x) => 1 / (1 + Math.exp(-x)),
  relu: (x) => Math.max(0, x),
  softplus: (x) => Math.log(1 + Math.exp(x)),
  step: (x) => (x >= 0 ? 1 : 0),
  gelu: (x) => x * below(x),
  gauss: (x, m = 0, s = 1) => bell((x - m) / s) / s,
  gausscdf: (x, m = 0, s = 1) => below((x - m) / s),
  erf: (x) => 2 * below(x * Math.SQRT2) - 1,
  clamp: (x, a, b) => Math.min(Math.max(x, a), b),
  min: Math.min,
  max: Math.max
};

const bell = (x: number): number => Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);
const below = (x: number): number => 0.5 + area(bell, 0, x);

const HOLDS: Readonly<Partial<Record<CmpOp, (a: number, b: number) => boolean>>> = {
  '=': (a, b) => a === b,
  '!=': (a, b) => a !== b,
  '<': (a, b) => a < b,
  '<=': (a, b) => a <= b,
  '>': (a, b) => a > b,
  '>=': (a, b) => a >= b
};

export function valueAt(n: Node, env: Env = {}): number {
  const at = (k: Node, more?: Env): number => valueAt(k, more ? { ...env, ...more } : env);
  switch (n.k) {
    case 'num':
      return n.v;
    case 'sym':
    case 'index': {
      const name = flatName(n) ?? '';
      if (name in env) return env[name];
      return { pi: Math.PI, tau: 2 * Math.PI, e: Math.E, infinity: Infinity }[name] ?? NaN;
    }
    case 'neg':
      return -at(n.a);
    case 'bin':
      return two(n.op, at(n.a), at(n.b), n.b);
    case 'fact':
      return factorial(at(n.a));
    case 'bars':
      return Math.abs(at(n.a));
    case 'call': {
      const name = flatName(n.f) ?? '';
      // f(x) with a name that has a value is a product after all
      if (name in env) return env[name] * at(n.args[0]);
      return REAL[name]?.(...n.args.map((a) => at(a))) ?? NaN;
    }
    case 'big': {
      if (n.v === undefined || !n.from || !n.to) return NaN;
      let total = n.op === 'sum' ? 0 : 1;
      for (let k = at(n.from); k <= at(n.to); k++) {
        const term = at(n.body, { [n.v]: k });
        total = n.op === 'sum' ? total + term : total * term;
      }
      return total;
    }
    case 'int':
      return n.from && n.to ? area((t) => at(n.body, { [n.v]: t }), at(n.from), at(n.to)) : NaN;
    case 'deriv':
      return slope((t) => at(n.body, { [n.v]: t }), env[n.v]);
    case 'cases': {
      const row = n.rows.find((r) => !r.when || isTrue(r.when, env));
      return row ? at(row.value) : NaN;
    }
    case 'when':
      return isTrue(n.cond, env) ? at(n.body) : NaN;
    default:
      return NaN;
  }
}

function two(op: string, a: number, b: number, typed: Node): number {
  switch (op) {
    case '+':
      return a + b;
    case '-':
      return a - b;
    case '/':
      return a / b;
    case 'mod':
      return a - b * Math.floor(a / b);
    case '^':
      return a < 0 ? powerOfNegative(a, b, typed) : a ** b;
    default:
      return a * b;
  }
}

/** (-8)^(1/3) is -2: written as a fraction with an odd number below, there is a real root. */
function powerOfNegative(a: number, b: number, typed: Node): number {
  if (typed.k === 'neg') return 1 / powerOfNegative(a, -b, typed.a);
  if (typed.k !== 'bin' || typed.op !== '/' || typed.a.k !== 'num' || typed.b.k !== 'num') return a ** b;
  if (typed.b.v % 2 !== 1) return a ** b;
  return (typed.a.v % 2 ? -1 : 1) * (-a) ** b;
}

function factorial(x: number): number {
  if (!Number.isInteger(x) || x < 0) return NaN;
  return x < 2 ? 1 : x * factorial(x - 1);
}

function isTrue(n: Node, env: Env): boolean {
  if (n.k === 'logic') {
    if (n.op === 'not') return !isTrue(n.items[0], env);
    const items = n.items.map((x) => isTrue(x, env));
    return n.op === 'and' ? items.every(Boolean) : items.some(Boolean);
  }
  if (n.k !== 'cmp') return false;
  return n.ops.every((op, i) => HOLDS[op]?.(valueAt(n.items[i], env), valueAt(n.items[i + 1], env)));
}

/**
 * By nudging, less and less: of the slopes found on the way, the two that agree best are right.
 * NaN where no two of them agree, because the curve wiggles or jumps too much there.
 */
function slope(f: (t: number) => number, x: number): number {
  const all = [1e-2, 1e-3, 1e-4, 1e-5, 1e-6, 1e-7].map(
    (h) => (8 * (f(x + h) - f(x - h)) - (f(x + 2 * h) - f(x - 2 * h))) / (12 * h)
  );
  let [best, least] = [NaN, Infinity];
  for (let i = 1; i < all.length; i++) {
    const off = Math.abs(all[i] - all[i - 1]);
    if (off < least) [best, least] = [all[i], off];
  }
  return least <= 1e-5 * Math.max(1, Math.abs(best)) ? best : NaN;
}

/** Simpson's rule, the ends moved in a little in case nothing is defined right there. */
function area(f: (t: number) => number, a: number, b: number): number {
  const count = 2000;
  const h = (b - a) / count;
  const at = (i: number): number => {
    const y = f(a + i * h);
    return Number.isFinite(y) ? y : f(a + i * h + (i ? -1e-9 : 1e-9) * h);
  };
  let total = at(0) + at(count);
  for (let i = 1; i < count; i++) total += (i % 2 ? 4 : 2) * at(i);
  return (total * h) / 3;
}
