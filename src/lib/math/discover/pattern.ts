/**
 * Guessing the rule behind a sequence of numbers: 1, 3, 6, 10, 15 looks like n(n+1)/2.
 *
 * Every rule has some freedom, and that much of the sequence proves nothing: any three numbers lie
 * on a parabola. So a rule only counts when it gets values right that it was not made from, and
 * when it is shorter than simply listing the numbers.
 */

import { factor } from '../cas/factor';
import * as R from '../cas/rat';
import type { Rat } from '../cas/rat';
import type { Hint } from '../world-types';
import {
  ONE,
  applied,
  hintOf,
  inside,
  minus,
  numeral,
  over,
  plus,
  portion,
  power,
  root,
  symbol,
  times,
  type Form
} from './form';
import { fraction } from './recognize';

/** Real computations are off by about this much. */
const NOISE = 1e-12;
/** Rules are made from at most this many values and then tried on all of them. */
const MOST = 40;

/** A formula `top/bottom`, kept apart so that a sign or a constant can still join the top. */
interface Rule {
  readonly top: Form;
  readonly bottom: Form;
  readonly at: (n: number) => number;
}

export function pattern(
  values: readonly number[],
  start: number,
  index: string,
  /** Whether a rule from one to the next is worth telling: not when that is how they were made. */
  steps = true
): Hint | null {
  if (values.length < 3 || !values.every(Number.isFinite) || !Number.isInteger(start)) return null;
  if (values.every((v) => v === values[0])) return null;
  const rule = new Finder(start, index, 1, steps).find(values);
  return rule && hintOf(over(rule.top, rule.bottom));
}

const ZERO: Rat = { n: 0n, d: 1n };
const UNIT: Rat = { n: 1n, d: 1n };
const whole = (n: number | bigint): Rat => ({ n: BigInt(n), d: 1n });
const isZero = (a: Rat): boolean => a.n === 0n;
const isUnit = (a: Rat): boolean => a.n === 1n && a.d === 1n;
const equal = (a: Rat, b: Rat): boolean => a.n === b.n && a.d === b.d;
const sub = (a: Rat, b: Rat): Rat => R.plus(a, R.minus(b));
/** Information in a number: about one bit more for every doubling. */
const bitsOf = (a: Rat): number => Math.log2(1 + Math.abs(Number(a.n))) + Math.log2(Number(a.d)) + 1;
const total = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);

/** The fraction a decimal stands for, or null for things like pi. */
function exactly(x: number): Rat | null {
  if (x === 0) return ZERO;
  if (Number.isInteger(x)) return Number.isSafeInteger(x) ? whole(x) : null;
  const found = fraction(Math.abs(x), NOISE, 1e7);
  return found && R.rat(BigInt(found[0]) * (x < 0 ? -1n : 1n), BigInt(found[1]));
}

/** Constants a whole sequence may be a multiple of. */
const UNITS: readonly (readonly [number, Form])[] = [
  [Math.PI, symbol('π', '\\pi')],
  [Math.PI ** 2, power(symbol('π', '\\pi'), numeral(2))],
  [Math.E, symbol('e', 'e')],
  [Math.SQRT2, root(numeral(2))],
  [Math.sqrt(3), root(numeral(3))],
  [Math.sqrt(5), root(numeral(5))],
  [Math.LN2, applied('ln', numeral(2))],
  [Math.sqrt(Math.PI), root(symbol('π', '\\pi'))]
];

class Finder {
  private readonly n: Form;

  constructor(
    private readonly start: number,
    private readonly index: string,
    /** How many times it may look at differences instead. */
    private readonly depth: number,
    private readonly steps: boolean
  ) {
    this.n = symbol(index, index);
  }

  find(values: readonly number[]): Rule | null {
    const fits = (rule: Rule | null): Rule | null => (rule && this.holds(rule, values) ? rule : null);
    return fits(this.ofExact(values)) ?? fits(this.ofMultiples(values)) ?? fits(this.ofUndone(values));
  }

  /** Tries a rule on every value, also on those it was not made from. */
  private holds(rule: Rule, values: readonly number[]): boolean {
    const size = values.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    return values.every((v, i) => {
      const off = Math.abs(rule.at(this.start + i) - v);
      return off <= 1e-9 * Math.abs(v) + 1e-12 * size;
    });
  }

