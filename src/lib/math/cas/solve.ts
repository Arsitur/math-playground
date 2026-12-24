/**
 * All real solutions of an equation, exactly, or nothing at all: every step keeps every solution,
 * and whatever a step such as squaring adds is sorted out at the end by trying it.
 *
 * Letters other than the unknown stand for numbers that are not special: a x = b has the solution
 * b/a, without a word about a = 0.
 */

import { div, expOf, mul, negate, pow, prodOf, scale, sqrt, sub, sumOf } from './algebra';
import {
  E,
  HALF,
  MINUS,
  ONE,
  PI,
  TWO,
  ZERO,
  coefficient,
  equal,
  isFn,
  isQ,
  isScalar,
  isSym,
  isZero,
  ofRat,
  q,
  s,
  type Ex,
  type Fn,
  type Pow
} from './ex';
import { factor } from './factor';
import { spend } from './fuel';
import { fn, signOf } from './fns';
import { tidy } from './lines';
import { evaluate } from './numeric';
import * as P from './poly';
import type { Poly } from './poly';
import { provenZero } from './prove';
import * as R from './rat';
import { Field } from './ratio';
import { squareRootOf } from './roots';
import { randomFrom } from './sample';
import { real } from './sign';
import { realRoots } from './sturm';
import { constant, depends, namesIn } from './tree';

export function solutionsOf(left: Ex, right: Ex, v: string): Ex[] | null {
  if (!isScalar(left) || !isScalar(right) || !real(left) || !real(right)) return null;
  const x = sub(left, right);
  const found = new Solver(v).zeros(x);
  if (!found) return null;
  const kept: Ex[] = [];
  for (const y of found) {
    const fits = isSolution(left, right, v, y);
    if (fits === null) return null;
    if (fits && !kept.some((k) => equal(k, y) || provenZero(sub(k, y)))) kept.push(y);
  }
  return kept.every(constant) ? kept.sort((a, b) => evaluate(a, {}) - evaluate(b, {})) : kept;
}

/** Tries a solution out in decimals. Null when that settles nothing. */
function isSolution(left: Ex, right: Ex, v: string, y: Ex): boolean | null {
  const names = [...new Set([...namesIn(left), ...namesIn(right), ...namesIn(y)])].filter((n) => n !== v);
  const next = randomFrom('solve');
  let good = 0;
  let bad = 0;
  for (let i = 0; i < (names.length ? 12 : 1); i++) {
    const env = Object.fromEntries(names.map((n) => [n, (0.2 + 3 * next()) * (i % 3 === 2 ? -1 : 1)]));
    const at = evaluate(y, env);
    if (!Number.isFinite(at)) continue;
    const [a, b] = [evaluate(left, { ...env, [v]: at }), evaluate(right, { ...env, [v]: at })];
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
    // a root is only as exact as the slope allows, so nudge x by a rounding error as well
    const wiggle = Math.abs(at) * 1e-14 + 1e-14;
    const slack = [-wiggle, wiggle].map((h) => {
      const there = { ...env, [v]: at + h };
      return Math.abs(evaluate(left, there) - evaluate(right, there) - (a - b));
    });
    const noise = Math.max(...slack.filter(Number.isFinite), 0);
    const allowed = 1e-9 * Math.max(1e-3, Math.abs(a), Math.abs(b)) + 4 * noise;
    if (Math.abs(a - b) <= allowed) good++;
    else bad++;
  }
  if (good && bad) return null;
  return good > 0;
}

class Solver {
  constructor(private readonly v: string) {}

  /** Everything that makes `x` zero, and maybe a little more. */
  zeros(x: Ex): Ex[] | null {
    spend(20);
    if (isSym(x, this.v)) return [ZERO];
    if (!depends(x, this.v)) return isZero(x) || provenZero(x) ? null : [];
    const field = new Field([x], { expand: 12 });
    const { num } = field.ratio(x);
    if (num.length === 0) return null;
    return this.all(factor(num).fs.map(([p]) => this.zerosOf(p, field)));
  }

  private all(parts: readonly (Ex[] | null)[]): Ex[] | null {
    return parts.some((p) => !p) ? null : (parts as Ex[][]).flat();
  }

