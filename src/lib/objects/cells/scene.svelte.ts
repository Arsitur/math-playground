import { live } from '../../board/current.svelte';
import type { CellsObject, MathRow, Point } from '../../board/types';
import { fontOf } from '../../draw/shapes';
import { nameLatex } from '../../math/parse';
import type { Tune } from '../../math/world-types';
import { ruler } from '../../ui/math/measure.svelte';
import { numberText } from '../../ui/math/numbers';
import type { Part } from '../../math/world-types';
import { TOO_LONG, whyNot } from '../given';
import { mainPart } from '../inputs';
import { Later, type Found } from '../later.svelte';
import { shownBy, type Shown } from '../rows/shown';
import { gridOf, isAsked, rowsOf, type Grid, type RowOf } from './grids';
import { HEAD, headsFrom, headsOf, type Heads } from './heads';
import { arrange, cellAt, cellsFor, type Layout, type Piece } from './layout';
import { literalIn, type Literal } from './literal';
import { productOf, sourcesOf, usesOf, type Product, type Stripe } from './products';
import { alike, textsFor, type Texts } from './texts';
import { toneOf, type Tone } from './tones';

/** One line of math and the numbers in it. */
export interface Item {
  row: MathRow;
  what: Shown;
  /** What its entries are called: `A`. Null when it has no name. */
  name: string | null;
  /** What stands above it (LaTeX), and in letters of which size. */
  caption: string;
  size: number;
  grid: Grid | null;
  /** It is being worked out. The numbers are those from before, if there are any. */
  isLate: boolean;
  /** Why there are no numbers, for the person who wrote it. */
  problem: string | null;
  /** Its numbers are written out, and can be changed one by one. */
  literal: Literal | null;
}

/** One cell of one of the grids. */
export interface Place {
  at: number;
  r: number;
  c: number;
}

const CAPTION = 20;
const LONGEST = 280;
/** What is said where numbers should be. */
const WORDS = { w: 190, h: 60 };
/** The scale of colours below a grid that does not show its numbers. */
export const LEGEND = 24;

const none = (): Item[] => [];

/** What is in a picture of matrices. Follows the object and the math in it. */
export class Scene {
  readonly #object: () => CellsObject;
  readonly #later: Later;

  /** `isPatient`: somebody has asked for it, and waits until all of it is there. */
  constructor(object: () => CellsObject, isPatient = false) {
    this.#object = object;
    this.#later = new Later(isPatient);
  }

  /** Nobody looks at it any more. */
  stop(): void {
    this.#later.stop();
  }

