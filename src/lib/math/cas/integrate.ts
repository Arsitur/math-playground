/**
 * Finding antiderivatives: a table first, then methods that turn an integral into easier ones.
 * Nothing found here is trusted. Whoever asks has to differentiate the answer and compare.
 */

import { add, div, expOf, mul, negate, pow, prodOf, scale, size, sqrt, sub, sumOf } from './algebra';
import { inBasics } from './basics';
import { diff, unworked } from './diff';
import {
  E,
  HALF,
  MINUS,
  ONE,
  PI,
  TWO,
  ZERO,
  baseOf,
  coefficient,
  equal,
  exponentOf,
  factorsOf,
  isFn,
  isMinusOne,
  isQ,
  isScalar,
  isSym,
  isWhole,
  isZero,
  ofRat,
  q,
  s,
  small,
  termsOf,
  type Ex,
  type Fn,
  type Pow
} from './ex';
import { spend, withFuel } from './fuel';
import { fn, own, signOf } from './fns';
import { guess } from './guess';
import { polynomialIn, slopeLine, solveLinear, tidy, timesLine, type Line } from './lines';
import { evaluate, quadrature } from './numeric';
import * as P from './poly';
import { samples } from './prove';
import * as R from './rat';
import { integrateRational, logOfSize } from './rational';
import { Field } from './ratio';
import { squareRootOf } from './roots';
import { randomFrom } from './sample';
import { nonNegative } from './sign';
import { multiplyOut } from './simplify';
import { constant, depends, freshName, kidsOf, mapKids, namesIn, replace, some } from './tree';
import { integrateWave, straight } from './waves';

const two = (x: Ex): Ex => pow(x, TWO);
const DEEPEST = 6;

/** The antiderivative of `x`, checked by differentiating it. Null when none was found. */
export function antiderivativeOf(x: Ex, v: string): Ex | null {
  return withFuel(
    300_000,
    () => {
      const found = new Integrator().find(x, v);
      return found && isRight(found, x, v) && isUnbroken(found, x, v) ? withoutConstant(found, v) : null;
    },
    () => null
  );
}

/** Leaves out terms that do not change with `v`: one antiderivative is as good as another. */
export const withoutConstant = (f: Ex, v: string): Ex =>
  sumOf(termsOf(f).filter((term) => depends(term, v)));

/** Whether the slope of `f` is `x`, tried out in decimals wherever both have a value. */
export function isRight(f: Ex, x: Ex, v: string): boolean {
  const off = sub(diff(f, v), x);
  if (isZero(off)) return true;
  const tried = samples(off, 6);
  const enough = constant(off) ? 1 : 3;
  return tried.length >= enough && tried.every(({ value, size }) => Math.abs(value) <= 1e-7 * size);
}

/**
 * Whether the slope still comes out when `f` itself is worked out in decimals. Huge terms that
 * cancel are right on paper, and nothing but noise in a graph.
 */
export function isSteady(f: Ex, x: Ex, v: string): boolean {
  const names = [...new Set([...namesIn(f), ...namesIn(x)])];
  const next = randomFrom('steady');
  const h = 1e-3;
  let [tried, wrong] = [0, 0];
  for (let i = 0; i < 16 && tried < 7; i++) {
    const env = Object.fromEntries(names.map((n) => [n, (0.2 + 2.3 * next()) * (i % 3 === 2 ? -1 : 1)]));
    const at = (t: number): number => evaluate(f, { ...env, [v]: t });
    const off = (at(env[v] + h) - at(env[v] - h)) / (2 * h) - evaluate(x, env);
    if (Number.isNaN(off)) continue;
    tried++;
    if (Math.abs(off) > 1e-2 * Math.max(1, Math.abs(evaluate(x, env)))) wrong++;
  }
  // a pole close by spoils a single place, noise spoils more
  return wrong <= 1;
}

/** Functions with corners or jumps. Differentiating is blind to jumps, so these need a second look. */
const BROKEN = new Set([
  'abs', 'sign', 'step', 'relu', 'floor', 'ceil', 'round', 'mod', 'max', 'min', 'clamp'
]);

