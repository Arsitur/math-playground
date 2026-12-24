import { nameOf } from '../../math/format';

/** A piece of a sentence. A name is set like in the formula it comes from. */
export interface Piece {
  text: string;
  isName: boolean;
}

const WORDS = /(?<![\p{L}\p{N}_])\p{L}[\p{L}\p{N}_]*/gu;
const SIGN = /^ [=≈≠→<>≤≥]/;

/**
 * Finds the names in what the board says about a line: `equal as dx → 0`, `give y a value first`.
 * `src` is the line it is about, in LaTeX.
 */
export function sentence(text: string, src = ''): Piece[] {
  const letters = src
    .replace(/\\(text|mathrm|operatorname)\{[^}]*\}/g, ' ')
    .replace(/\\[a-zA-Z]+/g, ' ');
  const pieces: Piece[] = [];
  let done = 0;
  for (const { 0: word, index } of text.matchAll(WORDS)) {
    const end = index + word.length;
    if (!SIGN.test(text.slice(end)) && !isNameIn(word, letters)) continue;
    if (index > done) pieces.push({ text: text.slice(done, index), isName: false });
    pieces.push({ text: nameOf(word).text, isName: true });
    done = end;
  }
  if (done < text.length) pieces.push({ text: text.slice(done), isName: false });
  return pieces;
}

/** Whether a word that stands on its own is a name from the line, and not a word like `a`. */
function isNameIn(word: string, letters: string): boolean {
  if (/^d?\p{Script=Greek}/u.test(word)) return true;
  if (/^[aAI]$/.test(word)) return false;
  const [, base] = /^(?:d(?=.))?([a-zA-Z]+)/.exec(word) ?? [];
  if (!base) return false;
  if (base.length === 1) return letters.includes(base);
  return new RegExp(`(?<![a-zA-Z])${word}(?![a-zA-Z])`).test(letters);
}