  private ofExact(values: readonly number[]): Rule | null {
    const exact: Rat[] = [];
    for (const v of values.slice(0, MOST)) {
      const a = exactly(v);
      if (!a) break;
      exact.push(a);
    }
    // 25! is too long to be exact, but the ones before it are not
    if (exact.length < Math.min(values.length, 6) || exact.length < 3) return null;
    return this.rule(exact);
  }

  private rule(xs: readonly Rat[]): Rule | null {
    if (xs.every((x) => equal(x, xs[0]))) return null;
    return (
      this.polynomial(xs, 2) ??
      this.geometric(xs) ??
      this.factorial(xs) ??
      this.polynomial(xs, 6) ??
      this.alternating(xs) ??
      this.oneOver(xs) ??
      this.quotient(xs) ??
      this.powerTimes(xs) ??
      this.known(xs) ??
      this.repeating(xs) ??
      (this.steps ? this.stepByStep(xs) : null) ??
      this.addedUp(xs)
    );
  }

  /** A rule is worth stating when it takes less than the numbers themselves. */
  private readonly pays = (cost: readonly Rat[], xs: readonly Rat[]): boolean =>
    total(cost.filter((c) => !isZero(c)).map(bitsOf)) + 3 <= total(xs.map(bitsOf));

  private polynomial(xs: readonly Rat[], highest: number): Rule | null {
    const cs = this.coefficients(xs, Math.min(highest, xs.length - 2));
    if (!cs || cs.length < 2 || !this.pays(cs, xs)) return null;
    return { ...this.written(cs), at: (n) => cs.reduceRight((v, c) => v * n + R.toNumber(c), 0) };
  }

  /** c0 + c1 n + c2 n^2 + ... through all the values, from their differences. */
  private coefficients(xs: readonly Rat[], highest: number): Rat[] | null {
    const tops: Rat[] = [];
    let row = xs;
    while (!row.every(isZero)) {
      if (tops.length > highest) return null;
      tops.push(row[0]);
      row = row.slice(1).map((x, i) => sub(x, row[i]));
    }
    // Newton: x(n) = sum of tops[k] (n - s)(n - s - 1)...(n - s - k + 1)/k!
    let cs: Rat[] = [];
    let steps: Rat[] = [UNIT];
    tops.forEach((top, k) => {
      steps.forEach((c, i) => (cs[i] = R.plus(cs[i] ?? ZERO, R.times(top, c))));
      const at = whole(this.start + k);
      const by = R.rat(1n, BigInt(k + 1));
      steps = Array.from({ length: steps.length + 1 }, (_, i) =>
        R.times(by, sub(steps[i - 1] ?? ZERO, R.times(at, steps[i] ?? ZERO)))
      );
    });
    while (cs.length && isZero(cs[cs.length - 1])) cs = cs.slice(0, -1);
    return cs;
  }

  /** Polynomials in the shorter of the two usual ways: 2n + 1, n² − 1, n(n+1)/2. */
  private written(cs: readonly Rat[]): { top: Form; bottom: Form } {
    const d = cs.reduce((m, c) => R.lcm(m, c.d), 1n);
    if (cs.some(isMeasured) && cs.every((c) => R.toDecimal(c, 6) !== null)) {
      return { top: this.sum(cs.map((c) => [c, decimal(c)])), bottom: ONE };
    }
    const wholes = cs.map((c) => R.times(c, whole(d)));
    const sum = this.sum(wholes.map((c) => [c, numeral(R.abs(c.n))]));
    const { c, fs } = factor(
      wholes.map((a, i) => ({ e: [i], c: a.n })).filter((t) => t.c !== 0n).reverse()
    );
    if (fs.some(([p]) => p[0].e[0] > 1) || (fs.length === 1 && fs[0][1] === 1)) {
      return { top: sum, bottom: numeral(d) };
    }
    const parts = fs
      .map(([p, k]) => ({ a: p[0].c, b: p.length > 1 ? p[1].c : 0n, k }))
      .sort((x, y) => Number(x.a - y.a) || Number(R.abs(x.b) - R.abs(y.b)) || Number(x.b - y.b));
    const factors = parts.map(({ a, b, k }) => {
      const line = this.sum([[whole(b), numeral(R.abs(b))], [whole(a), numeral(R.abs(a))]]);
      return power(line, numeral(k));
    });
    const product = [numeral(R.abs(c)), ...factors].reduce((a, b) => times(a, b));
    const signed = c < 0n ? minus(product) : product;
    const bonus = parts[0].b === 0n ? 3 : 0;
    const best = signed.text.length - bonus <= sum.text.length ? signed : sum;
    return { top: best, bottom: numeral(d) };
  }