/** Whether `f` really adds up the area under `x`, also across the places where `x` breaks. */
function isUnbroken(f: Ex, x: Ex, v: string): boolean {
  const breaks: Ex[] = [];
  some(x, (y) => {
    if (y.t === 'f' && !y.own && BROKEN.has(y.name) && depends(y, v)) breaks.push(...y.args);
    else if (y.t === 'x' && (y.node.k === 'cases' || y.node.k === 'when')) breaks.push(s(v));
    return false;
  });
  if (breaks.length === 0) return true;
  const names = [...new Set([...namesIn(f), ...namesIn(x)])].filter((n) => n !== v);
  const next = randomFrom('break');
  for (let round = 0; round < (names.length ? 3 : 1); round++) {
    const env = Object.fromEntries(names.map((n) => [n, (0.3 + 2 * next()) * (round === 1 ? -1 : 1)]));
    const at = (y: Ex, t: number): number => evaluate(y, { ...env, [v]: t });
    const edges = breaks
      .map((b) => straight(b, v))
      .map((line) => (line ? -evaluate(line[0], env) / evaluate(line[1], env) : NaN))
      .filter(Number.isFinite);
    const starts = [-6.3, -2.4, -0.35, 0.8, 1.9, 5.2, ...edges.map((e) => e - 0.45)];
    for (const a of starts) {
      const b = a + 1.3;
      const area = quadrature((t) => at(x, t), a, b);
      const change = at(f, b) - at(f, a);
      if (Number.isNaN(area) || Number.isNaN(change)) continue;
      if (Math.abs(area - change) > 1e-5 * Math.max(1e-2, Math.abs(area), Math.abs(at(f, a)))) return false;
    }
  }
  return true;
}

class Integrator {
  /** What is being worked on: meeting it again means going round in circles. */
  private readonly open = new Set<string>();
  private guesses = 2;

  find(x: Ex, v: string, depth = 0): Ex | null {
    spend(5);
    if (!depends(x, v)) return mul(x, s(v));
    if (!isScalar(x) || depth > DEEPEST) return null;
    if (x.t === '+') return this.sum(x.terms, v, depth);

    const fs = factorsOf(x);
    const front = prodOf(fs.filter((f) => !depends(f, v)));
    const y = prodOf(fs.filter((f) => depends(f, v)));
    const key = replace(y, s(v), s('\u00a7')).key;
    if (this.open.has(key)) return null;
    this.open.add(key);
    try {
      const found = this.one(y, v, depth);
      return found && mul(front, found);
    } finally {
      this.open.delete(key);
    }
  }

  /** Term by term. Terms that resist on their own may still work together. */
  private sum(terms: readonly Ex[], v: string, depth: number): Ex | null {
    const done: Ex[] = [];
    const left: Ex[] = [];
    for (const term of terms) {
      const found = this.find(term, v, depth + 1);
      if (found) done.push(found);
      else left.push(term);
    }
    if (left.length === 0) return sumOf(done);
    if (left.length === 1 && depth > 0) return null;
    const rest = sumOf(left);
    const joined = left.length > 1 ? inOnePiece(rest) : rest;
    const again = left.length > 1 && joined.t !== '+' ? this.find(joined, v, depth + 1) : null;
    const found = again ?? this.guess(rest, v, depth);
    return found && sumOf([...done, found]);
  }

  /** Solving for unknown numbers is the slowest way: the question itself gets it, few pieces do. */
  private guess(x: Ex, v: string, depth: number): Ex | null {
    // told apart from sine and cosine, a tangent would hide that they belong together
    const plain = (y: Ex): Ex => {
      const inner = y.t === 'q' || y.t === 's' ? y : mapKids(y, plain);
      return isFn(inner, 'tan') ? div(fn('sin', inner.args[0]), fn('cos', inner.args[0])) : inner;
    };
    return depth === 0 || this.guesses-- > 0 ? guess(plain(x), v) : null;
  }

  private one(y: Ex, v: string, depth: number): Ex | null {
    const known = fromTable(y, v) ?? integrateWaveUnlessOdd(y, v);
    if (known) return known;
    const plainer = inPlainerFunctions(y, v);
    if (plainer) return this.find(plainer, v, depth + 1);
    const swapped = this.underBell(y, v) ?? this.substitute(y, v, depth);
    if (swapped) return swapped;
    const waves = integrateWave(y, v) ?? integrateRational(y, v);
    if (waves) return waves;
    const out = multiplyOut(y);
    if (out.t === '+') {
      const found = this.sum(out.terms, v, depth + 1);
      if (found) return found;
    }
    return (
      this.byParts(y, v, depth) ??
      this.overRoot(y, v) ??
      this.halfAngle(y, v, depth) ??
      (depth === 0 ? this.guess(y, v, depth) : null)
    );
  }

