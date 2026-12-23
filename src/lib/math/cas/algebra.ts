/**
 * Putting expressions together. The constructors here already collect like terms and equal bases,
 * so `x + x` cannot be told from `2x`. They only do what is right for every real value where the
 * original is defined; whatever needs a decision (expand? factor?) happens elsewhere.
 */

import type { Node } from '../ast';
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
  baseOf,
  box,
  byKey,
  coefficient,
  equal,
  exponentOf,
  factorsOf,
  func,
  headOf,
  isEven,
  isFn,
  isMinusOne,
  isOne,
  isScalar,
  isWhole,
  isZero,
  ofRat,
  power,
  q,
  restKey,
  termsOf,
  times,
  type Add,
  type Box,
  type Ex,
  type Fn,
  type Mul,
  type Pow,
  type Q
} from './ex';
import { Undefined, spend } from './fuel';
import * as R from './rat';
import { nonNegative, positive, real } from './sign';

/** Whole numbers longer than this many bits are left as powers. */
const LONGEST = 4096;

const qPlus = (a: Q, b: Q): Q => ofRat(R.plus(a, b), a.dec || b.dec);
const qTimes = (a: Q, b: Q): Q => (isOne(a) && !a.dec ? b : ofRat(R.times(a, b), a.dec || b.dec));

/** A product whose factors are known to be collected already. */
function product(c: Q, fs: readonly Ex[]): Ex {
  if (c.n === 0n || fs.length === 0) return c;
  if (fs.length === 1) {
    if (isOne(c)) return fs[0];
    if (isMinusOne(c) && fs[0].t === '+') return scale(c, fs[0]);
  }
  return times(c, fs.length > 1 ? [...fs].sort(byKey) : fs);
}

/** Boxes that add and scale entry by entry. */
const isArray = (x: Ex): x is Box =>
  x.t === 'x' && (x.node.k === 'vec' || x.node.k === 'mat' || x.node.k === 'list');

const sameShape = (a: Box, b: Box): boolean =>
  headOf(a.node) === headOf(b.node) && a.kids.length === b.kids.length;

export const add = (...xs: Ex[]): Ex => sumOf(xs);
export const sub = (a: Ex, b: Ex): Ex => sumOf([a, negate(b)]);
export const mul = (...xs: Ex[]): Ex => prodOf(xs);
export const div = (a: Ex, b: Ex): Ex => prodOf([a, pow(b, MINUS)]);
export const negate = (x: Ex): Ex => scale(MINUS, x);
export const sqrt = (x: Ex): Ex => pow(x, HALF);

/** Multiplies the coefficient; a sum gets it as a factor in front, or term by term when `into`. */
export function scale(c: Q, x: Ex, into = false): Ex {
  if (isOne(c) && !c.dec) return x;
  if (x.t === 'q') return qTimes(c, x);
  if (isArray(x)) return box(x.node, x.kids.map((k) => scale(c, k)), false, x.binds);
  if (c.n === 0n) return c;
  if (x.t === '*') return product(qTimes(x.c, c), x.fs);
  // -1 always goes into a sum: -(a - b) and b - a are the same thing to everyone
  if (x.t === '+' && (into || isMinusOne(c))) return sumOf(x.terms.map((t) => scale(c, t)));
  return product(c, [x]);
}

