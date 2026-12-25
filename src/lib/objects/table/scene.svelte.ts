import { live } from '../../board/current.svelte';
import type { MathRow, TableObject } from '../../board/types';
import { recognizeWithin } from '../../math/discover';
import { nameLatex } from '../../math/parse';
import type { Value } from '../../math/value';
import { widthOf } from '../../ui/math/numbers';
import { givenBy, TOO_LONG, whyNot } from '../given';
import { mainPart } from '../inputs';
import { SLOW } from '../easel';
import { Later, paceOf, type Ask, type Found } from '../later.svelte';
import type { OwnLine } from '../registry';
import { linesOf } from '../rows/rows';
import { shownBy, type Shown } from '../rows/shown';
import { cellsOf, changesOf, FEWEST, noisesOf, splitText, type Cell, type Result } from './cells';
import { endOf, wayOf, type End } from './settle';
import { isCounting, textOf } from './values';

/** One question for all the values: a line of math, and what comes out. */
export interface Column {
  row: MathRow;
  what: Shown;
  /** What it calls its result, when it does: `f`. */
  name: string | null;
  results: readonly Result[];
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

/** Where a column goes is only worked out again while numbers move when it takes no longer (ms). */
const QUICK = 4;
/** How far off results are is only worked out when one of them takes no longer than this (ms). */
const CHEAP = 4;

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
  readonly #later: Later;

  /** `isPatient`: somebody has asked for it, and waits until all of it is there. */
  constructor(object: () => TableObject, isPatient = false) {
    this.#object = object;
    this.#later = new Later(isPatient);
  }

  // each part on its own: moving the table over the board must not work anything out again
  readonly #id = $derived.by(() => this.#object().id);
  readonly name = $derived.by(() => this.#object().name);
  readonly values = $derived.by(() => this.#object().values);
  readonly #typed = $derived.by(() => this.#object().typed);
  readonly #rows = $derived.by(() => this.#object().rows);
  readonly #hasChanges = $derived.by(() => this.#object().changes === true);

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

  readonly columns = $derived.by((): Column[] =>
    this.#later.open(live.moving, () => this.#rows.map((row) => this.#column(row)))
  );
  /** Somebody can see where something goes, so there is a row to say it in. */
  readonly hasEnds = $derived(this.way !== null && this.columns.some(({ end }) => end !== null));

  /** Nobody looks at it any more. */
  stop(): void {
    this.#later.stop();
  }

  #column(row: MathRow): Column {
    const { name: input, values } = this;
    const reading = live.read(row.id);
    const { name = null, params = [] } = mainPart(reading) ?? {};
    // a function is one whatever its input is called
    const f = live.ask(row.id, params.length === 1 ? params : [input]);
    const found = values.map((x) => this.#valueAt(row.id, f, x));
    const about = { row, what: shownBy(row), name };
    const nothing = { ...about, results: found.map(resultOf), cells: [], changes: [], end: null };
    const isNothing = found.every(({ value }) => typeof value === 'number' && Number.isNaN(value));
    if (!f || (isNothing && reading.state === 'error')) {
      return { ...nothing, problem: whyNot(reading, input, 'There are no values to show for this.') };
    }
    if (found.length && found.every(({ is }) => is === 'never')) return { ...nothing, problem: TOO_LONG };

    const { moving } = live;
    const isDone = found.every(({ is }) => is !== 'soon');
    const noises = this.#noises(row.id, f, found);
    const results = found.map((one, i): Result => ({ ...resultOf(one), noise: noises[i] ?? 0 }));
    const end = this.#end(row.id, f, results);
    const goal = end && end !== 'later' ? end.value : undefined;
    const changes = `${row.id} changes`;
    const all = results.flatMap(({ value, noise, is }) => [value, noise, is]);
    return {
      ...about,
      results,
      cells: cellsOf(results, goal, moving ? FEWEST : undefined),
      // between a new one and one from before there is nothing to be said
      changes: this.#hasChanges
        ? old(isDone ? this.#later.find(changes, all, () => changesOf(results)) : this.#later.wait(changes))
        : [],
      end,
      problem: null
    };
  }

  #valueAt(id: string, f: Asked, x: number): Found<Value> {
    const key = `${id} at ${x}`;
    if (f === 'later') return this.#later.wait(key);
    if (!f) return { is: 'there', value: NaN };
    const find = (ask: Ask): Value => {
      const asked = ask(f);
      const y = asked(x);
      return y === Infinity || y === -Infinity ? atPole((x) => numberIn(asked(x)), x, y) : y;
    };
    return this.#later.find(key, [f, x], find, SLOW);
  }

  /** How far off the numbers may be. Nobody looks at the last digits while they move. */
  #noises(id: string, f: Asked, found: readonly Found<Value>[]): readonly number[] {
    const { name, values } = this;
    // a sequence has nothing between its members to compare them with, and a sum jumps whenever
    // there is room for one more piece
    const hasGaps = isCounting(name) || cutBy(id, name) !== undefined;
    const isThere = found.every(({ is }) => is === 'there') && found.some(({ value }) => typeof value === 'number');
    if (live.moving || hasGaps || !isThere || typeof f !== 'function' || paceOf(f) > CHEAP) return [];
    const find = () => noisesOf((x) => numberIn(f(x)), values);
    return this.#later.find(`${id} noise`, [f, values.join()], find).value ?? [];
  }

  #end(id: string, f: Asked, results: readonly Result[]): Column['end'] {
    const { values, name } = this;
    const key = `${id} end`;
    const ys = results.map(({ value }) => numberIn(value));
    if (!this.way || !ys.some(Number.isFinite)) return null;
    let found: Found<End | null>;
    if (typeof f !== 'function' || results.some(({ is }) => is)) found = this.#later.wait(key);
    else {
      const along = cutBy(id, name);
      const pieces = along ? (step: number) => along / Math.abs(step) : undefined;
      const find = (ask: Ask) => {
        const asked = ask(f, NaN);
        return endOf((x) => numberIn(asked(x)), values, ys, pieces);
      };
      found = this.#later.find(key, [f, along, values.join()], find, QUICK);
    }
    if (found.is === 'soon') return found.value ? 'later' : null;
    return found.value ?? null;
  }
}

type Asked = ReturnType<typeof live.ask>;

const numberIn = (value: Value | undefined): number => (typeof value === 'number' ? value : NaN);

const resultOf = ({ is, value }: Found<Value>): Result => ({ value, noise: 0, ...(is !== 'there' && { is }) });

/** Cells as they are, or pale as they were before. */
const old = ({ is, value = [] }: Found<Cell[]>): Cell[] =>
  is === 'there' ? value : value.map((cell) => ({ ...cell, isOld: true }));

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