  /** With u = g(x), du = g'(x) dx: works when what is left can be written in u alone. */
  private substitute(y: Ex, v: string, depth: number): Ex | null {
    for (const g of insides(y, v)) {
      const slope = diff(g, v);
      if (isZero(slope) || some(slope, (k) => k.t === 'x' && k.node.k === 'deriv')) continue;
      const t = freshName();
      const swap = inTermsOf(g, t, v);
      for (const ratio of quotients(y, slope)) {
        const inside = swap(ratio);
        if (depends(inside, v)) continue;
        const found = this.find(inside, t, depth + 1);
        if (found) return withoutTangent(replace(found, s(t), g));
        break;
      }
    }
    return null;
  }

  /** left d right = left right - right d left, with left something whose slope is simpler. */
  private byParts(y: Ex, v: string, depth: number): Ex | null {
    for (const f of factorsOf(y)) {
      const b = baseOf(f);
      const k = small(exponentOf(f), 6);
      if (b.t !== 'f' || b.own || !SIMPLER_SLOPE.has(b.name) || k === null || k < 1) continue;
      const rest = prodOf(factorsOf(y).filter((g) => g !== f));
      const right = this.find(rest, v, depth + 1);
      if (!right) continue;
      const left = inOnePiece(mul(right, diff(f, v)));
      const last = this.find(left, v, depth + 1);
      if (last) return sub(mul(f, right), last);
    }
    return null;
  }

  /**
   * P(x) times a bell curve: the answer is S(x) times the bell plus a multiple of its area. With
   * L = bell'/bell, which is straight, P = S' + S L + c.
   */
  private underBell(y: Ex, v: string): Ex | null {
    const isBell = (f: Ex): boolean => isFn(f, 'gauss') || (f.t === '^' && depends(f.e, v));
    const bell = factorsOf(y).find((f) => depends(f, v) && isBell(f));
    if (!bell) return null;
    const above = polynomialIn(prodOf(factorsOf(y).filter((f) => f !== bell)), v);
    const rate = above && polynomialIn(tidy(div(diff(bell, v), bell)), v);
    if (!above || !rate || rate.length !== 2 || above.length < 2 || above.length > 12) return null;
    const count = above.length - 1;
    const columns: Line[] = Array.from({ length: count }, (_, i) => {
      const power = [...Array.from({ length: i }, () => ZERO), ONE];
      const [first, second] = [slopeLine(power), timesLine(power, rate)];
      return second.map((c, j) => add(c, first[j] ?? ZERO));
    });
    columns.push([ONE]);
    const rows = Array.from({ length: count + 1 }, (_, i) => columns.map((c) => c[i] ?? ZERO));
    const found = solveLinear(rows, above);
    if (!found) return null;
    const outside = mul(sumOf(found.slice(0, count).map((c, i) => mul(c, pow(s(v), q(i))))), bell);
    if (isZero(found[count])) return outside;
    const area = fromTable(bell, v);
    return area && add(outside, mul(found[count], area));
  }