export function sumOf(xs: readonly Ex[]): Ex {
  let constant = ZERO;
  let up = false;
  let down = false;
  const seen = new Map<string, { c: Q; x: Ex }>();
  const arrays: Box[] = [];

  const put = (x: Ex): void => {
    spend();
    if (x.t === 'q') {
      constant = isZero(constant) && !constant.dec ? x : qPlus(constant, x);
      return;
    }
    if (x.t === '+') {
      x.terms.forEach(put);
      return;
    }
    if (isArray(x)) {
      const i = arrays.findIndex((a) => sameShape(a, x));
      if (i < 0) arrays.push(x);
      else arrays[i] = box(x.node, arrays[i].kids.map((k, j) => add(k, x.kids[j])), false);
      return;
    }
    const c = coefficient(x);
    const key = restKey(x);
    if (key === INF.key) {
      if (c.n > 0n) up = true;
      else down = true;
      return;
    }
    const old = seen.get(key);
    if (old) old.c = qPlus(old.c, c);
    else seen.set(key, { c, x });
  };
  xs.forEach(put);

  if (up || down) {
    if (up && down) throw new Undefined();
    return up ? INF : MINUS_INF;
  }
  const terms: Ex[] = [];
  for (const { c, x } of seen.values()) {
    if (c.n !== 0n) terms.push(x.t === '*' ? (x.c === c ? x : product(c, x.fs)) : scale(c, x));
  }
  terms.push(...arrays);
  if (!isZero(constant)) terms.push(constant);
  if (terms.length === 0) return ZERO;
  if (terms.length === 1) return terms[0];
  terms.sort(byKey);
  return { t: '+', terms, key: `(${terms.map((t) => t.key).join('+')})` };
}

export function prodOf(xs: readonly Ex[]): Ex {
  let c: Q = ONE;
  const bases = new Map<string, { b: Ex; es: Ex[]; whole: Ex }>();
  const ordered: Ex[] = [];

  const put = (x: Ex): void => {
    spend();
    if (x.t === 'q') {
      c = qTimes(c, x);
      return;
    }
    if (x.t === '*') {
      c = qTimes(c, x.c);
      x.fs.forEach(put);
      return;
    }
    if (!isScalar(x)) {
      ordered.push(x);
      return;
    }
    const b = baseOf(x);
    const old = bases.get(b.key);
    if (old) old.es.push(exponentOf(x));
    else bases.set(b.key, { b, es: [exponentOf(x)], whole: x });
  };
  xs.forEach(put);

  if (isZero(c)) {
    if (bases.has(INF.key)) throw new Undefined();
    if (ordered.length === 0) return c;
  }
  const fs: Ex[] = [];
  let again = false;
  for (const { b, es, whole } of bases.values()) {
    if (es.length === 1) {
      fs.push(whole);
      continue;
    }
    const joined = pow(b, sumOf(es));
    // sqrt(2) sqrt(2) is a number, |x| |x| is a power of x: both may meet other factors
    if (joined.t === 'q' || joined.t === '*' || baseOf(joined).key !== b.key) again = true;
    fs.push(joined);
  }
  if (again) return prodOf([c, ...fs, ...ordered]);

  if (bases.has(INF.key)) {
    const others = fs.filter((f) => f.key !== INF.key);
    if (others.every(positive) && !ordered.length) return c.n > 0n ? INF : MINUS_INF;
  }
  if (ordered.length === 0) return product(c, fs);
  const one = ordered.length === 1 ? ordered[0] : inOrder(ordered);
  if (isArray(one)) {
    const k = product(c, fs);
    return isOne(k) ? one : box(one.node, one.kids.map((x) => mul(k, x)), false);
  }
  return product(c, [...fs, one]);
}

/** Matrices do not commute, so their product keeps its order: `A B C` is `(A B) C`. */
function inOrder(xs: readonly Ex[]): Ex {
  const flat = xs.flatMap(unchain);
  return flat.reduce((a, b) => box(TIMES, [a, b], false));
}
/** Marks a product of things that keep their order. */
const TIMES: Node = { k: 'bin', op: '*', quiet: true, a: { k: 'hole' }, b: { k: 'hole' } };
const unchain = (x: Ex): readonly Ex[] =>
  x.t === 'x' && x.node === TIMES ? [...unchain(x.kids[0]), x.kids[1]] : [x];

