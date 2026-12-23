/**
 * Elimination without rounding, for the matrices people actually type.
 *
 * Whether rows depend on each other is a yes-or-no question, and rounding can turn a yes into a
 * no. Whole numbers and short decimals are therefore worked out exactly, as big integers.
 */

import type { Matrix } from '../value';

/** The matrix times `scale`, which makes every entry a whole number. */
export interface Whole {
  rows: number;
  cols: number;
  scale: number;
  d: bigint[][];
}

/** Beyond this many entries exact numbers grow too long to be quick. */
const LARGEST = 160;
const MOST_DIGITS = 9;

/** How many decimals `x` was written with, or -1 when it is not a short decimal. */
function decimals(x: number): number {
  for (let k = 0, p = 1; k <= MOST_DIGITS; k++, p *= 10) {
    const n = Math.round(x * p);
    if (Math.abs(n) > Number.MAX_SAFE_INTEGER) return -1;
    // n / p is the double closest to that decimal, so equality means it is what was typed
    if (n / p === x) return k;
  }
  return -1;
}

export function toWhole(a: Matrix): Whole | null {
  if (a.d.length > LARGEST) return null;
  let digits = 0;
  for (const x of a.d) {
    const k = decimals(x);
    if (k < 0) return null;
    digits = Math.max(digits, k);
  }
  const scale = 10 ** digits;
  const d: bigint[][] = [];
  for (let i = 0; i < a.rows; i++) {
    const row: bigint[] = [];
    for (let j = 0; j < a.cols; j++) row.push(BigInt(Math.round(a.d[i * a.cols + j] * scale)));
    d.push(row);
  }
  return { rows: a.rows, cols: a.cols, scale, d };
}

export interface Reduced {
  /** Column of each pivot, one per independent row. */
  pivots: number[];
  /** Every pivot has this value when the elimination is done. */
  pivot: bigint;
  /** -1 when rows were swapped an odd number of times. */
  sign: 1 | -1;
}

/**
 * Bareiss' fraction-free Gauss–Jordan elimination, in place. Every division is exact. Pivots are
 * looked for in the first `cols` columns; the rest goes along for the ride.
 */
export function reduceWhole(m: bigint[][], cols: number): Reduced {
  const pivots: number[] = [];
  let previous = 1n;
  let sign: 1 | -1 = 1;
  for (let c = 0, r = 0; c < cols && r < m.length; c++) {
    let from = r;
    while (from < m.length && m[from][c] === 0n) from++;
    if (from === m.length) continue;
    if (from !== r) {
      [m[r], m[from]] = [m[from], m[r]];
      sign = sign === 1 ? -1 : 1;
    }
    const row = m[r];
    const p = row[c];
    for (let i = 0; i < m.length; i++) {
      if (i === r) continue;
      const other = m[i];
      const f = other[c];
      for (let j = 0; j < other.length; j++) other[j] = (p * other[j] - f * row[j]) / previous;
    }
    previous = p;
    pivots.push(c);
    r++;
  }
  return { pivots, pivot: previous, sign };
}

/** a / b as the closest number, also when both are too long for one. */
export function ratio(a: bigint, b: bigint): number {
  const x = Number(a);
  const y = Number(b);
  if (Number.isFinite(x) && Number.isFinite(y)) return x === 0 ? 0 : x / y;
  const shift = BigInt(Math.max(a.toString(2).length, b.toString(2).length) - 1000);
  return Number(a >> shift) / Number(b >> shift);
}

const copy = (m: bigint[][]): bigint[][] => m.map((row) => row.slice());

export const rankWhole = (m: bigint[][], cols: number): number =>
  reduceWhole(copy(m), cols).pivots.length;

export function mulWhole(a: bigint[][], b: bigint[][]): bigint[][] {
  return a.map((row) =>
    b[0].map((_, j) => row.reduce((sum, x, k) => (x === 0n ? sum : sum + x * b[k][j]), 0n))
  );
}

/**
 * A basis of everything `m` sends to zero: one vector per free column, with a 1 in that column,
 * the way it is done by hand.
 */
export function kernelWhole(m: bigint[][], cols: number): number[][] {
  const work = copy(m);
  const { pivots, pivot } = reduceWhole(work, cols);
  const out: number[][] = [];
  for (let free = 0; free < cols; free++) {
    if (pivots.includes(free)) continue;
    const v = new Array<number>(cols).fill(0);
    v[free] = 1;
    pivots.forEach((c, r) => (v[c] = ratio(-work[r][free], pivot)));
    out.push(v);
  }
  return out;
}