  /** P(x) sqrt(Q)^m for a quadratic Q: the answer is S(x) sqrt(Q)^(m + 2) plus a known one. */
  private overRoot(y: Ex, v: string): Ex | null {
    let root: Pow | null = null;
    const rest: Ex[] = [];
    for (const f of factorsOf(y)) {
      const isRoot = f.t === '^' && isQ(f.e) && f.e.d === 2n && depends(f.b, v);
      if (isRoot && root) return null;
      if (isRoot) root = f as Pow;
      else rest.push(f);
    }
    const inside = root && polynomialIn(root.b, v);
    const above = polynomialIn(prodOf(rest), v);
    if (!root || !inside || inside.length !== 3 || !above) return null;

    let m = Number((root.e as { n: bigint }).n);
    let p: Line = above;
    // positive powers: sqrt(Q) = Q/sqrt(Q)
    for (; m > -1; m -= 2) p = timesLine(p, inside);
    if (m < -9 || p.length > 12) return null;
    const count = Math.max(p.length - 1, -m - 1);
    const slope = slopeLine(inside);
    // P = S' Q + (m + 2)/2 S Q' + l Q^(-(1 + m)/2), one unknown for each coefficient of S and l
    const columns: Line[] = Array.from({ length: count }, (_, i) => {
      const power = [...Array.from({ length: i }, () => ZERO), ONE];
      const first = timesLine(slopeLine(power), inside);
      const second = timesLine(power, slope).map((c) => scale(q(m + 2, 2), c));
      return Array.from({ length: Math.max(first.length, second.length) }, (_, j) =>
        add(first[j] ?? ZERO, second[j] ?? ZERO)
      );
    });
    let known: Line = [ONE];
    for (let i = m; i < -1; i += 2) known = timesLine(known, inside);
    columns.push(known);
    const height = Math.max(p.length, ...columns.map((c) => c.length));
    const rows = Array.from({ length: height }, (_, i) => columns.map((c) => c[i] ?? ZERO));
    const found = solveLinear(rows, Array.from({ length: height }, (_, i) => p[i] ?? ZERO));
    if (!found) return null;
    const x = s(v);
    const outside = sumOf(found.slice(0, count).map((c, i) => mul(c, pow(x, q(i)))));
    return add(
      mul(outside, pow(root.b, q(m + 2, 2))),
      mul(found[count], overRootOf(inside, root.b, v))
    );
  }

  /** With t = tan(x/2), sines and cosines become fractions of polynomials. */
  private halfAngle(y: Ex, v: string, depth: number): Ex | null {
    let angle: Ex | null = null;
    const mixed = some(y, (k) => {
      if (k.t !== 'f' || !depends(k, v)) return false;
      if (k.own || !ROUND.has(k.name)) return true;
      if (angle && !equal(angle, k.args[0])) return true;
      angle = k.args[0];
      return false;
    });
    const line = angle && !mixed ? straight(angle, v) : null;
    if (!angle || !line) return null;
    const t = freshName();
    const x = s(t);
    const under = pow(add(ONE, two(x)), MINUS);
    const sin = mul(TWO, x, under);
    const cos = mul(sub(ONE, two(x)), under);
    const at: Record<string, Ex> = {
      sin,
      cos,
      tan: div(sin, cos),
      cot: div(cos, sin),
      sec: pow(cos, MINUS),
      csc: pow(sin, MINUS)
    };
    const swap = (k: Ex): Ex =>
      k.t === 'f' && !k.own && ROUND.has(k.name) ? at[k.name] : depends(k, v) ? mapKids(k, swap) : k;
    const inside = inOnePiece(mul(swap(y), TWO, under));
    if (depends(inside, v)) return null;
    const found = this.find(inside, t, depth + 1);
    return found && div(replace(found, x, fn('tan', scale(HALF, angle))), line[1]);
  }
}

const ROUND = new Set(['sin', 'cos', 'tan', 'cot', 'sec', 'csc']);

/** 1/cos x instead of sec x, and nothing but e^x where e^x meets cosh x. */
function inPlainerFunctions(y: Ex, v: string): Ex | null {
  const isExponential = (x: Ex): boolean => x.t === '^' && depends(x.e, v) && !depends(x.b, v);
  const names = some(y, isExponential) ? HYPERBOLIC_TOO : COMPOSED;
  const swap = (x: Ex): Ex => {
    const inner = x.t === 'q' || x.t === 's' ? x : mapKids(x, swap);
    return inner.t === 'f' && !inner.own && names.has(inner.name) ? (inBasics(inner) ?? inner) : inner;
  };
  const swapped = swap(y);
  return equal(swapped, y) ? null : swapped;
}
const COMPOSED = new Set(['sec', 'csc', 'cot', 'max', 'min', 'clamp']);
const HYPERBOLIC_TOO = new Set([...COMPOSED, 'sinh', 'cosh', 'tanh', 'coth', 'sech', 'csch']);

/** arctan(tan x) is x and ln(1 + tan^2 x) is -2 ln |cos x|, up to a constant. */
function withoutTangent(x: Ex): Ex {
  const y = x.t === 'q' || x.t === 's' ? x : mapKids(x, withoutTangent);
  if (isFn(y, 'arctan') && isFn(y.args[0], 'tan')) return y.args[0].args[0];
  if (!isFn(y, 'ln')) return y;
  const square = sub(y.args[0], ONE);
  const root = square.t === '^' && equal(square.e, TWO) ? square.b : null;
  return root && isFn(root, 'tan') ? scale(q(-2), logOfSize(fn('cos', root.args[0]))) : y;
}

