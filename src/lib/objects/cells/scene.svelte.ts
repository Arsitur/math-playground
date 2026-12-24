import { live } from '../../board/current.svelte';
import type { CellsObject, MathRow, Point } from '../../board/types';
import { fontOf } from '../../draw/shapes';
import { nameLatex } from '../../math/parse';
import type { Tune } from '../../math/world-types';
import { ruler } from '../../ui/math/measure.svelte';
import { numberText } from '../../ui/math/numbers';
import { whyNot } from '../given';
import { mainPart } from '../inputs';
import { shownBy, type Shown } from '../rows/shown';
import { gridOf, type Grid } from './grids';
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

  constructor(object: () => CellsObject) {
    this.#object = object;
  }

  // each part on its own: moving it over the board must not work anything out again
  readonly #rows = $derived.by(() => this.#object().rows);
  readonly #labels = $derived.by(() => this.#object().labels);
  readonly #numbers = $derived.by(() => this.#object().numbers);
  readonly #scale = $derived.by(() => this.#object().scale);
  readonly #same = $derived.by(() => this.#object().same);
  readonly zoom = $derived.by(() => this.#object().zoom);

  readonly items = $derived.by(() =>
    this.#rows.reduce((all, row) => {
      const item = itemOf(row);
      return item ? [...all, item] : all;
    }, none())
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

function itemOf(row: MathRow): Item | null {
  const reading = live.read(row.id);
  const { state } = reading;
  if (state === 'empty') return null;
  const what = shownBy(row);
  const part = mainPart(reading);
  const name = part?.name ?? null;
  const caption = name && part?.kind !== 'claim' ? headOf(name, part?.params) : what.src;
  const wide = ruler.sizeOf(caption, CAPTION).w;
  const about = { row, what, name, caption, size: wide > LONGEST ? Math.max(11, (CAPTION * LONGEST) / wide) : CAPTION };
  if (state !== 'ok' || !part) {
    const problem = whyNot(reading, '', 'There are no numbers in this to show.');
    return { ...about, grid: null, problem, literal: null };
  }
  const found = gridOf(part, (names) => live.ask(row.id, names));
  if (typeof found === 'string') return { ...about, grid: null, problem: found, literal: null };
  const literal = literalIn(what.src);
  const fits = literal && literal.cells.length === found.rows && literal.cells[0].length === found.cols;
  return { ...about, grid: found, problem: null, literal: fits ? literal : null };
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
