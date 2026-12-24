import { live } from '../../board/current.svelte';
import type { MathRow, TableObject } from '../../board/types';
import { recognizeWithin } from '../../math/discover';
import { nameLatex } from '../../math/parse';
import type { Value } from '../../math/value';
import { widthOf } from '../../ui/math/numbers';
import { givenBy, whyNot } from '../given';
import { mainPart } from '../inputs';
import type { OwnLine } from '../registry';
import { linesOf } from '../rows/rows';
import { shownBy, type Shown } from '../rows/shown';
import { cellsOf, changesOf, FEWEST, noiseOf, splitText, type Cell, type Result } from './cells';
import { endOf, wayOf, type End } from './settle';
import { isCounting, textOf } from './values';

/** One question for all the values: a line of math, and what comes out. */
export interface Column {
  row: MathRow;
  what: Shown;
  /** What it calls its result, when it does: `f`. */
  name: string | null;
  results: readonly Value[];
  cells: readonly Cell[];
  /** From each value to the next. */
  changes: readonly Cell[];
  /** Where its numbers are going. `later`: it will be said when nothing moves any more. */
  end: End | 'later' | null;
  /** Why there is nothing in it, for the person who wrote it. */
  problem: string | null;
}

/** Room for the numbers of a column, before and after the decimal point (em). */
export interface Room {
  before: number;
  after: number;
}

/** Working out what is only rounding may take so long for a column (ms). */
const PATIENCE = 24;
/** While numbers move, only what takes no longer than this (ms) is worked out again. */
const QUICK = 4;

/** Only asks what the name of the first column means from where the table is. */
const inputLine = (id: string) => `${id}:at`;

/** Everything the board has to know about: the rows, and one that only looks up a name. */
export const ownLines = ({ id, name, rows }: TableObject): OwnLine[] => [
  ...linesOf(rows),
  { id: inputLine(id), src: nameLatex(name), order: rows.length }
];

/** What is in a table. Follows the object and the math in it. */
export class Scene {
  readonly #object: () => TableObject;
  /** How long it took to find out where a column goes, and whether it goes somewhere. */
  readonly #ends = new Map<string, { time: number; isThere: boolean }>();

  constructor(object: () => TableObject) {
    this.#object = object;
  }

  // each part on its own: moving the table over the board must not work anything out again
  readonly #id = $derived.by(() => this.#object().id);
  readonly name = $derived.by(() => this.#object().name);
  readonly values = $derived.by(() => this.#object().values);
  readonly #typed = $derived.by(() => this.#object().typed);
  readonly #rows = $derived.by(() => this.#object().rows);

  /** The number on the board that the first column is about. */
  readonly given = $derived.by(() => givenBy(this.name, this.#rows, inputLine(this.#id)));
  /** The row that is about how things are now. -1: none of them. */
  readonly present = $derived.by((): number => {
    const { value } = this.given;
    if (value === undefined) return -1;
    return this.values.findIndex((x) => Math.abs(x - value) <= 1e-9 * Math.abs(value));
  });

  /** The first column as it is read. */
  readonly inputs = $derived.by(() => this.values.map((x) => splitText(textOf(x, this.#typed))));
  /** Where the first column goes. */
  readonly way = $derived.by(() => wayOf(this.values));
  /** The same as one reads it. */
  readonly goal = $derived.by((): string => {
    const { to, from } = this.way ?? { to: 0, from: 0 };
    if (to === 'far') return from < 0 ? '−∞' : '∞';
    return recognizeWithin(to, 1e-8)?.text ?? textOf(to, this.#typed);
  });

  readonly columns = $derived.by((): Column[] => this.#rows.map((row) => this.#column(row)));
  /** Somebody can see where something goes, so there is a row to say it in. */
  readonly hasEnds = $derived(this.way !== null && this.columns.some(({ end }) => end !== null));

  #column(row: MathRow): Column {
    const { name: input, values } = this;
    const reading = live.read(row.id);
    const { name = null, params = [] } = mainPart(reading) ?? {};
    // a function is one whatever its input is called
    const asked = live.ask(row.id, params.length === 1 ? params : [input]);
    const f = (x: number): number => {
      const y = asked?.(x);
      return typeof y === 'number' ? y : NaN;
    };
    const results = values.map((x): Value => {
      const y = asked?.(x) ?? NaN;
      return y === Infinity || y === -Infinity ? atPole(f, x, y) : y;
    });
    const about = { row, what: shownBy(row), name, results };
    const isNothing = results.every((y) => typeof y === 'number' && Number.isNaN(y));
    if (!asked || (isNothing && reading.state === 'error')) {
      const problem = whyNot(reading, input, 'There are no values to show for this.');
      return { ...about, cells: [], changes: [], end: null, problem };
    }

    const end = this.#end(row.id, f, results);
    const { moving } = live;
    // a sequence has nothing between its members to compare them with, and a sum jumps whenever
    // there is room for one more piece
    const hasGaps = isCounting(input) || cutBy(row.id, input) !== undefined;
    const started = performance.now();
    const measured = results.map((value, i): Result => {
      const isRough = moving || hasGaps || performance.now() - started > PATIENCE;
      return { value, noise: isRough || typeof value !== 'number' ? 0 : noiseOf(f, values[i]) };
    });
    const goal = end && end !== 'later' ? end.value : undefined;
    return {
      ...about,
      cells: cellsOf(measured, goal, moving ? FEWEST : undefined),
      changes: changesOf(measured),
      end,
      problem: null
    };
  }

  #end(id: string, f: (x: number) => number, results: readonly Value[]): Column['end'] {
    const { values, name } = this;
    const ys = results.map((y) => (typeof y === 'number' ? y : NaN));
    if (!this.way || !ys.some(Number.isFinite)) return null;
    const before = this.#ends.get(id);
    if (live.moving && before && before.time > QUICK) return before.isThere ? 'later' : null;
    const started = performance.now();
    const along = cutBy(id, name);
    const pieces = along ? (step: number) => along / Math.abs(step) : undefined;
    const end = endOf(f, values, ys, pieces);
    this.#ends.set(id, { time: performance.now() - started, isThere: end !== null });
    return end;
  }
}

/** `1/x` is not infinite at 0: it goes both ways. `1/x²` is, in the end. */
function atPole(f: (x: number) => number, x: number, y: number): number {
  const near = 1e-7 * Math.max(1, Math.abs(x));
  const [before, after] = [f(x - near), f(x + near)];
  return before * after < 0 ? NaN : y;
}

/** The length that a step cuts into pieces: `dx`, for a line that adds up over `x`. */
export function cutBy(line: string, step: string): number | undefined {
  const name = /^d(.+)$/.exec(step)?.[1];
  const range = name && live.runs(line, name);
  return range ? Math.abs(range[1] - range[0]) : undefined;
}

/** What the numbers of a column take, so that their points stand under one another. */
export function roomFor(cells: readonly Cell[]): Room {
  const numbers = cells.filter((cell) => cell.k === 'number');
  return {
    before: Math.max(0, ...numbers.map(({ whole }) => widthOf(whole))),
    after: Math.max(0, ...numbers.map(({ rest }) => widthOf(rest)))
  };
}
