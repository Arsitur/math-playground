/**
 * Expressions in decimals. Used to check exact results and to find the sign of constants, never to
 * produce an answer. Undefined is NaN, and so is anything complex.
 */

import type { Node } from '../ast';
import type { Box, Ex, Fn, Pow, Q } from './ex';
import { spend } from './fuel';
import { own as ownValue } from './sample';
import { REAL } from './real';

export type Env = Readonly<Record<string, number>>;

/** The real power, where odd roots of negative numbers exist: (-8)^(1/3) = -2. */
export function realPower(b: number, e: Q): number {
  if (b >= 0 || e.d === 1n) return b ** e.v;
  if (e.d % 2n === 0n) return NaN;
  const size = (-b) ** e.v;
  return e.n % 2n === 0n ? size : -size;
}

export function evaluate(x: Ex, env: Env): number {
  switch (x.t) {
    case 'q':
      return x.v;
    case 's':
      return x.name in env ? env[x.name] : constantValue(x.name);
    case '+': {
      let total = 0;
      for (const term of x.terms) total += evaluate(term, env);
      return total;
    }
    case '*': {
      let total = x.c.v;
      for (const f of x.fs) total *= evaluate(f, env);
      return total;
    }
    case '^': {
      const b = evaluate(x.b, env);
      if (x.e.t === 'q') return realPower(b, x.e);
      const e = evaluate(x.e, env);
      return b < 0 && !Number.isInteger(e) ? NaN : b ** e;
    }
    case 'f':
      return callReal(x, x.args.map((a) => evaluate(a, env)));
    case 'x':
      return x.scalar ? evaluateBox(x, env) : NaN;
  }
}

function constantValue(name: string): number {
  switch (name) {
    case 'pi':
      return Math.PI;
    case 'e':
      return Math.E;
    case 'infinity':
      return Infinity;
    default:
      return NaN;
  }
}

function callReal(x: Fn, args: number[]): number {
  if (x.own) return ownValue(x.name, x.primes, args);
  return REAL[x.name]?.(...args) ?? NaN;
}

function evaluateBox(x: Box, env: Env): number {
  const n = x.node;
  const at = (i: number, more?: Env): number => evaluate(x.kids[i], more ? { ...env, ...more } : env);
  switch (n.k) {
    case 'cases': {
      let i = 0;
      for (const row of n.rows) {
        if (!row.when) return at(i);
        if (holds(x.kids[i + 1], env)) return at(i);
        i += 2;
      }
      return NaN;
    }
    case 'when':
      return holds(x.kids[1], env) ? at(0) : NaN;
    case 'big':
      return n.v !== undefined && n.from && n.to ? evaluateSum(x, n.op, env) : NaN;
    case 'int': {
      if (!n.from || !n.to) return NaN;
      return quadrature((t) => at(2, { [x.binds[0]]: t }), at(0), at(1));
    }
    default:
      return NaN;
  }
}

function evaluateSum(x: Box, op: 'sum' | 'prod', env: Env): number {
  const from = evaluate(x.kids[0], env);
  const to = evaluate(x.kids[1], env);
  if (!Number.isInteger(from) || !(to - from < 20000)) return NaN;
  let total = op === 'sum' ? 0 : 1;
  for (let k = from; k <= to; k++) {
    spend(4);
    const term = evaluate(x.kids[2], { ...env, [x.binds[0]]: k });
    total = op === 'sum' ? total + term : total * term;
  }
  return total;
}

/** Whether a condition is true. Something that cannot be worked out is not. */
export function holds(cond: Ex, env: Env): boolean {
  if (cond.t !== 'x') return false;
  const n: Node = cond.node;
  if (n.k === 'logic') {
    if (n.op === 'not') return !holds(cond.kids[0], env);
    return n.op === 'and'
      ? cond.kids.every((k) => holds(k, env))
      : cond.kids.some((k) => holds(k, env));
  }
  if (n.k !== 'cmp') return false;
  const v = cond.kids.map((k) => evaluate(k, env));
  return n.ops.every((op, i) => {
    const [a, b] = [v[i], v[i + 1]];
    switch (op) {
      case '<':
        return a < b;
      case '<=':
        return a <= b;
      case '>':
        return a > b;
      case '>=':
        return a >= b;
      case '=':
        return a === b;
      case '!=':
        return a !== b;
      default:
        return false;
    }
  });
}

const NODES = [
  0.9914553711208126, 0.9491079123427585, 0.8648644233597691, 0.7415311855993945,
  0.5860872354676911, 0.4058451513773972, 0.2077849550078985, 0
];
const WEIGHTS = [
  0.0229353220105292, 0.0630920926299786, 0.1047900103222502, 0.1406532597155259,
  0.1690047266392679, 0.1903505780647854, 0.2044329400752989, 0.2094821410847278
];
const COARSE = [0, 0.1294849661688697, 0, 0.2797053914892767, 0, 0.3818300505051189, 0, 0.4179591836734694];

