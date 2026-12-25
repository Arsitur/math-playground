import { valueText } from '../../math/format';
import { sub } from '../../math/num/ops';
import { isObject, type Value } from '../../math/value';
import { numberText } from '../../ui/math/numbers';

/** How the results of a table are written, so that one can see what they do. Pure. */

export type Cell = (
  | /** Everything before the decimal point, and the rest: they are lined up there. */
  { k: 'number'; whole: string; rest: string }
  /** A vector, a list, a word. */
  | { k: 'text'; text: string }
  /** Not defined. */
  | { k: 'none' }
  /** It is being worked out, or takes longer than anybody would wait. */
  | { k: 'soon' }
  | { k: 'never' }
) & {
  /** This is how it was before something has changed. */
  isOld?: true;
};

const NONE: Cell = { k: 'none' };
/** What cannot be said, because one of the results it is about is not there. */
const BLANK: Cell = { k: 'text', text: '' };

/** Enough to recognise a number, and as many as mean something to anybody. */
export const FEWEST = 6;
const MOST = 10;

export interface Result {
  /** Undefined when there is none, and nothing from before either. */
  value?: Value;
  /** How far off it may be because of rounding. */
  noise: number;
  /** Why it is not there. When it will be there soon, the value is the one from before. */
  is?: 'soon' | 'never';
}

/**
 * The results of one column. A number that ends soon is written out, like 12.006001. Others get as
 * many digits as it takes to tell them from the ones next to them, and from `goal`, which is where
 * they are all going. Never more than are true, and never more than `most`.
 */
export function cellsOf(results: readonly Result[], goal?: number, most = MOST): Cell[] {
  const number = (i: number): number => {
    const { value, is } = results[i] ?? {};
    return typeof value === 'number' && !is ? value : NaN;
  };
  return results.map(({ value, noise, is }, i): Cell => {
    if (value === undefined) return { k: is ?? 'none' };
    if (is) return { ...(typeof value === 'number' ? numberCell(value) : textCell(value)), isOld: true };
    if (typeof value !== 'number') return textCell(value);
    const near = [number(i - 1), number(i + 1), goal ?? NaN];
    return numberCell(value, Math.min(most, lengthOf(value, noise) ?? digitsFor(value, near)), noise);
  });
}

/** How large differences of differences of pure noise are, from the fourth ones on. */
const SPREAD = [70, 252, 924];
/** How far apart results are compared, as parts of the number itself: nothing that comes out even. */
const APART = [0.00137, 0.00073];

/**
 * How far off a result may be because of rounding. Whatever is smooth goes away when differences
 * are taken again and again, and rounding is what stays.
 */
export function noiseOf(f: (x: number) => number, x: number): number {
  const here = f(x);
  const found = APART.map((part) => {
    const step = (Math.abs(x) || 1) * part;
    return roughness([here, ...[1, 2, 3, 4, 5, 6].map((k) => f(x + k * step))]);
  });
  // rounding can look smooth by chance, but not in two ways
  const noise = Math.max(...found);
  return Number.isFinite(noise) ? noise : 0;
}

/** Working out what is only rounding may take so long for a column (ms). */
const PATIENCE = 24;
/** A computer can be busy with something else just then, so it gets this many times longer. */
const MORE_TIME = 6;

/** `noiseOf` for a whole column. Nothing is known about any of them when that takes too long. */
export function noisesOf(f: (x: number) => number, xs: readonly number[]): number[] {
  const once = Math.min(...xs.slice(0, 3).map((x) => timeOf(() => f(x))));
  // thirteen times for each of them
  if (13 * once * xs.length > PATIENCE) return xs.map(() => 0);
  const noises: number[] = [];
  const started = performance.now();
  for (const x of xs) {
    if (performance.now() - started > MORE_TIME * PATIENCE) return xs.map(() => 0);
    noises.push(noiseOf(f, x));
  }
  return noises;
}

function timeOf(work: () => void): number {
  const started = performance.now();
  work();
  return performance.now() - started;
}

function roughness(values: readonly number[]): number {
  let left = values;
  let least = Infinity;
  for (let m = 1; m <= 6; m++) {
    left = left.slice(1).map((y, k) => y - left[k]);
    const sizes = left.map(Math.abs);
    // something that jumps is not rounded badly
    if (m === 1 && sizes.filter((d) => d < 1e-3 * Math.max(...sizes)).length > 3) return 0;
    const mean = sizes.reduce((sum, d) => sum + d * d, 0) / sizes.length;
    if (m >= 4) least = Math.min(least, Math.sqrt(mean / SPREAD[m - 4]));
  }
  return 2 * least;
}

/** How much of a number is the same in the next one: the digits that have settled. */
export function settled(text: string, next: string | undefined): number {
  if (next === undefined || next === text) return text.length;
  // 10⁻⁶ and 10⁻⁸ have no digits in common
  if (/[×⁻]/.test(text + next)) return 0;
  let same = 0;
  while (same < text.length && text[same] === next[same]) same++;
  return same;
}

/** What changes from one result to the next. One less than there are results. */
export function changesOf(results: readonly Result[]): Cell[] {
  return results.slice(1).map(({ value, noise, is }, i) => {
    const before = results[i];
    if (value === undefined || before.value === undefined || is || before.is) return BLANK;
    if (typeof value !== 'number' || typeof before.value !== 'number') {
      const change = apart(before.value, value);
      return change ? textCell(change) : NONE;
    }
    const size = Math.max(Math.abs(value), Math.abs(before.value));
    return numberCell(value - before.value, FEWEST, noise + before.noise + 2e-16 * size);
  });
}

/** From one vector to the next, and so on. Null for what cannot be taken from one another. */
function apart(a: Value, b: Value): Value | null {
  const canBe = isObject(a) && isObject(b) && a.t === b.t && CHANGING.has(a.t);
  if (!canBe) return null;
  try {
    return sub(b, a);
  } catch {
    // of different sizes
    return null;
  }
}
const CHANGING = new Set(['vector', 'matrix', 'complex']);

const textCell = (value: Value): Cell => ({ k: 'text', text: valueText(value, { digits: 5 }) });

/** How many digits a number has, when these are all. Null for one that goes on and on. */
function lengthOf(value: number, noise: number): number | null {
  const off = Math.max(2 * noise, 1e-12 * Math.abs(value));
  for (let digits = 1; digits <= MOST; digits++) {
    if (Math.abs(value - Number(value.toPrecision(digits))) <= off) return digits;
  }
  return null;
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
  return splitText(trueText(value, digits, noise));
}

/** A number is split where it is lined up. `π/2` and `1/3` are not. */
export function splitText(text: string): Cell {
  const [, whole, rest] = /^(−?\d+)((?:\.\d+)?(?: × 10)?[⁻⁰¹²³⁴⁵⁶⁷⁸⁹]*)$/.exec(text) ?? [];
  return whole === undefined ? { k: 'text', text } : { k: 'number', whole, rest };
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
