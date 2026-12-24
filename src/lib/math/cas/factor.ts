/** Taking polynomials apart, as far as whole numbers go: x^4 - 1 is (x - 1)(x + 1)(x^2 + 1). */

import { spend } from './fuel';
import {
  at,
  coefficientsIn,
  collect,
  commonPowers,
  constantPoly,
  contentOf,
  degree,
  divide,
  gcd,
  isConstant,
  minus,
  primitive,
  scaled,
  shift,
  slope,
  squareRoot,
  times,
  usedVars,
  variable,
  type Poly
} from './poly';
import * as R from './rat';

export interface Factored {
  readonly c: bigint;
  readonly fs: readonly (readonly [Poly, number])[];
}

export function factor(p: Poly): Factored {
  if (p.length === 0) return { c: 0n, fs: [] };
  spend(50 + 5 * p.length);
  const vars = p[0].e.length;
  const fs: [Poly, number][] = [];
  const powers = commonPowers([p]);
  powers.forEach((k, i) => k && fs.push([variable(i, vars), k]));
  const body = primitive(shift(p, powers, -1));
  const c = contentOf(p) * (p[0].c < 0n ? -1n : 1n);
  for (const [q, k] of squareFree(body)) for (const f of split(q)) fs.push([f, k]);
  return { c, fs };
}

/** Yun's algorithm: factors that appear the same number of times, together. */
function squareFree(p: Poly): [Poly, number][] {
  const vars = usedVars(p);
  if (vars.length === 0) return [];
  // the variable with the lowest degree makes the smallest numbers
  const x = vars.reduce((a, b) => (degree(p, b) < degree(p, a) ? b : a));
  const content = coefficientsIn(p, x).reduce<Poly>((g, c) => gcd(g, c), []);
  const out = isConstant(content) ? [] : squareFree(primitive(content));
  const f = isConstant(content) ? p : divide(p, content)!;

  const change = slope(f, x);
  const common = gcd(f, change);
  let w = divide(f, common)!;
  let z = minus(divide(change, common)!, slope(w, x));
  for (let k = 1; !isConstant(w); k++) {
    spend(10);
    const g = z.length ? gcd(w, z) : w;
    if (!isConstant(g)) out.push([primitive(g), k]);
    const y = z.length ? divide(z, g)! : [];
    w = divide(w, g)!;
    z = minus(y, slope(w, x));
  }
  return out;
}

/** Splits something without repeated factors into parts that do not split further here. */
function split(p: Poly): Poly[] {
  const vars = usedVars(p);
  if (vars.length === 0) return [];
  if (vars.some((i) => degree(p, i) === 1)) return [p];
  return byPowers(p, vars) ?? (vars.length === 1 ? splitOne(p, vars[0]) : splitMany(p, vars));
}

/** x^4 - 1 is y^2 - 1 with y = x^2; the parts of that may split again once x^2 is back. */
function byPowers(p: Poly, vars: readonly number[]): Poly[] | null {
  const steps = p[0].e.map((_, i) => p.reduce((g, t) => Number(R.gcd(BigInt(g), BigInt(t.e[i]))), 0));
  if (!vars.some((i) => steps[i] > 1)) return null;
  const resized = (q: Poly, f: (k: number, i: number) => number): Poly =>
    collect(q.map((t) => ({ e: t.e.map(f), c: t.c })));
  const small = resized(p, (k, i) => (steps[i] > 1 ? k / steps[i] : k));
  const parts = split(small);
  if (parts.length === 1) {
    return vars.length === 1 ? splitOne(p, vars[0]) : splitMany(p, vars);
  }
  return parts.flatMap((q) => split(resized(q, (k, i) => (steps[i] > 1 ? k * steps[i] : k))));
}

function splitOne(p: Poly, x: number): Poly[] {
  const out: Poly[] = [];
  let rest = p;
  for (const root of rationalRoots(p, x)) {
    const vars = p[0].e.length;
    const line = minus(scaled(variable(x, vars), root.d), constantPoly(root.n, vars));
    const next = divide(rest, line);
    if (!next) continue;
    out.push(line);
    rest = next;
  }
  while (degree(rest, x) >= 4 && degree(rest, x) <= HIGHEST) {
    const part = quadraticPart(rest, x);
    if (!part) break;
    out.push(part);
    rest = primitive(divide(rest, part)!);
  }
  if (!isConstant(rest)) out.push(primitive(rest));
  return out;
}

/** Above this degree nobody looks for quadratic factors: every candidate takes a long division. */
const HIGHEST = 200;
/** Digits, in base two, of the largest numbers that candidates for a root are tried with. */
const LONGEST = 12_000;

