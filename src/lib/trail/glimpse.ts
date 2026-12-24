import type { BoardObject } from '../board/types';
import { definedNames, nameLatex } from '../math/parse';
import { isEmpty, wordsOf } from '../objects/note/doc';
import { findKind } from '../objects/registry';
import { written } from '../objects/show';
import { halves, lengthOf } from './branch/difference';

const NONE: ReadonlySet<string> = new Set();

/**
 * What stands for a thing in a list: a line or two of what it says, formulas between dollars.
 * `lines` are the lines of math that are of interest there.
 */
export function saidBy(object: BoardObject, lines = NONE, most = 2): string[] {
  const kind = findKind(object.type);
  const own = (kind?.lines?.(object) ?? []).filter((line) => line.src.trim());
  if (object.type !== 'note' && own.length > 0) {
    // a row that shows a line from elsewhere only has an old copy of it
    const now = own.map(({ ref, src }) => (ref !== undefined && written(ref)?.line.src) || src);
    return now.map((src) => `$${src.trim()}$`).slice(0, most);
  }
  const all = (kind?.words?.(object) ?? '').split('\n');
  const texts = all.map((text) => text.trim()).filter(Boolean);
  // a formula among words says more together with them
  const wanted = own
    .filter(({ id }) => lines.has(id))
    .map(({ src }) => `$${src.trim()}$`)
    .map((formula) => texts.find((text) => text.includes(formula)) ?? formula);
  if (wanted.length === 0) return texts.slice(0, most);
  const heading = headingOf(object);
  return [...new Set(heading ? [heading, ...wanted] : wanted)].slice(0, most);
}

/** The heading that a note starts with, or null. */
export function headingOf(object: BoardObject): string | null {
  if (object.type !== 'note') return null;
  const first = object.doc.content?.find((node) => !isEmpty(node));
  return first?.type === 'heading' ? wordsOf(first).trim() : null;
}

/** Longer than this a line is no name for itself any more. */
const SHORT = 16;

/** What a line is called, as LaTeX, or a short line itself. Null when it is a long one. */
export function nameOfLine(line: string): string | null {
  const src = written(line)?.line.src.trim();
  if (!src) return null;
  const [name] = definedNames(src);
  if (name !== undefined) return nameLatex(name);
  const [left] = halves(src) ?? [src];
  return lengthOf(left) <= SHORT ? left : null;
}