export function pow(b: Ex, e: Ex): Ex {
  spend();
  if (e.t === 'q') {
    if (e.n === 0n) {
      if (equal(b, INF)) throw new Undefined();
      return ONE;
    }
    if (isOne(e)) return b;
  }
  if (!isScalar(b)) return power(b, e);
  if (b.t === 'q') return numberPower(b, e);
  if (equal(e, INF) || equal(e, MINUS_INF)) return endless(b, e);
  if (equal(b, INF) && e.t === 'q') return e.n > 0n ? INF : ZERO;
  if (equal(b, MINUS_INF) && isWhole(e)) return e.n < 0n ? ZERO : isEven(e) ? INF : MINUS_INF;
  if (b.t === 's') {
    if (b.name === 'e') return expOf(e);
    if (b.name === 'i' && isWhole(e)) return turn(e);
  }
  if (b.t === '^') return powerOfPower(b, e);
  if (b.t === '*') return powerOfProduct(b, e);
  if (b.t === '+' && e.t === 'q') return powerOfSum(b, e);
  if (isFn(b, 'abs') && isEven(e) && real(b.args[0])) return pow(b.args[0], e);
  return power(b, e);
}

/** Something to the power of plus or minus infinity. */
function endless(b: Ex, e: Ex): Ex {
  if (b.t === 's' && (b.name === 'e' || b.name === 'pi')) return equal(e, INF) ? INF : ZERO;
  throw new Undefined();
}

/** Powers of the imaginary unit go round in a circle of four. */
const turn = (e: Q): Ex => [ONE, I, MINUS, negate(I)][Number(((e.n % 4n) + 4n) % 4n)];

/** e to the u, undoing the logarithms in u and stopping on the unit circle where that is exact. */
export function expOf(u: Ex): Ex {
  if (isZero(u)) return ONE;
  if (equal(u, INF)) return INF;
  if (equal(u, MINUS_INF)) return ZERO;
  const out: Ex[] = [];
  const stay: Ex[] = [];
  for (const term of termsOf(u)) {
    const undone = undoLog(term) ?? unitCircle(term);
    if (undone) out.push(undone);
    else stay.push(term);
  }
  if (out.length === 0) return isOne(u) ? E : power(E, u);
  const left = sumOf(stay);
  return prodOf([...out, isZero(left) ? ONE : isOne(left) ? E : power(E, left)]);
}

/** e^(k ln w) = w^k */
function undoLog(term: Ex): Ex | null {
  if (isFn(term, 'ln')) return term.args[0];
  if (term.t !== '*') return null;
  const logs = term.fs.filter((f) => isFn(f, 'ln'));
  if (logs.length !== 1) return null;
  const others = term.fs.filter((f) => f !== logs[0]);
  if (others.some((f) => baseOf(f).t === 'f' && isFn(baseOf(f), 'ln'))) return null;
  return pow((logs[0] as Fn).args[0], prodOf([term.c, ...others]));
}

/** e^(i pi r) for the angles whose sine and cosine are square roots. */
function unitCircle(term: Ex): Ex | null {
  if (term.t !== '*' || term.fs.length !== 2) return null;
  if (!term.fs.some((f) => equal(f, I)) || !term.fs.some((f) => equal(f, PI))) return null;
  const angle = scale(term.c, PI);
  const c = circleCos(angle);
  const h = circleCos(sub(scale(HALF, PI), angle));
  return c && h ? add(c, mul(I, h)) : null;
}

/** cos of a multiple of pi/4 or pi/6 (null for other angles). */
export function circleCos(angle: Ex): Ex | null {
  if (!isZero(angle) && restKey(angle) !== PI.key) return null;
  const c = coefficient(angle);
  const twelfths = R.times(c, { n: 12n, d: 1n });
  if (isZero(angle)) return ONE;
  if (twelfths.d !== 1n) return null;
  const k = Number(((twelfths.n % 24n) + 24n) % 24n);
  const at = k > 12 ? 24 - k : k;
  const upTo90 = at > 6 ? 12 - at : at;
  const value = [ONE, null, scale(HALF, root(3n)), scale(HALF, root(2n)), HALF, null, ZERO][upTo90];
  return value && at > 6 ? negate(value) : value;
}
const root = (n: bigint): Ex => power(q(n), HALF);

