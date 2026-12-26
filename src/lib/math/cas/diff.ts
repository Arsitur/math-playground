/** Exact derivatives. What has no formula stays behind as a `Deriv` node. */

import type { Node } from '../ast';
import { add, div, mul, negate, pow, prodOf, scale, sub, sumOf } from './algebra';
import {
  E,
  INF,
  MINUS,
  ONE,
  PI,
  TWO,
  ZERO,
  baseOf,
  box,
  equal,
  exponentOf,
  factorsOf,
  isScalar,
  isZero,
  q,
  s,
  termsOf,
  type Box,
  type Ex,
  type Fn,
  type Pow
} from './ex';
import { fn, own } from './fns';
import { real } from './sign';
import { depends, namesIn, replace } from './tree';

const HOLE: Node = { k: 'hole' };

/** `d/dv x`, written down but not worked out. */
export function unworked(x: Ex, v: string, times = 1): Ex {
  if (x.t === 'x' && x.node.k === 'deriv' && x.node.v === v) {
    return box({ ...x.node, n: x.node.n + times }, x.kids, x.scalar);
  }
  const partial = x.t === 'f' && x.own && namesIn(x).size > 1;
  const node: Node = { k: 'deriv', v, n: times, body: HOLE, ...(partial ? { partial } : {}) };
  return box(node, [x], isScalar(x));
}

export function differentiateTimes(x: Ex, v: string, times: number): Ex {
  let at = x;
  for (let i = 0; i < times; i++) at = diff(at, v);
  return at;
}

export function diff(x: Ex, v: string): Ex {
  // a vector that stays put changes by the zero vector
  if (!depends(x, v)) return scale(ZERO, x);
  switch (x.t) {
    case 'q':
      return ZERO;
    case 's':
      return ONE;
    case '+':
      return sumOf(x.terms.map((t) => diff(t, v)));
    case '*':
      return sumOf(
        x.fs.map((f, i) => {
          const change = diff(f, v);
          return isZero(change) ? ZERO : prodOf([x.c, ...x.fs.slice(0, i), change, ...x.fs.slice(i + 1)]);
        })
      );
    case '^':
      return isScalar(x.b) ? power(x, v) : unworked(x, v);
    case 'f':
      return chain(x, v);
    case 'x':
      return inside(x, v);
  }
}

function power(x: Pow, v: string): Ex {
  const { b, e } = x;
  if (!depends(e, v)) return mul(e, pow(b, sub(e, ONE)), diff(b, v));
  // a negative number has no logarithm to grow by
  if (b.t === 'q' && b.n < 0n) return unworked(x, v);
  const log = fn('ln', b);
  if (!depends(b, v)) return mul(x, log, diff(e, v));
  return mul(x, add(mul(diff(e, v), log), mul(e, diff(b, v), pow(b, MINUS))));
}

function chain(x: Fn, v: string): Ex {
  if (x.own) {
    if (x.args.length !== 1) return unworked(x, v);
    return mul(own(x.name, x.args, x.primes + 1), diff(x.args[0], v));
  }
  const rule = SLOPES[x.name];
  const changes = x.args.map((a) => diff(a, v));
  if (!rule || !x.args.every(isScalar)) return unworked(x, v);
  const whole = WHOLE[x.name]?.(x.args, changes);
  if (whole) return whole;
  const parts: Ex[] = [];
  for (const [i, change] of changes.entries()) {
    if (isZero(change)) continue;
    const slope = rule[i]?.(...x.args);
    if (!slope) return unworked(x, v);
    parts.push(mul(slope, change));
  }
  return sumOf(parts);
}

const two = (x: Ex): Ex => pow(x, TWO);
const flat = (): Ex => ZERO;
const bell = (x: Ex, m: Ex = ZERO, d: Ex = ONE): Ex[] => [x, m, d];
/** How many standard deviations x is from the middle. */
const reach = (x: Ex, m?: Ex, d?: Ex): Ex => {
  const [, middle, width] = bell(x, m, d);
  return div(sub(x, middle), width);
};

/** Changing how many tries there are is not a small nudge, so there is no slope. */
const none = (): Ex | null => null;
type Slope = (...args: Ex[]) => Ex | null;

