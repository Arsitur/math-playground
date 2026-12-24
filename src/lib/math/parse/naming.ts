import type { Tok } from './token';
import { isD, type Vocabulary } from './vocabulary';

/** Names as they are written, before anybody cuts the letters: the left of a definition, `n = 1`. */

/** A list without the round brackets around all of it. */
export function unwrapped(list: Tok[]): Tok[] {
  if (list.length < 3 || list[0].t !== 'open' || list[0].kind !== '(') return list;
  let depth = 0;
  for (let i = 0; i < list.length; i++) {
    const { t } = list[i];
    if (t === 'open') depth++;
    else if (t === 'close' && --depth === 0) return i === list.length - 1 ? list.slice(1, -1) : list;
  }
  return list;
}

/** The text of a label or of a single name; null when it is something to work out. */
export function labelOf(list: readonly Tok[], words: Vocabulary): string | null {
  if (list.length === 0) return '';
  const [first, second, ...rest] = words.read(list, { label: true });
  if (rest.length > 1) return null;
  let text: string;
  if (first.t === 'name') text = first.name;
  else if (first.t === 'num' && /^\d+$/.test(first.raw)) text = first.raw;
  else if (first.t === 'str' && /^[\p{L}\p{N}]+$/u.test(first.s)) text = first.s;
  else return null;
  if (!second) return text;
  if (second.t === 'name' && rest.every((tok) => tok.t === 'name')) {
    return [text, second.name, ...rest.map((tok) => (tok.t === 'name' ? tok.name : ''))].join('');
  }
  if (second.t !== 'script' || second.up || rest.length > 0) return null;
  const below = labelOf(second.list, words);
  return below && `${text}_${below}`;
}

/** Where a letter with a mark is, if it comes first or after nothing but d: `d\hat{x}`. */
export function markedAt(list: readonly Tok[], from: number): number {
  let i = from;
  while (i < list.length && isD(list[i]) && !list[i + 1]?.gap) i++;
  return list[i]?.t === 'accent' ? i : -1;
}

/** The name that starts at `from`, all of it: `n`, `step`, `x_1`, `\hat{x}`. */
export function nameAt(
  list: readonly Tok[],
  from: number,
  words: Vocabulary
): { name: string; end: number } | null {
  let end = from;
  let name = '';
  const marked = markedAt(list, from);
  const letter = list[marked];
  if (letter?.t === 'accent') {
    const inner = labelOf(letter.list, words);
    if (!inner) return null;
    name = `${'d'.repeat(marked - from)}${inner}_${letter.mark}`;
    end = marked + 1;
  } else {
    for (let tok = list[end]; tok?.t === 'letter' || tok?.t === 'word'; tok = list[++end]) {
      if (tok.gap && end > from) break;
      name += tok.name;
    }
    if (name === '') return null;
    const digits = list[end];
    if (digits?.t === 'num' && !digits.gap && /^\d+$/.test(digits.raw)) {
      name += `_${digits.raw}`;
      end++;
    }
  }
  const sub = list[end];
  if (sub?.t === 'script' && !sub.up) {
    const label = labelOf(unwrapped(sub.list), words);
    if (!label) return null;
    name += `_${label}`;
    end++;
  }
  return { name, end };
}
