/** A piece of a line of writing: words, or a formula to be drawn. */
export interface Piece {
  /** LaTeX when `math` is set. */
  text: string;
  math: boolean;
  /** Part of what was searched for. */
  hit: boolean;
}

/** Formulas stand between dollars in what `Kind.words` gives. */
const FORMULA = /\$\$([^$]+)\$\$|\$([^$]+)\$/g;

/** Up to this length nothing is left out at the start. */
const SHORT = 70;
/** So much is kept before what was found, and so much is shown in all, in letters. */
const BEFORE = 20;
const LONG = 110;

/** On one line: the ends of lines become dots between them. */
export const oneLine = (text: string): string =>
  text.trim().replace(/\s*\n\s*/g, ' · ').replace(/[^\S\n]+/g, ' ');

/**
 * The part of a line around what was found in it. `at` says which letters matched. A formula is
 * never cut, and counts as found when anything in it matched.
 */
export function excerpt(line: string, at: readonly number[]): Piece[] {
  const hits = new Set(at);
  const formulas = [...line.matchAll(FORMULA)].map((m) => ({
    from: m.index,
    to: m.index + m[0].length,
    latex: m[1] ?? m[2]
  }));

  const first = at[0] ?? 0;
  let from = 0;
  if (line.length > SHORT && first >= BEFORE * 2) from = line.lastIndexOf(' ', first - BEFORE) + 1;
  from = formulas.find((f) => f.from < from && from < f.to)?.from ?? from;

  const pieces: Piece[] = [];
  const add = (text: string, hit: boolean) => {
    const last = pieces.at(-1);
    if (last && !last.math && last.hit === hit) last.text += text;
    else pieces.push({ text, math: false, hit });
  };
  if (from > 0) add('… ', false);
  for (let i = from; i < Math.min(line.length, from + LONG); ) {
    const formula = formulas.find((f) => f.from === i);
    if (formula) {
      const hit = at.some((k) => k >= formula.from && k < formula.to);
      pieces.push({ text: formula.latex, math: true, hit });
      i = formula.to;
    } else add(line[i], hits.has(i++));
  }
  return pieces;
}
