/**
 * Polynomials with whole coefficients in a fixed number of variables, which are only known by
 * their position. This is where things cancel and factor.
 */

import { spend } from './fuel';
import * as R from './rat';

export interface Term {
  /** One exponent per variable. */
  readonly e: readonly number[];
  readonly c: bigint;
}
/** Terms with different exponents, the highest first (compared from the first variable on). */
export type Poly = readonly Term[];

const byDegree = (a: Term, b: Term): number => {
  for (let i = 0; i < a.e.length; i++) if (a.e[i] !== b.e[i]) return b.e[i] - a.e[i];
  return 0;
};

export const constantPoly = (c: bigint, vars: number): Poly =>
  c === 0n ? [] : [{ e: new Array<number>(vars).fill(0), c }];
export const variable = (i: number, vars: number, k = 1): Poly => [
  { e: Array.from({ length: vars }, (_, j) => (i === j ? k : 0)), c: 1n }
];
export const isConstant = (p: Poly): boolean =>
  p.length === 0 || (p.length === 1 && p[0].e.every((k) => k === 0));

export function collect(terms: Iterable<Term>): Poly {
  const seen = new Map<string, { e: readonly number[]; c: bigint }>();
  for (const { e, c } of terms) {
    const key = e.join();
    const old = seen.get(key);
    if (old) old.c += c;
    else seen.set(key, { e, c });
  }
  return [...seen.values()].filter((t) => t.c !== 0n).sort(byDegree);
}

/** With hundreds of variables it is their exponents that take the time, not the terms. */
const MANY = 32;
const widthOf = (p: Poly): number => (p.length ? 1 + Math.floor(p[0].e.length / MANY) : 1);

/** All of them added up in one go, which for a long list is much faster than one by one. */
export function total(ps: readonly Poly[]): Poly {
  const terms = ps.flat();
  spend(terms.length * widthOf(terms));
  return collect(terms);
}

export function plus(a: Poly, b: Poly, times = 1n): Poly {
  spend((a.length + b.length) * widthOf(a));
  const out: Term[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    const order = i === a.length ? 1 : j === b.length ? -1 : byDegree(a[i], b[j]);
    if (order < 0) out.push(a[i++]);
    else if (order > 0) out.push({ e: b[j].e, c: b[j++].c * times });
    else {
      const c = a[i].c + b[j].c * times;
      if (c !== 0n) out.push({ e: a[i].e, c });
      i++;
      j++;
    }
  }
  return out;
}
export const minus = (a: Poly, b: Poly): Poly => plus(a, b, -1n);
export const scaled = (a: Poly, c: bigint): Poly =>
  c === 0n ? [] : c === 1n ? a : a.map((t) => ({ e: t.e, c: t.c * c }));

export function times(a: Poly, b: Poly): Poly {
  spend(a.length * b.length * widthOf(a));
  const all: Term[] = [];
  for (const s of a) for (const t of b) all.push({ e: s.e.map((k, i) => k + t.e[i]), c: s.c * t.c });
  return a.length === 1 || b.length === 1 ? all : collect(all);
}

export function raise(a: Poly, k: number): Poly {
  let out: Poly | null = null;
  let square = a;
  for (let n = k; n > 0; n = Math.floor(n / 2)) {
    if (n % 2) out = out ? times(out, square) : square;
    if (n > 1) square = times(square, square);
  }
  return out ?? constantPoly(1n, a[0]?.e.length ?? 0);
}

/** a / b when it comes out even, otherwise null. */
export function divide(a: Poly, b: Poly): Poly | null {
  const lead = b[0];
  const out: Term[] = [];
  let rest = a;
  while (rest.length) {
    const top = rest[0];
    if (top.c % lead.c !== 0n) return null;
    const e = top.e.map((k, i) => k - lead.e[i]);
    if (e.some((k) => k < 0)) return null;
    const step: Term = { e, c: top.c / lead.c };
    out.push(step);
    rest = plus(rest, times([step], b), -1n);
  }
  return out;
}

export const contentOf = (p: Poly): bigint => p.reduce((g, t) => (g === 1n ? g : R.gcd(g, t.c)), 0n);

/** Without its common number, and with a positive first coefficient. */
export function primitive(p: Poly): Poly {
  if (p.length === 0) return p;
  const c = contentOf(p) * (p[0].c < 0n ? -1n : 1n);
  return c === 1n ? p : p.map((t) => ({ e: t.e, c: t.c / c }));
}

export const degree = (p: Poly, i: number): number => p.reduce((d, t) => Math.max(d, t.e[i]), 0);
export const usedVars = (p: Poly): number[] =>
  p.length ? p[0].e.map((_, i) => i).filter((i) => p.some((t) => t.e[i] > 0)) : [];

/** The largest power of every variable that divides all terms. */
export function commonPowers(ps: readonly Poly[]): number[] {
  const least = [...ps[0][0].e];
  for (const p of ps) {
    spend(p.length * (widthOf(p) - 1));
    for (const { e } of p) for (let i = 0; i < least.length; i++) if (e[i] < least[i]) least[i] = e[i];
  }
  return least;
}
export const shift = (p: Poly, by: readonly number[], sign: 1 | -1): Poly =>
  by.every((k) => k === 0) ? p : p.map((t) => ({ e: t.e.map((k, i) => k + sign * by[i]), c: t.c }));

