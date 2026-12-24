/**
 * Expressions as one fraction of two polynomials. Whatever is not a sum, a product or a whole
 * power (x, sin x, e^x, sqrt 2, i) becomes a variable, together with what is known about it:
 * sqrt(2)^2 = 2, i^2 = -1, |x|^2 = x^2.
 */

import { pow, prodOf, sumOf } from './algebra';
import {
  E,
  I,
  ONE,
  baseOf,
  coefficient,
  exponentOf,
  factorsOf,
  isFn,
  isQ,
  isSym,
  isWhole,
  ofRat,
  power,
  s,
  small,
  termsOf,
  withoutCoefficient,
  type Add,
  type Ex
} from './ex';
import { factor } from './factor';
import { Undefined, spend } from './fuel';
import { fn } from './fns';
import * as P from './poly';
import type { Poly } from './poly';
import * as R from './rat';
import { positive, real } from './sign';
import { constant, some } from './tree';

export interface Ratio {
  readonly num: Poly;
  readonly den: Poly;
}

export interface Options {
  /** Sums raised to more than this stay in one piece. */
  expand?: number;
  /** Write sin^2 as 1 - cos^2, or the other way round. */
  trig?: 'sin' | 'cos';
  /** Move roots of sums from the denominator to the numerator. */
  clear?: boolean;
}

/** One variable of the polynomials: a power `1/q` of `atom`. */
interface Generator {
  readonly atom: Ex;
  q: bigint;
}
/** `variable^k` can be replaced by `by`. */
interface Relation {
  readonly k: number;
  readonly by: Poly;
}

type Piece =
  | { readonly atom: Ex; readonly e: R.Rat }
  | { readonly sum: Add; readonly k: number }
  | { readonly number: Ex };

const isOverOne = ({ den }: Ratio): boolean => P.isConstant(den) && den[0]?.c === 1n;

export class Field {
  private readonly gens: Generator[] = [];
  private readonly index = new Map<string, number>();
  private readonly relations: (Relation | undefined)[] = [];
  /** A decimal went in, so decimals come out. */
  private dec = false;

  /** Finds the variables needed for `xs`. Only expressions made of the same parts can be used later. */
  constructor(
    xs: readonly Ex[],
    private readonly options: Options = {}
  ) {
    xs.forEach((x) => this.gather(x));
    spend(50 * (1 + this.gens.length));
    // names first: factors come out with a positive power of x in front
    this.gens.sort(
      (a, b) => this.weight(a.atom) - this.weight(b.atom) || (a.atom.key < b.atom.key ? -1 : 1)
    );
    this.gens.forEach((g, i) => this.index.set(g.atom.key, i));
    this.gens.forEach((g, i) => (this.relations[i] = this.relate(g)));
  }

  private weight(x: Ex): number {
    if (x.t === 's') return x.name === 'i' ? 4 : constant(x) ? 2 : 0;
    return constant(x) ? 3 : 1;
  }

  get size(): number {
    return this.gens.length;
  }
  /** Which variable an expression is, or -1. */
  place(x: Ex): number {
    return this.index.get(x.key) ?? -1;
  }
  atomAt(i: number): { atom: Ex; q: bigint } {
    return this.gens[i];
  }

  private gather(x: Ex): void {
    spend();
    if (x.t === 'q') {
      this.dec ||= x.dec;
      return;
    }
    if (x.t === '+') return x.terms.forEach((t) => this.gather(t));
    if (x.t === '*') {
      this.dec ||= x.c.dec;
      return x.fs.forEach((f) => this.gather(f));
    }
    for (const piece of this.pieces(x)) {
      if ('number' in piece) this.gather(piece.number);
      else if ('sum' in piece) this.gather(piece.sum);
      else this.know(piece.atom, piece.e.d);
    }
  }

  private know(atom: Ex, q: bigint): void {
    const old = this.gens.find((g) => g.atom.key === atom.key);
    const isNewRoot = q > 1n && (!old || old.q === 1n);
    if (old) old.q = R.lcm(old.q, q);
    else this.gens.push({ atom, q });
    // what a relation will need has to be a variable as well
    if (this.hasInside(atom) && isNewRoot) this.gather(atom);
    if (old) return;
    if (isFn(atom, 'abs')) this.gather(atom.args[0]);
    if (isFn(atom, 'sin') && this.options.trig === 'cos') this.know(fn('cos', atom.args[0]), 1n);
    if (isFn(atom, 'cos') && this.options.trig === 'sin') this.know(fn('sin', atom.args[0]), 1n);
  }
  private readonly hasInside = (atom: Ex): boolean => atom.t === '+' || atom.t === '*';