  private zerosOf(p: Poly, field: Field): Ex[] | null {
    const moving = P.usedVars(p).filter((i) => depends(field.atomAt(i).atom, this.v));
    if (moving.length === 0) return [];
    if (moving.length > 1) {
      return (
        this.withoutRoots(p, field, moving) ??
        this.logs(p, field, moving) ??
        this.powers(p, field, moving)
      );
    }
    const [i] = moving;
    const { atom, q: root } = field.atomAt(i);
    const values = this.roots(p, i, field);
    // the variable is atom^(1/root)
    const unknown = root === 1n ? atom : pow(atom, q(1n, root));
    return values && this.all(values.map((y) => this.invert(unknown, y)));
  }

  /** The numbers y with c0 + c1 y + c2 y^2 + ... = 0. */
  private roots(p: Poly, i: number, field: Field): Ex[] | null {
    const cs = P.coefficientsIn(p, i).map((c) => field.toSum(c));
    if (cs.length === 2) return [negate(div(cs[0], cs[1]))];
    if (cs.length === 3) {
      const [c, b, a] = cs;
      const gap = tidy(sub(pow(b, TWO), scale(q(4), mul(a, c))));
      if (constant(gap) && signOf(gap) < 0) return [];
      const root = squareRootOf(gap) ?? sqrt(gap);
      // from small to large, as far as that can be told
      const w = coefficient(a).n < 0n ? negate(root) : root;
      const under = pow(scale(TWO, a), MINUS);
      return isZero(w)
        ? [negate(mul(b, under))]
        : [mul(sub(negate(b), w), under), mul(sub(w, b), under)];
    }
    // a polynomial in y^2, y^3, ...
    const step = cs.reduce((g, c, k) => (isZero(c) ? g : Number(R.gcd(BigInt(g), BigInt(k)))), 0);
    if (step > 1) {
      const smaller = p.map((t) => ({ e: t.e.map((k, j) => (j === i ? k / step : k)), c: t.c }));
      const values = this.roots(smaller, i, field);
      const name = '\u00a7y';
      const inner = new Solver(name);
      return values && this.all(values.map((y) => inner.invert(pow(s(name), q(step)), y)));
    }
    if (P.usedVars(p).length === 1 && realRoots(p, i) === 0) return [];
    return null;
  }

  /** A g + B = 0 with g a square root or | |: then A^2 g^2 = B^2, which has no g any more. */
  private withoutRoots(p: Poly, field: Field, moving: readonly number[]): Ex[] | null {
    const i = moving.find((j) => field.highest(j) === 1 && !isFn(field.atomAt(j).atom, 'sin'));
    if (i === undefined) return null;
    const [b, a] = P.coefficientsIn(p, i);
    const g = P.variable(i, field.size);
    const squared = P.minus(P.times(P.times(a, a), field.reduce(P.times(g, g))), P.times(b, b));
    const next = field.reduce(squared);
    if (next.length === 0) return null;
    return this.all(factor(next).fs.map(([f]) => this.zerosOf(f, field)));
  }

  /** ln a + 2 ln b = c is a b^2 = e^c */
  private logs(p: Poly, field: Field, moving: readonly number[]): Ex[] | null {
    const product: Ex[] = [];
    const rest: Ex[] = [];
    for (const t of p) {
      const mine = moving.filter((i) => t.e[i] > 0);
      if (mine.length === 0) {
        rest.push(field.toSum([t]));
        continue;
      }
      const { atom } = field.atomAt(mine[0]);
      const isLone = t.e.every((k, i) => k === (i === mine[0] ? 1 : 0));
      if (!isLone || !isFn(atom, 'ln')) return null;
      product.push(pow(atom.args[0], ofRat({ n: t.c, d: 1n })));
    }
    return this.zeros(sub(prodOf(product), expOf(negate(sumOf(rest)))));
  }

  /** A a^f(x) = B b^g(x): the logarithms of both sides have to agree. */
  private powers(p: Poly, field: Field, moving: readonly number[]): Ex[] | null {
    if (p.length !== 2) return null;
    const sides = p.map((t) => {
      const logs: Ex[] = [];
      const front: Ex[] = [field.toSum([{ e: t.e.map((k, i) => (moving.includes(i) ? 0 : k)), c: t.c }])];
      for (const i of moving) {
        if (t.e[i] === 0) continue;
        const { atom, q: root } = field.atomAt(i);
        if (atom.t !== '^' || depends(atom.b, this.v)) return null;
        logs.push(mul(q(t.e[i]), pow(q(root), MINUS), atom.e, fn('ln', atom.b)));
      }
      return { log: sumOf(logs), front: prodOf(front) };
    });
    const [a, b] = sides;
    if (!a || !b) return null;
    const ratio = negate(div(b.front, a.front));
    if (constant(ratio) && signOf(ratio) <= 0) return signOf(ratio) < 0 ? [] : null;
    return this.zeros(sub(sub(a.log, b.log), fn('ln', ratio)));
  }

