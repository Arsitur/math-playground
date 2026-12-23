import type { Span } from '../../math/ast';
import { decimalsOf } from './numbers';

/** A number in the source of a line, together with the sign that belongs to it. */
export interface Grip {
  /** The part of the source that is replaced: digits, and the sign before them if there is one. */
  at: Span;
  value: number;
  /** Digits after the point, as written. */
  decimals: number;
  /** It is a term of a sum, so a positive number needs its `+`. */
  plus: boolean;
  /** Below this it would no longer make sense where it stands: in `2x3` nothing can be negative. */
  min: number;
}

/** What a sign can stand after without being the sign of a sum. */
const OPENS = /(^|[=<>([{,;:|&^]|\\(to|le|ge|ne|leq|geq|neq|lt|gt|in|approx|sim|mapsto|land|lor|lbrack|lbrace|\{|\\))$/;
const GAPS = /(\s|\\[,;:! ])+$/;

const trimEnd = (text: string): string => text.replace(GAPS, '');

/** Takes hold of the number at `at`. `at` may or may not include its sign. */
export function gripAt(src: string, at: Span): Grip {
  const written = src.slice(...at).trim();
  const own = /^[+\-−]/.test(written);
  const digits = own ? written.slice(1).trim() : written;
  const decimals = decimalsOf(digits);
  const before = trimEnd(src.slice(0, at[0]));
  if (own) {
    const negative = written[0] !== '+';
    const value = negative ? -Number(digits) : Number(digits);
    return { at, value, decimals, plus: before !== '' && !OPENS.test(before), min: -Infinity };
  }
  const sign = /[+\-−]$/.exec(before)?.[0];
  if (sign) {
    const start = before.length - 1;
    const left = trimEnd(before.slice(0, -1));
    const value = sign === '+' ? Number(digits) : -Number(digits);
    return { at: [start, at[1]], value, decimals, plus: !OPENS.test(left), min: -Infinity };
  }
  return { at, value: Number(digits), decimals, plus: false, min: OPENS.test(before) ? -Infinity : 0 };
}

/** Writes another number there, with its sign and with braces if it is a power. */
export function retune(
  src: string,
  grip: Grip,
  value: number,
  decimals: number
): { src: string; grip: Grip } {
  const x = Math.max(value, grip.min);
  // toFixed and not String, which writes small numbers as 1e-7
  const digits = Math.abs(x).toFixed(Math.min(Math.max(decimals, 0), 20));
  const negative = x < 0 && Number(digits) !== 0;
  let text = `${negative ? '-' : grip.plus ? '+' : ''}${digits}`;
  const [from, to] = grip.at;
  let start = from;
  const head = src.slice(0, from);
  if (text.length > 1 && /[\^_]\s*$/.test(head)) {
    text = `{${text}}`;
    start++;
  }
  const end = start + (text.startsWith('{') ? text.length - 2 : text.length);
  // \cdot and the like would swallow a letter, never a digit, so nothing is needed in between
  return {
    src: head + text + src.slice(to),
    grip: { ...grip, at: [start, end], value: negative ? -Number(digits) : Number(digits) }
  };
}