/** One slope per argument, before the chain rule multiplies by the change of that argument. */
const SLOPES: Readonly<Record<string, readonly Slope[]>> = {
  ln: [(x) => pow(x, MINUS)],
  log: [
    (x, b) => pow(mul(x, fn('ln', b)), MINUS),
    (x, b) => negate(div(fn('ln', x), mul(b, two(fn('ln', b)))))
  ],
  abs: [(x) => div(x, fn('abs', x))],
  sign: [flat],
  floor: [flat],
  ceil: [flat],
  round: [flat],
  step: [flat],
  mod: [() => ONE, (a, b) => negate(fn('floor', div(a, b)))],
  sin: [(x) => fn('cos', x)],
  cos: [(x) => negate(fn('sin', x))],
  tan: [(x) => pow(fn('cos', x), q(-2))],
  cot: [(x) => negate(pow(fn('sin', x), q(-2)))],
  sec: [(x) => mul(fn('sec', x), fn('tan', x))],
  csc: [(x) => negate(mul(fn('csc', x), fn('cot', x)))],
  arcsin: [(x) => pow(sub(ONE, two(x)), q(-1, 2))],
  arccos: [(x) => negate(pow(sub(ONE, two(x)), q(-1, 2)))],
  arctan: [
    (y, x) => (x ? div(x, add(two(x), two(y))) : pow(add(ONE, two(y)), MINUS)),
    (y, x) => negate(div(y, add(two(x), two(y))))
  ],
  sinh: [(x) => fn('cosh', x)],
  cosh: [(x) => fn('sinh', x)],
  tanh: [(x) => sub(ONE, two(fn('tanh', x)))],
  coth: [(x) => negate(pow(fn('sinh', x), q(-2)))],
  sech: [(x) => negate(mul(fn('sech', x), fn('tanh', x)))],
  csch: [(x) => negate(mul(fn('csch', x), fn('coth', x)))],
  arcsinh: [(x) => pow(add(two(x), ONE), q(-1, 2))],
  arccosh: [(x) => pow(sub(two(x), ONE), q(-1, 2))],
  arctanh: [(x) => pow(sub(ONE, two(x)), MINUS)],
  erf: [(x) => mul(TWO, pow(PI, q(-1, 2)), pow(E, negate(two(x))))],
  gauss: [
    (x, m, d) => negate(mul(reach(x, m, d), div(fn('gauss', ...given(x, m, d)), d ?? ONE))),
    (x, m, d) => mul(reach(x, m, d), div(fn('gauss', ...given(x, m, d)), d ?? ONE)),
    (x, m, d) => mul(sub(two(reach(x, m, d)), ONE), div(fn('gauss', x, m, d), d))
  ],
  gausscdf: [
    (x, m, d) => fn('gauss', ...given(x, m, d)),
    (x, m, d) => negate(fn('gauss', ...given(x, m, d))),
    (x, m, d) => negate(mul(reach(x, m, d), fn('gauss', x, m, d)))
  ],
  binom: [
    none,
    none,
    (k, n, p) => mul(fn('binom', k, n, p), div(sub(k, mul(n, p)), mul(p, sub(ONE, p))))
  ],
  poisson: [none, (k, m) => mul(fn('poisson', k, m), sub(div(k, m), ONE))],
  relu: [(x) => fn('step', x)],
  sigmoid: [(x) => mul(fn('sigmoid', x), sub(ONE, fn('sigmoid', x)))],
  softplus: [(x) => fn('sigmoid', x)],
  gelu: [(x) => add(fn('gausscdf', x), mul(x, fn('gauss', x)))],
  clamp: [],
  max: [],
  min: [],
  re: [],
  im: [],
  conj: [],
  arg: []
};
const given = (...args: (Ex | undefined)[]): Ex[] => args.filter((a) => a !== undefined);

/** Functions whose change depends on all the arguments at once. */
const WHOLE: Readonly<Record<string, (args: readonly Ex[], changes: readonly Ex[]) => Ex | null>> = {
  abs: ([z], [dz]) =>
    real(z) ? null : div(fn('re', mul(fn('conj', z), dz)), fn('abs', z)),
  re: (_, [dz]) => fn('re', dz),
  im: (_, [dz]) => fn('im', dz),
  conj: (_, [dz]) => fn('conj', dz),
  arg: ([z], [dz]) => fn('im', div(dz, z)),
  clamp: ([x, a, b], [dx, da, db]) =>
    isZero(da) && isZero(db)
      ? choice([[dx, compare(['<', '<'], a, x, b)]], ZERO)
      : choice([[da, compare(['<'], x, a)], [db, compare(['>'], x, b)]], dx),
  max: (args, changes) => larger(args, changes, '>'),
  min: (args, changes) => larger(args, changes, '<')
};

/** max(a, b) changes the way the larger one does. */
function larger(args: readonly Ex[], changes: readonly Ex[], op: '>' | '<'): Ex | null {
  if (args.length !== 2) return null;
  // `x > 0` reads better than `0 > x`
  const [i, j] = isZero(changes[0]) ? [1, 0] : [0, 1];
  return choice([[changes[i], compare([op], args[i], args[j])]], changes[j]);
}

export const compare = (ops: ('<' | '>' | '<=' | '>=')[], ...items: Ex[]): Ex =>
  box({ k: 'cmp', ops, items: items.map(() => HOLE) }, items, true);