  /** Splits something that is neither a number, a sum nor a product into powers of variables. */
  private pieces(x: Ex): Piece[] {
    const b = baseOf(x);
    const e = exponentOf(x);
    if (e.t === 'q') {
      if (b.t === '+' && e.d === 1n) {
        const k = small(e, 1e6);
        if (k !== null && Math.abs(k) <= (this.options.expand ?? 4)) return [{ sum: b, k }];
      }
      if (b.t === 'q' && b.n < 0n) return [{ atom: x, e: ONE }];
      return [{ atom: b, e }];
    }
    // 6^(2x + 1) = 6 (2^x)^2 (3^x)^2
    const bases: [Ex, R.Rat][] =
      b.t === 'q' && b.n > 0n
        ? [...R.factorWhole(b.n), ...R.factorWhole(b.d).map(([p, k]) => [p, -k] as const)].map(
            ([p, k]) => [ofRat({ n: p, d: 1n }), { n: BigInt(k), d: 1n }]
          )
        : [[b, ONE]];
    const out: Piece[] = [];
    for (const [base, times] of bases) {
      for (const term of termsOf(e)) {
        const c = R.times(coefficient(term), times);
        if (isQ(term)) out.push({ number: pow(base, ofRat(c)) });
        else out.push({ atom: power(base, withoutCoefficient(term)), e: c });
      }
    }
    return out;
  }

  private relate({ atom, q }: Generator): Relation | undefined {
    if (atom.t === 'q' && q > 1n) return { k: Number(q), by: P.constantPoly(atom.n, this.size) };
    if (isSym(atom, 'i')) return { k: 2, by: P.constantPoly(-1n, this.size) };
    // where sqrt|x| turns up as well, the variable is sqrt|x|, and only its fourth power is x^2
    if (isFn(atom, 'abs') && real(atom.args[0])) return this.toRelation(atom.args[0], 2 * Number(q), 2);
    if (this.hasInside(atom) && q > 1n) return this.toRelation(atom, Number(q));
    const { trig } = this.options;
    if (trig && q === 1n && isFn(atom, trig === 'cos' ? 'sin' : 'cos')) {
      const other = this.place(fn(trig, atom.args[0]));
      if (other < 0) return undefined;
      const square = P.variable(other, this.size, 2 * Number(this.gens[other].q));
      return { k: 2, by: P.minus(P.constantPoly(1n, this.size), square) };
    }
    return undefined;
  }
  /** `variable^k` is `x^power`, as long as that is a polynomial. */
  private toRelation(x: Ex, k: number, power = 1): Relation | undefined {
    const { num, den } = this.build(x);
    return isOverOne({ num, den }) ? { k, by: P.raise(num, power) } : undefined;
  }

  /** The highest power of a variable that is not better written with the others. */
  highest(i: number): number {
    return (this.relations[i]?.k ?? Infinity) - 1;
  }

  reduce(p: Poly): Poly {
    let out = p;
    for (let again = true; again; ) {
      again = false;
      this.relations.forEach((r, i) => {
        if (!r || !out.some((t) => t.e[i] >= r.k)) return;
        again = true;
        let next: Poly = [];
        for (const t of out) {
          const times = Math.floor(t.e[i] / r.k);
          const left: Poly = [{ e: t.e.map((k, j) => (j === i ? k - times * r.k : k)), c: t.c }];
          next = P.plus(next, times ? P.times(left, P.raise(r.by, times)) : left);
        }
        out = next;
      });
    }
    return out;
  }

  /** The fraction an expression is, in lowest terms. */
  ratio(x: Ex): Ratio {
    return this.cancel(this.build(x));
  }

  cancel(r: Ratio): Ratio {
    let num = this.reduce(r.num);
    let den = this.reduce(r.den);
    if (den.length === 0) throw new Undefined();
    [num, den] = this.clearRoots(num, den);
    if (this.options.clear) [num, den] = this.liftRoots(num, den);
    if (num.length === 0) return { num, den: P.constantPoly(1n, this.size) };
    const g = P.gcd(num, den);
    num = P.divide(num, g)!;
    den = P.divide(den, g)!;
    return den[0].c < 0n ? { num: P.scaled(num, -1n), den: P.scaled(den, -1n) } : { num, den };
  }

