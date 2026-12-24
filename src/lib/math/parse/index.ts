import { walk, type Node, type Parsed, type Statement } from '../ast';
import { spelled } from '../names';
import { readLatex } from './latex-lexer';
import { LatexPrinter, printStatement } from './print-latex';
import { printText } from './print-text';
import { LEVEL } from './printing';
import { nameLatex as writeName } from './spelling';
import { readLine, readNames, readRuns } from './statement';
import { Problem } from './token';
import { Vocabulary } from './vocabulary';

export { paint, type Mark } from './paint';

export interface ParseOptions {
  /** Names with more than one letter that are defined on the board. The built-in ones are known. */
  words?: ReadonlySet<string>;
  /** Runs on the left of `=` that are no names, because every letter in them is one: `AB = 5`. */
  products?: ReadonlySet<string>;
  /**
   * Letters of such runs that are names. With an `A` on the board, `Av = λv` is about the product:
   * the `v` stands by itself on the other side.
   */
  letters?: ReadonlySet<string>;
  /** `latex`, as the math field writes it, or `text`, as somebody types it. */
  format?: 'latex' | 'text';
}

const NONE: ReadonlySet<string> = new Set();
const NOTHING_KNOWN = new Vocabulary(NONE);
const TOO_DEEP = 'Too many brackets inside each other. Split this into steps.';

/** Reads one line of math. */
export function parse(src: string, options: ParseOptions = {}): Parsed {
  const { words = NONE, products, letters, format } = options;
  try {
    const vocabulary = new Vocabulary(words, products, letters);
    const { parts, bound } = readLine(src, vocabulary, format === 'text');
    if (parts.length > 0) return { ok: true, parts, ...(bound.length > 0 && { bound }) };
    return { ok: false, why: 'empty', message: 'This line is empty.' };
  } catch (problem) {
    if (problem instanceof Problem) {
      const { why, message, at } = problem;
      return { ok: false, why, message, ...(at && { at }) };
    }
    // the only other way to fail: brackets in brackets in brackets
    if (problem instanceof RangeError) return { ok: false, why: 'syntax', message: TOO_DEEP };
    throw problem;
  }
}

/**
 * The names a line defines, found without knowing any words and even while its right side is
 * still being written. They are what the other lines need as `words`.
 */
export function definedNames(src: string, options: Omit<ParseOptions, 'words'> = {}): string[] {
  const { products, letters, format } = options;
  const vocabulary = new Vocabulary(NONE, products, letters);
  return found(() => readNames(src, vocabulary, format === 'text'));
}

export interface Runs {
  /**
   * Letters next to each other on the left of `=` that a line takes for one name, although they
   * would be a product if every one of them meant something: `AB = 5`, `det(AB) = 3`. Whoever knows
   * the other lines can tell, and hands them back as `products`.
   */
  open: string[];
  /** Those that can only be a product, going by this line alone: both sides of `AB = BA`. */
  apart: string[];
}

export const runsOf = (src: string): Runs =>
  attempt(() => readRuns(src, NOTHING_KNOWN), { open: [], apart: [] });

const found = (read: () => string[]): string[] => attempt(read, []);

function attempt<T>(read: () => T, otherwise: T): T {
  try {
    return read();
  } catch (problem) {
    if (problem instanceof Problem || problem instanceof RangeError) return otherwise;
    throw problem;
  }
}

/** The LaTeX of an expression, which reads back as the same expression. */
export function toLatex(node: Node): string {
  const special = specialIn(node);
  if (special) {
    // `cx + dy` instead of `cx + d y`, where the rest of the line says as much
    const out = new LatexPrinter(ALPHABET).put(node, LEVEL.whole);
    if (attempt(() => ALPHABET.plainly(readLatex(out)).plain, '').includes(special)) return out;
  }
  return new LatexPrinter(NOTHING_KNOWN).put(node, LEVEL.whole);
}

const ALPHABET = new Vocabulary(NONE, NONE, NONE, 'dei');

/** Letters in it that usually say something else: a quantity `d`, an `e` that is no constant. */
function specialIn(node: Node): string {
  let found = '';
  walk(node, (n) => {
    if (n.k === 'sym' && (n.name === 'd' || spelled(n.name) !== n.name)) found ||= spelled(n.name);
    return !found;
  });
  return found;
}

export const statementLatex = (s: Statement): string =>
  printStatement(s, new LatexPrinter(NOTHING_KNOWN));

/** `v_max` → `v_{\mathrm{max}}`, `dtheta` → `d\theta`, `loss` → `\mathrm{loss}`. */
export const nameLatex = (name: string): string => writeName(name);

/**
 * An expression as it would be typed. Reads back as the same expression, for somebody who knows
 * its names: `loss` is only a word where it has been defined.
 */
export const toText = (node: Node): string => printText(node, NOTHING_KNOWN);

/** A whole line as it would be typed: `f(x) = x^2`. As it is when it cannot be read. */
export function latexToText(latex: string): string {
  const parsed = parse(latex);
  return parsed.ok ? parsed.parts.map(statementText).join(', ') : latex;
}

function statementText(s: Statement): string {
  switch (s.k) {
    case 'define':
      return [s.lhs, s.body, ...(s.also ?? [])].map(toText).join(' = ');
    case 'recur':
      return `${toText(s.lhs)} = ${toText(s.body)}`;
    case 'drive':
      return `${s.name} -> ${toText(s.to)}`;
    case 'relate':
      return toText(s.cmp);
    case 'show':
      return toText(s.body);
  }
}

/** What somebody typed, as LaTeX. Null when it cannot be read, or is not finished yet. */
export function textToLatex(text: string, words: ReadonlySet<string> = NONE): string | null {
  const parsed = parse(text, { words, format: 'text' });
  if (!parsed.ok) return null;
  const printer = new LatexPrinter(new Vocabulary(words));
  return parsed.parts.map((part) => printStatement(part, printer)).join(',\\ ');
}
