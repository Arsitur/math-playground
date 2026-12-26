/** What is known about the built-in functions: exact values, symmetries, and what undoes what. */

import {
  add,
  circleCos,
  div,
  facingUp,
  mul,
  negate,
  pow,
  scale,
  size,
  sqrt,
  sub,
  sumOf,
  prodOf
} from './algebra';
import {
  E,
  HALF,
  I,
  INF,
  MINUS,
  MINUS_INF,
  ONE,
  PI,
  TWO,
  ZERO,
  box,
  coefficient,
  equal,
  exponentOf,
  baseOf,
  func,
  isFn,
  isMinusOne,
  isOne,
  isQ,
  isScalar,
  isWhole,
  isZero,
  ofRat,
  q,
  small,
  termsOf,
  type Ex,
  type Q
} from './ex';
import { Undefined } from './fuel';
import { approximate } from './numeric';
import * as R from './rat';
import { nonNegative, positive, real } from './sign';
import { constant } from './tree';

/** A built-in function applied to something, in its simplest exact form. */
export function fn(name: string, ...args: Ex[]): Ex {
  const array = args.find((a) => a.t === 'x' && !a.scalar && ARRAYS.has(a.node.k));
  if (array?.t === 'x' && args.length === 1) {
    return box(array.node, array.kids.map((k) => fn(name, k)), false);
  }
  if (!args.every(isScalar)) return func(name, args);
  return RULES[name]?.(args[0], ...args.slice(1)) ?? func(name, args);
}
const ARRAYS = new Set(['vec', 'mat', 'list']);

/** A function nobody has defined; `primes` says how many times it has been differentiated. */
export const own = (name: string, args: readonly Ex[], primes = 0): Ex =>
  func(name, args, true, primes);

type Rule = (x: Ex, ...more: Ex[]) => Ex | null;

/** All terms negative: sin(-x - 1) is better written -sin(x + 1), but sin(1 - x) stays. */
const allNegative = (x: Ex): boolean => {
  const terms = termsOf(x);
  return terms.length > 0 && terms.every((t) => coefficient(t).n < 0n);
};
const odd = (name: string, x: Ex): Ex | null => {
  if (allNegative(x)) return negate(fn(name, negate(x)));
  const way = directionIn(x);
  if (!way) return null;
  const value = fn(name, div(x, way));
  return equal(value, div(x, way)) ? null : mul(way, value);
};
/** The part of 2a/|a| that is only ever 1 or -1. For an odd function it can wait outside. */
function directionIn(x: Ex): Ex | null {
  if (x.t !== '*') return null;
  for (const f of x.fs) {
    if (f.t !== '^' || !isMinusOne(f.e) || !isFn(f.b, 'abs')) continue;
    const way = div(f.b.args[0], f.b);
    if (constant(div(x, way))) return way;
  }
  return null;
}
const even = (name: string, x: Ex): Ex | null => {
  const up = allNegative(x) ? negate(x) : facingUp(x);
  return equal(up, x) ? null : fn(name, up);
};
const never = (): never => {
  throw new Undefined();
};
const isEndless = (x: Ex): boolean => equal(x, INF) || equal(x, MINUS_INF);

/** Splits `x + k pi/2` into x and k (0 to 3). */
function quarterTurns(x: Ex): { rest: Ex; k: number } | null {
  if (x.t !== '+') return null;
  const turn = x.terms.find((t) => t.t === '*' ? t.rest === PI.key : equal(t, PI));
  if (!turn) return null;
  const halves = R.times(coefficient(turn), { n: 2n, d: 1n });
  if (halves.d !== 1n) return null;
  return { rest: sub(x, turn), k: Number(((halves.n % 4n) + 4n) % 4n) };
}

function sin(x: Ex): Ex | null {
  if (isEndless(x)) never();
  const known = circleCos(sub(scale(HALF, PI), x));
  if (known) return known;
  if (isFn(x, 'arcsin')) return x.args[0];
  if (isFn(x, 'arccos')) return sqrt(sub(ONE, pow(x.args[0], TWO)));
  if (isFn(x, 'arctan') && x.args.length === 1) return div(x.args[0], hypot(x.args[0]));
  const turns = quarterTurns(x);
  if (turns) {
    const { rest, k } = turns;
    const base = k % 2 ? fn('cos', rest) : fn('sin', rest);
    return k > 1 ? negate(base) : base;
  }
  return odd('sin', x);
}

