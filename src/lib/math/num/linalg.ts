/**
 * Linear algebra on plain matrices. Sizes have been checked by whoever calls.
 *
 * Something without an answer (the inverse of a matrix that flattens space) comes back filled
 * with NaN, so that one bad moment while dragging a number does not stop everything else.
 */

import { beat } from '../clock';
import { matrix, type Matrix } from '../value';
import { kernelWhole, ratio, reduceWhole, toWhole } from './exact';
import { settle } from './total';

const EPS = Number.EPSILON;
/** Work with matrices that takes more steps than this looks at the clock on the way. */
const LARGE = 10_000;

export function identity(n: number): Matrix {
  const d = new Array<number>(n * n).fill(0);
  for (let i = 0; i < n; i++) d[i * n + i] = 1;
  return matrix(n, n, d);
}

export const filled = (rows: number, cols: number, x: number): Matrix =>
  matrix(rows, cols, new Array<number>(rows * cols).fill(x));

export const mapMatrix = (a: Matrix, f: (x: number) => number): Matrix =>
  matrix(a.rows, a.cols, a.d.map(f));

export function transpose(a: Matrix): Matrix {
  const d = new Array<number>(a.d.length);
  for (let i = 0; i < a.rows; i++) {
    for (let j = 0; j < a.cols; j++) d[j * a.rows + i] = a.d[i * a.cols + j];
  }
  return matrix(a.cols, a.rows, d);
}

export const rowOf = (a: Matrix, i: number): number[] => a.d.slice(i * a.cols, (i + 1) * a.cols);
export const columnOf = (a: Matrix, j: number): number[] =>
  Array.from({ length: a.rows }, (_, i) => a.d[i * a.cols + j]);

/** -0 is a surprise waiting to be divided by. */
const clean = (x: number): number => (x === 0 ? 0 : x);

export function dotOf(a: readonly number[], b: readonly number[]): number {
  let sum = 0;
  let size = 0;
  for (let i = 0; i < a.length; i++) {
    const p = a[i] * b[i];
    sum += p;
    size += Math.abs(p);
  }
  return settle(sum, size);
}

/** More numbers than this cannot be handed to a function one by one. */
const AT_ONCE = 10_000;

/** The square root of the sum of their squares, however many, large or small they are. */
export function lengthOf(v: readonly number[]): number {
  if (v.length <= AT_ONCE) return Math.hypot(...v);
  const parts: number[] = [];
  for (let i = 0; i < v.length; i += AT_ONCE) parts.push(Math.hypot(...v.slice(i, i + AT_ONCE)));
  return Math.hypot(...parts);
}

export function matMul(a: Matrix, b: Matrix): Matrix {
  const { rows, cols: inner } = a;
  const { cols } = b;
  const isLarge = rows * inner * cols > LARGE;
  // numbers that are next to each other in memory are quicker to get
  const down = new Float64Array(inner);
  const d = new Array<number>(rows * cols);
  for (let j = 0; j < cols; j++) {
    if (isLarge) beat();
    for (let k = 0; k < inner; k++) down[k] = b.d[k * cols + j];
    for (let i = 0, from = 0; i < rows; i++, from += inner) {
      let sum = 0;
      let size = 0;
      for (let k = 0; k < inner; k++) {
        const p = a.d[from + k] * down[k];
        sum += p;
        size += Math.abs(p);
      }
      d[i * cols + j] = settle(sum, size);
    }
  }
  return matrix(rows, cols, d);
}

export function matVec(a: Matrix, v: readonly number[]): number[] {
  const out = new Array<number>(a.rows);
  for (let i = 0; i < a.rows; i++) {
    let sum = 0;
    let size = 0;
    for (let k = 0; k < a.cols; k++) {
      const p = a.d[i * a.cols + k] * v[k];
      sum += p;
      size += Math.abs(p);
    }
    out[i] = settle(sum, size);
  }
  return out;
}