  /** Terms from the highest power down, or up when that avoids a leading minus: 10 − 3n. */
  private sum(cs: readonly (readonly [Rat, Form])[]): Form {
    const terms = cs
      .map(([c, size], i): [1 | -1, Form] => [c.n < 0n ? -1 : 1, this.monomial(size, i)])
      .filter((_, i) => !isZero(cs[i][0]))
      .reverse();
    return plus(terms[0][0] < 0 && terms[terms.length - 1][0] > 0 ? terms.reverse() : terms);
  }
  private monomial(size: Form, k: number): Form {
    return k === 0 ? size : times(size, power(this.n, numeral(k)));
  }

  /** a r^n + b */
  private geometric(xs: readonly Rat[]): Rule | null {
    if (xs.length < 4) return null;
    const steps = xs.slice(1).map((x, i) => sub(x, xs[i]));
    if (steps.some(isZero)) return null;
    const r = R.over(steps[1], steps[0]);
    if (isUnit(r) || !steps.every((d, i) => i === 0 || equal(d, R.times(r, steps[i - 1])))) return null;
    if (r.n === -r.d) return null;
    const first = R.over(steps[0], sub(r, UNIT));
    const b = sub(xs[0], first);
    if (!this.pays([first, r, b], xs)) return null;
    if (xs.length < 5 && !isZero(b) && bitsOf(r) + bitsOf(b) > 8) return null;
    const { top, bottom } = this.powers(first, r);
    const at = (n: number): number =>
      R.toNumber(first) * R.toNumber(r) ** (n - this.start) + R.toNumber(b);
    if (isZero(b)) return { top, bottom, at };
    // 2ⁿ − 1, but 1 − 1/2ⁿ
    const negative = first.n < 0n;
    const { top: size, bottom: under } = this.powers({ n: R.abs(first.n), d: first.d }, r);
    const moving: [1 | -1, Form] = [negative ? -1 : 1, over(size, under)];
    const still: [1 | -1, Form] = [b.n < 0n ? -1 : 1, over(numeral(R.abs(b.n)), numeral(b.d))];
    return { top: plus(negative && b.n > 0n ? [still, moving] : [moving, still]), bottom: ONE, at };
  }

  /** first · r^(n - start), with whatever exponent makes it simplest: 2ⁿ⁻¹, 3·2ⁿ, 1/2ⁿ. */
  private powers(first: Rat, r: Rat): { top: Form; bottom: Form } {
    // 1/2ⁿ rather than (1/2)ⁿ
    const upside = r.n === 1n;
    const base = baseOf(upside ? R.over(UNIT, r) : r);
    let best: { top: Form; bottom: Form } | null = null;
    let least = Infinity;
    for (const shift of [0, 1, -1, 2, -2, 3, -3]) {
      const c = R.times(first, R.raise(r, shift - this.start));
      // the exponent says less than a number in front: 2ⁿ⁻¹, not 2ⁿ/2, but 3·2ⁿ stays
      const cost = (isUnit({ n: R.abs(c.n), d: c.d }) ? 0 : bitsOf(c)) + Math.abs(shift) * 0.9;
      if (cost >= least) continue;
      least = cost;
      const up = power(base, this.shifted(-shift));
      const size = numeral(R.abs(c.n));
      const top = upside ? size : times(size, up);
      best = {
        top: c.n < 0n ? minus(top) : top,
        bottom: upside ? times(numeral(c.d), up) : numeral(c.d)
      };
    }
    return best!;
  }

  /** `n+2`, for the inside of something. */
  private shifted(by: number): Form {
    if (by === 0) return this.n;
    return plus([[1, this.n], [by < 0 ? -1 : 1, numeral(Math.abs(by))]]);
  }

