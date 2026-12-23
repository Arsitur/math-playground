export interface Match {
  /** Higher is better. */
  score: number;
  /** Which characters of the text matched. */
  at: number[];
}

/** Accents do not matter when searching: "camp" finds "câmp". */
export const plain = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const startsWord = (text: string, i: number): boolean =>
  i === 0 || /[\s\-_/.,:;()[\]'"]/.test(text[i - 1]);

/**
 * Finds the letters of `query` in `text` in their order. Words of the query may come in any
 * order. Whole words and beginnings of words count more than scattered letters. Null when
 * something of the query is not there.
 */
export function fuzzy(query: string, text: string): Match | null {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return { score: 0, at: [] };
  const inText = plain(text);
  // accents taken off change the length only for letters that fall apart into several
  const same = inText.length === text.length;
  let score = 0;
  const at = new Set<number>();
  for (const word of words) {
    const found = findWord(word, inText);
    if (!found) return null;
    score += found.score;
    if (same) for (const i of found.at) at.add(i);
  }
  return { score: score - inText.length * 0.02, at: [...at].sort((a, b) => a - b) };
}

function findWord(word: string, text: string): Match | null {
  let best: Match | null = null;
  // in one piece
  for (let i = text.indexOf(word); i >= 0; i = text.indexOf(word, i + 1)) {
    const start = startsWord(text, i);
    const whole = start && (i + word.length === text.length || startsWord(text, i + word.length + 1));
    const score = word.length * 4 + (start ? 12 : 0) + (whole ? 6 : 0) - i * 0.05;
    if (!best || score > best.score) {
      best = { score, at: Array.from({ length: word.length }, (_, k) => i + k) };
    }
  }
  if (best) return best;

  // scattered: the first letter has to start a word, or everything would match something
  for (let start = text.indexOf(word[0]); start >= 0; start = text.indexOf(word[0], start + 1)) {
    if (!startsWord(text, start)) continue;
    const at = [start];
    let score = 5;
    for (let k = 1, i = start + 1; k < word.length; k++, i++) {
      i = text.indexOf(word[k], i);
      if (i < 0) return best;
      score += startsWord(text, i) ? 3 : i === at[at.length - 1] + 1 ? 2 : -0.4;
      at.push(i);
    }
    const spread = at[at.length - 1] - start - word.length;
    const total = score - spread * 0.25;
    if (total > 0 && (!best || total > best.score)) best = { score: total, at };
  }
  return best;
}
