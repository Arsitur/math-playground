import type { Node, Span } from '../../math/ast';
import { parse } from '../../math/parse';

/** Numbers that are written out one by one in a line, `A = [1, 2; 3, 4]`, so that each can be changed. */
export interface Literal {
  /** Row by row, each as it is written (LaTeX). A vector is a column, and a list a row. */
  cells: string[][];
  /** Where each of them is in the line. */
  spans: Span[][];
  /** The whole of it, brackets included. */
  at: Span;
  as: 'matrix' | 'column' | 'row';
}

/** What is written out in a line, or null when its numbers come from somewhere else. */
export function literalIn(src: string): Literal | null {
  const read = parse(src);
  if (!read.ok || read.parts.length !== 1) return null;
  const [part] = read.parts;
  const isPlain = part.k === 'show' || (part.k === 'define' && !part.params && !part.also?.length);
  return isPlain ? literalFrom(src, part.body) : null;
}

function literalFrom(src: string, node: Node): Literal | null {
  if (!node.at || (node.k !== 'mat' && node.k !== 'vec' && node.k !== 'list')) return null;
  const [from, to] = node.at;
  const inner = insideOf(src, from, to);
  if (!inner) return null;
  const { rows } = inner;
  // `(1, 2, 3)` is written in a row, and still a column
  const spans = node.k === 'vec' && rows.length === 1 ? rows[0].map((span) => [span]) : rows;
  const wide = spans[0]?.length ?? 0;
  if (!wide || spans.some((row) => row.length !== wide)) return null;
  const as = node.k === 'mat' ? 'matrix' : node.k === 'vec' ? 'column' : 'row';
  return { cells: spans.map((row) => row.map((span) => src.slice(...span))), spans, at: node.at, as };
}

const BEGIN = /^\\begin\s*\{([a-zA-Z]+\*?)\}(\s*\{[^{}]*\})?/;
const BRACKET = /^(\\m?left\s*)?(\\lbrack|\\langle|\\lbrace|\(|\[)/;

/** Finds the entries between the brackets that start at `from`. */
function insideOf(src: string, from: number, to: number): { rows: Span[][] } | null {
  const text = src.slice(from, to);
  const env = BEGIN.exec(text);
  if (env) {
    const end = src.lastIndexOf('\\end', to - 1);
    return end < from ? null : { rows: split(src, from + env[0].length, end, '&', '\\\\') };
  }
  const open = BRACKET.exec(text);
  const close = /(\\m?right\s*)?(\\rbrack|\\rangle|\\rbrace|\)|\])\s*$/.exec(text);
  if (!open || !close) return null;
  return { rows: split(src, from + open[0].length, from + close.index, ',', ';') };
}

const OPENING = new Set(['{', '(', '[', '\\{', '\\begin', '\\lbrack', '\\langle', '\\lbrace']);
const CLOSING = new Set(['}', ')', ']', '\\}', '\\end', '\\rbrack', '\\rangle', '\\rbrace']);
const TOKEN = /\\\\(\s*\[[^\]]*\])?|\\[a-zA-Z]+|\\.|[\s\S]/g;

/** Cuts at these signs, except inside brackets of its own. */
function split(src: string, from: number, to: number, cell: string, row: string): Span[][] {
  const rows: Span[][] = [[]];
  let depth = 0;
  let start = from;
  const cut = (end: number) => rows[rows.length - 1].push(trimmed(src, start, end));
  TOKEN.lastIndex = from;
  for (let m = TOKEN.exec(src); m && m.index < to; m = TOKEN.exec(src)) {
    const [token] = m;
    if (OPENING.has(token)) depth++;
    else if (CLOSING.has(token)) depth--;
    else if (depth === 0 && token === cell) {
      cut(m.index);
      start = m.index + token.length;
    } else if (depth === 0 && token.startsWith(row)) {
      cut(m.index);
      rows.push([]);
      start = m.index + token.length;
    }
  }
  cut(to);
  // a line break after the last row begins nothing
  const last = rows[rows.length - 1];
  if (rows.length > 1 && last.length === 1 && last[0][0] === last[0][1]) rows.pop();
  return rows;
}

function trimmed(src: string, from: number, to: number): Span {
  const text = src.slice(from, to);
  const start = from + text.length - text.trimStart().length;
  return [start, Math.max(start, from + text.trimEnd().length)];
}

// ——— writing it again ———

/** The line with other entries, in the brackets it already has if they can hold them. */
export function rewrite(src: string, { at: [from, to], as, spans }: Literal, cells: readonly string[][]): string {
  const whole = src.slice(from, to);
  const env = BEGIN.exec(whole)?.[1];
  const fits = as === 'matrix' || (as === 'column' ? cells[0].length === 1 : cells.length === 1);
  let text: string;
  if (fits && !env) {
    const last = spans[spans.length - 1];
    const [open, close] = [src.slice(from, spans[0][0][0]), src.slice(last[last.length - 1][1], to)];
    const rows = as === 'column' ? [cells.map(([cell]) => cell)] : cells;
    text = open + rows.map((row) => row.join(',')).join(';') + close;
  } else {
    // the columns of an `array` are counted at its beginning
    const name = env && !env.startsWith('array') ? env : 'bmatrix';
    const rows = cells.map((row) => row.join('&')).join('\\\\');
    text = `\\begin{${name}}${rows}\\end{${name}}`;
  }
  return src.slice(0, from) + text + src.slice(to);
}

/** Larger than this, nobody writes out by hand, and the line would be too long to read. */
export const MOST = 32;

/** The same entries in so many rows and columns. What is new is zero. */
export function resized(cells: readonly string[][], rows: number, cols: number): string[][] {
  return Array.from({ length: rows }, (_, r) =>
    Array.from({ length: cols }, (_, c) => cells[r]?.[c] ?? '0')
  );
}

/** Whether something that is written out can have this size and still be a matrix or a vector. */
export const canBe = (rows: number, cols: number): boolean =>
  rows >= 1 && cols >= 1 && rows <= MOST && cols <= MOST && rows * cols >= 2;

/**
 * Writes a block of entries, beginning at a cell. It gets as large as it has to: a matrix in all
 * directions, a vector and a list along themselves.
 */
export function withBlock(
  { cells, as }: Literal,
  [r, c]: readonly [row: number, col: number],
  block: readonly string[][]
): string[][] {
  const wide = Math.max(...block.map((row) => row.length));
  const most = (n: number, isLoose: boolean) => (isLoose ? Math.min(n, MOST) : 0);
  const rows = Math.max(cells.length, most(r + block.length, as !== 'row'));
  const cols = Math.max(cells[0].length, most(c + wide, as !== 'column'));
  const next = resized(cells, rows, cols);
  block.forEach((row, i) =>
    row.forEach((text, k) => {
      if (r + i < rows && c + k < cols && text !== '') next[r + i][c + k] = text;
    })
  );
  return next;
}