  /** c r^n (n + s)! or one over it: each value is the one before times something straight in n. */
  private factorial(xs: readonly Rat[]): Rule | null {
    if (xs.length < 4 || xs.some(isZero)) return null;
    const ratios = xs.slice(1).map((x, i) => R.over(x, xs[i]));
    for (const upside of [false, true]) {
      const line = upside ? ratios.map((q) => R.over(UNIT, q)) : ratios;
      const r = sub(line[1], line[0]);
      if (isZero(r) || !line.every((q, i) => i === 0 || equal(sub(q, line[i - 1]), r))) continue;
      // the step from n to n + 1 multiplies by r (n + s + 1)
      const s = R.plus(R.over(line[0], r), whole(-this.start - 1));
      if (s.d !== 1n || s.n + BigInt(this.start) < 0n || R.abs(s.n) > 9n) continue;
      const shift = Number(s.n);
      const first = this.start + shift;
      let f = UNIT;
      for (let k = 2; k <= first; k++) f = R.times(f, whole(k));
      const front = upside ? R.times(xs[0], f) : R.over(xs[0], f);
      const rate = upside ? R.over(UNIT, r) : r;
      if (!this.pays([front, rate, s], xs)) continue;
      const what = shift ? inside(this.shifted(shift)) : this.n;
      const bang = symbol(`${what.text}!`, `${what.latex}!`);
      const scale = isUnit(rate)
        ? { top: numeral(front.n), bottom: numeral(front.d) }
        : this.powers(front, rate);
      const at = (n: number): number => {
        let v = R.toNumber(front) * R.toNumber(rate) ** (n - this.start);
        for (let k = 2; k <= n + shift; k++) v = upside ? v / k : v * k;
        return v;
      };
      return upside
        ? { top: scale.top, bottom: times(scale.bottom, bang), at }
        : { top: times(scale.top, bang), bottom: scale.bottom, at };
    }
    return null;
  }

  /** (−1)ⁿ times a rule for the sizes. */
  private alternating(xs: readonly Rat[]): Rule | null {
    const sign = (x: Rat): number => (x.n > 0n ? 1 : x.n < 0n ? -1 : 0);
    if (xs.length < 4 || sign(xs[0]) === 0) return null;
    if (!xs.every((x, i) => sign(x) === (i % 2 ? -1 : 1) * sign(xs[0]))) return null;
    const sizes = xs.map((x) => ({ n: R.abs(x.n), d: x.d }));
    const same = sizes.every((x) => equal(x, sizes[0]));
    const inner: Rule | null = same
      ? { top: numeral(sizes[0].n), bottom: numeral(sizes[0].d), at: () => R.toNumber(sizes[0]) }
      : this.rule(sizes);
    if (!inner) return null;
    const even = (this.start % 2 === 0) === (sign(xs[0]) > 0);
    const flip = power(numeral(-1), even ? this.n : this.shifted(1));
    return {
      top: times(flip, inner.top),
      bottom: inner.bottom,
      at: (n) => (((n % 2 === 0) === even ? 1 : -1) * inner.at(n))
    };
  }

  /** One over a polynomial: 1/n², 1/(n(n+1)). */
  private oneOver(xs: readonly Rat[]): Rule | null {
    if (xs.length < 4 || xs.some(isZero)) return null;
    const below = xs.map((x) => R.over(UNIT, x));
    const cs = this.coefficients(below, Math.min(4, xs.length - 2));
    if (!cs || cs.length < 2 || !this.pays(cs, xs)) return null;
    const { top, bottom } = this.written(cs);
    return { top: bottom, bottom: top, at: (n) => 1 / cs.reduceRight((v, c) => v * n + R.toNumber(c), 0) };
  }

