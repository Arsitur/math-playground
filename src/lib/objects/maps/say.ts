import { nameLatex } from '../../math/parse';
import { numberText } from '../../ui/math/numbers';

/** How the numbers of a small step are written, so that one can see where they go. */

/** Fewer digits hide what a step does, more are rounding noise. */
const FEWEST = 4;
const MOST = 7;

/**
 * Digits for a ratio: as many as it takes to see that it is not there yet. 4.1 and 4.001 are both
 * close to 4, and how close is all this is about.
 */
export function digitsFor(ratio: number, goal: number): number {
  const off = Math.abs(ratio - goal);
  const size = Math.max(Math.abs(ratio), Math.abs(goal));
  if (!(off > 0) || !Number.isFinite(size)) return FEWEST;
  return Math.min(MOST, Math.max(FEWEST, Math.ceil(Math.log10(size / off)) + 1));
}

/** How a step on one line became a step on another. */
export interface Stretch {
  /** `4.1`, or `0/0` for a step that is nothing. */
  text: string;
  /** What it settles at, when that looks different. */
  goal: string | null;
}

/** `goal` is NaN when there is nothing it settles at. */
export function stretch(ratio: number, goal: number): Stretch {
  const digits = digitsFor(ratio, goal);
  const text = Number.isNaN(ratio) ? '—' : numberText(ratio, digits);
  const end = Number.isNaN(goal) ? null : numberText(goal, FEWEST);
  return { text, goal: end === text ? null : end };
}

/** A factor in a product needs brackets when it is below zero. */
export const factor = (text: string): string => (text.startsWith('−') ? `(${text})` : text);

/** `dh` for `h`, `d\theta` for `theta`. */
export const changeLatex = (name: string): string => `d${nameLatex(name)}`;

/** `100 × closer`, without digits that nobody needs. */
export const closerText = (times: number): string =>
  `${numberText(Number(times.toPrecision(times >= 10 && times < 100 ? 2 : 1)))} × closer`;

/** Letters of a formula, roughly, to know whether it is short enough for something. */
export const lengthOf = (latex: string): number =>
  latex.replace(/\\[a-zA-Z]+/g, 'x').replace(/[{}\s]|\\[,;:! ]/g, '').length;
