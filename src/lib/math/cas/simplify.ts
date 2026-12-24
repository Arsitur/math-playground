/**
 * Finding the way of writing something that is shortest to read. Several rewritings are tried, the
 * cheapest one is kept, and it goes round again until nothing gets shorter.
 */

import type { Node } from '../ast';
import { add, div, pow, prodOf, scale, size, sub, sumOf } from './algebra';
import { cost } from './cost';
import {
  E,
  HALF,
  MINUS,
  ONE,
  TWO,
  ZERO,
  baseOf,
  coefficient,
  equal,
  exponentOf,
  factorsOf,
  isFn,
  isQ,
  isScalar,
  isWhole,
  ofRat,
  q,
  small,
  withoutCoefficient,
  type Add,
  type Box,
  type Ex,
  type Fn
} from './ex';
import { spend, withFuel } from './fuel';
import { fn } from './fns';
import * as P from './poly';
import { couldBeZero, provenZero } from './prove';
import * as R from './rat';
import { Field, type Options } from './ratio';
import { nonNegative } from './sign';
import { kidsOf, mapKids, some } from './tree';

/** How much shorter a form has to be to replace what is there. */
const GAIN = 0.5;

export class Simplifier {
  private readonly prices = new Map<string, number>();
  private readonly done = new Map<string, Ex>();

  /** `draft` puts something on paper; `work` carries out what a box asks for: d/dx, a sum. */
  constructor(
    private readonly draft: (x: Ex) => Node,
    private readonly work: (x: Box, simplify: (x: Ex) => Ex) => Ex
  ) {}

  price(x: Ex): number {
    const key = decimalKey(x);
    let price = this.prices.get(key);
    if (price === undefined) {
      // sums are sorted again at every level, so what is long takes much longer to put on paper
      spend(key.length ** 2 / 100);
      this.prices.set(key, (price = cost(this.draft(x))));
    }
    return price;
  }

  /** The shortest form of `x` and of everything inside it. */
  readonly run = (x: Ex): Ex => {
    if (x.t === 'q' || x.t === 's') return x;
    const key = decimalKey(x);
    const known = this.done.get(key);
    if (known) return known;
    let out = this.shorten(this.inside(x));
    // two logarithms that became one have something new inside
    for (let round = 0; round < 3; round++) {
      const again = this.inside(out);
      if (decimalKey(again) === decimalKey(out)) break;
      out = this.shorten(again);
    }
    this.done.set(key, out);
    this.done.set(decimalKey(out), out);
    return out;
  };
  /** The shortest form there was time to find. */
  private shorten(x: Ex): Ex {
    let best = x;
    const keep = (y: Ex): void => {
      best = y;
    };
    withFuel(400_000, () => this.search(x, keep), () => undefined);
    return best;
  }

  /** Simplifies what stands inside functions, roots and exponents; sums and products wait. */
  private inside(x: Ex): Ex {
    switch (x.t) {
      case 'q':
      case 's':
        return x;
      case '+':
      case '*':
        return mapKids(x, (k) => this.inside(k));
      case '^': {
        const e = this.run(x.e);
        if (isWhole(e)) return pow(this.inside(x.b), e);
        const whole = pow(this.run(x.b), e);
        return isQ(e) && x.b.t === '+' ? this.cheapest([whole, ...underRoot(x.b, e)]) : whole;
      }
      case 'f':
        return mapKids(x, this.run);
      case 'x': {
        const y = mapKids(x, this.run);
        return y.t === 'x' ? this.work(y, this.run) : y;
      }
    }
  }

  cheapest(xs: readonly Ex[]): Ex {
    return xs.reduce((a, b) => (this.price(b) < this.price(a) ? b : a));
  }

  private search(start: Ex, keep: (x: Ex) => void): void {
    if (!isScalar(start) || !isOpen(start)) return;
    if (couldBeZero(start) && provenZero(start)) return keep(ZERO);
    let best = start;
    let price = this.price(start);
    for (let round = 0; round < 4; round++) {
      let better = false;
      for (const rule of RULES) {
        for (const y of withFuel(60_000, () => rule(best), () => [])) {
          const p = this.price(y);
          if (p > price - GAIN) continue;
          [best, price, better] = [y, p, true];
          keep(best);
        }
      }
      if (!better) break;
    }
  }
}

