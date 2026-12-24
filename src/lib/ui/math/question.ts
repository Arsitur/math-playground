import { definedNames } from '../../math/parse';

/**
 * What a line that ends with an equals sign wants to know: `2+3` for `2+3=`. Null when it asks
 * nothing. `a=` does not, that is a definition on its way.
 *
 * The board works out expressions, and takes a sign with nothing after it for an unfinished line.
 * So whoever keeps lines like this hands over the question, and keeps the sign for itself.
 */
export function questionIn(src: string): string | null {
  const asked = /^(.*\S)\s*=\s*$/s.exec(src)?.[1];
  return asked !== undefined && definedNames(src).length === 0 ? asked : null;
}

/** Puts back the sign that the board never saw, after it has changed a number in a question. */
export const stillAsking = (before: string, now: string): string =>
  questionIn(before) === null || /=\s*$/.test(now) ? now : `${now}=`;
