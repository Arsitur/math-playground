/**
 * Polynomials in one name whose coefficients are any expressions without it, and linear equations
 * with such coefficients.
 */

import { add, div, mul, negate, pow, prodOf, scale, sub, sumOf } from './algebra';
import { ONE, ZERO, isQ, isZero, q, s, type Ex } from './ex';
import { spend } from './fuel';
import * as P from './poly';
import { Field } from './ratio';
import { depends, some } from './tree';

/** Coefficients, lowest power first. The last one is not zero; zero itself has none. */
export type Line = readonly Ex[];

/** One way of writing a coefficient, so that zero is recognised as zero. */
export function tidy(x: Ex): Ex {
  if (!some(x, (y) => y.t === '+')) return x;
  const field = new Field([x], { expand: 12 });
  const { num, den } = field.ratio(x);
  return prodOf([field.toSum(num), ...field.toProduct(den, -1)]);
}

const trim = (cs: readonly Ex[]): Line => {
  let n = cs.length;
  while (n > 0 && isZero(cs[n - 1])) n--;
  return cs.slice(0, n);
};

export const degreeOf = (p: Line): number => p.length - 1;
export const top = (p: Line): Ex => p[p.length - 1] ?? ZERO;

export const plusLine = (a: Line, b: Line): Line =>
  trim(
    Array.from({ length: Math.max(a.length, b.length) }, (_, i) =>
      tidy(add(a[i] ?? ZERO, b[i] ?? ZERO))
    )
  );
export const timesLine = (a: Line, b: Line): Line => {
  if (!a.length || !b.length) return [];
  spend(a.length * b.length);
  const out: Ex[][] = Array.from({ length: a.length + b.length - 1 }, () => []);
  a.forEach((x, i) => b.forEach((y, j) => out[i + j].push(mul(x, y))));
  return trim(out.map((xs) => tidy(sumOf(xs))));
};
export const scaleLine = (c: Ex, a: Line): Line => trim(a.map((x) => tidy(mul(c, x))));
export const slopeLine = (a: Line): Line => a.slice(1).map((x, i) => scale(q(i + 1), x));

export function divideLine(a: Line, b: Line): [quotient: Line, rest: Line] {
  const out: Ex[] = Array.from({ length: Math.max(0, a.length - b.length + 1) }, () => ZERO);
  let rest = a;
  while (rest.length >= b.length) {
    const c = tidy(div(top(rest), top(b)));
    const at = rest.length - b.length;
    out[at] = c;
    const taken = [...Array.from({ length: at }, () => ZERO), ...b.map((x) => negate(mul(c, x)))];
    rest = plusLine(rest.slice(0, -1), taken.slice(0, -1));
  }
  return [trim(out), rest];
}

/** s and t with s a + t b = 1, for polynomials without a common factor. */
export function bezout(a: Line, b: Line): [Line, Line] {
  let [r0, r1]: [Line, Line] = [a, b];
  let [s0, s1]: [Line, Line] = [[ONE], []];
  let [t0, t1]: [Line, Line] = [[], [ONE]];
  while (r1.length) {
    const [quotient, rest] = divideLine(r0, r1);
    const minus = scaleLine(q(-1), quotient);
    [r0, r1] = [r1, rest];
    [s0, s1] = [s1, plusLine(s0, timesLine(minus, s1))];
    [t0, t1] = [t1, plusLine(t0, timesLine(minus, t1))];
  }
  const back = pow(top(r0), q(-1));
  return [scaleLine(back, s0), scaleLine(back, t0)];
}

export const lineToEx = (p: Line, v: string): Ex => sumOf(p.map((c, i) => mul(c, pow(s(v), q(i)))));

/** `x` as a fraction of polynomials in `v`, or null when `v` is also somewhere else. */
export function fractionIn(
  x: Ex,
  v: string,
  expand = 12
): { num: P.Poly; den: P.Poly; field: Field; at: number } | null {
  const field = new Field([x], { expand });
  const at = field.place(s(v));
  for (let i = 0; i < field.size; i++) {
    const { atom, q: root } = field.atomAt(i);
    if (i === at ? root !== 1n : depends(atom, v)) return null;
  }
  const { num, den } = field.ratio(x);
  return { num, den, field, at };
}

/** The coefficients of one of the polynomials of such a fraction. */
export const toLine = (p: P.Poly, field: Field, at: number): Line =>
  trim(at < 0 ? [field.toSum(p)] : P.coefficientsIn(p, at).map((c) => field.toSum(c)));

/** The coefficients of `x` as a polynomial in `v`, or null when it is not one. */
export function polynomialIn(x: Ex, v: string): Line | null {
  if (!depends(x, v)) return isZero(x) ? [] : [x];
  if (x.t === 's') return [ZERO, ONE];
  const f = fractionIn(x, v, 60);
  if (!f || (f.at >= 0 && P.degree(f.den, f.at) > 0)) return null;
  const under = prodOf(f.field.toProduct(f.den, -1));
  return toLine(f.num, f.field, f.at).map((c) => mul(c, under));
}

/** Solves for the unknowns of `rows · x = values`. Unknowns that can be anything become zero. */
export function solveLinear(rows: readonly (readonly Ex[])[], values: readonly Ex[]): Ex[] | null {
  const n = rows[0]?.length ?? 0;
  const m = rows.map((r, i) => [...r, values[i]]);
  const pivots: number[] = [];
  let r = 0;
  for (let c = 0; c < n && r < m.length; c++) {
    // plain numbers make the simplest answers
    const usable = m.map((_, i) => i).filter((i) => i >= r && !isZero(m[i][c]));
    if (!usable.length) continue;
    const best = usable.find((i) => isQ(m[i][c])) ?? usable[0];
    [m[r], m[best]] = [m[best], m[r]];
    const by = pow(m[r][c], q(-1));
    m[r] = m[r].map((x) => tidy(mul(x, by)));
    for (let i = 0; i < m.length; i++) {
      const k = m[i][c];
      if (i === r || isZero(k)) continue;
      spend(n);
      m[i] = m[i].map((x, j) => (isZero(m[r][j]) ? x : tidy(sub(x, mul(k, m[r][j])))));
    }
    pivots.push(c);
    r++;
  }
  if (m.slice(r).some((row) => !isZero(row[n]))) return null;
  const out: Ex[] = Array.from({ length: n }, () => ZERO);
  pivots.forEach((c, i) => (out[c] = m[i][n]));
  return out;
}