/** 0.5x and x/2 are the same thing, but they are not written the same way. */
function decimalKey(x: Ex): string {
  const dec = some(x, (y) => (y.t === 'q' ? y.dec : y.t === '*' && y.c.dec));
  return dec ? `${x.key} .` : x.key;
}

/** Whether there is anything to decide: x^2 y has only one form. */
function isOpen(x: Ex): boolean {
  if (x.t === '+') return true;
  if (x.t !== '*' && x.t !== '^') return false;
  const fs = factorsOf(x);
  return fs.some((f) => baseOf(f).t === '+') || fs.some((f) => baseOf(f).t === 'f' && fs.length > 1);
}

type Rule = (x: Ex) => Ex[];

/** One fraction in lowest terms, its two halves multiplied out or factored, or split up again. */
function fractions(x: Ex, options: Options = {}): Ex[] {
  const field = new Field([x], options);
  const { num, den } = field.ratio(x);
  if (num.length === 0) return [ZERO];
  const [front, ...below] = field.toProduct(den, -1);
  const content = P.contentOf(num);
  const forms = [
    prodOf([front, field.toSum(num), ...below]),
    prodOf([front, field.number({ n: content, d: 1n }), field.toSum(P.primitive(num)), ...below]),
    prodOf([front, ...field.toProduct(num, 1), ...below]),
    prodOf([field.toSum(num), pow(field.toSum(den), MINUS)])
  ];
  // primitive() may have turned the sign around, which only the first form shows
  if (num[0].c < 0n) forms[1] = scale(MINUS, forms[1]);
  const under = prodOf([front, ...below]);
  if (den.length === 1) forms.push(sumOf(num.map((t) => prodOf([field.toSum([t]), under]))));
  return forms;
}

const isTrig = (x: Ex): x is Fn => x.t === 'f' && !x.own && TRIG.has(x.name);
const TRIG = new Set(['sin', 'cos', 'tan', 'cot', 'sec', 'csc']);
const HYPERBOLIC = new Set(['sinh', 'cosh', 'tanh']);

/** sin^2 + cos^2 = 1 in all its disguises, taken only when it makes terms disappear. */
function trigonometry(x: Ex): Ex[] {
  if (!some(x, isTrig)) return [];
  const basic = rewrite(x, (f) => {
    const [a] = f.args;
    if (f.name === 'tan') return div(fn('sin', a), fn('cos', a));
    if (f.name === 'cot') return div(fn('cos', a), fn('sin', a));
    if (f.name === 'sec') return pow(fn('cos', a), MINUS);
    return f.name === 'csc' ? pow(fn('sin', a), MINUS) : f;
  });
  const forms = [
    ...fractions(basic),
    ...fractions(basic, { trig: 'cos' }),
    ...fractions(basic, { trig: 'sin' }),
    ...halved(basic)
  ];
  const [terms, power] = [termCount(x), trigPower(x)];
  return forms
    .map(withTangent)
    .filter((y) => termCount(y) < terms || trigPower(y) < power || factorCount(y) < factorCount(x));
}

/** sin 2x = 2 sin x cos x, when sin x or cos x is there as well for it to meet. */
function halved(x: Ex): Ex[] {
  const angles = new Set<string>();
  some(x, (y) => {
    if (isTrig(y)) angles.add(y.args[0].key);
    return false;
  });
  let found = false;
  const taken = rewrite(x, (f) => {
    const half = scale(HALF, f.args[0]);
    if (!isTrig(f) || !angles.has(half.key)) return f;
    found = true;
    const [c, h] = [fn('cos', half), fn('sin', half)];
    return f.name === 'sin' ? prodOf([TWO, h, c]) : sumOf([pow(c, TWO), scale(MINUS, pow(h, TWO))]);
  });
  return found ? [...fractions(taken), ...fractions(taken, { trig: 'cos' })] : [];
}

/** The highest power of a sine or cosine. */
const trigPower = (x: Ex): number =>
  Math.max(
    x.t === '^' && isTrig(x.b) && isQ(x.e) ? x.e.v : isTrig(x) ? 1 : 0,
    ...kidsOf(x).map(trigPower)
  );

