/** Picking entries: `v_1`, `A_{1,2}`, `L_{[1, 3]}`. Counted from 1. */

import {
  isList,
  isMatrix,
  isShape,
  isVector,
  list,
  MathError,
  matrix,
  vector,
  type Value
} from '../value';
import { plural } from './digits';
import { rowOf } from './linalg';
import { kindOf } from './say';
import { whole } from './special';

/** One place, or several of them. */
type Where = number | readonly number[];

export function entry(of: Value, at: readonly Value[]): Value {
  if (!at.length) return of;
  const [first, ...rest] = at;
  if (typeof first === 'number' && first !== first) return NaN;

  if (isVector(of)) {
    tooMany(rest, 'One number is enough to find an entry of a vector.');
    const where = places(first, of.v.length, 'This vector', 'entry', 'entries');
    return typeof where === 'number' ? of.v[where] : vector(where.map((i) => of.v[i]), of.col);
  }
  if (isMatrix(of)) return matrixEntry(of, at);
  if (isList(of)) {
    const where = places(first, of.items.length, 'This list', 'member');
    if (typeof where === 'number') return entry(of.items[where], rest);
    return list(where.map((i) => entry(of.items[i], rest)));
  }
  if (isShape(of) && of.k === 'point') return entry(vector(of.p), at);
  if (isShape(of) && (of.k === 'polygon' || of.k === 'path')) {
    return entry(list(of.pts.map((p) => vector(p))), at);
  }
  if (isShape(of) && of.k === 'group') return entry(list(of.items), at);
  throw new MathError(`Only vectors, matrices and lists have entries, and this is ${kindOf(of)}.`);
}

function matrixEntry(of: Extract<Value, { t: 'matrix' }>, at: readonly Value[]): Value {
  tooMany(at.slice(2), 'A matrix has rows and columns: two numbers are enough to find an entry.');
  const rows = places(at[0], of.rows, 'This matrix', 'row');
  if (at.length === 1) {
    if (typeof rows === 'number') return vector(rowOf(of, rows));
    return matrix(rows.length, of.cols, rows.flatMap((i) => rowOf(of, i)));
  }
  if (typeof at[1] === 'number' && at[1] !== at[1]) return NaN;
  const cols = places(at[1], of.cols, 'This matrix', 'column');
  const get = (i: number, j: number) => of.d[i * of.cols + j];
  if (typeof rows === 'number') {
    return typeof cols === 'number' ? get(rows, cols) : vector(cols.map((j) => get(rows, j)));
  }
  if (typeof cols === 'number') return vector(rows.map((i) => get(i, cols)), true);
  return matrix(rows.length, cols.length, rows.flatMap((i) => cols.map((j) => get(i, j))));
}

function tooMany(extra: readonly Value[], why: string): void {
  if (extra.length) throw new MathError(why);
}

/** Checks what was written and turns it into positions counted from 0. */
function places(at: Value, n: number, what: string, one: string, many = `${one}s`): Where {
  if (typeof at === 'number') return place(at, n, what, one, many);
  if (isList(at)) {
    if (at.items.length > 0 && at.items.every((x) => typeof x === 'boolean')) {
      if (at.items.length !== n) {
        throw new MathError(
          `${what} has ${plural(n, one, many)}, but there are ${at.items.length} conditions.`
        );
      }
      return at.items.flatMap((yes, i) => (yes === true ? [i] : []));
    }
    return at.items.map((x) => place(x, n, what, one, many));
  }
  if (isVector(at)) return at.v.map((x) => place(x, n, what, one, many));
  throw new MathError(`Entries are found by whole numbers, not by ${kindOf(at)}.`);
}

function place(at: Value, n: number, what: string, one: string, many: string): number {
  const i = typeof at === 'number' ? whole(at) : NaN;
  if (i !== i) throw new MathError('Entries are found by whole numbers: 1, 2, 3 …');
  if (i === 0) throw new MathError('Entries are counted from 1, so there is no entry 0.');
  if (i < 0 || i > n) {
    throw new MathError(`${what} has ${plural(n, one, many)}, so there is no ${one} ${i}.`);
  }
  return i - 1;
}
