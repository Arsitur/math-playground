/** Vectors and matrices written out entry by entry. */

import { div, mul, negate, pow, prodOf, sqrt, sub, sumOf } from './algebra';
import { box, isQ, isScalar, ONE, TWO, ZERO, type Box, type Ex } from './ex';
import { couldBeZero } from './prove';

export type Vec = Box & { node: { k: 'vec' | 'list' } };
export type Mat = Box & { node: { k: 'mat' } };

export const isVec = (x: Ex): x is Vec => x.t === 'x' && (x.node.k === 'vec' || x.node.k === 'list');
export const isMat = (x: Ex): x is Mat => x.t === 'x' && x.node.k === 'mat';

/** The largest matrix whose entries are worked out here; bigger ones are left to the computer. */
const LARGEST = 6;

export function rowsOf(m: Mat): Ex[][] {
  let i = 0;
  return m.node.rows.map((row) => row.map(() => m.kids[i++]));
}

export const vec = (items: readonly Ex[], col?: boolean): Ex =>
  box({ k: 'vec', items: items.map(() => ({ k: 'hole' })), ...(col ? { col } : {}) }, items, false);

export const mat = (rows: readonly (readonly Ex[])[]): Ex =>
  box({ k: 'mat', rows: rows.map((r) => r.map(() => ({ k: 'hole' }))) }, rows.flat(), false);

export const dotOf = (a: Vec, b: Vec): Ex | null =>
  a.kids.length === b.kids.length ? sumOf(a.kids.map((x, i) => mul(x, b.kids[i]))) : null;

export function crossOf(a: Vec, b: Vec): Ex | null {
  if (a.kids.length !== b.kids.length) return null;
  const minor = (i: number, j: number): Ex =>
    sub(mul(a.kids[i], b.kids[j]), mul(a.kids[j], b.kids[i]));
  if (a.kids.length === 2) return minor(0, 1);
  if (a.kids.length !== 3) return null;
  return vec([minor(1, 2), minor(2, 0), minor(0, 1)], a.node.k === 'vec' && a.node.col);
}

export const lengthOf = (v: Vec): Ex => sqrt(sumOf(v.kids.map((x) => pow(x, TWO))));

/** A vector stands upright, so turned over it is a matrix with one row, and the other way round. */
export function transposeOf(x: Mat | Vec): Ex {
  if (isVec(x)) return mat([x.kids]);
  const rows = rowsOf(x);
  if (rows.length === 1) return upright(rows[0]);
  return mat(rows[0].map((_, j) => rows.map((r) => r[j])));
}

/** What a product or a change of sides comes to: one number is no matrix. */
const upright = (items: readonly Ex[]): Ex => (items.length === 1 ? items[0] : vec(items, true));

function squareOf(m: Mat): Ex[][] | null {
  const rows = rowsOf(m);
  return rows.every((r) => r.length === rows.length) ? rows : null;
}

export const identityOf = (size: number): Ex => diagonalOf(Array.from({ length: size }, () => ONE));

export const diagonalOf = (items: readonly Ex[]): Ex =>
  mat(items.map((x, i) => items.map((_, j) => (i === j ? x : ZERO))));

/** As many rows as the identity next to a square matrix needs. */
export const sizeOf = (m: Mat): number | null => squareOf(m)?.length ?? null;

export function detOf(m: Mat): Ex | null {
  const rows = squareOf(m);
  return rows && rows.length <= 4 ? minorOf(rows) : null;
}

/** The matrix that undoes this one, made of what is left without one row and one column. */
export function inverseOf(m: Mat): Ex | null {
  const rows = squareOf(m);
  if (!rows || rows.length > 3 || !m.kids.every(isScalar)) return null;
  const det = minorOf(rows);
  if (couldBeZero(det)) return null;
  if (rows.length === 1) return div(ONE, det);
  const without = (i: number, j: number): Ex =>
    minorOf(rows.filter((_, r) => r !== i).map((row) => row.filter((_, c) => c !== j)));
  // the rows and columns change places: what stands in row i, column j leaves out row j, column i
  return mat(
    rows.map((_, i) =>
      rows.map((_, j) => div((i + j) % 2 ? negate(without(j, i)) : without(j, i), det))
    )
  );
}

/** Multiplied with itself this often it is still something to look at. */
const powersOf = (m: Mat): number => (m.kids.every(isQ) ? 64 : 4);

export function matrixPower(m: Mat, e: number): Ex | null {
  const size = sizeOf(m);
  if (size === null || !Number.isInteger(e) || Math.abs(e) > powersOf(m)) return null;
  if (e === 0) return identityOf(size);
  const one = e < 0 ? inverseOf(m) : m;
  let out = one;
  for (let k = 1; out && k < Math.abs(e); k++) out = timesOf(out, one!);
  return out;
}

function minorOf(rows: readonly (readonly Ex[])[]): Ex {
  if (rows.length === 1) return rows[0][0];
  const [first, ...rest] = rows;
  return sumOf(
    first.map((x, j) => {
      const part = mul(x, minorOf(rest.map((r) => r.filter((_, k) => k !== j))));
      return j % 2 ? negate(part) : part;
    })
  );
}

export function traceOf(m: Mat): Ex | null {
  const rows = squareOf(m);
  return rows && sumOf(rows.map((r, i) => r[i]));
}

/** Matrix times matrix or vector, when both are written out and fit together. */
export function timesOf(a: Ex, b: Ex): Ex | null {
  if (isVec(a) && a.node.k === 'vec' && isMat(b)) {
    // v w^T
    const [row, ...others] = rowsOf(b);
    return others.length ? null : mat(a.kids.map((x) => row.map((y) => mul(x, y))));
  }
  if (!isMat(a) || !a.kids.every(isScalar)) return null;
  const rows = rowsOf(a);
  if (rows.length > LARGEST || rows[0].length > LARGEST) return null;
  const along = (row: readonly Ex[], column: readonly Ex[]): Ex =>
    sumOf(row.map((x, i) => prodOf([x, column[i]])));
  if (isMat(b)) {
    const right = rowsOf(b);
    if (right.length !== rows[0].length || right[0].length > LARGEST) return null;
    const all = rows.map((r) => right[0].map((_, j) => along(r, right.map((s) => s[j]))));
    return all.length === 1 && all[0].length === 1 ? all[0][0] : mat(all);
  }
  if (!isVec(b) || b.node.k !== 'vec' || b.kids.length !== rows[0].length) return null;
  const items = rows.map((r) => along(r, b.kids));
  return items.length === 1 ? items[0] : vec(items, b.node.col);
}
