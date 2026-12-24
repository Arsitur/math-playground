import { ticksFor } from '../../draw/ticks';
import type { Side } from './grids';

/** Something that stands next to a row or a column. */
export interface Mark {
  /** Where, counted in cells from the beginning of the side. */
  at: number;
  text: string;
}

/** What is written along one side of a grid: words, or what a quantity is worth there. */
export interface Heads {
  marks: readonly Mark[];
  /** Too long to stand next to one another: they lean. */
  tilted: boolean;
  /** What runs along here. */
  name?: string;
  /** Room they take, away from the grid and past its end. */
  deep: number;
  past: number;
}

export const HEAD = 13;
const NAME_ROOM = 20;

type Width = (text: string) => number;

/** Words that somebody has given to the rows or the columns. */
export function headsFrom(words: readonly string[], cell: number, isAcross: boolean, widthOf: Width): Heads {
  const wide = Math.max(...words.map(widthOf));
  const marks = words.map((text, k) => ({ at: k + 0.5, text }));
  if (!isAcross) return { marks, tilted: false, deep: wide + 8, past: 0 };
  if (wide <= cell - 4) return { marks, tilted: false, deep: HEAD + 6, past: 0 };
  const lean = wide * Math.SQRT1_2;
  return { marks, tilted: true, deep: lean + HEAD, past: Math.max(0, lean - cell / 2) };
}

/** What a quantity is worth along a side: at every cell, or at round numbers if there are many. */
export function headsOf(side: Side, cell: number, isAcross: boolean, write: (x: number) => string, widthOf: Width): Heads {
  const { name, values, ends } = side;
  const all = Array.from(values, (x, k) => ({ at: k + 0.5, text: write(x) }));
  const wide = (marks: readonly Mark[]) => Math.max(0, ...marks.map(({ text }) => widthOf(text)));
  const room = isAcross ? wide(all) + 8 : HEAD + 4;
  const marks = room <= cell ? all : ends ? atRound(ends, values.length, (room / cell) * 1.4) : someOf(all, values, room / cell);
  return { marks, tilted: false, name, deep: isAcross ? HEAD + 7 : wide(marks) + 8, past: NAME_ROOM };
}

/** Round numbers where they are, whether there is a value or not. `least` is in cells. */
function atRound([from, to]: readonly [number, number], n: number, least: number): Mark[] {
  const [low, high] = [Math.min(from, to), Math.max(from, to)];
  const isTurn = [low, high].every((x) => Math.abs((2 * x) / Math.PI - Math.round((2 * x) / Math.PI)) < 1e-3);
  const { major, write } = ticksFor(low, high * (1 + 1e-9), (least * (high - low)) / n, isTurn ? 'pi' : 'plain');
  return major.map((x) => ({ at: ((x - from) / (to - from)) * n, text: write(x) }));
}

const STEPS = [1, 2, 5];

/** Some of the values of something that is counted: 5, 10, 15 … */
function someOf(all: readonly Mark[], values: ArrayLike<number>, least: number): Mark[] {
  const step = Math.abs(values[1] - values[0]);
  let every = 1;
  for (let k = 0; every < least; k++) every = STEPS[k % 3] * 10 ** Math.floor(k / 3);
  const isRound = (x: number) => Math.abs(x / (step * every) - Math.round(x / (step * every))) < 1e-6;
  const round = all.filter((_, k) => isRound(values[k]));
  // fewer than `every` of them, with nothing round among them
  return round.length ? round : all.filter((_, k) => k % every === 0);
}