  /** (a n + b)/(n + d), such as n/(n+1). */
  private quotient(xs: readonly Rat[]): Rule | null {
    if (xs.length < 5) return null;
    // a n + b - d x = n x for three values, then look at the others
    const n = (i: number): Rat => whole(this.start + i);
    const line = (i: number): Rat[] => [n(i), UNIT, R.minus(xs[i]), R.times(n(i), xs[i])];
    const found = solveSmall([line(0), line(1), line(2)]);
    if (!found) return null;
    const [a, b, d] = found;
    const fits = xs.every((x, i) => {
      const below = R.plus(n(i), d);
      return !isZero(below) && equal(R.over(R.plus(R.times(a, n(i)), b), below), x);
    });
    if (!fits || !this.pays([a, b, d], xs)) return null;
    const m = [a, b, d].reduce((k, c) => R.lcm(k, c.d), 1n);
    const line2 = (p: Rat, q: Rat): Form => {
      const cs = [q, p].map((c) => R.times(c, whole(m)));
      return this.sum(cs.map((c) => [c, numeral(R.abs(c.n))]));
    };
    const at = (k: number): number => (R.toNumber(a) * k + R.toNumber(b)) / (k + R.toNumber(d));
    return { top: line2(a, b), bottom: line2(UNIT, d), at };
  }

  /** A polynomial times a power: n 2ⁿ, n/2ⁿ. */
  private powerTimes(xs: readonly Rat[]): Rule | null {
    if (xs.length < 5) return null;
    for (const [p, q] of [[2, 1], [1, 2], [3, 1], [1, 3], [10, 1], [1, 10], [4, 1], [1, 4]]) {
      const r = R.rat(BigInt(p), BigInt(q));
      const rest = xs.map((x, i) => R.over(x, R.raise(r, this.start + i)));
      const cs = this.coefficients(rest, Math.min(3, xs.length - 4));
      if (!cs || cs.length < 2 || !this.pays([...cs, r], xs)) continue;
      const { top, bottom } = this.written(cs);
      const up = power(numeral(Math.max(p, q)), this.n);
      const at = (n: number): number =>
        cs.reduceRight((v, c) => v * n + R.toNumber(c), 0) * (p / q) ** n;
      return p > 1 ? { top: times(top, up), bottom, at } : { top, bottom: times(bottom, up), at };
    }
    return null;
  }

  /** Famous sequences without a simple formula, or with one that is hard to see. */
  private known(xs: readonly Rat[]): Rule | null {
    if (xs.length < 6 || xs.some((x) => x.d !== 1n)) return null;
    const agrees = (f: (n: number) => number): boolean =>
      xs.every((x, i) => Number(x.n) === f(this.start + i));
    const binomial = (n: number): number => {
      let c = 1;
      for (let k = 1; k <= n; k++) c = (c * (n + k)) / k;
      return Math.round(c);
    };
    const { latex, text } = this.n;
    if (this.start >= 0 && agrees(binomial)) {
      return {
        top: symbol(`(2${text} choose ${text})`, `\\binom{2${latex}}{${latex}}`),
        bottom: ONE,
        at: binomial
      };
    }
    if (this.start >= 0 && agrees((n) => binomial(n) / (n + 1))) {
      return {
        top: symbol(`(2${text} choose ${text})`, `\\binom{2${latex}}{${latex}}`),
        bottom: this.shifted(1),
        at: (n) => binomial(n) / (n + 1)
      };
    }
    if (this.start >= 1 && agrees((n) => n ** n)) {
      return { top: power(this.n, this.n), bottom: ONE, at: (n) => n ** n };
    }
    const primes = primesFrom(Number(xs[0].n), xs.length);
    if (primes && xs.every((x, i) => Number(x.n) === primes[i])) {
      const words = Number(xs[0].n) === 2 ? 'the prime numbers' : `the prime numbers from ${xs[0].n} on`;
      const table = primesFrom(Number(xs[0].n), 2000)!;
      return { top: said(words), bottom: ONE, at: (n) => table[n - this.start] };
    }
    return null;
  }

  /** 1, 2, 3, 1, 2, 3, 1: seen at least twice, and the start of a third time. */
  private repeating(xs: readonly Rat[]): Rule | null {
    for (let p = 2; 2 * p + 1 <= xs.length; p++) {
      if (!xs.every((x, i) => i < p || equal(x, xs[i - p]))) continue;
      const first = xs.slice(0, p).map(R.toNumber);
      return {
        top: {
          ...said(`the same ${p} values over and over`),
          latex: `a_{${this.index}} = a_{${this.index}-${p}}`
        },
        bottom: ONE,
        at: (n) => first[(n - this.start) % p]
      };
    }
    return null;
  }