export function trace(a: Matrix): number {
  let sum = 0;
  let size = 0;
  for (let i = 0; i < a.rows; i++) {
    sum += a.d[i * a.cols + i];
    size += Math.abs(a.d[i * a.cols + i]);
  }
  return settle(sum, size);
}

/** A whole power, by repeated squaring. Negative powers go through the inverse. */
export function matPow(a: Matrix, n: number): Matrix {
  let base = n < 0 ? inverse(a) : a;
  let out: Matrix | null = null;
  for (let left = Math.abs(n); left > 0; left = Math.floor(left / 2)) {
    if (left % 2 === 1) out = out ? matMul(out, base) : base;
    if (left > 1) base = matMul(base, base);
  }
  return out ?? identity(a.rows);
}

// ---------------------------------------------------------------------------------------------
// elimination in floating point
// ---------------------------------------------------------------------------------------------

interface Rows {
  m: Float64Array[];
  /** What each row was divided by. */
  scales: number[];
}

/** Copies the matrix, every row divided by its largest entry, with `extra` columns to the right. */
function scaledRows(a: Matrix, extra?: Matrix): Rows {
  const scales: number[] = [];
  const m = Array.from({ length: a.rows }, (_, i) => {
    const row = new Float64Array(a.cols + (extra?.cols ?? 0));
    let largest = 0;
    for (let j = 0; j < a.cols; j++) {
      row[j] = a.d[i * a.cols + j];
      largest = Math.max(largest, Math.abs(row[j]));
    }
    if (extra) for (let j = 0; j < extra.cols; j++) row[a.cols + j] = extra.d[i * extra.cols + j];
    const scale = largest > 0 ? largest : 1;
    for (let j = 0; j < row.length; j++) row[j] /= scale;
    scales.push(scale);
    return row;
  });
  return { m, scales };
}

/** Below this a pivot is rounding, not a number. Rows have been scaled to 1. */
const tolerance = (a: Matrix): number => 32 * EPS * Math.max(a.rows, a.cols);

interface Pivots {
  /** Column of each pivot. */
  at: number[];
  /** Product of the pivots, sign of the swaps included. */
  product: number;
}

/** Gauss–Jordan with partial pivoting, in place. Leaves reduced rows. */
function reduceRows(m: Float64Array[], cols: number, tiny: number, upwards = true): Pivots {
  const at: number[] = [];
  let product = 1;
  const isLarge = m.length ** 2 * cols > LARGE;
  for (let c = 0, r = 0; c < cols && r < m.length; c++) {
    if (isLarge) beat();
    let best = r;
    for (let i = r + 1; i < m.length; i++) {
      if (Math.abs(m[i][c]) > Math.abs(m[best][c])) best = i;
    }
    if (!(Math.abs(m[best][c]) > tiny)) {
      for (let i = r; i < m.length; i++) m[i][c] = 0;
      continue;
    }
    if (best !== r) {
      [m[r], m[best]] = [m[best], m[r]];
      product = -product;
    }
    const row = m[r];
    const p = row[c];
    product *= p;
    for (let j = c; j < row.length; j++) row[j] /= p;
    for (let i = upwards ? 0 : r + 1; i < m.length; i++) {
      if (i === r) continue;
      const other = m[i];
      const f = other[c];
      if (f === 0) continue;
      other[c] = 0;
      for (let j = c + 1; j < other.length; j++) {
        const before = other[j];
        const p2 = f * row[j];
        const after = before - p2;
        // keep exact cancellations exact: they decide the rank
        other[j] = Math.abs(after) <= 2 * EPS * (Math.abs(before) + Math.abs(p2)) ? 0 : after;
      }
    }
    at.push(c);
    r++;
  }
  return { at, product };
}

const hasNaN = (a: Matrix): boolean => a.d.some((x) => !Number.isFinite(x));

// ---------------------------------------------------------------------------------------------
// determinant, inverse, equations
// ---------------------------------------------------------------------------------------------

