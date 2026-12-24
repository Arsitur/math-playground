import { valueText } from '../../math/format';
import type { Value } from '../../math/value';
import { numberText } from '../../ui/math/numbers';

/** How the results of a table are written, so that one can see what they do. Pure. */

export type Cell =
  /** Everything before the decimal point, and the rest: they are lined up there. */
  | { k: 'number'; whole: string; rest: string }
  /** A vector, a list, a word. */
  | { k: 'text'; text: string }
  /** Not defined. */
  | { k: 'none' };

const NONE: Cell = { k: 'none' };

/** Enough to recognise a number, and as many as mean something to anybody. */
const FEWEST = 6;
const MOST = 10;

/** A result, and how far off it may be because of rounding. */
export interface Result {
  value: Value;
  noise: number;
}

/**
 * The results of one column. A number gets as many digits as it takes to tell it from the ones
 * next to it, and from `goal`, which is where they are all going. Never more than are true.
 */
export function cellsOf(results: readonly Result[], goal?: number): Cell[] {
  const number = (i: number): number => {
    const value = results[i]?.value;
    return typeof value === 'number' ? value : NaN;
  };
  return results.map(({ value, noise }, i) => {
    if (typeof value !== 'number') return { k: 'text', text: valueText(value, { digits: 5 }) };
    const near = [number(i - 1), number(i + 1), goal ?? NaN];
    return numberCell(value, digitsFor(value, near), noise);
  });
}

/** What changes from one result to the next. One less than there are results. */
export function changesOf(results: readonly Result[]): Cell[] {
  return results.slice(1).map(({ value, noise }, i) => {
    const before = results[i];
    if (typeof value !== 'number' || typeof before.value !== 'number') return NONE;
    const size = Math.max(Math.abs(value), Math.abs(before.value));
    return numberCell(value - before.value, FEWEST, noise + before.noise + 2e-16 * size);
  });
}

function digitsFor(value: number, others: readonly number[]): number {
  const apart = others.map((x) => Math.abs(x - value)).filter((d) => d > 0);
  const least = Math.min(...apart);
  // two digits of the difference itself
  const needed = Math.ceil(Math.log10(Math.abs(value) / least)) + 2;
  return Number.isFinite(needed) ? Math.min(MOST, Math.max(FEWEST, needed)) : FEWEST;
}

export function numberCell(value: number, digits = FEWEST, noise = 0): Cell {
  if (Number.isNaN(value)) return NONE;
  if (!Number.isFinite(value)) return { k: 'number', whole: numberText(value), rest: '' };
  // all of it is rounding
  if (Math.abs(value) <= 2 * noise) return { k: 'number', whole: '0', rest: '' };
  const [, whole, rest] = /^(−?\d+)(.*)$/s.exec(trueText(value, digits, noise))!;
  return { k: 'number', whole, rest };
}

function trueText(value: number, digits: number, noise: number): string {
  const first = Math.floor(Math.log10(Math.abs(value)));
  const known = noise > 0 ? first - Math.ceil(Math.log10(2 * noise)) + 1 : Infinity;
  const kept = Math.max(1, Math.min(digits, known));
  // whole numbers are written out, unless not all of their digits are known
  return numberText(known < digits ? Number(value.toPrecision(kept)) : value, kept);
}

// ——— for a spreadsheet ———

/** Rows of values as text that a spreadsheet takes apart again. */
export const tabbed = (rows: readonly (readonly (Value | string | undefined)[])[]): string =>
  rows.map((row) => row.map(plain).join('\t')).join('\n');

function plain(value: Value | string | undefined): string {
  if (value === undefined) return '';
  if (typeof value === 'string') return value.replace(/[\t\r\n]+/g, ' ');
  if (typeof value === 'number') return Number.isFinite(value) ? String(Number(value.toPrecision(14))) : '';
  return valueText(value, { digits: 12 });
}
