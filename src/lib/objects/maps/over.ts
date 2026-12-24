import type { Span } from './way';

/** Where words stand that belong to something on a number line. */

export interface Word {
  /** What they are about: a place, or everything from one place to another. */
  of: Span;
  /** How wide they are. */
  w: number;
  /** Where they stand when nothing is in the way: before it (-1), after it (1), or right over it. */
  side: -1 | 0 | 1;
}

/** Room between a place and its words, and between two pieces of text. */
const NEXT_TO = 10;
const SPACE = 12;
/** Lines may come this close to words. */
const CLOSE = 4;

/** How bad it is to be crossed by a line, to cover the place, to change sides, and to be far away. */
const CROSSED = 70;
const COVERING = 20;
const OTHER_SIDE = 12;
const FAR = 0.5;

/**
 * Where up to two words begin, so that they stand next to what they are about, as few lines as
 * possible go through them, neither covers the other, and both are between `from` and `to`. They
 * keep the order in which they are given. `lines`: how far to the left and to the right each line
 * is that passes them.
 */
export function wordsOver(words: readonly Word[], lines: readonly Span[], [from, to]: Span): number[] {
  const kept = (x: number, { w }: Word) => Math.max(from, Math.min(x, to - w));
  const sides = ({ of: [a, b], w }: Word) => [a - NEXT_TO - w, (a + b - w) / 2, b + NEXT_TO];

  const cost = (x: number, word: Word): number => {
    const { of, w, side } = word;
    const wanted = sides(word)[side + 1];
    const away = Math.max(0, of[0] - (x + w), x - of[1]);
    let sum = FAR * Math.max(0, away - NEXT_TO) + (Math.abs(x - wanted) < 1 ? 0 : OTHER_SIDE);
    if (side && away < CLOSE) sum += COVERING;
    for (const [a, b] of lines) {
      const depth = Math.min(x + w + CLOSE - a, b - (x - CLOSE));
      if (depth > 0) sum += CROSSED + depth;
    }
    return sum;
  };
  const places = (word: Word): number[] =>
    [...sides(word), ...lines.flatMap(([a, b]) => [a - NEXT_TO - word.w, b + NEXT_TO])].map((x) => kept(x, word));

  const [first, second] = words;
  if (!first) return [];
  const best = <T>(all: readonly T[], of: (one: T) => number): T =>
    all.reduce((a, b) => (of(b) < of(a) - 1e-9 ? b : a));
  if (!second) return [best(places(first), (x) => cost(x, first))];

  const after = (x: number) => x + first.w + SPACE;
  const pairs = [
    ...places(first).flatMap((a) => [...places(second), after(a)].map((b) => [a, b] as const)),
    ...places(second).map((b) => [b - SPACE - first.w, b] as const)
  ].filter(([a, b]) => a >= from && b >= after(a) - 1e-9 && b + second.w <= to + 1e-9);
  // there is no room for both: they only keep out of each other's way
  if (!pairs.length) return [from, after(from)];
  return [...best(pairs, ([a, b]) => cost(a, first) + cost(b, second))];
}