/** How close a check has to come; an integral that settles more slowly than this is not trusted. */
const CLOSE = 1e-10;
const SPLITS = 150;

/** Adaptive Gauss-Kronrod. Infinite ends are folded in; NaN when it does not settle. */
export function quadrature(f: (t: number) => number, a: number, b: number): number {
  if (Number.isNaN(a) || Number.isNaN(b)) return NaN;
  if (a === b) return 0;
  if (a > b) return -quadrature(f, b, a);
  if (a === -Infinity && b === Infinity) return quadrature(f, a, 0) + quadrature(f, 0, b);
  if (b === Infinity) return quadrature((u) => f(a + u / (1 - u)) / (1 - u) ** 2, 0, 1);
  if (a === -Infinity) return quadrature((u) => f(b - u / (1 - u)) / (1 - u) ** 2, 0, 1);

  const rule = (lo: number, hi: number): [value: number, error: number] => {
    // an area inside another one has to be measured again and again
    spend(60);
    const mid = (lo + hi) / 2;
    const half = (hi - lo) / 2;
    let fine = 0;
    let coarse = 0;
    for (let i = 0; i < 8; i++) {
      const y = i === 7 ? f(mid) : f(mid - half * NODES[i]) + f(mid + half * NODES[i]);
      fine += WEIGHTS[i] * y;
      coarse += COARSE[i] * y;
    }
    return [fine * half, Math.abs(fine - coarse) * half];
  };
  interface Piece {
    lo: number;
    hi: number;
    value: number;
    error: number;
  }
  const piece = (lo: number, hi: number): Piece => {
    const [value, error] = rule(lo, hi);
    return { lo, hi, value, error };
  };
  const pieces = [piece(a, b)];
  for (let i = 0; i < SPLITS; i++) {
    const total = pieces.reduce((t, p) => t + p.value, 0);
    const error = pieces.reduce((t, p) => t + p.error, 0);
    if (!Number.isFinite(total)) return NaN;
    if (error <= CLOSE * Math.max(1e-3, Math.abs(total))) return total;
    let worst = 0;
    for (let j = 1; j < pieces.length; j++) if (pieces[j].error > pieces[worst].error) worst = j;
    const { lo, hi } = pieces[worst];
    const mid = (lo + hi) / 2;
    if (mid <= lo || mid >= hi) break;
    pieces.splice(worst, 1, piece(lo, mid), piece(mid, hi));
  }
  const error = pieces.reduce((t, p) => t + p.error, 0);
  const total = pieces.reduce((t, p) => t + p.value, 0);
  return error < 1e-7 * Math.max(1, Math.abs(total)) ? total : NaN;
}

const EPS = 2.3e-16;

/** A constant in decimals, together with how far off the rounding may have pushed it. */
export function approximate(x: Ex): { v: number; off: number } {
  switch (x.t) {
    case 'q':
      return { v: x.v, off: Math.abs(x.v) * EPS };
    case 's': {
      const v = constantValue(x.name);
      return { v, off: Math.abs(v) * EPS };
    }
    case '+': {
      let v = 0;
      let off = 0;
      for (const term of x.terms) {
        const a = approximate(term);
        v += a.v;
        off += a.off + Math.abs(a.v) * EPS;
      }
      return { v, off };
    }
    case '*': {
      let v = x.c.v;
      let relative = EPS;
      for (const f of x.fs) {
        const a = approximate(f);
        v *= a.v;
        relative += EPS + (a.off === 0 ? 0 : a.off / Math.abs(a.v));
      }
      return { v, off: Math.abs(v) * relative };
    }
    case 'x': {
      const v = evaluate(x, {});
      return { v, off: Number.isNaN(v) ? Infinity : 1e-7 * Math.max(1, Math.abs(v)) };
    }
    default: {
      const parts = (x.t === '^' ? [x.b, x.e] : x.args).map(approximate);
      const at = (moved: number, by: number): number =>
        evaluateAt(x, parts.map((p, i) => (i === moved ? p.v + by * p.off : p.v)));
      const v = at(-1, 0);
      let off = Math.abs(v) * 8 * EPS;
      parts.forEach((p, i) => {
        if (p.off) off += Math.max(Math.abs(at(i, 1) - v), Math.abs(at(i, -1) - v));
      });
      return { v, off: Number.isNaN(off) ? Infinity : off };
    }
  }
}

function evaluateAt(x: Pow | Fn, parts: number[]): number {
  if (x.t === 'f') return callReal(x, parts);
  const [b, e] = parts;
  if (x.e.t === 'q') return realPower(b, x.e);
  return b < 0 && !Number.isInteger(e) ? NaN : b ** e;
}
