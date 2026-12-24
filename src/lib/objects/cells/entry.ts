import { parse, textToLatex } from '../../math/parse';
import { numberLatex, readNumber } from '../../ui/math/numbers';

/** What somebody types or pastes into the cells of a matrix. Pure. */

const PLAIN = /^[-+]?(\d+[.,]?\d*|[.,]\d+)$/;

/** One entry as it stands in a line (LaTeX), or null when it cannot be read. */
export function entryFrom(text: string): string | null {
  const tidy = text.trim().replace(/−/g, '-');
  if (!tidy) return null;
  if (PLAIN.test(tidy)) {
    // 0,5 and .5 and the 1. of programs
    return tidy.replace(',', '.').replace('+', '').replace(/^(-?)\./, (_, sign) => `${sign}0.`).replace(/\.$/, '');
  }
  // 1.2e-05, as programs write it
  if (/^[-+]?[\d.]+e[-+]?\d+$/i.test(tidy)) return numberLatex(Number(tidy), 16);
  const latex = tidy.includes('\\') ? tidy : textToLatex(tidy);
  const read = latex === null ? null : parse(latex);
  return read?.ok && read.parts.length === 1 && read.parts[0].k === 'show' ? latex : null;
}

const isNumber = (text: string): boolean => !Number.isNaN(readNumber(text));

/**
 * One entry, or several of them in rows and columns: from a spreadsheet, from a program
 * (`[[1, 2], [3, 4]]`), from LaTeX, or simply `1 2 3`. Null when something in it cannot be read.
 */
export function blockFrom(text: string): string[][] | null {
  const rows = cut(text);
  if (!rows) {
    const entry = entryFrom(text);
    return entry === null ? null : [[entry]];
  }
  const block = rows.map((row) => row.map((cell) => (cell.trim() ? entryFrom(cell) : '')));
  return block.some((row) => row.includes(null)) ? null : (block as string[][]);
}

/** Cuts a text into rows and columns, or null when there is only one thing in it. */
function cut(text: string): string[][] | null {
  const whole = text.trim();
  if (/&|\\\\/.test(whole)) {
    const inner = whole.replace(/\\begin\s*\{[^}]*\}(\{[^}]*\})?|\\end\s*\{[^}]*\}|\\hline/g, '');
    return lines(inner, /\\\\/).map((row) => row.split('&'));
  }
  // what is around it in Python, in MATLAB, in Mathematica
  const inner = /^[^[({]*\(?\s*([[{].*[\]}])\s*(,\s*dtype.*)?\)?$/s.exec(whole)?.[1] ?? whole;
  const isNested = /[[{]\s*[[{]/.test(inner);
  const flat = isNested ? inner.replace(/[\]}]\s*,?\s*[[{]/g, ';') : inner;
  const bare = flat.replace(/[[\]{}]/g, ' ').trim();
  // f(1, 2) is one thing, whatever is in it
  if (/\(/.test(bare) && !/[\t\n;]/.test(bare)) return null;
  const rows = lines(bare, isNested ? /;/ : /[;\n\r]+/).map(cellsIn);
  return rows.length > 1 || rows[0]?.length > 1 ? rows : null;
}

const lines = (text: string, by: RegExp): string[] => text.split(by).filter((row) => row.trim());

function cellsIn(row: string): string[] {
  if (row.includes('\t')) return row.split('\t');
  const tidy = row.trim();
  // 0,5 is a number for many people, and 1,2,3 is not one for anybody
  if (/,\s|,.*,/.test(tidy) || (tidy.includes(',') && !isNumber(tidy))) {
    return tidy.replace(/,$/, '').split(',');
  }
  const parts = tidy.split(/\s+/);
  return parts.length > 1 && parts.every(isNumber) ? parts : [tidy];
}
