/** Antiderivatives of fractions of polynomials, by splitting them into simple ones. */

import { add, div, mul, negate, pow, scale, sub, sumOf } from './algebra';
import { HALF, MINUS, ONE, TWO, coefficient, isQ, isZero, q, s, termsOf, type Ex } from './ex';
import { factor } from './factor';
import { fn, signOf } from './fns';
import {
  bezout,
  degreeOf,
  divideLine,
  fractionIn,
  lineToEx,
  plusLine,
  scaleLine,
  slopeLine,
  tidy,
  timesLine,
  toLine,
  top,
  type Line
} from './lines';
import * as P from './poly';
import { squareRootOf } from './roots';
import { nonNegative } from './sign';

export const logOfSize = (x: Ex): Ex => fn('ln', fn('abs', x));

export function integrateRational(x: Ex, v: string): Ex | null {
  const f = fractionIn(x, v);
  if (!f || f.at < 0) return null;
  const { num, den, field, at } = f;
  const { c, fs } = factor(den);
  const inV = fs.filter(([p]) => P.degree(p, at) > 0);
  const outside = fs.filter(([p]) => P.degree(p, at) === 0);
  const front = mul(
    field.number({ n: 1n, d: 1n }),
    pow(q(c), MINUS),
    ...outside.map(([p, k]) => pow(field.toSum(p), q(-k)))
  );
  const parts = inV.map(([p, k]) => ({ p: toLine(p, field, at), k }));
  const whole = parts.reduce<Line>((a, { p, k }) => timesLine(a, raise(p, k)), [ONE]);
  const [quotient, rest] = divideLine(toLine(num, field, at), whole);

  const x1 = s(v);
  const out: Ex[] = quotient.map((a, i) => mul(a, scale(q(1, i + 1), pow(x1, q(i + 1)))));
  for (const [piece, base, k] of split(rest, parts)) {
    const done = overPower(piece, base, k, v);
    if (!done) return null;
    out.push(done);
  }
  return mul(front, sumOf(out));
}

const raise = (p: Line, k: number): Line => (k === 0 ? [ONE] : timesLine(p, raise(p, k - 1)));

/** Partial fractions: numerators over f, f^2, ..., for every factor f of the denominator. */
function split(num: Line, parts: readonly { p: Line; k: number }[]): [Line, Line, number][] {
  const out: [Line, Line, number][] = [];
  let rest = num;
  parts.forEach(({ p, k }, i) => {
    const here = raise(p, k);
    const others = parts.slice(i + 1).reduce<Line>((a, o) => timesLine(a, raise(o.p, o.k)), [ONE]);
    let mine = rest;
    if (others.length > 1) {
      // rest/(here others) = rest t/here + rest s/others
      const [a, b] = bezout(here, others);
      mine = divideLine(timesLine(rest, b), here)[1];
      rest = divideLine(timesLine(rest, a), others)[1];
    }
    for (let j = k; j > 0 && mine.length; j--) {
      const [quotient, piece] = divideLine(mine, p);
      if (piece.length) out.push([piece, p, j]);
      mine = quotient;
    }
  });
  return out;
}

/** The antiderivative of num/base^k, where num has a lower degree than base. */
function overPower(num: Line, base: Line, k: number, v: string): Ex | null {
  const f = lineToEx(base, v);
  const slope = slopeLine(base);
  // num is a multiple of the slope of base: a logarithm, or a power
  const ofPower = (c: Ex): Ex =>
    k === 1 ? mul(c, logOfSize(f)) : mul(c, scale(q(1, 1 - k), pow(f, q(1 - k))));
  if (degreeOf(base) === 1) return ofPower(tidy(div(num[0], base[1])));
  if (num.length === slope.length) {
    const c = tidy(div(top(num), top(slope)));
    const left = plusLine(num, scaleLine(negate(c), slope));
    if (left.length === 0) return ofPower(c);
    if (degreeOf(base) === 2) {
      const other = overPower(left, base, k, v);
      return other && add(ofPower(c), other);
    }
  }
  if (degreeOf(base) === 2) return mul(num[0], overQuadratic(base, k, v));
  return k === 1 && degreeOf(base) === 4 ? overFourth(num, base, v) : null;
}

/** 1/(a x^2 + b x + c)^k */
function overQuadratic([c, b, a]: Line, k: number, v: string): Ex {
  const x = s(v);
  const slope = add(scale(TWO, mul(a, x)), b);
  const gap = tidy(sub(scale(q(4), mul(a, c)), pow(b, TWO)));
  if (k > 1) {
    const f = lineToEx([c, b, a], v);
    const under = pow(scale(q(k - 1), gap), MINUS);
    return add(
      mul(slope, under, pow(f, q(1 - k))),
      mul(scale(q(4 * k - 6), a), under, overQuadratic([c, b, a], k - 1, v))
    );
  }
  if (isPositive(gap)) {
    const w = squareRootOf(gap) ?? pow(gap, HALF);
    return mul(TWO, pow(w, MINUS), fn('arctan', tidy(div(slope, w))));
  }
  const w = squareRootOf(tidy(negate(gap))) ?? pow(tidy(negate(gap)), HALF);
  // 2x - 2 sqrt 2 and x - sqrt 2 differ by a constant once the logarithm is taken
  const [middle, half] = [slope, w].map((y) => tidy(div(y, scale(TWO, a))));
  return mul(pow(w, MINUS), sub(logOfSize(sub(middle, half)), logOfSize(add(middle, half))));
}

/** Known to be positive, or likely: x^2 + a is taken to have a positive a. */
function isPositive(x: Ex): boolean {
  const sign = signOf(x);
  if (sign) return sign > 0;
  if (nonNegative(x)) return true;
  return !nonNegative(negate(x)) && termsOf(x).some((t) => coefficient(t).n > 0n) && coefficient(termsOf(x)[0]).n > 0n;
}

/** x^4 + p x^2 + r^2 = (x^2 + s x + r)(x^2 - s x + r), with roots in the coefficients. */
function overFourth(num: Line, base: Line, v: string): Ex | null {
  const [c, b, a, b3, lead] = base;
  if (!isZero(b) || !isZero(b3) || !isQ(a) || !isQ(c) || !isQ(lead) || c.n * lead.n <= 0n) return null;
  const r = pow(div(c, lead), HALF);
  const w = sub(scale(TWO, r), div(a, lead));
  if (signOf(w) <= 0) return null;
  const m = pow(w, HALF);
  const [p1, p2]: [Line, Line] = [[r, m, ONE], [r, negate(m), ONE]];
  const n = scaleLine(pow(lead, MINUS), num);
  const [s1, s2] = bezout(p1, p2);
  const left = overPower(divideLine(timesLine(n, s2), p1)[1], p1, 1, v);
  const right = overPower(divideLine(timesLine(n, s1), p2)[1], p2, 1, v);
  return left && right && add(left, right);
}