/** Functions that turn into something simpler when differentiated. */
const SIMPLER_SLOPE = new Set([
  'ln', 'log', 'arcsin', 'arccos', 'arctan', 'arcsinh', 'arccosh', 'arctanh', 'erf', 'gausscdf'
]);

/** sin^3 x is better done with u = cos x than by adding up sin 3x and sin x. */
function integrateWaveUnlessOdd(y: Ex, v: string): Ex | null {
  const fs = factorsOf(y);
  const round = fs.filter((f) => baseOf(f).t === 'f');
  if (round.length === fs.length) {
    const odd = round.some((f) => (small(exponentOf(f)) ?? 0) % 2 !== 0);
    const angles = new Set(round.map((f) => (baseOf(f) as Fn).args[0].key));
    if (odd && angles.size === 1) return null;
  }
  return integrateWave(y, v);
}

/** One fraction in lowest terms, not multiplied out more than needed. */
function inOnePiece(x: Ex): Ex {
  const field = new Field([x]);
  const { num, den } = field.ratio(x);
  return prodOf([...field.toProduct(num, 1), ...field.toProduct(den, -1)]);
}

/** Two ways of writing y/slope, since only one of them may have the right pieces left. */
function* quotients(y: Ex, slope: Ex): Generator<Ex> {
  yield prodOf([y, pow(slope, MINUS)]);
  const field = new Field([y, slope], { expand: 1 });
  const [a, b] = [field.ratio(y), field.ratio(slope)];
  if (b.num.length === 0) return;
  const { num, den } = field.cancel({ num: P.times(a.num, b.den), den: P.times(a.den, b.num) });
  yield prodOf([...field.toProduct(num, 1), ...field.toProduct(den, -1)]);
}

/** Parts of an integrand that could be worth a name of their own, the most promising first. */
function insides(y: Ex, v: string): Ex[] {
  const found = new Map<string, Ex>();
  const put = (g: Ex): void => {
    if (g.t === 's' || equal(g, y) || !depends(g, v) || !isScalar(g)) return;
    if (!found.has(g.key)) found.set(g.key, g);
  };
  const roots = new Map<string, { b: Ex; d: bigint }>();
  const rates: { unit: Ex; base: Ex; e: Ex }[] = [];
  const visit = (x: Ex): void => {
    if (!depends(x, v)) return;
    if (x.t === 'f') {
      x.args.forEach(put);
      put(x);
    }
    if (x.t === '^') {
      if (isQ(x.e) && x.e.d !== 1n) {
        const old = roots.get(x.b.key);
        roots.set(x.b.key, { b: x.b, d: R.lcm(old?.d ?? 1n, x.e.d) });
      } else if (depends(x.e, v)) {
        rates.push({ unit: x.e, base: x.b, e: x.e });
        put(x.e);
        if (depends(x.b, v)) put(x);
      }
      put(x.b);
    }
    if (x.t === '+') put(x);
    kidsOf(x).forEach(visit);
  };
  visit(y);
  // powers of a sine or cosine may need the other one, or the tangent
  for (const g of [...found.values()]) {
    if (g.t !== 'f' || g.own || (g.name !== 'sin' && g.name !== 'cos')) continue;
    for (const name of ['sin', 'cos', 'tan']) put(fn(name, g.args[0]));
  }
  // e^x and e^(3x) are both powers of e^x
  for (const { base } of rates) {
    const alike = rates.filter((r) => equal(r.base, base)).map((r) => straight(r.e, v)?.[1]);
    const [first] = alike;
    if (!first || depends(base, v)) continue;
    const ratios = alike.map((a) => (a ? tidy(div(a, first)) : ZERO));
    if (!ratios.every((r) => isQ(r) && !isZero(r))) continue;
    const unit = ratios.reduce<R.Rat>(
      (g, r) => {
        const a = r as R.Rat;
        return R.rat(R.gcd(g.n * a.d, a.n * g.d), g.d * a.d);
      },
      { n: 0n, d: 1n }
    );
    const rate = mul(ofRat(unit), first);
    put(pow(base, mul(coefficient(rate).n < 0n ? negate(rate) : rate, s(v))));
  }
  for (const { b, d } of roots.values()) put(pow(b, q(1n, d)));
  // x dx/(1 + x^4) is du/(1 + u^2)/2 with u = x^2
  const outside = factorsOf(y).find((f) => isSym(baseOf(f), v));
  const steps = [outside ? add(exponentOf(outside), ONE) : ONE, ...powersInSums(y, v)];
  if (steps.length > 1 && steps.every(isWhole)) {
    const k = steps.reduce((g, e) => R.gcd(g, (e as R.Rat).n), 0n);
    if (k > 1n) put(pow(s(v), q(k)));
  }
  // sin x cos x: with u = sin x there is no minus sign to look after
  const order = (g: Ex): number => (g.t === 'f' && g.name === 'sin' ? 0 : 1);
  return [...found.values()].sort((a, b) => order(a) - order(b)).slice(0, 14);
}