  // each part on its own: moving it over the board must not work anything out again
  readonly #rows = $derived.by(() => this.#object().rows);
  readonly #labels = $derived.by(() => this.#object().labels);
  readonly #numbers = $derived.by(() => this.#object().numbers);
  readonly #scale = $derived.by(() => this.#object().scale);
  readonly #same = $derived.by(() => this.#object().same);
  readonly zoom = $derived.by(() => this.#object().zoom);

  readonly items = $derived.by(() =>
    this.#later.open(live.moving, () =>
      this.#rows.reduce((all, row) => {
        const item = itemOf(row, (part) => this.#gridOf(row.id, part));
        return item ? [...all, item] : all;
      }, none())
    )
  );
  /** Rows and columns of each, 0 where there is nothing. */
  readonly sizes = $derived.by(() =>
    this.items.map(({ grid }) => ({ rows: grid?.rows ?? 0, cols: grid?.cols ?? 0 }))
  );
  readonly #cells = $derived.by(() => cellsFor(this.sizes));

  /** What the colours of each stand for. */
  readonly tones = $derived.by((): Tone[] => {
    const grids = this.items.map(({ grid }) => grid);
    const there = grids.filter((grid) => grid !== null);
    const one = this.#same ? toneOf(there, this.#scale) : null;
    return grids.map((grid) => one ?? toneOf(grid ? [grid] : [], this.#scale));
  });

  readonly texts = $derived.by((): (Texts | null)[] =>
    alike(this.items.map(({ grid }, i) => (this.#numbers && grid && !grid.yes ? textsFor(grid, this.#cells[i]) : null)))
  );

  readonly heads = $derived.by(() =>
    this.items.map(({ grid }, i) => {
      if (!grid) return { down: null, across: null };
      const { w, h } = this.#cells[i];
      return {
        down: this.#headsAlong(grid, 'rows', h),
        across: this.#headsAlong(grid, 'cols', w)
      };
    })
  );

  /** Everything where it stands, in units of an object that nobody has made larger. */
  readonly layout = $derived.by((): Layout => arrange(this.items.map((_, i) => this.#piece(i))));

  readonly products = $derived.by((): (Product | null)[] => {
    const grids = this.items.map(({ grid }) => grid);
    return this.items.map(({ row }, i) => productOf(live.factors(row.id), grids, i));
  });

  /** Whether there is a scale of colours to explain below it. */
  hasLegend(i: number): boolean {
    const { grid } = this.items[i];
    return grid !== null && !grid.yes && !this.texts[i] && grid.d.length > 1;
  }

  #gridOf(id: string, part: Part): Found<Grid | string> {
    if (!isAsked(part)) return { is: 'there', value: gridOf(part) };
    const f = live.ask(id, part.axes.map(({ name }) => name));
    if (f === 'later') return this.#later.wait(id);
    if (!f) return { is: 'there', value: gridOf(part) };
    let row = rows.get(f);
    if (!row) rows.set(f, (row = rowsOf(part, f)));
    const own = row;
    return this.#later.find(id, [f], (ask) => gridOf(part, ask(own)));
  }

  #headsAlong(grid: Grid, way: 'rows' | 'cols', cell: number): Heads | null {
    const isAcross = way === 'cols';
    const words = this.#labels?.[way];
    if (words?.length && words.length === grid[way]) return headsFrom(words, cell, isAcross, widthOf);
    const side = isAcross ? grid.across : grid.down;
    return side ? headsOf(side, cell, isAcross, (x) => numberText(x, 3), widthOf) : null;
  }

  #piece(i: number): Piece {
    const { grid, caption, size } = this.items[i];
    const { rows, cols } = this.sizes[i];
    const { down, across } = this.heads[i];
    return {
      rows,
      cols,
      words: grid ? undefined : WORDS,
      caption: ruler.sizeOf(caption, size),
      room: {
        left: down?.deep ?? 0,
        top: across?.deep ?? 0,
        right: across?.past ?? 0,
        bottom: Math.max(down?.past ?? 0, this.hasLegend(i) ? LEGEND : 0)
      }
    };
  }

  // ——— what somebody looks at ———

  /** Pointed at. */
  pointed = $state.raw<Place | null>(null);
  /** Chosen with a click or the arrow keys, while somebody is inside. */
  chosen = $state.raw<Place | null>(null);

  /** The cell all this is about right now. It may have gone, if the matrix got smaller. */
  readonly focus = $derived.by((): Place | null => {
    const place = this.pointed ?? this.chosen;
    return place && this.has(place) ? place : null;
  });

  /** Rows and columns that have to do with it: what it is made of, or what it goes into. */
  readonly stripes = $derived.by((): Stripe[] => {
    const { focus, products } = this;
    if (!focus) return [];
    const { at, r, c } = focus;
    const own = products[at];
    if (own) return sourcesOf(own, r, c);
    return products.flatMap((product, i) => (product ? usesOf(product, i, at, r, c) : []));
  });

  has({ at, r, c }: Place): boolean {
    const size = this.sizes[at];
    return size !== undefined && r >= 0 && c >= 0 && r < size.rows && c < size.cols;
  }

  /** The cell at a place, in units of the layout. */
  cellAt(place: Point): Place | null {
    return cellAt(this.layout.spots, this.sizes, place);
  }

  /** The number behind a cell, when it is written somewhere and can be changed by dragging. */
  tuneOf({ at, r, c }: Place): Tune | null {
    const { literal, what } = this.items[at];
    const span = literal?.spans[r]?.[c];
    if (!literal || !span) return null;
    const text = literal.cells[r][c];
    if (/^[-−]?\s*\d*\.?\d+$/.test(text)) {
      return { line: what.id, at: span, value: Number(text.replace(/\s/g, '').replace('−', '-')) };
    }
    const token = live.tokens(what.id).find((t) => t.at[0] === span[0] && t.at[1] === span[1]);
    if (token?.k !== 'name' || !token.ref) return null;
    return live.read(token.ref).parts.find((part) => part.tune)?.tune ?? null;
  }
}

/** The answers of equations, row by row. Whoever asks for the same ones finds them in the memory. */
const rows = new WeakMap<object, RowOf>();

function itemOf(row: MathRow, find: (part: Part) => Found<Grid | string>): Item | null {
  const reading = live.read(row.id);
  const { state } = reading;
  if (state === 'empty') return null;
  const what = shownBy(row);
  const part = mainPart(reading);
  const name = part?.name ?? null;
  const caption = name && part?.kind !== 'claim' ? headOf(name, part?.params) : what.src;
  const wide = ruler.sizeOf(caption, CAPTION).w;
  const size = wide > LONGEST ? Math.max(11, (CAPTION * LONGEST) / wide) : CAPTION;
  const about = { row, what, name, caption, size, grid: null, isLate: false, problem: null, literal: null };
  if (state !== 'ok' || (!part && !reading.late)) {
    return { ...about, problem: whyNot(reading, '', 'There are no numbers in this to show.') };
  }
  const { is, value: found }: Found<Grid | string> = part ? find(part) : { is: 'soon' };
  if (is === 'never') return { ...about, problem: TOO_LONG };
  const isLate = is === 'soon' || reading.late === true;
  if (typeof found !== 'object') return { ...about, isLate, problem: (!isLate && found) || null };
  const literal = literalIn(what.src);
  const fits = literal && literal.cells.length === found.rows && literal.cells[0].length === found.cols;
  return { ...about, isLate, grid: found, literal: fits ? literal : null };
}

const headOf = (name: string, params: readonly string[] = []): string =>
  nameLatex(name) + (params.length ? `(${params.map(nameLatex).join(', ')})` : '');

// ——— the width of words ———

let tape: CanvasRenderingContext2D | null = null;

function widthOf(text: string): number {
  tape ??= document.createElement('canvas').getContext('2d')!;
  tape.font = fontOf(HEAD);
  return tape.measureText(text).width;
}
