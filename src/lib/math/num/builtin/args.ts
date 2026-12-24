/** Reading what a built-in function was given, and saying what is wrong with it. */

import type { Name } from '../../names';
import {
  isComplex,
  isFn,
  isList,
  isMatrix,
  isShape,
  isVector,
  list,
  MathError,
  matrix,
  vector,
  type FnValue,
  type ListValue,
  type Matrix,
  type P,
  type Shape,
  type Value
} from '../../value';
import { shortNumber } from '../digits';
import { transpose } from '../linalg';
import { kindOf, textOf } from '../say';
import { point } from '../shapes';
import { whole } from '../special';

export interface Ctx {
  /** Somebody brought up `i`, so sqrt(-4) is 2i instead of undefined. */
  complex?: boolean;
  /** The only source of chance: numbers from 0 up to 1. */
  random: () => number;
}

/** More than this is a slip of the pen, and would freeze the page. */
export const MOST = 1_000_000;
/** Largest side of a matrix that is made from nothing. */
export const WIDEST = 1000;

export class Args {
  constructor(
    readonly info: Name,
    readonly all: readonly Value[],
    readonly ctx: Ctx
  ) {}

  with(all: readonly Value[]): Args {
    return new Args(this.info, all, this.ctx);
  }

  has(i: number): boolean {
    return i < this.all.length;
  }

  /** "In circle(C, r), r has to be a number, not text." */
  wrong(i: number, needs: string, got = `not ${kindOf(this.all[i])}`): never {
    const { text, names } = formOf(this.info, this.all.length);
    throw new MathError(`In ${text}, ${names[i] ?? 'every input'} has to be ${needs}, ${got}.`);
  }

  number(i: number): number {
    const v = this.all[i];
    if (typeof v === 'number') return v;
    if (typeof v === 'boolean') return Number(v);
    if (isVector(v) && v.v.length === 1) return v.v[0];
    return this.wrong(i, 'a number');
  }

  /** How many, how often, which one. */
  whole(i: number, least = 1, most = MOST): number {
    const x = this.number(i);
    const n = whole(x);
    if (n >= least && n <= most) return n;
    const needs = n > most ? `at most ${most}` : `a whole number, ${least} or more`;
    return this.wrong(i, needs, `not ${shortNumber(x)}`);
  }

  /** A position. A number is a place on the number line, which is where real numbers live. */
  place(i: number): P {
    return placeIn(this.all[i]) ?? this.wrong(i, 'a point, like (1, 2)');
  }

  text(i: number): string {
    return textOf(this.all[i]);
  }

  fn(i: number): FnValue {
    const v = this.all[i];
    return isFn(v) ? v : this.wrong(i, 'a function');
  }

  /** Points count as shapes. */
  shape(i: number): Shape {
    const v = this.all[i];
    if (isShape(v)) return v;
    const p = typeof v === 'number' ? null : placeIn(v);
    return p ? point(p) : this.wrong(i, 'a shape');
  }

  matrix(i: number): Matrix {
    return matrixIn(this.all[i]) ?? this.wrong(i, 'a matrix');
  }

  square(i: number): Matrix {
    const a = this.matrix(i);
    if (a.rows === a.cols) return a;
    return this.wrong(i, 'a square matrix', `and this one is ${a.rows} by ${a.cols}`);
  }

  /** The entries of a vector or of a list of numbers. */
  entries(i: number): readonly number[] {
    return entriesIn(this.all[i]) ?? this.wrong(i, 'a vector or a list of numbers');
  }
}

export type Fn = (a: Args) => Value;
export type Table = Readonly<Record<string, Fn>>;

/** `rotation(a), rotation(a, axis)` has a form for every number of inputs. */
function formOf({ sig }: Name, inputs: number): { text: string; names: string[] } {
  const forms = sig
    .slice(0, -1)
    .split('), ')
    .map((open) => {
      const inside = open.slice(open.indexOf('(') + 1);
      return { text: `${open})`, names: inside ? inside.split(', ') : [] };
    });
  return forms.find((f) => f.names.length === inputs) ?? forms[forms.length - 1];
}

export function placeIn(v: Value): P | null {
  if (typeof v === 'number') return [v, 0];
  if (isVector(v)) return v.v.length === 2 || v.v.length === 3 ? v.v : null;
  if (isComplex(v)) return [v.re, v.im];
  return isShape(v) && v.k === 'point' ? v.p : null;
}

export function entriesIn(v: Value): readonly number[] | null {
  if (isVector(v)) return v.v;
  if (isList(v) && v.items.every((x) => typeof x === 'number')) return v.items;
  return isShape(v) && v.k === 'point' ? v.p : null;
}

/**
 * A number is a matrix with one entry and a vector is a column. A list of equally long rows is a
 * matrix too, the way it is written in Python; vectors written as columns stand side by side.
 */
export function matrixIn(v: Value): Matrix | null {
  if (isMatrix(v)) return v;
  if (typeof v === 'number') return matrix(1, 1, [v]);
  const column = entriesIn(v);
  if (column) return column.length ? matrix(column.length, 1, column) : null;
  if (!isList(v)) return null;
  const rows = v.items.map(entriesIn);
  const cols = rows[0]?.length;
  if (!cols || rows.some((row) => row?.length !== cols)) return null;
  const made = matrix(rows.length, cols, rows.flatMap((row) => row ?? []));
  return v.items.every((x) => isVector(x) && x.col) ? transpose(made) : made;
}

/** New entries in the place of the old ones: a list stays a list, a column stays a column. */
export const inPlaceOf = (v: Value, entries: readonly number[]): Value =>
  isList(v) ? list(entries) : vector(entries, isVector(v) && v.col);

/** Every number in something, however deep. Null when there is anything else in it. */
export function numbersIn(v: Value): readonly number[] | null {
  if (typeof v === 'number') return [v];
  if (typeof v === 'boolean') return [Number(v)];
  if (isMatrix(v)) return v.d;
  if (!isList(v)) return entriesIn(v);
  const out: number[] = [];
  for (const item of v.items) {
    const inside = numbersIn(item);
    if (!inside) return null;
    for (const x of inside) out.push(x);
  }
  return out;
}

type Whole = (v: Value, i: number) => boolean;
const never: Whole = () => false;

/** Runs `f` for the first members of all lists, then for the second ones, and so on. */
export function throughLists(
  args: readonly Value[],
  f: (args: readonly Value[]) => Value,
  whole = never
): Value {
  const apart = args.map((v, i): ListValue | null => (isList(v) && !whole(v, i) ? v : null));
  let n = -1;
  for (const v of apart) {
    if (!v) continue;
    const { length } = v.items;
    if (n >= 0 && n !== length) {
      throw new MathError(`These lists have different lengths (${n} and ${length}).`);
    }
    n = length;
  }
  if (n < 0) return f(args);
  return list(
    Array.from({ length: n }, (_, k) => f(args.map((v, i) => apart[i]?.items[k] ?? v)))
  );
}

/**
 * For functions that take a list member by member. `whole` tells which lists are left as they are:
 * a list of numbers may stand for a vector.
 */
export function memberwise(table: Table, whole = never): Table {
  const wrap = (f: Fn): Fn => {
    const through: Fn = (a) =>
      a.all.some((v, i) => isList(v) && !whole(v, i))
        ? throughLists(a.all, (args) => through(a.with(args)), whole)
        : f(a);
    return through;
  };
  return Object.fromEntries(Object.entries(table).map(([name, f]) => [name, wrap(f)]));
}

/** A list of numbers is as good as a vector. */
export const numbersStay: Whole = (v) => entriesIn(v) !== null;
