import { decimal } from '../../math/cas';
import { parse } from '../../math/parse';
import { isNudge, numberText, readNumber } from '../../ui/math/numbers';

/** The first column of a table: the numbers somebody asks about, and how they go on. Pure. */

/** More rows than this are not a table to look at any more. */
export const MOST_ROWS = 400;

/** How values were typed, when not as a plain number: by the number itself. */
export type Typed = Readonly<Record<string, string>>;

/** A value as it stands in its cell while somebody writes in it. */
export const sourceOf = (value: number, typed: Typed = {}): string => typed[String(value)] ?? String(value);

/** A value as it is read: `π/2`, `√2`, `0.001`, `10⁻⁷`. */
export const textOf = (value: number, typed: Typed = {}): string =>
  typed[String(value)]
    ?.replace(/\*?pi/gi, 'π')
    .replace(/sqrt\((\w+)\)/g, '√$1')
    .replace(/-/g, '−') ?? numberText(value, 10);

/** The same for a value that is not in the column yet. */
export const readText = ({ value, typed }: Read): string =>
  textOf(value, typed === undefined ? {} : { [String(value)]: typed });

/** What somebody typed: the number it is, and the text itself when it says more than the number. */
export interface Read {
  value: number;
  typed?: string;
}

export function readValue(text: string): Read | null {
  const tidy = text.trim().replace(/\s+/g, '').replace(/π/g, 'pi').replace(/−/g, '-');
  const plain = readNumber(tidy);
  const value = Number.isNaN(plain) ? worthOf(tidy) : plain;
  if (!Number.isFinite(value)) return null;
  // 2^10 is 1024 for anybody who reads it, and nobody would recognise 1.4142135623730951
  const says = Number.isNaN(plain) ? String(value).length > 10 : /[/p]/i.test(tidy);
  return says ? { value, typed: tidy } : { value };
}

/** What an expression comes to: `sqrt(2)`, `2^10`, `e`. NaN when it is not a number. */
function worthOf(text: string): number {
  const parsed = parse(text, { format: 'text' });
  const [only, more] = parsed.ok ? parsed.parts : [];
  return only?.k === 'show' && !more ? decimal(only.body) : NaN;
}

/** What somebody wrote in a cell: a number, or several at once, like `1, 10, 100`. */
export function readCell(text: string): Read[] {
  const separator = separatorIn(text.trim());
  const parts = separator ? text.trim().split(separator).filter((part) => part.trim()) : [text];
  const read = parts.map(readValue).filter((one) => one !== null);
  return read.length === parts.length ? read : [];
}

function separatorIn(text: string): RegExp | null {
  if (text.includes('(')) return null;
  if (text.includes(';')) return /;/;
  // 0,5 is a number for many people, and 1,2,3 is not one for anybody
  if (/,\s|,.*,/.test(text)) return /,/;
  const parts = text.split(/\s+/);
  const isRow = parts.length > 1 && parts.every((part) => !Number.isNaN(readNumber(part)));
  // 10 000, and 2 pi
  const isOne = /^[-−]?\d{1,3}(\s\d{3})+$/.test(text) || (parts.length === 2 && /^[pπ]/i.test(parts[1]));
  return isRow && !isOne ? /\s+/ : null;
}

/** The numbers in something that was copied, one after the other. Words in between are left out. */
export function readMany(text: string): Read[] {
  const lines = text.split(/[\r\n]+/).filter((line) => line.trim());
  // from a spreadsheet: one column of it, and the others are not for here
  const cells = lines.length > 1 ? lines.map((line) => line.split('\t')[0]) : text.split(/[\t;]|,\s|\s+/);
  return cells.map(readValue).filter((read) => read !== null);
}

/** What `typed` has to keep for these values. Undefined when there is nothing. */
export function typedFor(values: readonly number[], typed: Typed): Record<string, string> | undefined {
  const kept = values.map(String).filter((key) => typed[key] !== undefined);
  return kept.length ? Object.fromEntries(kept.map((key) => [key, typed[key]])) : undefined;
}

// ——— how a series goes on ———

const isClose = (a: number, b: number): boolean =>
  Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b), 1e-300);

/** 0.1 · 0.001 is 0.0001, and not 0.00010000000000000002. */
const tidy = (x: number): number => Number(x.toPrecision(12)) + 0;

/**
 * The next value of a series, in the way it goes so far: 1, 2, 3 → 4 and 1, 0.1, 0.01 → 0.001.
 * `name` is what the values are of: a nudge gets smaller, everything else goes on in steps.
 */