/** The coefficients of the powers of one variable, lowest first. */
export function coefficientsIn(p: Poly, i: number): Poly[] {
  const highest = degree(p, i);
  // x^1000000 - 1 is short to write and long to go through
  spend(3 * highest);
  const out: Term[][] = Array.from({ length: highest + 1 }, () => []);
  for (const t of p) out[t.e[i]].push({ e: t.e.map((k, j) => (j === i ? 0 : k)), c: t.c });
  return out.map((ts) => collect(ts));
}

export const slope = (p: Poly, i: number): Poly =>
  collect(
    p
      .filter((t) => t.e[i] > 0)
      .map((t) => ({ e: t.e.map((k, j) => (j === i ? k - 1 : k)), c: t.c * BigInt(t.e[i]) }))
  );

/** Puts a whole number in place of one variable. */
export function at(p: Poly, i: number, x: bigint): Poly {
  const powers: bigint[] = [1n];
  const highest = degree(p, i);
  spend(p.length + 3 * highest);
  for (let k = 1; k <= highest; k++) powers.push(powers[k - 1] * x);
  return collect(p.map((t) => ({ e: t.e.map((k, j) => (j === i ? 0 : k)), c: t.c * powers[t.e[i]] })));
}

/** Greatest common divisor, with the common whole number, first coefficient positive. */
export function gcd(a: Poly, b: Poly): Poly {
  if (a.length === 0) return positive(b);
  if (b.length === 0) return positive(a);
  const number = R.gcd(contentOf(a), contentOf(b));
  const powers = commonPowers([a, b]);
  const [p, r] = [a, b].map((x) => primitive(shift(x, commonPowers([x]), -1)));
  return shift(scaled(primitiveGcd(p, r), number), powers, 1);
}
const positive = (p: Poly): Poly => (p.length && p[0].c < 0n ? scaled(p, -1n) : p);

function primitiveGcd(a: Poly, b: Poly): Poly {
  const vars = a[0].e.length;
  const one = constantPoly(1n, vars);
  if (isConstant(a) || isConstant(b)) return one;
  const [inA, inB] = [usedVars(a), usedVars(b)];
  // a variable that only one of them has cannot be in the common part
  for (const [p, r, only] of [
    [a, b, inA.find((i) => !inB.includes(i))],
    [b, a, inB.find((i) => !inA.includes(i))]
  ] as const) {
    if (only === undefined) continue;
    let g = r;
    for (const c of coefficientsIn(p, only)) {
      if (c.length) g = primitive(gcd(g, c));
      if (isConstant(g)) return one;
    }
    return g;
  }
  return guessGcd(a, b, inA) ?? one;
}

/**
 * Puts a large number in place of a variable, takes the gcd of what is left, and reads the
 * polynomial back out of its digits. The guess is checked by dividing, so it is never wrong.
 */
function guessGcd(a: Poly, b: Poly, vars: readonly number[]): Poly | null {
  const i = vars[vars.length - 1];
  const size = (p: Poly): bigint => p.reduce((m, t) => (R.abs(t.c) > m ? R.abs(t.c) : m), 0n);
  const [sa, sb] = [size(a), size(b)];
  let x = 2n * (sa < sb ? sa : sb) + 29n;
  const top = Math.max(degree(a, i), degree(b, i));
  for (let attempt = 0; attempt < 6; attempt++) {
    if (R.bits(x) * top > 12000) return null;
    const [pa, pb] = [at(a, i, x), at(b, i, x)];
    if (pa.length && pb.length) {
      const g = primitive(digits(gcd(pa, pb), i, x));
      if (g.length && divide(a, g) && divide(b, g)) return g;
    }
    x = (x * 73794n) / 27011n;
  }
  return null;
}

/** Reads a number written in base x, digits between -x/2 and x/2, as a polynomial. */
function digits(p: Poly, i: number, x: bigint): Poly {
  const out: Term[] = [];
  let rest = p;
  for (let k = 0; rest.length; k++) {
    const next: Term[] = [];
    for (const t of rest) {
      let d = t.c % x;
      if (2n * d > x) d -= x;
      else if (2n * d < -x) d += x;
      if (d !== 0n) out.push({ e: t.e.map((n, j) => (j === i ? k : n)), c: d });
      const c = (t.c - d) / x;
      if (c !== 0n) next.push({ e: t.e, c });
    }
    spend(rest.length);
    rest = next;
  }
  return collect(out);
}

/** The polynomial whose square this is, if any. */
export function squareRoot(p: Poly): Poly | null {
  if (p.length === 0) return p;
  const lead = p[0];
  const c = lead.c > 0n ? R.exactRoot(lead.c, 2) : null;
  if (c === null || lead.e.some((k) => k % 2)) return null;
  let root: Poly = [{ e: lead.e.map((k) => k / 2), c }];
  let rest = minus(p, times(root, root));
  for (let i = 0; rest.length && i <= p.length; i++) {
    const step = divide([rest[0]], scaled([root[0]], 2n));
    if (!step) return null;
    rest = minus(rest, plus(scaled(times(step, root), 2n), times(step, step)));
    root = plus(root, step);
  }
  return rest.length ? null : root;
}