/** Every whole number that divides n, or none when there are too many to try. */
function divisors(n: bigint): bigint[] {
  let all = [1n];
  for (const [p, k] of R.factorWhole(R.abs(n))) {
    const next: bigint[] = [];
    let power = 1n;
    for (let i = 0; i <= k; i++, power *= p) next.push(...all.map((d) => d * power));
    all = next;
    if (all.length > 200) return [];
  }
  return all;
}

/** Fractions where a polynomial in one variable is zero. */
export function rationalRoots(p: Poly, x: number): R.Rat[] {
  const cs = coefficientsIn(p, x).map((c) => c[0]?.c ?? 0n);
  const [low, high] = [cs[0], cs[cs.length - 1]];
  if (low === 0n) return [{ n: 0n, d: 1n }, ...rationalRoots(shift(p, commonPowers([p]), -1), x)];
  const found: R.Rat[] = [];
  const [tops, bottoms] = [divisors(low), divisors(high)];
  if (tops.length * bottoms.length > 3000) return [];
  for (const d of bottoms) {
    for (const size of tops) {
      if (R.gcd(size, d) !== 1n) continue;
      // 3 to the 100000th power is too long a number to try out, 1 to any power is not
      const grows = size > 1n || d > 1n;
      if (grows && (R.bits(size) + R.bits(d)) * cs.length > LONGEST) continue;
      for (const n of [size, -size]) {
        spend(cs.length);
        // c0 d^k + c1 n d^(k-1) + ... + ck n^k
        let value = 0n;
        let scale = 1n;
        for (let i = cs.length - 1; i >= 0; i--, scale *= d) value = value * n + cs[i] * scale;
        if (value === 0n) found.push({ n, d });
      }
    }
  }
  return found;
}

/**
 * Kronecker: a factor a x^2 + b x + c takes values at 0, 1 and -1 that divide the values of the
 * whole, which leaves only so many to try.
 */
function quadraticPart(p: Poly, x: number): Poly | null {
  const vars = p[0].e.length;
  const values = [0n, 1n, -1n].map((v) => at(p, x, v)[0]?.c ?? 0n);
  if (values.some((v) => v === 0n)) return null;
  const [d0, d1, d2] = values.map(divisors);
  if (d0.length * d1.length * d2.length * 4 > 6000) return null;
  const lead = p[0].c;
  for (const c of d0) {
    for (const s1 of d1) {
      for (const s2 of d2) {
        for (const [f, g] of [[s1, s2], [s1, -s2], [-s1, s2], [-s1, -s2]]) {
          spend();
          const twice = f + g - 2n * c;
          if (twice === 0n || twice % 2n !== 0n || (f - g) % 2n !== 0n) continue;
          const [a, b] = [twice / 2n, (f - g) / 2n];
          if (lead % a !== 0n) continue;
          const q = collect([
            { e: variable(x, vars, 2)[0].e, c: a },
            { e: variable(x, vars, 1)[0].e, c: b },
            { e: variable(x, vars, 0)[0].e, c }
          ]);
          if (divide(p, q)) return primitive(q);
        }
      }
    }
  }
  return null;
}

function splitMany(p: Poly, vars: readonly number[]): Poly[] {
  for (const x of vars) {
    if (degree(p, x) !== 2) continue;
    const [c, b, a] = coefficientsIn(p, x);
    const root = squareRoot(minus(times(b, b), scaled(times(a, c), 4n)));
    if (!root) continue;
    const line = minus(scaled(times(a, variable(x, p[0].e.length)), 2n), minus(root, b));
    const content = coefficientsIn(line, x).reduce<Poly>((g, k) => gcd(g, k), []);
    const one = primitive(divide(line, content)!);
    const other = divide(p, one);
    // with very large numbers a common part can go unnoticed, and then the line does not fit
    if (other) return [one, primitive(other)];
  }
  if (vars.length === 2) {
    const total = p[0].e.reduce((a, b) => a + b);
    if (p.every((t) => t.e.reduce((a, b) => a + b) === total)) {
      // x^3 - y^3 factors the way x^3 - 1 does
      const [x, y] = vars;
      const without = p.map((t) => ({ e: t.e.map((k, i) => (i === y ? 0 : k)), c: t.c }));
      const parts = splitOne(collect(without), x);
      if (parts.length > 1) {
        return parts.map((q) => {
          const d = degree(q, x);
          return collect(q.map((t) => ({ e: t.e.map((k, i) => (i === y ? d - t.e[x] : k)), c: t.c })));
        });
      }
    }
  }
  return [p];
}