function cos(x: Ex): Ex | null {
  if (isEndless(x)) never();
  const known = circleCos(x);
  if (known) return known;
  if (isFn(x, 'arccos')) return x.args[0];
  if (isFn(x, 'arcsin')) return sqrt(sub(ONE, pow(x.args[0], TWO)));
  if (isFn(x, 'arctan') && x.args.length === 1) return pow(hypot(x.args[0]), MINUS);
  const turns = quarterTurns(x);
  if (turns) {
    const { rest, k } = turns;
    const base = k % 2 ? fn('sin', rest) : fn('cos', rest);
    return k === 1 || k === 2 ? negate(base) : base;
  }
  return even('cos', x);
}
const hypot = (x: Ex): Ex => sqrt(add(ONE, pow(x, TWO)));

/** tan, cot, sec and csc at the angles where sine and cosine are known. */
const quotient =
  (top: 'sin' | 'cos' | null, bottom: 'sin' | 'cos') =>
  (x: Ex): Ex | null => {
    if (isEndless(x)) never();
    const half = scale(HALF, PI);
    const c = circleCos(x);
    const h = c && circleCos(sub(half, x));
    if (!c || !h) return null;
    const at = { cos: c, sin: h };
    return div(top ? at[top] : ONE, at[bottom]);
  };

function tan(x: Ex): Ex | null {
  const known = quotient('sin', 'cos')(x);
  if (known) return known;
  if (isFn(x, 'arctan') && x.args.length === 1) return x.args[0];
  const turns = quarterTurns(x);
  if (turns && turns.k % 2 === 0) return fn('tan', turns.rest);
  return odd('tan', x);
}

/** Angles between 0 and a quarter turn, by the exact value of a function there. */
function angleOf(x: Ex, f: 'sin' | 'cos' | 'tan'): Ex | null {
  if (!constant(x)) return null;
  for (const [n, d] of [[0, 1], [1, 6], [1, 4], [1, 3], [1, 2]]) {
    if (f === 'tan' && d === 2) continue;
    const angle = scale(q(n, d), PI);
    if (equal(fn(f, angle), x)) return angle;
  }
  return null;
}

/** ln and log share everything but their base. `whole` is the log of the base itself. */
function logarithm(x: Ex, log: (x: Ex) => Ex, base: Ex): Ex | null {
  if (equal(x, base)) return ONE;
  if (equal(x, INF)) return INF;
  if (isZero(x)) never();
  if (x.t === 'q') {
    if (x.n < 0n) return null;
    if (isOne(x)) return ZERO;
    if (x.n < x.d) return negate(log(pow(x, MINUS)));
    const k = commonPower(x);
    return k > 1 ? scale(q(k), log(q(R.exactRoot(x.n, k)!, R.exactRoot(x.d, k)!, x.dec))) : null;
  }
  if (x.t === '^') {
    if (equal(x.b, base) && real(x.e)) return x.e;
    if (positive(x.b) && real(x.e)) return mul(x.e, log(x.b));
    if (x.e.t !== 'q' || !real(x.b)) return null;
    // x^2 is positive on both sides of zero, so the logarithm has to be of |x|
    return x.e.n % 2n === 0n ? scale(x.e, log(size(x.b))) : scale(x.e, log(x.b));
  }
  if (x.t === '*') {
    const out = x.fs.filter((f) => equal(baseOf(f), base) && real(exponentOf(f)));
    if (out.length === 0) return null;
    const left = prodOf([x.c, ...x.fs.filter((f) => !out.includes(f))]);
    return sumOf([...out.map(exponentOf), log(left)]);
  }
  return null;
}

/** The largest k with x = r^k for a fraction r. */
function commonPower(x: Q): number {
  let k = 0n;
  for (const part of [x.n, x.d]) for (const [, times] of R.factorWhole(part)) k = R.gcd(k, BigInt(times));
  return Number(k);
}