function powerOfPower(p: Pow, c: Ex): Ex {
  const { b, e: a } = p;
  const joined = (): Ex => pow(b, mul(a, c));
  if (isWhole(c)) return joined();
  if (!real(b) || !real(a)) return power(p, c);
  if (nonNegative(b)) return joined();
  if (a.t === 'q') {
    // x^(1/2) already promises that x is not negative
    if (a.d % 2n === 0n) return joined();
    if (a.n % 2n === 0n) {
      // x^2 forgets the sign of x, so the root of it is |x|
      if (c.t === 'q') {
        const whole = R.times(a, c);
        if (whole.d % 2n === 1n && whole.n % 2n === 0n) return joined();
      }
      return pow(size(b), mul(a, c));
    }
    if (c.t === 'q') return joined();
  }
  return power(p, c);
}

/** |x| for something real that is not a plain number. */
export function size(x: Ex): Ex {
  if (nonNegative(x)) return x;
  if (nonNegative(negate(x))) return negate(x);
  if (x.t === '*') {
    const c = ofRat({ n: R.abs(x.c.n), d: x.c.d }, x.c.dec);
    const known = x.fs.filter(nonNegative);
    const open = x.fs.filter((f) => !nonNegative(f));
    return prodOf([c, ...known, ...open.map(size)]);
  }
  if (x.t === '^' && isWhole(x.e)) return pow(size(x.b), x.e);
  if (isFn(x, 'abs')) return x;
  return func('abs', [x.t === '+' ? facingUp(x) : x]);
}

/** Of `u` and `-u`, the one to keep when the sign makes no difference. */
export function facingUp(x: Ex): Ex {
  let first: Ex | null = null;
  for (const term of termsOf(x)) {
    if (term.t !== 'q' && (!first || restKey(term) < restKey(first))) first = term;
  }
  return first && coefficient(first).n < 0n ? negate(x) : x;
}

function powerOfProduct(m: Mul, e: Ex): Ex {
  if (isWhole(e)) return prodOf([pow(m.c, e), ...m.fs.map((f) => pow(f, e))]);
  if (e.t !== 'q' || !real(m)) return power(m, e);
  // odd roots split over any product, even ones only where the parts are not negative
  if (e.d % 2n === 1n) return prodOf([pow(m.c, e), ...m.fs.map((f) => pow(f, e))]);
  const out = m.fs.filter(nonNegative);
  const stay = m.fs.filter((f) => !nonNegative(f));
  const c = ofRat({ n: R.abs(m.c.n), d: m.c.d }, m.c.dec);
  if (m.c.n > 0n && stay.length === 1) out.push(...stay.splice(0));
  if (out.length === 0 && isOne(c)) return power(m, e);
  const left = product(m.c.n < 0n ? MINUS : ONE, stay);
  const tail = left.t === '*' ? power(left, e) : pow(left, e);
  return prodOf([pow(c, e), ...out.map((f) => pow(f, e)), tail]);
}

function powerOfSum(b: Add, e: Q): Ex {
  if (isEven(e)) return power(facingUp(b), e);
  if (e.d === 1n) return power(b, e);
  if (R.bits(e.d) > 8) return power(b, e);
  const plain = e.d === 2n ? rootOfSum(b, true) : null;
  if (plain) return pow(plain, q(e.n));
  const content = contentOf(b);
  const k = Number(e.d);
  // sqrt(4x + 8) = 2 sqrt(x + 2): take out what is a perfect square, leave the rest inside
  let outer: R.Rat = { n: 1n, d: 1n };
  for (const [p, times] of R.factorWhole(content.n)) {
    outer = R.times(outer, { n: p ** BigInt(Math.floor(times / k)), d: 1n });
  }
  for (const [p, times] of R.factorWhole(content.d)) {
    outer = R.times(outer, { n: 1n, d: p ** BigInt(Math.ceil(times / k)) });
  }
  if (outer.n === 1n && outer.d === 1n) return power(b, e);
  const inner = scale(ofRat(R.raise(outer, -k), false), b, true);
  const front = ofRat(R.raise(outer, Number(e.n)), content.dec);
  return prodOf([front, inner.t === '+' ? power(inner, e) : pow(inner, e)]);
}

/**
 * sqrt(3 + 2 sqrt(2)) = 1 + sqrt(2): the root of a + b with a and b^2 rational is a sum of two
 * plain roots when a^2 - b^2 is a square. `whole`: only when there are whole numbers under both.
 */