/** The exponents of v inside sums: 4 for (1 + x^4)^2. */
function powersInSums(y: Ex, v: string): Ex[] {
  const out: Ex[] = [];
  some(y, (x) => {
    if (x.t !== '+') return false;
    for (const term of x.terms) {
      for (const f of factorsOf(term)) if (isSym(baseOf(f), v)) out.push(exponentOf(f));
    }
    return false;
  });
  return out;
}

/** Rewrites everything it can in terms of t = g(v); what still contains v shows it did not work. */
function inTermsOf(g: Ex, name: string, v: string): (x: Ex) => Ex {
  const t = s(name);
  const rules: ((x: Ex) => Ex | null)[] = [(x) => (equal(x, g) ? t : null)];

  // g = (a v^n + b)^(1/r), so v^n = (t^r - b)/a
  const [inner, r] = g.t === '^' && isQ(g.e) && g.e.n === 1n ? [g.b, q(g.e.d)] : [g, ONE];
  const power = powerIn(inner, v);
  if (power) {
    const { a, b, n } = power;
    const by = div(sub(pow(t, r), b), a);
    rules.push((x) => {
      const k = isSym(baseOf(x), v) ? exponentOf(x) : null;
      const times = k && isQ(k) ? R.over(k, n) : null;
      return times && times.d === 1n ? pow(by, ofRat(times)) : null;
    });
  }
  if (r !== ONE) {
    rules.push((x) => {
      if (x.t !== '^' || !equal(x.b, inner) || !isQ(x.e)) return null;
      const times = R.times(x.e, r);
      return times.d === 1n ? pow(t, ofRat(times)) : null;
    });
  }
  if (g.t === '^' && depends(g.e, v) && !depends(g.b, v)) {
    const [a0, a1] = straight(g.e, v) ?? [ZERO, null];
    rules.push((x) => {
      if (x.t !== '^' || !equal(x.b, g.b)) return null;
      const line = a1 && straight(x.e, v);
      const k = line ? tidy(div(line[1], a1)) : tidy(div(x.e, g.e));
      if (!isQ(k)) return null;
      return line ? mul(pow(t, k), pow(g.b, sub(line[0], mul(k, a0)))) : pow(t, k);
    });
  }
  if (g.t === 'f' && !g.own && (g.name === 'sin' || g.name === 'cos' || g.name === 'tan')) {
    const other = g.name === 'sin' ? 'cos' : 'sin';
    const square = g.name === 'tan' ? pow(add(ONE, two(t)), MINUS) : sub(ONE, two(t));
    rules.push((x) => {
      const b = baseOf(x);
      const k = small(exponentOf(x));
      if (b.t !== 'f' || b.own || k === null || !equal(b.args[0], g.args[0])) return null;
      if (g.name !== 'tan') return b.name === other && k % 2 === 0 ? pow(square, q(k / 2)) : null;
      if (k % 2 !== 0) return null;
      return b.name === 'cos'
        ? pow(square, q(k / 2))
        : b.name === 'sin'
          ? pow(mul(two(t), square), q(k / 2))
          : null;
    });
  }
  const swap = (x: Ex): Ex => {
    if (!depends(x, v)) return x;
    for (const rule of rules) {
      const hit = rule(x);
      if (hit) return hit;
    }
    return mapKids(x, swap);
  };
  return swap;
}

