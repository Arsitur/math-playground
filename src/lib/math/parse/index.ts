import type { Node, Parsed, Statement } from '../ast';
import { LatexPrinter, printStatement } from './print-latex';
import { nameLatex as writeName } from './spelling';
import { readLine, readNames } from './statement';
import { Problem } from './token';
import { Vocabulary } from './vocabulary';

export interface ParseOptions {
  /** Names with more than one letter that are defined on the board. The built-in ones are known. */
  words?: ReadonlySet<string>;
  /** `latex`, as the math field writes it, or `text`, as somebody types it. */
  format?: 'latex' | 'text';
}

const NONE: ReadonlySet<string> = new Set();
const NOTHING_KNOWN = new Vocabulary(NONE);
const TOO_DEEP = 'Too many brackets inside each other. Split this into steps.';

/** Reads one line of math. */
export function parse(src: string, { words = NONE, format }: ParseOptions = {}): Parsed {
  try {
    const parts = readLine(src, new Vocabulary(words), format === 'text');
    if (parts.length > 0) return { ok: true, parts };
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
export function definedNames(src: string, format?: ParseOptions['format']): string[] {
  try {
    return readNames(src, NOTHING_KNOWN, format === 'text');
  } catch (problem) {
    if (problem instanceof Problem || problem instanceof RangeError) return [];
    throw problem;
  }
}

/** The LaTeX of a node, which reads back as the same node. */
export const toLatex = (node: Node): string => new LatexPrinter(NOTHING_KNOWN).put(node, 1);

export const statementLatex = (s: Statement): string =>
  printStatement(s, new LatexPrinter(NOTHING_KNOWN));

/** `v_max` → `v_{\mathrm{max}}`, `dtheta` → `d\theta`, `loss` → `\mathrm{loss}`. */
export const nameLatex = (name: string): string => writeName(name);