  /** Each value from the ones before it: 1, 1, 2, 3, 5, 8. */
  private stepByStep(xs: readonly Rat[]): Rule | null {
    for (const order of [2, 3]) {
      if (xs.length < 2 * order + 1) return null;
      const line = (i: number): Rat[] => [
        ...Array.from({ length: order }, (_, k) => xs[i - 1 - k]),
        xs[i]
      ];
      const cs = solveSmall(Array.from({ length: order }, (_, i) => line(order + i)));
      if (!cs || cs.some((c) => c.d !== 1n || R.abs(c.n) > 12n) || isZero(cs[order - 1])) continue;
      // with only one value to spare, only the simplest rules are believable
      if (xs.length < 2 * order + 2 && cs.some((c) => R.abs(c.n) > 1n)) continue;
      const next = (at: readonly Rat[], i: number): Rat =>
        cs.reduce((sum, c, k) => R.plus(sum, R.times(c, at[i - 1 - k])), ZERO);
      if (!xs.every((x, i) => i < order || equal(next(xs, i), x))) continue;
      const seen = xs.slice(0, order).map(R.toNumber);
      const at = (n: number): number => {
        const i = n - this.start;
        for (let k = seen.length; k <= i; k++) {
          seen.push(cs.reduce((sum, c, j) => sum + Number(c.n) * seen[k - 1 - j], 0));
        }
        return seen[i];
      };
      return { top: this.inTermsOfBefore(cs), bottom: ONE, at };
    }
    return null;
  }

  private inTermsOfBefore(cs: readonly Rat[]): Form {
    const { latex } = this.n;
    const terms = cs
      .map((c, k): [1 | -1, Form] => [
        c.n < 0n ? -1 : 1,
        times(numeral(R.abs(c.n)), symbol('a', `a_{${latex}-${k + 1}}`))
      ])
      .filter((_, k) => !isZero(cs[k]));
    const formula = `a_{${latex}} = ${plus(terms).latex}`;
    if (cs.every(isUnit)) {
      const count = cs.length === 2 ? 'two' : 'three';
      return { ...said(`each is the sum of the ${count} before`), latex: formula };
    }
    const places = ['the one before', 'the one before that', 'the one three back'];
    const words = cs
      .map((c, k) => ({ c, place: places[k] }))
      .filter(({ c }) => !isZero(c))
      .map(({ c, place }, i) => {
        const size = R.abs(c.n);
        const amount = size === 1n ? place : size === 2n ? `twice ${place}` : `${size} times ${place}`;
        if (i === 0) return c.n < 0n ? `minus ${amount}` : amount;
        return `${c.n < 0n ? 'minus' : 'plus'} ${amount}`;
      });
    return { ...said(`each is ${words.join(' ')}`), latex: formula };
  }

  /** Running totals: 1, 1 + 1/2, 1 + 1/2 + 1/3, ... */
  private addedUp(xs: readonly Rat[]): Rule | null {
    if (this.depth === 0 || xs.length < 5) return null;
    const letter = this.index === 'k' ? 'j' : 'k';
    const steps = [xs[0], ...xs.slice(1).map((x, i) => sub(x, xs[i]))];
    const inner = new Finder(this.start, letter, 0, this.steps).rule(steps);
    if (!inner || /[a-z]{3}/.test(inner.top.text)) return null;
    const step = over(inner.top, inner.bottom);
    const body = step.holds === 1 ? { ...step, latex: `\\left(${step.latex}\\right)` } : step;
    const words = `${step.text} added up for ${letter} = ${this.start} to ${this.index}`;
    const at = (n: number): number => {
      let sum = 0;
      for (let k = this.start; k <= n; k++) sum += inner.at(k);
      return sum;
    };
    return {
      top: { ...said(words), latex: `\\sum_{${letter}=${this.start}}^{${this.index}} ${body.latex}` },
      bottom: ONE,
      at
    };
  }