/** cosh^2 - sinh^2 = 1, by way of e^x. */
function hyperbolic(x: Ex): Ex[] {
  if (!some(x, (y) => y.t === 'f' && HYPERBOLIC.has(y.name))) return [];
  const forms = fractions(
    rewrite(x, (f) => {
      const [a] = f.args;
      if (!HYPERBOLIC.has(f.name)) return f;
      const [up, down] = [pow(E, a), pow(E, scale(MINUS, a))];
      const sum = sumOf([up, down]);
      const diff = sumOf([up, scale(MINUS, down)]);
      if (f.name === 'tanh') return div(diff, sum);
      return scale(HALF, f.name === 'sinh' ? diff : sum);
    })
  );
  return forms.filter((y) => termCount(y) < termCount(x));
}

const rewrite = (x: Ex, f: (x: Fn) => Ex): Ex => {
  const y = mapKids(x, (k) => rewrite(k, f));
  return y.t === 'f' && !y.own ? f(y) : y;
};

/** sin x / cos x is tan x. */
function withTangent(x: Ex): Ex {
  if (x.t === '+') return sumOf(x.terms.map(withTangent));
  if (x.t !== '*') return x;
  const fs = [...x.fs];
  for (const [i, f] of fs.entries()) {
    const [b, e] = [baseOf(f), exponentOf(f)];
    const inside = isFn(b, 'abs') ? b.args[0] : b;
    if (!isFn(inside, 'sin') || !isWhole(e) || e.n < 0n) continue;
    const alike = (y: Ex): Ex => (inside === b ? y : size(y));
    const other = pow(alike(fn('cos', inside.args[0])), scale(MINUS, e));
    const j = fs.findIndex((g) => g.key === other.key);
    if (j < 0) continue;
    fs[i] = pow(alike(fn('tan', inside.args[0])), e);
    fs[j] = ONE;
  }
  return prodOf([x.c, ...fs]);
}

const termCount = (x: Ex): number =>
  (x.t === '+' ? x.terms.length - 1 : 0) + kidsOf(x).reduce((t, k) => t + termCount(k), 0);
const factorCount = (x: Ex): number =>
  (x.t === '*' ? x.fs.length : x.t === '+' ? 1000 : 1) + (x.t === '+' ? x.terms.length : 0);

/**
 * ln 3 - ln 2 = ln(3/2), and ln |x - 1| - ln |x + 1| = ln |(x - 1)/(x + 1)|. Only where everything
 * inside is positive: ln x + ln y has no value where x and y are both negative, but ln(x y) does.
 */
function logarithms(x: Add): Ex[] {
  const logs: { k: R.Rat; a: Ex }[] = [];
  const rest: Ex[] = [];
  for (const term of x.terms) {
    const f = withoutCoefficient(term);
    if (isFn(f, 'ln') && positiveInside(f.args[0])) logs.push({ k: coefficient(term), a: f.args[0] });
    else rest.push(term);
  }
  if (logs.length < 2) return [];
  const together = (some: typeof logs): Ex => {
    const n = some.reduce((g, l) => R.gcd(g, l.k.n), 0n);
    const d = some.reduce((g, l) => R.lcm(g, l.k.d), 1n);
    const unit = ofRat(R.rat(n, d));
    const inside = prodOf(some.map(({ k, a }) => pow(a, ofRat(R.over(k, unit)))));
    return scale(unit, fn('ln', inside));
  };
  // all of them, or only the ones with the same number in front
  const sizes = [...new Set(logs.map((l) => ofRat({ n: R.abs(l.k.n), d: l.k.d }).key))];
  const alike = sizes.map((key) => logs.filter((l) => ofRat({ n: R.abs(l.k.n), d: l.k.d }).key === key));
  return [sumOf([...rest, together(logs)]), sumOf([...rest, ...alike.map(together)])];
}
const positiveInside = (a: Ex): boolean =>
  (isQ(a) && a.n > 0n) || (!isQ(a) && nonNegative(a));

/** (1 - x^2)/sqrt(1 - x^2) = sqrt(1 - x^2) and x^2/|x| = |x|: what is below meets it above. */
function rootsAbove(x: Ex): Ex[] {
  const isRootBelow = (f: Ex): boolean => {
    const [b, e] = [baseOf(f), exponentOf(f)];
    return isQ(e) && e.n < 0n && (isFn(b, 'abs') || (b.t === '+' && e.d !== 1n));
  };
  if (!some(x, isRootBelow)) return [];
  return fractions(x, { clear: true });
}