export function nextOf(values: readonly number[], name?: string): number | null {
  const n = values.length;
  const last = values[n - 1];
  if (last === undefined) return null;
  const next = n === 1 ? (isNudge(name) ? last / 10 : last + 1) : n === 2 ? afterTwo(values, name) : afterMany(values);
  return Number.isFinite(next) && !isClose(next, last) ? tidy(next) : null;
}

function afterTwo([a, b]: readonly number[], name?: string): number {
  const power = Math.log10(Math.abs(b / a));
  const isPower = a !== 0 && b !== 0 && a * b > 0 && isClose(power, Math.round(power)) && Math.round(power) !== 0;
  if (isPower || (isNudge(name) && a * b > 0)) return b * (b / a);
  return b + (b - a);
}

function afterMany(values: readonly number[]): number {
  const n = values.length;
  const last = values[n - 1];
  const gaps = values.slice(1).map((x, i) => x - values[i]);
  const gap = gaps[n - 2];
  // what the last three do is what counts, for somebody who has begun something new
  if (isClose(gap, gaps[n - 3])) return last + gap;
  // 1, 2, 5, 10, 20, 50: the same again on another scale
  for (let p = 2; p <= 3 && p < n - 1; p++) {
    const k = last / values[n - 1 - p];
    const isSame = values.every((x, i) => i < p || isClose(x, k * values[i - p]));
    const isEven = isClose(last / values[n - 2], values[n - 2] / values[n - 3]);
    if (isSame && !isEven) return k * values[n - p];
  }
  // 1, 0.1, 0.01, and 1.9, 1.99, 1.999
  if (gaps[n - 3] !== 0 && (n === 3 || isClose(gap / gaps[n - 3], gaps[n - 3] / gaps[n - 4]))) {
    return last + gap * (gap / gaps[n - 3]);
  }
  // 1, 4, 9, 16
  const bend = gap - gaps[n - 3];
  return n > 3 && isClose(bend, gaps[n - 3] - gaps[n - 4]) ? last + gap + bend : last + gap;
}

/** The next value as somebody would type it who has typed the others like that: `3pi/2`, `4/3`. */
export function nextTyped(values: readonly number[], next: number, typed: Typed): string | undefined {
  const source = typed[String(values.at(-1))] ?? typed[String(values.at(-2))];
  if (source === undefined) return undefined;
  const isPi = /pi/i.test(source);
  const below = Number(/\/(\d+)$/.exec(source)?.[1] ?? 1);
  const unit = isPi ? Math.PI : 1;
  for (const q of [1, below, 2 * below, 10 * below]) {
    const p = (next / unit) * q;
    if (Math.abs(p - Math.round(p)) > 1e-9 * Math.max(1, Math.abs(p))) continue;
    const k = Math.round(p);
    if (q === 1 && !isPi) return undefined;
    const over = q === 1 ? '' : `/${q}`;
    if (!isPi) return `${k}${over}`;
    return `${k === 1 ? '' : k === -1 ? '-' : k}pi${over}`;
  }
  return undefined;
}

// ——— what to begin with ———

/** Letters that count things. */
const COUNTING = /^[ijkmnN]$/;

export const isCounting = (name: string): boolean => COUNTING.test(name.split('_')[0]);

const upTo = (from: number, to: number): number[] =>
  Array.from({ length: to - from + 1 }, (_, k) => from + k);

/** Values for a name that nobody has said anything about. */
export const usualValues = (name: string): number[] => (isCounting(name) ? upTo(1, 8) : upTo(0, 5));

/**
 * Smaller and smaller steps. When something of length `along` is cut into such pieces, only those
 * that divide it, and no more pieces than can be added up while somebody is dragging a number.
 */
export function smallSteps(along?: number): { values: number[]; typed?: Record<string, string> } {
  const tens = [1, 0.1, 0.01, 0.001, 0.0001];
  if (along === undefined || !(along > 0)) return { values: tens };
  const pieces = (step: number) => along / step;
  const fits = (step: number) =>
    pieces(step) >= 2 - 1e-9 && pieces(step) <= MOST_PIECES && Math.abs(pieces(step) - Math.round(pieces(step))) < 1e-6;
  const whole = tens.filter(fits);
  if (whole.length > 2) return { values: whole };
  return { values: [10, 100, 1000, 10000].filter((n) => n <= MOST_PIECES).map((n) => tidy(along / n)) };
}

const MOST_PIECES = 1e4;