/** `x` as a v^n + b. */
function powerIn(x: Ex, v: string): { a: Ex; b: Ex; n: R.Rat } | null {
  const own = termsOf(x).filter((term) => depends(term, v));
  if (own.length !== 1) return null;
  const varying = factorsOf(own[0]).filter((f) => depends(f, v));
  if (varying.length !== 1 || !isSym(baseOf(varying[0]), v)) return null;
  const n = exponentOf(varying[0]);
  if (!isQ(n)) return null;
  const a = prodOf(factorsOf(own[0]).filter((f) => f !== varying[0]));
  return { a, b: sumOf(termsOf(x).filter((term) => term !== own[0])), n };
}

/** 1/sqrt(Q) */
function overRootOf([c, b, a]: Line, whole: Ex, v: string): Ex {
  const x = s(v);
  const slope = add(scale(TWO, mul(a, x)), b);
  const gap = tidy(sub(two(b), scale(q(4), mul(a, c))));
  // for a negative r, the root of r^2 is -r
  const rootOf = (y: Ex): Ex => {
    const root = squareRootOf(y);
    return root ? size(root) : sqrt(y);
  };
  const down = nonNegative(negate(a)) || (signOf(a) === 0 && coefficient(termsOf(a)[0]).n < 0n);
  if (down) return negate(div(fn('arcsin', tidy(div(slope, rootOf(gap)))), rootOf(negate(a))));
  const width = rootOf(a);
  if (signOf(gap) < 0 || nonNegative(negate(gap))) {
    return div(fn('arcsinh', tidy(div(slope, rootOf(negate(gap))))), width);
  }
  return div(logOfSize(add(div(slope, scale(TWO, width)), sqrt(whole))), width);
}

/** What the integral of one function, or a power, of something straight is. */
function fromTable(y: Ex, v: string): Ex | null {
  if (y.t === 'x') {
    if (y.node.k !== 'deriv' || y.node.v !== v) return null;
    return y.node.n > 1 ? unworked(y.kids[0], v, y.node.n - 1) : y.kids[0];
  }
  if (y.t === '^') {
    if (!depends(y.e, v)) {
      const n = y.e;
      const line = straight(y.b, v);
      if (line) {
        const by = pow(line[1], MINUS);
        if (isMinusOne(n)) return mul(by, logOfSize(y.b));
        const next = add(n, ONE);
        return mul(by, pow(y.b, next), pow(next, MINUS));
      }
      if (y.b.t === 'f' && !y.b.own && y.b.args.length === 1) {
        const inner = straight(y.b.args[0], v);
        const found = inner && POWERS[`${y.b.name}^${n.key}`]?.(y.b.args[0]);
        return found ? div(found, inner[1]) : null;
      }
      return null;
    }
    const line = depends(y.b, v) ? null : straight(y.e, v);
    if (line) return div(y, mul(line[1], fn('ln', y.b)));
    return depends(y.b, v) ? null : bellShape(y, v);
  }
  if (y.t !== 'f') return null;
  const [u, ...more] = y.args;
  if (more.some((k) => depends(k, v))) return null;
  const line = straight(u, v);
  if (!line) return null;
  if (y.own) {
    if (y.primes === 0 || y.args.length !== 1) return null;
    return div(own(y.name, y.args, y.primes - 1), line[1]);
  }
  const found = TABLE[y.name]?.(u, ...more);
  return found ? div(found, line[1]) : null;
}

/** e^(-a x^2 + b x + c) has an antiderivative only because somebody gave it a name. */
function bellShape(y: Pow, v: string): Ex | null {
  if (!equal(y.b, E)) return null;
  const line = polynomialIn(y.e, v);
  if (!line || line.length !== 3 || !nonNegative(negate(line[2]))) return null;
  const [c, b, a] = line;
  const w = sqrt(negate(a));
  // a x^2 + b x + c = -(w x - b/(2w))^2 + c - b^2/(4a)
  const inner = sub(mul(w, s(v)), div(b, scale(TWO, w)));
  const height = expOf(sub(c, div(two(b), scale(q(4), a))));
  return mul(height, sqrt(PI), pow(scale(TWO, w), MINUS), fn('erf', inner));
}