export function rootOfSum(x: Ex, whole = false): Ex | null {
  if (x.t !== '+' || x.terms.length !== 2) return null;
  const a = x.terms.find((t) => t.t === 'q') as Q | undefined;
  const b = x.terms.find((t) => t.t !== 'q');
  if (!a || !b || a.n <= 0n || !factorsOf(b).every((f) => baseOf(f).t === 'q')) return null;
  const square = pow(b, TWO);
  if (square.t !== 'q') return null;
  const gap = R.plus(R.times(a, a), R.minus(square));
  const [n, d] = [gap.n < 0n ? null : R.exactRoot(gap.n, 2), R.exactRoot(gap.d, 2)];
  if (n === null || d === null) return null;
  const half = (sign: bigint): Q => ofRat(R.times(R.plus(a, { n: sign * n, d }), { n: 1n, d: 2n }), a.dec);
  const [more, less] = [half(1n), half(-1n)];
  if (whole && (more.d !== 1n || less.d !== 1n)) return null;
  const small = sqrt(less);
  return add(sqrt(more), coefficient(b).n < 0n ? negate(small) : small);
}

/** The largest positive fraction that divides every coefficient into whole numbers. */
export function contentOf(x: Add): Q {
  let n = 0n;
  let d = 1n;
  let dec = false;
  for (const term of x.terms) {
    const c = coefficient(term);
    n = R.gcd(n, c.n);
    d = R.lcm(d, c.d);
    dec ||= c.dec;
  }
  return q(n, d, dec);
}

/** A number to any power. Roots come out as a fraction times roots of primes. */
function numberPower(b: Q, e: Ex): Ex {
  if (isOne(b)) return equal(e, INF) || equal(e, MINUS_INF) ? undefinedPower() : ONE;
  if (equal(e, INF) || equal(e, MINUS_INF)) {
    const grows = R.compare({ n: R.abs(b.n), d: 1n }, { n: b.d, d: 1n });
    if (grows === 0) return undefinedPower();
    if (grows > 0 !== equal(e, INF)) return ZERO;
    return b.n > 0n ? INF : undefinedPower();
  }
  if (b.n === 0n) {
    if (e.t !== 'q') return power(b, e);
    return e.n > 0n ? ZERO : undefinedPower();
  }
  if (e.t !== 'q') return power(b, e);
  const dec = b.dec || (e.dec && e.d === 1n);
  if (e.d === 1n) {
    if (isMinusOne(b)) return isEven(e) ? ofRat({ n: 1n, d: 1n }, dec) : b;
    const longest = Math.max(R.bits(b.n), R.bits(b.d));
    if (R.bits(e.n) > 40 || longest * Number(R.abs(e.n)) > LONGEST) return power(b, e);
    return ofRat(R.raise(b, Number(e.n)), dec);
  }
  if (b.n < 0n) {
    if (e.d % 2n === 0n) return power(b, e);
    const flipped = numberPower(ofRat({ n: -b.n, d: b.d }, b.dec), e);
    return e.n % 2n === 0n ? flipped : negate(flipped);
  }
  // roots are kept apart by prime so that sqrt(6) and sqrt(2) sqrt(3) are the same thing
  let front: R.Rat = { n: 1n, d: 1n };
  const roots: Ex[] = [];
  const primes = [
    ...R.factorWhole(b.n),
    ...R.factorWhole(b.d).map(([p, k]) => [p, -k] as const)
  ];
  for (const [p, k] of primes) {
    const whole = R.times(e, { n: BigInt(k), d: 1n });
    const down = R.floor(whole);
    if (R.bits(down) > 40 || R.bits(p) * Number(R.abs(down)) > LONGEST) return power(b, e);
    front = R.times(front, R.raise({ n: p, d: 1n }, Number(down)));
    const left = R.plus(whole, { n: -down, d: 1n });
    if (left.n !== 0n) roots.push(power(q(p), ofRat(left, e.dec)));
  }
  return product(ofRat(front, b.dec), roots);
}

function undefinedPower(): never {
  throw new Undefined();
}
