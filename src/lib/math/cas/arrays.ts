/** Vectors and matrices written out entry by entry. */

import { mul, pow, prodOf, sqrt, sub, sumOf } from './algebra';
import { box, isScalar, TWO, type Box, type Ex } from './ex';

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

export function transposeOf(m: Mat): Ex {
  const rows = rowsOf(m);
  return mat(rows[0].map((_, j) => rows.map((r) => r[j])));
}

export function detOf(m: Mat): Ex | null {
  const rows = rowsOf(m);
  if (rows.length > 4 || rows.some((r) => r.length !== rows.length)) return null;
  return minorOf(rows);
}
function minorOf(rows: readonly (readonly Ex[])[]): Ex {
  if (rows.length === 1) return rows[0][0];
  const [first, ...rest] = rows;
  return sumOf(
    first.map((x, j) => {
      const part = mul(x, minorOf(rest.map((r) => r.filter((_, k) => k !== j))));
      return j % 2 ? sub(sumOf([]), part) : part;
    })
  );
}

export function traceOf(m: Mat): Ex | null {
  const rows = rowsOf(m);
  return rows.some((r) => r.length !== rows.length) ? null : sumOf(rows.map((r, i) => r[i]));
}

/** Matrix times matrix or vector, when both are written out and fit together. */
export function timesOf(a: Ex, b: Ex): Ex | null {
  if (!isMat(a) || !a.kids.every(isScalar)) return null;
  const rows = rowsOf(a);
  if (rows.length > LARGEST || rows[0].length > LARGEST) return null;
  const along = (row: readonly Ex[], column: readonly Ex[]): Ex =>
    sumOf(row.map((x, i) => prodOf([x, column[i]])));
  if (isMat(b)) {
    const right = rowsOf(b);
    if (right.length !== rows[0].length || right[0].length > LARGEST) return null;
    return mat(rows.map((r) => right[0].map((_, j) => along(r, right.map((s) => s[j])))));
  }
  if (!isVec(b) || b.node.k !== 'vec' || b.kids.length !== rows[0].length) return null;
  return vec(rows.map((r) => along(r, b.kids)), b.node.col);
}