/** a d - b c, exactly 0 when the two products are equal up to rounding. */
function det2(a: number, b: number, c: number, d: number): number {
  const p = a * d;
  const q = b * c;
  const r = p - q;
  if (Number.isSafeInteger(p) && Number.isSafeInteger(q)) return r;
  return Math.abs(r) <= 2 * EPS * (Math.abs(p) + Math.abs(q)) ? 0 : r;
}

function det3(m: readonly number[]): number {
  const [a, b, c, d, e, f, g, h, i] = m;
  const terms = [a * e * i, b * f * g, c * d * h, -c * e * g, -b * d * i, -a * f * h];
  let sum = 0;
  let size = 0;
  for (const t of terms) {
    sum += t;
    size += Math.abs(t);
  }
  if (size < Number.MAX_SAFE_INTEGER && m.every(Number.isInteger)) return sum;
  return settle(sum, size);
}

export function det(a: Matrix): number {
  const { rows: n, d } = a;
  if (hasNaN(a)) return NaN;
  if (n === 1) return d[0];
  if (n === 2) return clean(det2(d[0], d[1], d[2], d[3]));
  if (n === 3) return clean(det3(d));
  const whole = toWhole(a);
  if (whole) {
    const { pivots, pivot, sign } = reduceWhole(whole.d, n);
    if (pivots.length < n) return 0;
    return ratio(sign === 1 ? pivot : -pivot, BigInt(whole.scale) ** BigInt(n));
  }
  const { m, scales } = scaledRows(a);
  const { at, product } = reduceRows(m, n, tolerance(a), false);
  return at.length < n ? 0 : scales.reduce((p, s) => p * s, product);
}

export function inverse(a: Matrix): Matrix {
  const { rows: n, d } = a;
  const none = () => filled(n, n, NaN);
  if (hasNaN(a)) return none();
  if (n <= 3) {
    const k = det(a);
    if (k === 0) return none();
    if (n === 1) return matrix(1, 1, [1 / d[0]]);
    if (n === 2) return matrix(2, 2, [d[3] / k, clean(-d[1] / k), clean(-d[2] / k), d[0] / k]);
    const [p, q, r, s, t, u, v, w, x] = d;
    return matrix(
      3,
      3,
      [
        det2(t, u, w, x),
        det2(r, q, x, w),
        det2(q, r, t, u),
        det2(u, s, x, v),
        det2(p, r, v, x),
        det2(r, p, u, s),
        det2(s, t, v, w),
        det2(q, p, w, v),
        det2(p, q, s, t)
      ].map((c) => clean(c / k))
    );
  }
  return solveMany(a, identity(n)) ?? none();
}

/** The one matrix X with A X = B, or null when there is none or more than one. */
export function solveMany(a: Matrix, b: Matrix): Matrix | null {
  if (hasNaN(a) || hasNaN(b)) return null;
  const { cols } = a;
  if (a.rows < cols) return null;
  const out = new Array<number>(cols * b.cols);

  const both = toWhole(
    matrix(
      a.rows,
      cols + b.cols,
      Array.from({ length: a.rows }, (_, i) => [...rowOf(a, i), ...rowOf(b, i)]).flat()
    )
  );
  if (both) {
    const { pivots, pivot } = reduceWhole(both.d, cols + b.cols);
    // a pivot on the right is an equation 0 = 1
    if (pivots.length !== cols || pivots.some((c) => c >= cols)) return null;
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < b.cols; j++) out[i * b.cols + j] = ratio(both.d[i][cols + j], pivot);
    }
    return matrix(cols, b.cols, out);
  }

  const { m } = scaledRows(a, b);
  const { at } = reduceRows(m, cols, tolerance(a));
  if (at.length < cols) return null;
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < b.cols; j++) out[i * b.cols + j] = m[i][cols + j];
  }
  const x = matrix(cols, b.cols, out);
  return a.rows === cols || fits(a, x, b) ? x : null;
}