function log(x: Ex, base: Ex = q(10)): Ex | null {
  if (equal(base, E)) return fn('ln', x);
  if (isZero(base) || isOne(base)) never();
  if (isQ(x) && isQ(base) && x.n > 0n && base.n > 0n) {
    const ratio = powerBetween(x, base);
    if (ratio) return ratio;
  }
  return logarithm(x, (u) => fn('log', u, base), base) ?? func('log', [x, base]);
}

/** The fraction r with b^r = x, when there is one. */
function powerBetween(x: Q, b: Q): Ex | null {
  const primes = (a: Q): Map<bigint, number> =>
    new Map([
      ...R.factorWhole(a.n),
      ...R.factorWhole(a.d).map(([p, k]) => [p, -k] as [bigint, number])
    ]);
  const [top, bottom] = [primes(x), primes(b)];
  let ratio: Q | null = null;
  if (top.size === 0) return ZERO;
  if (top.size !== bottom.size) return null;
  for (const [p, k] of top) {
    const at = bottom.get(p);
    if (at === undefined) return null;
    const r = q(k, at);
    if (ratio && !equal(ratio, r)) return null;
    ratio = r;
  }
  return ratio;
}

/** Real and imaginary part, when they can be told apart by algebra alone. */
export function parts(x: Ex): [re: Ex, im: Ex] | null {
  if (real(x)) return [x, ZERO];
  if (equal(x, I)) return [ZERO, ONE];
  if (x.t === '+') {
    const all = x.terms.map(parts);
    if (all.some((p) => !p)) return null;
    return [sumOf(all.map((p) => p![0])), sumOf(all.map((p) => p![1]))];
  }
  if (x.t === '*') {
    let sofar: [Ex, Ex] = [x.c, ZERO];
    for (const f of x.fs) {
      const p = parts(f);
      if (!p) return null;
      sofar = timesComplex(sofar, p);
    }
    return sofar;
  }
  if (x.t === '^') {
    if (equal(x.b, E)) {
      const p = parts(x.e);
      if (!p) return null;
      const length = pow(E, p[0]);
      return [mul(length, fn('cos', p[1])), mul(length, fn('sin', p[1]))];
    }
    const k = small(x.e, 12);
    const p = k === null ? null : parts(x.b);
    if (!p || k === null) return null;
    let sofar: [Ex, Ex] = [ONE, ZERO];
    for (let i = 0; i < Math.abs(k); i++) sofar = timesComplex(sofar, p);
    if (k > 0) return sofar;
    const square = add(pow(sofar[0], TWO), pow(sofar[1], TWO));
    return [div(sofar[0], square), negate(div(sofar[1], square))];
  }
  return null;
}
const timesComplex = (a: [Ex, Ex], b: [Ex, Ex]): [Ex, Ex] => [
  sub(mul(a[0], b[0]), mul(a[1], b[1])),
  add(mul(a[0], b[1]), mul(a[1], b[0]))
];

function abs(x: Ex): Ex | null {
  if (isEndless(x)) return INF;
  if (real(x)) return size(x);
  const p = parts(x);
  return p && sqrt(add(pow(p[0], TWO), pow(p[1], TWO)));
}

/** A whole number for something constant, when rounding cannot have moved it across an edge. */
const step =
  (whole: (v: number) => number, exact: (x: Q) => bigint) =>
  (x: Ex): Ex | null => {
    if (isQ(x)) return q(exact(x));
    if (!constant(x) || !real(x)) return null;
    const { v, off } = approximate(x);
    const at = whole(v - 4 * off);
    return at === whole(v + 4 * off) && Number.isSafeInteger(at) ? q(at) : null;
  };
const floor = step(Math.floor, R.floor);

/** 5! as a number, 100! as it is. */
export function factorial(x: Ex): Ex | null {
  if (equal(x, INF)) return INF;
  const n = small(x);
  if (n === null) return null;
  if (n < 0) never();
  if (n > 20) return null;
  let f = 1n;
  for (let k = 2n; k <= BigInt(n); k++) f *= k;
  return q(f);
}