  /** π times a rule: π, 4π, 9π. */
  private ofMultiples(values: readonly number[]): Rule | null {
    for (const [unit, form] of UNITS) {
      const shares = values.slice(0, MOST).map((v) => exactly(v / unit));
      // a fraction with a long denominator is no better than the number itself
      if (!shares.every((a) => a && a.d < 5000n && R.abs(a.n) < 10n ** 9n)) continue;
      const xs = shares as Rat[];
      const content = xs.reduce<Rat>(
        (g, x) => ({ n: R.gcd(g.n, x.n), d: R.lcm(g.d, x.d) }),
        { n: 0n, d: 1n }
      );
      const inner = this.rule(xs);
      if (!inner) continue;
      const at = (n: number): number => unit * inner.at(n);
      if (!inner.top.digit) return { top: times(form, inner.top), bottom: inner.bottom, at };
      const smaller = this.rule(xs.map((x) => R.over(x, content)));
      if (!smaller) continue;
      return {
        top: times(portion(content.n, 1, form), smaller.top),
        bottom: times(numeral(content.d), smaller.bottom),
        at
      };
    }
    return null;
  }

  /** Something that turns into a plain rule when a root, a logarithm or an e^ is undone. */
  private ofUndone(values: readonly number[]): Rule | null {
    if (values.length < 4) return null;
    const attempt = (
      undo: (v: number) => number,
      redo: (v: number) => number,
      form: (inner: Form) => Form
    ): Rule | null => {
      const xs = values.slice(0, MOST).map(undo).map(exactly);
      if (!xs.every((a) => a && a.d < 5000n)) return null;
      const inner = this.rule(xs as Rat[]);
      if (!inner || /[a-z]{3}/.test(inner.top.text)) return null;
      const at = (n: number): number => redo(inner.at(n));
      return { top: form(over(inner.top, inner.bottom)), bottom: ONE, at };
    };
    const [positive, some] = [values.every((v) => v >= 0), values.every((v) => v > 0)];
    return (
      (positive ? attempt((v) => v * v, Math.sqrt, (f) => root(f)) : null) ??
      (some ? attempt(Math.log, Math.exp, (f) => power(symbol('e', 'e'), f)) : null) ??
      (values.every((v) => Math.abs(v) < 30) ? attempt(Math.exp, Math.log, (f) => applied('ln', f)) : null)
    );
  }
}

/** Words instead of a formula. */
const said = (text: string): Form => ({ text, latex: `\\text{${text}}`, holds: 3 });

/** What is raised to a power: 2, 2/3, or 1.05 when it was typed as a decimal. */
const baseOf = (r: Rat): Form =>
  isMeasured(r) ? decimal(r) : over(numeral(r.n), numeral(r.d));
/** 0.7 and 1.05 were measured or typed, 1/2 and 2/3 were worked out. */
const isMeasured = (r: Rat): boolean => r.d % 5n === 0n && R.toDecimal(r, 6) !== null;
/** The size of a coefficient as a decimal. */
const decimal = (c: Rat): Form => {
  const text = R.toDecimal({ n: R.abs(c.n), d: c.d }, 6)!;
  return text === '1' ? ONE : { text, latex: text, holds: 3, digit: true };
};

/** Solves a few equations given as rows of coefficients with the right side at the end. */
function solveSmall(rows: readonly (readonly Rat[])[]): Rat[] | null {
  const m = rows.map((r) => [...r]);
  const size = m.length;
  for (let i = 0; i < size; i++) {
    const p = m.findIndex((r, j) => j >= i && !isZero(r[i]));
    if (p < 0) return null;
    [m[i], m[p]] = [m[p], m[i]];
    const by = m[i][i];
    m[i] = m[i].map((x) => R.over(x, by));
    m.forEach((row, j) => {
      if (j === i || isZero(row[i])) return;
      const t = row[i];
      m[j] = row.map((x, k) => sub(x, R.times(t, m[i][k])));
    });
  }
  return m.map((r) => r[size]);
}

/** The next primes, when `first` is one. */
function primesFrom(first: number, count: number): number[] | null {
  const isPrime = (n: number): boolean => {
    for (let k = 2; k * k <= n; k++) if (n % k === 0) return false;
    return n > 1;
  };
  if (!isPrime(first) || first > 1e6) return null;
  const out: number[] = [];
  for (let n = first; out.length < count; n++) if (isPrime(n)) out.push(n);
  return out;
}