  /** All v with g(v) = c. */
  invert(g: Ex, c: Ex): Ex[] | null {
    if (isSym(g, this.v)) return [c];
    if (g.t === '^') return this.invertPower(g, c);
    if (g.t === 'f' && !g.own) return this.invertFunction(g, c);
    return g.t === '+' || g.t === '*' ? this.zeros(sub(g, c)) : null;
  }

  private equals(inner: Ex, ...values: Ex[]): Ex[] | null {
    return this.all(values.map((c) => this.zeros(sub(inner, c))));
  }

  private invertPower({ b, e }: Pow, c: Ex): Ex[] | null {
    const sign = signOf(c);
    if (!depends(b, this.v)) {
      if (signOf(b) <= 0 && constant(b)) return null;
      if (sign < 0 || isZero(c)) return [];
      const exact = isQ(b) && isQ(c) ? fn('log', c, b) : null;
      return this.equals(e, exact && isQ(exact) ? exact : div(fn('ln', c), fn('ln', b)));
    }
    if (!isQ(e)) return null;
    if (isZero(c)) return e.n > 0n ? this.zeros(b) : [];
    const back = pow(c, ofRat(R.over({ n: 1n, d: 1n }, e)));
    if (e.n % 2n !== 0n && e.d % 2n !== 0n) return this.equals(b, back);
    if (sign < 0) return [];
    if (e.n % 2n === 0n) return this.equals(b, negate(back), back);
    // an even root is never negative, and for a letter we cannot tell
    return sign > 0 ? this.equals(b, back) : null;
  }

  private invertFunction(g: Fn, c: Ex): Ex[] | null {
    const [u, ...more] = g.args;
    if (more.some((k) => depends(k, this.v))) return null;
    const sign = signOf(c);
    /** Whether c lies strictly between two numbers; null when that cannot be told. */
    const between = (low: Ex, high: Ex): boolean | null => {
      const [a, b] = [signOf(sub(c, low)), signOf(sub(high, c))];
      if (a < 0 || b < 0) return false;
      return a > 0 && b > 0 ? true : isZero(sub(c, low)) || isZero(sub(high, c)) ? false : null;
    };
    const within = (low: Ex, high: Ex, ...values: Ex[]): Ex[] | null => {
      const inside = between(low, high);
      return inside === null ? null : inside ? this.equals(u, ...values) : [];
    };
    const half = scale(HALF, PI);
    switch (g.name) {
      case 'ln':
        return this.equals(u, pow(E, c));
      case 'log':
        return this.equals(u, pow(more[0] ?? q(10), c));
      case 'abs':
        if (isZero(c)) return this.zeros(u);
        return sign < 0 ? [] : sign > 0 ? this.equals(u, negate(c), c) : null;
      case 'sin':
      case 'cos':
        // inside -1..1 there is no end to them
        return signOf(sub(pow(c, TWO), ONE)) > 0 ? [] : null;
      case 'arctan':
        return more.length ? null : within(negate(half), half, fn('tan', c));
      case 'arcsin':
        return isZero(sub(pow(c, TWO), pow(half, TWO)))
          ? this.equals(u, fn('sin', c))
          : within(negate(half), half, fn('sin', c));
      case 'arccos':
        return isZero(c) || equal(c, PI) ? this.equals(u, fn('cos', c)) : within(ZERO, PI, fn('cos', c));
      case 'sinh':
        return this.equals(u, fn('arcsinh', c));
      case 'cosh': {
        const above = signOf(sub(c, ONE));
        if (above > 0) return this.equals(u, negate(fn('arccosh', c)), fn('arccosh', c));
        return isZero(sub(c, ONE)) ? this.zeros(u) : above < 0 ? [] : null;
      }
      case 'tanh':
        return within(MINUS, ONE, fn('arctanh', c));
      case 'arcsinh':
        return this.equals(u, fn('sinh', c));
      case 'arccosh':
        return sign < 0 ? [] : sign > 0 || isZero(c) ? this.equals(u, fn('cosh', c)) : null;
      case 'arctanh':
        return this.equals(u, fn('tanh', c));
      case 'sigmoid':
        return within(ZERO, ONE, fn('ln', div(c, sub(ONE, c))));
      case 'softplus':
        return sign > 0 ? this.equals(u, fn('ln', sub(pow(E, c), ONE))) : sign < 0 || isZero(c) ? [] : null;
      default:
        return null;
    }
  }
}