function gamma(x: Ex): Ex | null {
  if (isWhole(x)) return x.n <= 0n ? never() : fact(sub(x, ONE));
  if (!isQ(x) || x.d !== 2n || R.abs(x.n) > 40n) return null;
  // gamma(1/2) = sqrt(pi), and each step up multiplies
  let value: Ex = sqrt(PI);
  let at = HALF;
  while (R.compare(at, x) < 0) {
    value = mul(value, at);
    at = ofRat(R.plus(at, ONE));
  }
  while (R.compare(at, x) > 0) {
    at = ofRat(R.plus(at, MINUS));
    value = div(value, at);
  }
  return value;
}
const fact = (x: Ex): Ex => fn('fact', x);

function choose(n: Ex, k: Ex): Ex | null {
  const count = small(k, 300);
  if (count === null || !isWhole(n)) return null;
  if (count < 0) return ZERO;
  let c = 1n;
  for (let i = 0n; i < BigInt(count); i++) c = (c * (n.n - i)) / (i + 1n);
  return q(c);
}

/** The largest (or smallest) of constants whose order is beyond doubt; doubles are dropped. */
const extreme =
  (name: 'max' | 'min') =>
  (...xs: Ex[]): Ex | null => {
    const kept: Ex[] = [];
    for (const x of xs) {
      if (kept.some((k) => equal(k, x))) continue;
      const rival = kept.findIndex((k) => signOf(sub(x, k)) !== 0);
      if (rival < 0) kept.push(x);
      else if (signOf(sub(x, kept[rival])) > 0 === (name === 'max')) kept[rival] = x;
    }
    if (kept.length === 1) return kept[0];
    return kept.length < xs.length ? fn(name, ...kept) : null;
  };

/** 1, -1, or 0 when it depends (or when it is zero). */
export const signOf = (x: Ex): number => (positive(x) ? 1 : positive(negate(x)) ? -1 : 0);

const undoes =
  (name: string, when: (x: Ex) => Ex | null) =>
  (x: Ex): Ex | null =>
    isFn(x, name) && x.args.length === 1 ? when(x.args[0]) : null;
const same = (x: Ex): Ex => x;

/** Value at zero, at plus infinity, symmetry, and the function it undoes. */
const curve =
  (
    name: string,
    zero: Ex | null,
    end: Ex | null,
    symmetry: 'odd' | 'even' | null,
    ...undo: ((x: Ex) => Ex | null)[]
  ): Rule =>
  (x) => {
    if (isZero(x)) return zero;
    if (end && equal(x, INF)) return end;
    if (end && equal(x, MINUS_INF)) {
      return symmetry === 'odd' ? negate(end) : symmetry === 'even' ? end : ZERO;
    }
    for (const rule of undo) {
      const found = rule(x);
      if (found) return found;
    }
    return symmetry === 'odd' ? odd(name, x) : symmetry === 'even' ? even(name, x) : null;
  };

