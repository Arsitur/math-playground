import type { TableObject } from '../../board/types';
import { widthOf } from '../../ui/math/numbers';
import { MOST_ROWS, nextOf, nextTyped, textOf, typedFor, usualValues, type Read, type Typed } from './values';

/** What a table is like, and what happens to its first column. Pure. */

export type Table = Omit<TableObject, 'id' | 'idea' | 'born' | 'x' | 'y'>;

const ROW = 30;
const HEAD = 44;
/** Room at both sides of a column, and for the one that is still empty (board units). */
const SIDES = 32;
const EMPTY = 58;
/** How large letters and digits are in it (board units). */
export const SIZE = 18;
/** A column of results is at least about this wide. */
const RESULTS = 9;

/**
 * About as large as it is going to be, to find a place for it: it measures itself as soon as it is
 * on the page. `heads` are the widths of the formulas at its top.
 */
export function sizeOf({ values, typed }: Table, heads: readonly number[]): { w: number; h: number } {
  const first = Math.max(...values.map((x) => widthOf(textOf(x, typed))), 1);
  const wide = heads.map((head) => SIDES + Math.max(head, SIZE * widthOf('0'.repeat(RESULTS))));
  return {
    w: SIDES + SIZE * first + wide.reduce((sum, w) => sum + w, 0) + EMPTY,
    h: HEAD + ROW * (values.length + 2)
  };
}

export function usual({ name = 'x', rows = [], ...more }: Partial<Table> = {}): Table {
  const values = more.values ?? usualValues(name);
  const table: Table = { type: 'table', w: 0, h: 0, name, rows, ...more, values };
  return { ...table, ...sizeOf(table, rows.map(() => 0)) };
}

const withTyped = (values: number[], typed: Typed): Partial<Table> => ({
  values,
  typed: typedFor(values, typed)
});

/**
 * What somebody put into the first column, from one place on: over what is there, and beyond.
 * Several numbers in the first cell are the whole column.
 */
export function withValues({ values, typed = {} }: Table, at: number, read: readonly Read[]): Partial<Table> {
  const all = at === 0 && read.length > 1 ? [] : [...values];
  const written = { ...typed };
  read.slice(0, MOST_ROWS - at).forEach(({ value, typed: source }, k) => {
    all[at + k] = value;
    const key = String(value);
    if (source !== undefined) written[key] = source;
    // the number itself was written this time, unless another row still says it differently
    else if (!values.some((x, i) => i !== at + k && String(x) === key)) delete written[key];
  });
  return withTyped(all, written);
}

export const withoutValue = ({ values, typed = {} }: Table, at: number): Partial<Table> =>
  withTyped(
    values.filter((_, i) => i !== at),
    typed
  );

/** What comes next in the first column, in the way it goes so far. */
export function next({ values, typed = {}, name }: Table): Read | null {
  if (values.length >= MOST_ROWS) return null;
  const value = nextOf(values, name);
  if (value === null) return null;
  const source = nextTyped(values, value, typed);
  return source === undefined ? { value } : { value, typed: source };
}

/** Another name for the first column. Values that nobody has chosen are chosen again. */
export function withName(
  { name, values }: Table,
  fresh: string,
  usual: Partial<Table> = { values: usualValues(fresh) }
): Partial<Table> {
  const isUsual = String(values) === String(usualValues(name));
  return { ...(isUsual && usual), name: fresh };
}
