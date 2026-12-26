/**
 * Showing that something is zero, whatever its names stand for. Everything is rewritten in as few
 * kinds of functions as possible (sin and cos of single angles, e^x, ln |x|), and what is left is
 * a fraction of polynomials, where zero is easy to see.
 *
 * "Equal" means equal wherever both sides are defined, the way ln(x^2) = 2 ln x is.
 */

import {
  add,
  div,
  facingUp,
  mul,
  negate,
  pow,
  prodOf,
  rootOfSum,
  scale,
  size,
  sqrt,
  sub,
  sumOf
} from './algebra';
import {
  E,
  HALF,
  I,
  MINUS,
  ONE,
  PI,
  TWO,
  ZERO,
  coefficient,
  equal,
  factorsOf,
  func,
  isFn,
  isQ,
  isScalar,
  isWhole,
  isZero,
  ofRat,
  power,
  q,
  restKey,
  small,
  termsOf,
  withoutCoefficient,
  type Box,
  type Ex,
  type Fn,
  type Q
} from './ex';
import { inBasics } from './basics';
import { factor } from './factor';
import { withFuel } from './fuel';
import { fn, own } from './fns';
import { evaluate } from './numeric';
import * as P from './poly';
import * as R from './rat';
import { Field } from './ratio';
import { randomFrom } from './sample';
import { positive, real } from './sign';
import { multiplyOut } from './simplify';
import { closedProduct, closedSum } from './sums';
import { mapKids, namesIn, some } from './tree';

/** True when `x` is certainly zero for all values of its names. False means "not shown". */
export function provenZero(x: Ex): boolean {
  if (isZero(x)) return true;
  if (!isScalar(x) || !couldBeZero(x)) return false;
  const before = units;
  units = angleUnits(x);
  try {
    return withFuel(
      150_000,
      () => {
        const plain = canonical(x);
        if (new Field([plain], { expand: 12, trig: 'cos' }).ratio(plain).num.length > 0) return false;
        // by now ln x is ln |x|, and ln x - ln(-x) would be zero without ever having a value
        return hasValue(x) || !hasValue(plain);
      },
      () => false
    );
  } finally {
    units = before;
  }
}

/** For every angle, into how many equal parts it has to be cut: x and x/2 are both made of x/2. */
let units: ReadonlyMap<string, bigint> = new Map();

function angleUnits(x: Ex): Map<string, bigint> {
  const out = new Map<string, bigint>();
  some(x, (y) => {
    if (y.t !== 'f' || y.own || !ROUND.has(y.name)) return false;
    for (const term of termsOf(y.args[0])) {
      const d = R.lcm(out.get(restKey(term)) ?? 1n, coefficient(term).d);
      if (d <= BigInt(MULTIPLE)) out.set(restKey(term), d);
    }
    return false;
  });
  return out;
}
const ROUND = new Set(['sin', 'cos', 'tan', 'cot', 'sec', 'csc']);

/** Tries a few points first: most things that are not zero show it at once. */
export function couldBeZero(x: Ex): boolean {
  return withFuel(
    60_000,
    () => samples(x).every(({ value, size: around }) => Math.abs(value) <= 1e-7 * around),
    () => true
  );
}

/**
 * Values at a few fixed points where the expression is defined, each with the size of the terms
 * that went into it, against which a difference has to be judged.
 */
export function samples(x: Ex, count = 5): { value: number; size: number }[] {
  const names = [...namesIn(x)];
  const counting = countingNames(x);
  const next = randomFrom('try');
  const out: { value: number; size: number }[] = [];
  const attempts = names.length ? 6 * count : 1;
  for (let i = 0; i < attempts && out.length < count; i++) {
    // some between 0 and 1, some larger, some whole, and every combination of signs early on
    const reach = [1, 3, 0.9, 7][i % 4];
    const env = Object.fromEntries(
      names.map((n, j) => {
        const v = (next() * 1.9 + 0.1) * reach * ((i >> (j % 3)) & 1 ? -1 : 1);
        if (counting.has(n)) return [n, 2 + Math.floor(next() * 7)];
        return [n, i % 5 === 4 ? Math.round(v) + 1 : v];
      })
    );
    const value = evaluate(x, env);
    if (!Number.isFinite(value)) continue;
    const parts = termsOf(x).map((t) => Math.abs(evaluate(t, env)));
    out.push({ value, size: Math.max(1e-3, ...parts) });
  }
  return out;
}

/** Whether there is a place where it has a value, near 0 or far away. With i there always is. */
function hasValue(x: Ex): boolean {
  if (some(x, (y) => equal(y, I)) || samples(x, 1).length) return true;
  const names = [...namesIn(x)];
  const next = randomFrom('place');
  for (let i = 0; i < 100 && names.length; i++) {
    const reach = 10 ** ((i % 5) - 1);
    const env = Object.fromEntries(names.map((n) => [n, (2 * next() - 1) * reach]));
    if (Number.isFinite(evaluate(x, env))) return true;
  }
  return false;
}