/** n!/(n - 1)! = n: factorials a few steps apart are written with the smallest of them. */
function factorials(x: Ex): Ex[] {
  const inside: Ex[] = [];
  some(x, (y) => {
    if (isFn(y, 'fact') && !inside.some((a) => equal(a, y.args[0]))) inside.push(y.args[0]);
    return false;
  });
  if (inside.length < 2) return [];
  const steps = (a: Ex): Ex => {
    let best = a;
    for (const b of inside) {
      const apart = small(sub(best, b), 12);
      if (apart !== null && apart > 0) best = b;
    }
    const from = best;
    const count = small(sub(a, from), 12) ?? 0;
    return prodOf([fn('fact', from), ...Array.from({ length: count }, (_, i) => add(from, q(i + 1)))]);
  };
  return fractions(rewrite(x, (f) => (isFn(f, 'fact') ? steps(f.args[0]) : f)));
}

/** (x + 1)^8 - ... may need multiplying out in full before anything cancels. */
function multipliedOut(x: Ex): Ex[] {
  const isLong = (f: Ex): boolean => f.t === '^' && f.b.t === '+' && (small(f.e, 12) ?? 0) > 4;
  return x.t === '+' && some(x, isLong) ? fractions(x, { expand: 12 }) : [];
}

/** Applies a rule for sums to x itself, or to a sum that is one of its factors: (ln a - ln b)/2. */
const onSums =
  (rule: (x: Add) => Ex[]): Rule =>
  (x) => {
    if (x.t === '+') return rule(x);
    if (x.t !== '*') return [];
    return x.fs.flatMap((f) =>
      f.t === '+' ? rule(f).map((y) => prodOf([x.c, ...x.fs.filter((g) => g !== f), y])) : []
    );
  };

/** x^2 arctan x + arctan x = (x^2 + 1) arctan x, whatever else is in the sum. */
function shared(x: Add): Ex[] {
  const groups = new Map<string, { f: Ex; terms: Ex[] }>();
  for (const term of x.terms) {
    for (const f of factorsOf(term)) {
      if (f.t === 'q' || baseOf(f).t === 's') continue;
      const group = groups.get(f.key) ?? { f, terms: [] };
      group.terms.push(term);
      groups.set(f.key, group);
    }
  }
  const out: Ex[] = [];
  for (const { f, terms } of groups.values()) {
    if (terms.length < 2 || terms.length === x.terms.length) continue;
    const rest = x.terms.filter((t) => !terms.includes(t));
    const inside = sumOf(terms.map((t) => prodOf(factorsOf(t).filter((g) => g !== f && g.key !== f.key))));
    for (const form of [inside, ...fractions(inside)]) out.push(sumOf([...rest, prodOf([form, f])]));
  }
  return out;
}

const RULES: readonly Rule[] = [
  fractions,
  trigonometry,
  hyperbolic,
  onSums(logarithms),
  onSums(shared),
  rootsAbove,
  factorials,
  multipliedOut
];

/** sqrt(x^2 y + x^2) = |x| sqrt(y + 1) */
function underRoot(b: Ex, e: Ex): Ex[] {
  return withFuel(
    20_000,
    () => {
      const field = new Field([b]);
      const { num, den } = field.ratio(b);
      return [pow(prodOf([...field.toProduct(num, 1), ...field.toProduct(den, -1)]), e)];
    },
    () => []
  );
}

/** Everything multiplied out: (x + 1)^3 is x^3 + 3x^2 + 3x + 1. */
export function multiplyOut(x: Ex): Ex {
  const inner = x.t === 'q' || x.t === 's' ? x : mapKids(x, multiplyOut);
  if (!isScalar(inner) || !isOpen(inner)) return inner;
  return withFuel(
    300_000,
    () => {
      const field = new Field([inner], { expand: 60 });
      const { num, den } = field.ratio(inner);
      if (den.length > 1) return prodOf([field.toSum(num), pow(field.toSum(den), MINUS)]);
      const under = field.toProduct(den, -1);
      return sumOf(num.map((t) => prodOf([field.toSum([t]), ...under])));
    },
    () => inner
  );
}