  /** 1/(1 + sqrt 2) = sqrt 2 - 1: roots of numbers and i do not stay in a constant denominator. */
  private clearRoots(num: Poly, den: Poly): [Poly, Poly] {
    for (let i = 0; i < this.size; i++) {
      const r = this.relations[i];
      if (r?.k !== 2 || !P.isConstant(r.by) || P.degree(den, i) === 0) continue;
      const others = P.usedVars(den).filter((j) => j !== i);
      if (others.some((j) => !this.relations[j] || !P.isConstant(this.relations[j]!.by))) continue;
      const [a, b] = P.coefficientsIn(den, i);
      const mirrored = P.minus(a, P.times(b, P.variable(i, this.size)));
      num = this.reduce(P.times(num, mirrored));
      den = this.reduce(P.times(den, mirrored));
      if (den.length === 0) throw new Undefined();
    }
    return [num, den];
  }

  /** a/sqrt(u) = a sqrt(u)/u, and x^2/|x| = |x| */
  private liftRoots(num: Poly, den: Poly): [Poly, Poly] {
    this.relations.forEach((r, i) => {
      const { atom, q } = this.gens[i];
      if (!r || P.isConstant(r.by) || (q === 1n && !isFn(atom, 'abs'))) return;
      const below = Math.min(...den.map((t) => t.e[i]));
      if (below === 0) return;
      const missing = P.variable(i, this.size, r.k - below);
      num = this.reduce(P.times(num, missing));
      den = this.reduce(P.times(den, missing));
    });
    return [num, den];
  }

  private build(x: Ex): Ratio {
    const one = P.constantPoly(1n, this.size);
    if (x.t === 'q') return { num: P.constantPoly(x.n, this.size), den: P.constantPoly(x.d, this.size) };
    if (x.t === '+') {
      const parts = x.terms.map((t) => this.build(t));
      const [plain, others] = [parts.filter(isOverOne), parts.filter((r) => !isOverOne(r))];
      const whole = { num: P.total(plain.map((r) => r.num)), den: one };
      return (plain.length ? [whole, ...others] : others).reduce((a, b) => this.join(a, b));
    }
    if (x.t === '*') {
      const parts = x.fs.map((f) => this.build(f));
      return parts.reduce(
        (a, b) => ({ num: P.times(a.num, b.num), den: P.times(a.den, b.den) }),
        this.build(x.c)
      );
    }
    let out: Ratio = { num: one, den: one };
    for (const piece of this.pieces(x)) {
      let part: Ratio;
      if ('number' in piece) part = this.build(piece.number);
      else if ('sum' in piece) {
        const base = this.build(piece.sum);
        const [num, den] = [base.num, base.den].map((p) => P.raise(p, Math.abs(piece.k)));
        part = { num, den };
        if (piece.k < 0) {
          if (this.reduce(num).length === 0) throw new Undefined();
          part = { num: den, den: num };
        }
      } else {
        const i = this.index.get(piece.atom.key)!;
        const k = Number((piece.e.n * this.gens[i].q) / piece.e.d);
        const v = P.variable(i, this.size, Math.abs(k));
        part = k < 0 ? { num: one, den: v } : { num: v, den: one };
      }
      out = { num: P.times(out.num, part.num), den: P.times(out.den, part.den) };
    }
    return out;
  }

  private join(a: Ratio, b: Ratio): Ratio {
    const g = P.gcd(a.den, b.den);
    const [da, db] = [P.divide(a.den, g)!, P.divide(b.den, g)!];
    return { num: P.plus(P.times(a.num, db), P.times(b.num, da)), den: P.times(a.den, db) };
  }

  /** A product of powers of the variables back as an expression. */
  private monomial(e: readonly number[]): Ex[] {
    return e.flatMap((k, i) => {
      if (k === 0) return [];
      const { atom, q } = this.gens[i];
      return [pow(atom, ofRat(R.rat(BigInt(k), q)))];
    });
  }
  number(c: R.Rat): Ex {
    return ofRat(c, this.dec);
  }

  /** The polynomial as a sum, every coefficient divided by `over`. */
  toSum(p: Poly, over = 1n): Ex {
    return sumOf(p.map((t) => prodOf([this.number(R.rat(t.c, over)), ...this.monomial(t.e)])));
  }
  /** The polynomial as a product, to the power `sign`. */
  toProduct(p: Poly, sign: 1 | -1): Ex[] {
    const { c, fs } = factor(p);
    const front = this.number(sign === 1 ? { n: c, d: 1n } : R.rat(1n, c));
    return [front, ...fs.map(([f, k]) => pow(this.toSum(f), ofRat({ n: BigInt(sign * k), d: 1n })))];
  }
}