/** Names at the ends of a sum: they count something, so only whole numbers make sense. */
function countingNames(x: Ex): ReadonlySet<string> {
  const out = new Set<string>();
  some(x, (y) => {
    if (y.t === 'x' && y.node.k === 'big' && y.kids.length > 1) {
      for (const end of y.kids.slice(0, -1)) for (const name of namesIn(end)) out.add(name);
    }
    return false;
  });
  return out;
}

/** One and the same form for as many equal expressions as possible. Often long, never shown. */
export function canonical(x: Ex): Ex {
  switch (x.t) {
    case 'q':
    case 's':
      return x;
    case 'f':
      return ofFunction(x);
    case '^': {
      const e = canonical(x.e);
      if (isWhole(e)) return pow(canonical(x.b), e);
      if (e.t === 'q' && real(x.b)) return rootOf(x.b, e);
      const terms = spread(e);
      return (equal(x.b, E) && turned(terms)) || pow(canonical(x.b), terms);
    }
    case 'x':
      return ofBox(x);
    default:
      return mapKids(x, canonical);
  }
}

/** e^(a + i b) = e^a (cos b + i sin b) */
function turned(e: Ex): Ex | null {
  const terms = termsOf(e);
  const round = terms.filter((t) => factorsOf(t).some((f) => equal(f, I)));
  if (round.length === 0) return null;
  const angle = sumOf(round.map((t) => div(t, I)));
  const rest = sumOf(terms.filter((t) => !round.includes(t)));
  if (!real(angle) || !real(rest)) return null;
  return mul(pow(E, rest), add(canonical(fn('cos', angle)), mul(I, canonical(fn('sin', angle)))));
}

/** 1 + 2 + ... + n is a polynomial in n, for every n that a sum can go up to. */
function ofBox(x: Box): Ex {
  const n = x.node;
  if (n.k === 'big' && n.v !== undefined && n.from && n.to && x.scalar) {
    const [from, to] = [tidy(x.kids[0]), tidy(x.kids[1])];
    const body = canonical(multiplyOut(x.kids[2]));
    const closed = (n.op === 'sum' ? closedSum : closedProduct)(body, x.binds[0], from, to);
    if (closed) return canonical(closed);
  }
  return mapKids(x, tidy);
}

/** The canonical form with everything over one line, for what stands inside a function. */
function tidy(x: Ex): Ex {
  const plain = canonical(x);
  if (plain.t === 's' || plain.t === 'q' || !isScalar(plain)) return plain;
  const field = new Field([plain], { expand: 12, trig: 'cos' });
  const { num, den } = field.ratio(plain);
  return prodOf([field.toSum(num), pow(field.toSum(den), MINUS)]);
}

/**
 * A canonical form term by term, for exponents and angles: e^(a + b) is e^a e^b, and -(x - y)/c
 * has to come out like (y - x)/c.
 */
function spread(plain: Ex): Ex {
  if (plain.t === 's' || plain.t === 'q' || !isScalar(plain)) return plain;
  const field = new Field([plain], { expand: 12, trig: 'cos' });
  const { num, den } = field.ratio(plain);
  const below = pow(field.toSum(den), MINUS);
  return sumOf(num.map((term) => prodOf([field.toSum([term]), below])));
}

/** The factors of a real expression, so that ln, | | and roots can be taken one by one. */
function pieces(x: Ex): { c: R.Rat; fs: [Ex, number][] } {
  const plain = canonical(x);
  const field = new Field([plain], { expand: 12, trig: 'cos' });
  const { num, den } = field.ratio(plain);
  const [top, bottom] = [factor(num), factor(den)];
  const fs: [Ex, number][] = [
    ...top.fs.map(([f, k]): [Ex, number] => [field.toSum(f), k]),
    ...bottom.fs.map(([f, k]): [Ex, number] => [field.toSum(f), -k])
  ];
  return { c: R.rat(top.c, bottom.c), fs };
}

/** (a b)^(1/2) = |a|^(1/2) |b|^(1/2) wherever the left side has a value. */
function rootOf(x: Ex, e: Q): Ex {
  const plain = e.d === 2n ? rootOfSum(x) : null;
  if (plain) return pow(plain, q(e.n));
  const { c, fs } = pieces(x);
  const odd = e.d % 2n === 1n;
  if (c.n <= 0n && !odd && fs.length === 0) return power(ofRat(c), e);
  const split = fs.map(([f, k]) => pow(odd ? f : size(f), mul(e, q(k))));
  return prodOf([pow(ofRat(odd ? c : { n: R.abs(c.n), d: c.d }), e), ...split]);
}