const RULES: Readonly<Record<string, Rule>> = {
  sin,
  cos,
  tan,
  cot: (x) => quotient('cos', 'sin')(x) ?? odd('cot', x),
  sec: (x) => quotient(null, 'cos')(x) ?? even('sec', x),
  csc: (x) => quotient(null, 'sin')(x) ?? odd('csc', x),
  arcsin: (x) => angleOf(x, 'sin') ?? odd('arcsin', x),
  arccos: (x) => {
    const angle = angleOf(x, 'cos');
    if (angle) return angle;
    const across = constant(x) && allNegative(x) ? angleOf(negate(x), 'cos') : null;
    return across && sub(PI, across);
  },
  arctan: (y, x) => {
    if (x) {
      if (signOf(x) > 0) return fn('arctan', div(y, x));
      return isZero(y) && signOf(x) < 0 ? PI : angleAt(y, x);
    }
    if (isEndless(y)) return scale(equal(y, INF) ? HALF : q(-1, 2), PI);
    return angleOf(y, 'tan') ?? odd('arctan', y);
  },
  sinh: curve(
    'sinh', ZERO, INF, 'odd',
    undoes('arcsinh', same),
    undoes('arccosh', (x) => sqrt(sub(pow(x, TWO), ONE)))
  ),
  cosh: curve('cosh', ONE, INF, 'even', undoes('arccosh', same), undoes('arcsinh', hypot)),
  tanh: curve('tanh', ZERO, ONE, 'odd', undoes('arctanh', same)),
  coth: (x) => (isZero(x) ? never() : curve('coth', null, ONE, 'odd')(x)),
  sech: curve('sech', ONE, ZERO, 'even'),
  csch: (x) => (isZero(x) ? never() : curve('csch', null, ZERO, 'odd')(x)),
  arcsinh: curve('arcsinh', ZERO, INF, 'odd', undoes('sinh', same)),
  arccosh: (x) => (isOne(x) ? ZERO : isFn(x, 'cosh') ? size(x.args[0]) : null),
  arctanh: curve('arctanh', ZERO, null, 'odd', undoes('tanh', same)),
  ln: (x) => logarithm(x, (u) => fn('ln', u), E),
  log,
  abs,
  sign: (x) => (isZero(x) ? ZERO : signOf(x) ? q(signOf(x)) : odd('sign', x)),
  floor,
  ceil: step(Math.ceil, (x) => -R.floor(R.minus(x))),
  round: (x, digits) => {
    // halves are left alone: whether they go up or to the even neighbour is not ours to decide
    if (digits || !isQ(x) || x.d === 2n) return null;
    return fn('floor', add(x, HALF));
  },
  gcd: (a, b) => (isWhole(a) && isWhole(b) ? q(R.gcd(a.n, b.n)) : null),
  lcm: (a, b) => (isWhole(a) && isWhole(b) ? q(R.lcm(a.n, b.n)) : null),
  mod: (a, b) => {
    if (!isQ(a) || !isQ(b)) return null;
    if (isZero(b)) never();
    return sub(a, mul(b, q(R.floor(R.over(a, b)))));
  },
  clamp: (x, a, b) => {
    if (!constant(x) || !constant(a) || !constant(b)) return null;
    return fn('min', fn('max', x, a), b);
  },
  max: extreme('max'),
  min: extreme('min'),
  gamma,
  fact: factorial,
  choose,
  binom: (k, n, p) => {
    const [hits, tries] = [small(k, 60), small(n, 60)];
    if (hits === null || tries === null || !isQ(p)) return null;
    return mul(fn('choose', n, k), pow(p, k), pow(sub(ONE, p), sub(n, k)));
  },
  erf: curve('erf', ZERO, ONE, 'odd'),
  sigmoid: curve('sigmoid', HALF, ONE, null),
  softplus: curve('softplus', fn0('ln', TWO), INF, null),
  gelu: curve('gelu', ZERO, INF, null),
  gauss: (x, m, s) =>
    // the top of the bell
    equal(x, m ?? ZERO) ? pow(mul(s ?? ONE, sqrt(scale(TWO, PI))), MINUS) : null,
  gausscdf: (x, m, s) => {
    if (m || s) return equal(x, m) ? HALF : null;
    return curve('gausscdf', HALF, ONE, null)(x);
  },
  relu: (x) => (nonNegative(x) ? x : signOf(x) < 0 ? ZERO : null),
  step: (x) => (nonNegative(x) ? ONE : signOf(x) < 0 ? ZERO : null),
  re: (x) => parts(x)?.[0] ?? null,
  im: (x) => parts(x)?.[1] ?? null,
  conj: (x) => {
    const p = parts(x);
    return p && sub(p[0], mul(I, p[1]));
  },
  arg: (x) => {
    const p = parts(x);
    if (!p) return null;
    if (isZero(p[1])) return signOf(p[0]) > 0 ? ZERO : signOf(p[0]) < 0 ? PI : null;
    return constant(x) ? angleAt(p[1], p[0]) : null;
  }
};

/** Values needed while the table itself is being built. */
function fn0(name: string, x: Ex): Ex {
  return func(name, [x]);
}

/** The direction of a fixed point, as an exact angle. */
function angleAt(y: Ex, x: Ex): Ex | null {
  const [up, right] = [signOf(y), signOf(x)];
  if (isZero(x)) return up ? scale(q(up, 2), PI) : null;
  if (!right || !up) return null;
  const slope = fn('arctan', div(y, x));
  return right > 0 ? slope : add(slope, scale(q(up), PI));
}