/** The area under a staircase with k = floor(u): all full steps, and the one being climbed. */
function stairs(name: string, u: Ex, offset: Ex): Ex {
  const k = fn(name, u);
  return sub(mul(u, k), scale(HALF, mul(k, add(k, offset))));
}

const TABLE: Readonly<Record<string, (u: Ex, ...more: Ex[]) => Ex | null>> = {
  sin: (u) => negate(fn('cos', u)),
  cos: (u) => fn('sin', u),
  tan: (u) => negate(logOfSize(fn('cos', u))),
  cot: (u) => logOfSize(fn('sin', u)),
  sec: (u) => logOfSize(div(add(ONE, fn('sin', u)), fn('cos', u))),
  csc: (u) => logOfSize(fn('tan', scale(HALF, u))),
  sinh: (u) => fn('cosh', u),
  cosh: (u) => fn('sinh', u),
  tanh: (u) => fn('ln', fn('cosh', u)),
  coth: (u) => logOfSize(fn('sinh', u)),
  sech: (u) => fn('arctan', fn('sinh', u)),
  csch: (u) => logOfSize(fn('tanh', scale(HALF, u))),
  ln: (u) => sub(mul(u, fn('ln', u)), u),
  log: (u, b) => sub(mul(u, fn('log', u, b)), div(u, fn('ln', b))),
  arcsin: (u) => add(mul(u, fn('arcsin', u)), sqrt(sub(ONE, two(u)))),
  arccos: (u) => sub(mul(u, fn('arccos', u)), sqrt(sub(ONE, two(u)))),
  arctan: (u) => sub(mul(u, fn('arctan', u)), scale(HALF, fn('ln', add(ONE, two(u))))),
  arcsinh: (u) => sub(mul(u, fn('arcsinh', u)), sqrt(add(two(u), ONE))),
  arccosh: (u) => sub(mul(u, fn('arccosh', u)), sqrt(sub(two(u), ONE))),
  arctanh: (u) => add(mul(u, fn('arctanh', u)), scale(HALF, fn('ln', sub(ONE, two(u))))),
  abs: (u) => scale(HALF, mul(u, fn('abs', u))),
  sign: (u) => fn('abs', u),
  // u floor(u) alone would jump at every whole number
  floor: (u) => stairs('floor', u, ONE),
  ceil: (u) => stairs('ceil', u, MINUS),
  round: (u, ...more) => (more.length ? null : stairs('round', u, ZERO)),
  mod: (u, m) => sub(scale(HALF, two(u)), mul(two(m), stairs('floor', div(u, m), ONE))),
  relu: (u) => scale(HALF, two(fn('relu', u))),
  step: (u) => fn('relu', u),
  sigmoid: (u) => fn('softplus', u),
  erf: (u) => add(mul(u, fn('erf', u)), div(pow(E, negate(two(u))), sqrt(PI))),
  gauss: (u, ...more) => fn('gausscdf', u, ...more),
  gausscdf: (u, ...more) =>
    more.length ? null : add(mul(u, fn('gausscdf', u)), fn('gauss', u))
};

const POWERS: Readonly<Record<string, (u: Ex) => Ex>> = {
  'cos^-2': (u) => fn('tan', u),
  'sin^-2': (u) => negate(pow(fn('tan', u), MINUS)),
  'cos^-1': (u) => logOfSize(div(add(ONE, fn('sin', u)), fn('cos', u))),
  'sin^-1': (u) => logOfSize(fn('tan', scale(HALF, u))),
  'sec^2': (u) => fn('tan', u),
  'csc^2': (u) => negate(fn('cot', u)),
  'tan^-1': (u) => logOfSize(fn('sin', u)),
  'tan^2': (u) => sub(fn('tan', u), u),
  'cot^2': (u) => negate(add(fn('cot', u), u)),
  'cosh^-1': (u) => fn('arctan', fn('sinh', u)),
  'sinh^-1': (u) => logOfSize(fn('tanh', scale(HALF, u))),
  'cosh^-2': (u) => fn('tanh', u),
  'sinh^-2': (u) => negate(fn('coth', u)),
  'sech^2': (u) => fn('tanh', u),
  'csch^2': (u) => negate(fn('coth', u)),
  'tanh^2': (u) => sub(u, fn('tanh', u)),
  'coth^2': (u) => sub(u, fn('coth', u))
};