/** ln x = the sum of ln |f| over its factors. */
function logOf(x: Ex): Ex {
  if (isFn(x, 'abs')) return logOf(x.args[0]);
  const { c, fs } = pieces(x);
  if (c.n <= 0n && fs.length === 0) return func('ln', [ofRat(c)]);
  const primes = [
    ...R.factorWhole(R.abs(c.n)),
    ...R.factorWhole(c.d).map(([p, k]) => [p, -k] as const)
  ];
  return sumOf([
    ...primes.map(([p, k]) => scale(q(k), func('ln', [q(p)]))),
    ...fs.map(([f, k]) => scale(q(k), logOfFactor(f)))
  ]);
}
function logOfFactor(f: Ex): Ex {
  if (f.t === '^' && real(f.e) && (positive(f.b) || f.e.t === 'q')) return mul(f.e, logOfFactor(f.b));
  if (f.t === 's' && f.name === 'e') return ONE;
  if (isFn(f, 'abs')) return logOfFactor(f.args[0]);
  return func('ln', [facingUp(f)]);
}

function ofFunction(x: Fn): Ex {
  if (x.own) return own(x.name, x.args.map(tidy), x.primes);
  const simpler = inBasics(x);
  if (simpler) return canonical(simpler);
  const [a] = x.args;
  if (x.args.length === 1 && real(a)) {
    if (x.name === 'ln') return logOf(a);
    if (x.name === 'sin' || x.name === 'cos') return ofAngle(x.name, spread(canonical(a)));
    if (x.name === 'abs') {
      const { c, fs } = pieces(a);
      return prodOf([ofRat({ n: R.abs(c.n), d: c.d }), ...fs.map(([f, k]) => pow(size(f), q(k)))]);
    }
    if (x.name === 'fact') return stepDown(tidy(a));
    if (ODD.has(x.name)) {
      const u = spread(canonical(a));
      const up = facingUp(u);
      return up === u ? fn(x.name, u) : negate(fn(x.name, up));
    }
  }
  return fn(x.name, ...x.args.map(tidy));
}
const ODD = new Set(['arcsin', 'arctan', 'erf']);

/** (n + 2)! = (n + 2)(n + 1) n! */
function stepDown(x: Ex): Ex {
  const whole = termsOf(x).find(isWhole);
  const k = whole ? small(whole, 20) : null;
  if (!k || x.t !== '+') return fn('fact', x);
  const base = sub(x, q(k));
  const steps = Array.from({ length: Math.abs(k) }, (_, i) => add(base, q(k > 0 ? i + 1 : -i)));
  const product = prodOf(steps);
  return k > 0 ? mul(product, fn('fact', base)) : div(fn('fact', base), product);
}

/** Largest multiple of an angle that is taken apart: sin 9x stays, sin 2x = 2 sin x cos x. */
const MULTIPLE = 8;
/** Longest sum of angles that is taken apart: every further term doubles what comes out. */
const MOST_ANGLES = 5;

/** sin and cos of a sum of angles, in terms of single ones. */
function ofAngle(name: 'sin' | 'cos', x: Ex): Ex {
  if (termsOf(x).length > MOST_ANGLES) {
    const up = facingUp(x);
    return name === 'cos' || up === x ? fn(name, up) : negate(fn(name, up));
  }
  const angles = termsOf(x).map((term) => {
    const c = coefficient(term);
    const parts = units.get(restKey(term)) ?? c.d;
    const d = parts % c.d === 0n ? parts : c.d;
    const k = small(q((c.n * d) / c.d), MULTIPLE);
    if (k === null || restKey(term) === PI.key || isQ(term)) return { k: 1, unit: term };
    return { k, unit: scale(q(1n, d), withoutCoefficient(term)) };
  });
  let cos: Ex = ONE;
  let sin: Ex = ZERO;
  for (const { k, unit } of angles) {
    const [c, h] = multiple(k, unit);
    [cos, sin] = [sub(mul(cos, c), mul(sin, h)), add(mul(sin, c), mul(cos, h))];
  }
  return name === 'cos' ? cos : sin;
}

/** cos and sin of k times an angle. */
function multiple(k: number, unit: Ex): [cos: Ex, sin: Ex] {
  const [c, h] = [fn('cos', unit), fn('sin', unit)];
  let [cos, sin]: [Ex, Ex] = [c, h];
  for (let i = 1; i < Math.abs(k); i++) {
    [cos, sin] = [sub(mul(cos, c), mul(sin, h)), add(mul(sin, c), mul(cos, h))];
  }
  return k < 0 ? [cos, negate(sin)] : [cos, sin];
}