/** Whether equations that were not needed to find `x` hold as well. */
function fits(a: Matrix, x: Matrix, b: Matrix): boolean {
  const isLarge = a.d.length * b.cols > LARGE;
  for (let i = 0; i < a.rows; i++) {
    if (isLarge) beat();
    for (let j = 0; j < b.cols; j++) {
      let sum = -b.d[i * b.cols + j];
      let size = Math.abs(sum);
      for (let k = 0; k < a.cols; k++) {
        const p = a.d[i * a.cols + k] * x.d[k * b.cols + j];
        sum += p;
        size += Math.abs(p);
      }
      if (Math.abs(sum) > 1e-12 * a.cols * size) return false;
    }
  }
  return true;
}

export function rref(a: Matrix): Matrix {
  if (hasNaN(a)) return filled(a.rows, a.cols, NaN);
  const whole = toWhole(a);
  if (whole) {
    const { pivots, pivot } = reduceWhole(whole.d, a.cols);
    return matrix(
      a.rows,
      a.cols,
      whole.d.flatMap((row, i) => row.map((x) => (i < pivots.length ? ratio(x, pivot) : 0)))
    );
  }
  const { m } = scaledRows(a);
  reduceRows(m, a.cols, tolerance(a));
  return matrix(a.rows, a.cols, m.flatMap((row) => Array.from(row, clean)));
}

export function rank(a: Matrix): number {
  if (hasNaN(a)) return NaN;
  const whole = toWhole(a);
  if (whole) return reduceWhole(whole.d, a.cols).pivots.length;
  return reduceRows(scaledRows(a).m, a.cols, tolerance(a), false).at.length;
}

/** A basis of the directions A sends to zero, one for each free column. */
export function kernel(a: Matrix): number[][] {
  if (hasNaN(a)) return [];
  const whole = toWhole(a);
  if (whole) return kernelWhole(whole.d, a.cols);
  const { m } = scaledRows(a);
  const { at } = reduceRows(m, a.cols, tolerance(a));
  const out: number[][] = [];
  for (let free = 0; free < a.cols; free++) {
    if (at.includes(free)) continue;
    const v = new Array<number>(a.cols).fill(0);
    v[free] = 1;
    at.forEach((c, r) => (v[c] = clean(-m[r][free])));
    out.push(v);
  }
  return out;
}

/** e^A: the matrix that says where a flow x′ = A x carries everything in one unit of time. */
export function expm(a: Matrix): Matrix {
  const { rows: n, d } = a;
  if (hasNaN(a)) return filled(n, n, NaN);
  if (d.every((x, k) => x === 0 || k % (n + 1) === 0)) {
    return matrix(n, n, d.map((x, k) => (k % (n + 1) === 0 ? Math.exp(x) : 0)));
  }
  let size = 0;
  for (let i = 0; i < n; i++) {
    size = Math.max(size, rowOf(a, i).reduce((s, x) => s + Math.abs(x), 0));
  }
  // e^A = (e^(A/2^k))^(2^k), and the series is quick for something small
  const halvings = Math.max(0, Math.ceil(Math.log2(size)) + 2);
  if (halvings > 1000) return filled(n, n, NaN);
  const small = mapMatrix(a, (x) => x / 2 ** halvings);
  let out = identity(n);
  for (let k = 16; k >= 1; k--) {
    const next = matMul(small, out);
    out = matrix(n, n, next.d.map((x, j) => x / k + (j % (n + 1) === 0 ? 1 : 0)));
  }
  for (let k = 0; k < halvings; k++) out = matMul(out, out);
  const largest = out.d.reduce((s, x) => Math.max(s, Math.abs(x)), 0);
  const noise = 4 * EPS * Math.max(1, size) * largest;
  return mapMatrix(out, (x) => (Math.abs(x) <= noise ? 0 : x));
}
