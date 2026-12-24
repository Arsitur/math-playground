/**
 * The last resort for an integral: assume the answer is made of the same pieces as the question,
 * with unknown numbers in front of them, differentiate that, and solve for the numbers. This is
 * how the integral of a derivative finds its way back.
 */

import { mul, prodOf, sumOf } from './algebra';
import { diff } from './diff';
import { ZERO, ofRat, s, type Ex } from './ex';
import { factor } from './factor';
import { spend } from './fuel';
import * as P from './poly';
import type { Poly } from './poly';
import * as R from './rat';
import { logOfSize } from './rational';
import { Field, type Ratio } from './ratio';
import { depends, some } from './tree';

/** More pieces than this, or more unknowns, and it takes too long. */
const PIECES = 6;
const UNKNOWNS = 90;

export function guess(x: Ex, v: string): Ex | null {
  const field = fieldWithSlopes(x, v);
  if (!field) return null;
  const { num, den } = field.ratio(x);

  // how every piece changes; all of these over one denominator
  const slopes: Ratio[] = [];
  let under: Poly = P.constantPoly(1n, field.size);
  for (let i = 0; i < field.size; i++) {
    const { atom, q } = field.atomAt(i);
    const piece = field.toSum(P.variable(i, field.size));
    const slope = field.ratio(q === 1n && !depends(atom, v) ? ZERO : diff(piece, v));
    slopes.push(slope);
    under = P.times(under, P.divide(slope.den, P.gcd(slope.den, under))!);
  }
  const change = (p: Poly): Poly =>
    field.reduce(
      slopes.reduce<Poly>((sum, slope, i) => {
        if (!slope.num.length) return sum;
        const part = P.times(P.slope(p, i), P.times(slope.num, P.divide(under, slope.den)!));
        return P.plus(sum, part);
      }, [])
    );

  // a factor below keeps its power when it divides its own slope (like e^x), and loses one if not
  let below: Poly = P.constantPoly(1n, field.size);
  const logs: Poly[] = [];
  for (const [p, k] of factor(den).fs) {
    if (!P.usedVars(p).some((i) => slopes[i].num.length)) {
      below = P.times(below, P.raise(p, k));
      continue;
    }
    const special = P.divide(change(p), p) !== null;
    below = P.times(below, P.raise(p, special ? k : k - 1));
    if (!special) logs.push(p);
  }

  const shapes = monomials(num, den, below, field, slopes);
  if (!shapes || shapes.length + logs.length > UNKNOWNS) return null;
  // sum c_m (m/below)' + sum b_p p'/p = num/den, times everything that is below
  const slopeBelow = change(below);
  const logProduct = logs.reduce((a, p) => P.times(a, p), P.constantPoly(1n, field.size));
  const columns = [
    ...shapes.map((m) =>
      P.times(P.minus(P.times(change(m), below), P.times(m, slopeBelow)), logProduct)
    ),
    ...logs.map((p) => P.times(P.times(change(p), P.divide(logProduct, p)!), P.times(below, below)))
  ].map((p) => field.reduce(P.times(p, den)));
  const target = field.reduce(
    P.times(P.times(num, under), P.times(P.times(below, below), logProduct))
  );
  const numbers = solveNumbers(columns, target);
  if (!numbers) return null;
  const over = prodOf(field.toProduct(below, -1));
  return sumOf([
    ...shapes.map((m, i) => mul(ofRat(numbers[i]), field.toSum(m), over)),
    ...logs.map((p, i) => mul(ofRat(numbers[shapes.length + i]), logOfSize(field.toSum(p))))
  ]);
}

/** Collects the pieces of `x`, of their slopes, of the slopes of those, until nothing is new. */
function fieldWithSlopes(x: Ex, v: string): Field | null {
  const xs: Ex[] = [x, s(v)];
  for (let round = 0; round < 5; round++) {
    const field = new Field(xs, { trig: 'cos' });
    if (field.size > PIECES) return null;
    const pieces = Array.from({ length: field.size }, (_, i) => field.toSum(P.variable(i, field.size)));
    const slopes = pieces.filter((p) => depends(p, v)).map((p) => diff(p, v));
    if (slopes.some((d) => some(d, (y) => y.t === 'x'))) return null;
    const next = new Field([x, s(v), ...pieces, ...slopes], { trig: 'cos' });
    if (next.size > PIECES) return null;
    if (next.size === field.size) return next;
    xs.push(...slopes);
  }
  return null;
}

/** Every product of pieces that could appear in the answer. */
function monomials(
  num: Poly,
  den: Poly,
  below: Poly,
  field: Field,
  slopes: readonly Ratio[]
): Poly[] | null {
  const total = (p: Poly): number => p.reduce((d, t) => Math.max(d, t.e.reduce((a, b) => a + b, 0)), 0);
  const most = Array.from({ length: field.size }, (_, i) => {
    const reach = Math.max(P.degree(num, i) - P.degree(den, i) + P.degree(below, i), P.degree(below, i));
    const own = slopes[i].num.length ? 1 : 0;
    return Math.min(reach + own, field.highest(i));
  });
  const limit = Math.max(total(num) - total(den), 0) + total(below) + 1;
  let all: number[][] = [[]];
  for (const m of most) {
    all = all.flatMap((e) => Array.from({ length: m + 1 }, (_, k) => [...e, k]));
    all = all.filter((e) => e.reduce((a, b) => a + b, 0) <= limit);
    if (all.length > 400) return null;
  }
  return all.map((e) => [{ e, c: 1n }]);
}

/** Finds c with c_1 column_1 + c_2 column_2 + ... = target, comparing coefficient by coefficient. */
function solveNumbers(columns: readonly Poly[], target: Poly): R.Rat[] | null {
  const rows = new Map<string, Map<number, R.Rat>>();
  const put = (p: Poly, column: number): void => {
    for (const { e, c } of p) {
      const key = e.join();
      if (!rows.has(key)) rows.set(key, new Map());
      rows.get(key)!.set(column, { n: c, d: 1n });
    }
  };
  columns.forEach(put);
  const last = columns.length;
  put(target, last);

  const pivots = new Map<number, Map<number, R.Rat>>();
  for (const row of rows.values()) {
    let first = nextColumn(row);
    while (first < last && pivots.has(first)) {
      subtract(row, pivots.get(first)!, first);
      first = nextColumn(row);
    }
    if (first === last) return null;
    if (first > last) continue;
    const by = row.get(first)!;
    for (const [c, a] of row) row.set(c, R.over(a, by));
    pivots.set(first, row);
  }
  const out: R.Rat[] = columns.map(() => ({ n: 0n, d: 1n }));
  for (const c of [...pivots.keys()].sort((a, b) => b - a)) {
    let value = pivots.get(c)!.get(last) ?? { n: 0n, d: 1n };
    for (const [k, a] of pivots.get(c)!) {
      if (k !== c && k !== last) value = R.plus(value, R.minus(R.times(a, out[k])));
    }
    out[c] = value;
  }
  return out;
}

const nextColumn = (row: ReadonlyMap<number, R.Rat>): number => Math.min(Infinity, ...row.keys());

function subtract(row: Map<number, R.Rat>, pivot: ReadonlyMap<number, R.Rat>, column: number): void {
  const times = row.get(column)!;
  spend(pivot.size);
  for (const [c, a] of pivot) {
    const next = R.plus(row.get(c) ?? { n: 0n, d: 1n }, R.minus(R.times(times, a)));
    if (next.n === 0n) row.delete(c);
    else row.set(c, next);
  }
}