export function choice(rows: readonly (readonly [value: Ex, when: Ex])[], otherwise: Ex): Ex {
  if (rows.every(([value]) => equal(value, otherwise))) return otherwise;
  const node: Node = {
    k: 'cases',
    rows: [...rows.map(() => ({ value: HOLE, when: HOLE })), { value: HOLE }]
  };
  return box(node, [...rows.flat(), otherwise], true);
}

function inside(x: Box, v: string): Ex {
  const n = x.node;
  switch (n.k) {
    case 'vec':
    case 'mat':
    case 'list':
      return box(n, x.kids.map((k) => diff(k, v)), false);
    case 'when': {
      if (depends(x.kids[0], v)) return box(n, [diff(x.kids[0], v), x.kids[1]], x.scalar);
      return box(n, [ZERO, x.kids[1]], x.scalar);
    }
    case 'cases': {
      let i = 0;
      const kids: Ex[] = [];
      for (const row of n.rows) {
        kids.push(diff(x.kids[i], v), ...(row.when ? [x.kids[i + 1]] : []));
        i += row.when ? 2 : 1;
      }
      return box(n, kids, x.scalar);
    }
    case 'big':
      return overMany(x, n, v);
    case 'int':
      return underIntegral(x, n, v);
    case 'deriv':
      return unworked(x, v);
    case 'bin':
      return ordered(x, n.op, v);
    case 'call':
      return folded(x, v);
    case 'neg':
      return negate(diff(x.kids[0], v));
    default:
      return unworked(x, v);
  }
}

/** Sums change term by term. A product changes one factor at a time. */
function overMany(x: Box, n: Extract<Node, { k: 'big' }>, v: string): Ex {
  const body = x.kids[x.kids.length - 1];
  const around = x.kids.slice(0, -1);
  if (around.some((k) => depends(k, v))) return unworked(x, v);
  const change = diff(body, v);
  const endless = around.some((k) => equal(k, INF));
  if (n.op === 'sum') {
    if (endless && !isPowerSeries(body, v, x.binds)) return unworked(x, v);
    return isZero(change) ? ZERO : box(n, [...around, change], x.scalar, x.binds);
  }
  if (endless) return unworked(x, v);
  return mul(x, box({ ...n, op: 'sum' }, [...around, div(change, body)], x.scalar, x.binds));
}

/** Terms like c_k (x - a)^k can be differentiated one by one even when there is no end to them. */
function isPowerSeries(body: Ex, v: string, index: readonly string[]): boolean {
  const fits = (f: Ex): boolean =>
    !depends(f, v) || (!depends(exponentOf(f), v) && index.every((k) => !depends(baseOf(f), k)));
  return termsOf(body).every((t) => factorsOf(t).every(fits));
}

/** Leibniz: the ends move, and what is in between changes too. */
function underIntegral(x: Box, n: Extract<Node, { k: 'int' }>, v: string): Ex {
  if (!n.from || !n.to) {
    if (n.v === v) return x.kids[0];
    return box(n, [diff(x.kids[0], v)], x.scalar);
  }
  const [from, to, body] = x.kids;
  const t = s(x.binds[0]);
  const at = (end: Ex): Ex => mul(replace(body, t, end), diff(end, v));
  const change = diff(body, v);
  return add(
    depends(to, v) ? at(to) : ZERO,
    depends(from, v) ? negate(at(from)) : ZERO,
    isZero(change) ? ZERO : box(n, [from, to, change], x.scalar, x.binds)
  );
}

/** Products of vectors and matrices: left d right plus right d left, without swapping sides. */
function ordered(x: Box, op: string, v: string): Ex {
  const [a, b] = x.kids;
  if (op === '^' && b.t === 'x' && b.node.k === 'sym') return box(x.node, [diff(a, v), b], false);
  if (op !== '*' && op !== 'dot' && op !== 'cross' && op !== 'odot') return unworked(x, v);
  const parts: Ex[] = [];
  if (depends(a, v)) parts.push(box(x.node, [diff(a, v), b], x.scalar));
  if (depends(b, v)) parts.push(box(x.node, [a, diff(b, v)], x.scalar));
  return sumOf(parts);
}

/** Functions of a whole family (or a vector) that let a derivative through. */
const LINEAR = new Set(['sum', 'mean', 'cumsum', 'diff', 'transpose', 'trace', 'reverse']);

function folded(x: Box, v: string): Ex {
  const [f, ...args] = x.kids;
  const name = f.t === 'x' && f.node.k === 'sym' ? f.node.name : null;
  if (args.length !== 1 || name === null) return unworked(x, v);
  if (LINEAR.has(name)) return box(x.node, [f, diff(args[0], v)], x.scalar);
  if (name === 'norm') {
    const dot: Node = { k: 'bin', op: 'dot', a: HOLE, b: HOLE };
    return div(box(dot, [args[0], diff(args[0], v)], true), x);
  }
  return unworked(x, v);
}
