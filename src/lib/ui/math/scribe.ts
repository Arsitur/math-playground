import type { Part } from '../../math/automath';
import { Field } from './field';
import { knownNames } from './known';

/**
 * Turns text into formulas without showing anything, by typing it into a field that nobody sees.
 * Whatever is written this way comes out exactly as if a person had typed it.
 */
let hidden: Field | null = null;

/** Making a field takes a whole frame, so one is kept from the first time it is needed. */
function unseen(): Field {
  if (hidden?.element.isConnected) return hidden;
  const host = document.createElement('div');
  // a field that cannot be selected does not take part in anything
  host.style.cssText = 'position:fixed;left:0;top:0;opacity:0;pointer-events:none;user-select:text';
  host.style.webkitUserSelect = 'text';
  host.inert = true;
  document.body.append(host);
  hidden = new Field(host, { latex: '', label: '', display: false, known: knownNames });
  return hidden;
}

function typed(text: string): string {
  const field = unseen();
  field.latex = '';
  field.type(text);
  field.finish();
  return field.latex;
}

/** The formula that these pieces make. A piece of LaTeX can be half of something, like `\sqrt{`. */
export function written(parts: readonly Part[]): string {
  const pieces = parts.map((part) => ('latex' in part ? part.latex : typed(part.typed)));
  const field = unseen();
  field.latex = '';
  field.insert(pieces.reduce(joined, ''), true);
  return field.latex;
}

/** A line of math from somewhere else: LaTeX, with or without dollars, or typed the plain way. */
export function readLine(line: string): string {
  const field = unseen();
  field.latex = '';
  field.insert(line);
  field.finish();
  return field.latex;
}

/** `\pi` and `r` next to each other are not `\pir`. */
const joined = (a: string, b: string): string =>
  /\\[a-zA-Z]+$/.test(a) && /^[a-zA-Z]/.test(b) ? `${a} ${b}` : a + b;
