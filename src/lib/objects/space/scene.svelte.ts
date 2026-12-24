import { board, live } from '../../board/current.svelte';
import type { Color, MathRow, SpaceObject } from '../../board/types';
import { mix } from '../../draw/colors';
import type { Ctx } from '../../draw/picture';
import { brushFor } from '../../draw/plane';
import { paintText } from '../../draw/shapes';
import type { View, ViewOf } from '../../math/world-types';
import { theme } from '../../theme/theme.svelte';
import { colorOf } from '../plane/scene.svelte';
import { axesOf, floorGrid, NAME, NUMBER } from './axes';
import type { Bundle, Ink, Shot } from './card/painter';
import { Lens, Room } from './lens';
import { shownOf } from './looks';
import { pack, Pen, type Piece } from './model';
import { pieceOf } from './pieces';
import type { Setting } from './setting';
import { stage } from './stage.svelte';

/** One thing in a space, ready to be painted. */
export interface Drawn {
  row: MathRow;
  color: Color;
  /** What its line is called, when it has a name. */
  name?: string;
  view: View;
  piece: Piece;
}

interface Made {
  /** Everything it depends on. */
  key: string;
  room: Room;
  ground: Setting['ground'];
  quick: boolean;
  piece: Piece;
}

/** Into how many pieces a surface is cut along each side, at rest and while something moves. */
const FINE = 128;
const ROUGH = 60;

/** What is in a space, and how it looks from where it is seen. */
export class Scene {
  readonly #space: () => SpaceObject;
  readonly #made = new WeakMap<View, Made>();
  #bundle: Bundle | null = null;

  /** How far maps have moved space, from 0 to 1. */
  progress = $state(1);

  constructor(space: () => SpaceObject) {
    this.#space = space;
  }

  // each part on its own: moving the space over the board must not work anything out again
  readonly #w = $derived.by(() => this.#space().w);
  readonly #h = $derived.by(() => this.#space().h);
  readonly #range = $derived.by(() => this.#space().range);
  readonly #even = $derived.by(() => this.#space().even);
  readonly #rows = $derived.by(() => this.#space().rows);
  readonly #names = $derived.by(() => this.#space().names);
  readonly #eye = $derived.by(() => this.#space().eye);
  readonly #grid = $derived.by(() => this.#space().grid);

  readonly room = $derived.by(() => new Room(this.#range, this.#even));
  readonly lens = $derived.by(
    () => new Lens(this.room, this.#eye, Math.max(1, this.#w), Math.max(1, this.#h))
  );

  /** What every row shows, before it is worked out. */
  readonly #shown = $derived.by(() =>
    this.#rows.flatMap((row) => {
      if (row.hidden) return [];
      const views = shownOf(live.view(row.id, this.#names), row.as);
      return views.length ? [{ row, views }] : [];
    })
  );

  /** The one surface over the floor, when there is only one. */
  readonly #ground = $derived.by(() => {
    const heights = this.#shown
      .flatMap(({ views }) => views)
      .filter((view): view is ViewOf<'height'> => view.k === 'height');
    return heights.length === 1 ? heights[0].f : null;
  });

  readonly drawn = $derived.by((): Drawn[] => {
    const surfaces = this.#shown
      .flatMap(({ views }) => views)
      .filter(({ k }) => k === 'height' || k === 'sheet').length;
    return this.#shown.flatMap(({ row, views }) => {
      const color = colorOf(row);
      const name = live.read(row.id).parts.find((part) => part.name)?.name;
      return views.map((view) => ({
        row,
        color,
        name,
        view,
        piece: this.#piece(view, row, color, Math.max(1, surfaces))
      }));
    });
  });

  readonly #axes = $derived.by((): Piece => {
    const { colors } = theme;
    const pen = new Pen();
    const ink = pack(mix(colors.paper, colors.ink, 0.82));
    const { lines, marks } = this.#words;
    for (const [from, to] of lines) pen.free(from, to, { ink, width: 1.5, tip: 9 });
    for (const [from, to] of marks) pen.free(from, to, { ink, width: 1.25 });
    return pen.piece;
  });

  readonly #words = $derived.by(() =>
    axesOf(this.lens, this.#names, (text, isName) => widthOf(text, isName))
  );

  readonly #pieces = $derived.by(() => [this.#axes, ...this.drawn.map(({ piece }) => piece)]);

  readonly paint = (ctx: Ctx): void => {
    const { colors } = theme;
    ctx.fillStyle = colors.paper;
    ctx.fillRect(0, 0, this.lens.w, this.lens.h);
    const { painter } = stage;
    if (!painter || stage.turn < 0) return;
    this.#bundle ??= painter.open();
    this.#bundle.hold(this.#pieces);
    this.#bundle.paint(ctx as CanvasRenderingContext2D, this.#shot(ctx));
    for (const { text, x, y, isName } of this.#words.words) {
      const color = isName ? colors.ink : colors.muted;
      paintText(ctx, text, x, y, { colors, color }, { size: isName ? NAME : NUMBER, italic: isName });
    }
  };

  /** Gives back what the card holds for it. */
  free(): void {
    this.#bundle?.free();
    this.#bundle = null;
  }

  /** The part of the picture that belongs on this canvas: all of it, unless it is very large. */
  #shot(ctx: Ctx): Shot {
    const { colors } = theme;
    const { a, d, e, f } = ctx.getTransform();
    const { width, height } = ctx.canvas;
    const { lens } = this;
    return {
      lens,
      part: { x: -e / a, y: -f / d, w: width / a, h: height / d },
      width,
      height,
      floor: this.#grid
        ? { grid: floorGrid(lens), strong: inkOf(colors.gridStrong), weak: inkOf(colors.grid) }
        : null,
      paper: inkOf(colors.paper),
      thread: inkOf(colors.ink)
    };
  }

  #piece(view: View, row: MathRow, color: Color, surfaces: number): Piece {
    const { room } = this;
    const names = this.#names;
    const quick = live.moving;
    const progress = view.k === 'map' ? this.progress : 1;
    const ground = this.#ground;
    const { width, opacity, chosen, as } = row;
    const key = [color, theme.name, width, opacity, chosen, as, progress, surfaces, ...names].join();
    const known = this.#made.get(view);
    if (
      known?.key === key &&
      known.room === room &&
      known.ground === ground &&
      (quick || !known.quick)
    ) {
      return known.piece;
    }
    const piece = pieceOf(view, {
      room,
      names,
      brush: brushFor(theme.colors, color, { width, opacity, isChosen: chosen }, view.member),
      as,
      progress,
      quick,
      detail: Math.max(20, Math.round((quick ? ROUGH : FINE) / Math.sqrt(surfaces))),
      ground
    });
    this.#made.set(view, { key, room, ground, quick, piece });
    return piece;
  }
}

/** A colour of the theme, `#58c4dd` or `rgb(88 196 221 / 0.3)`, from 0 to 1 each. */
function inkOf(css: string): Ink {
  if (css.startsWith('#')) {
    const n = parseInt(css.slice(1), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1];
  }
  const [r, g, b, a = 1] = (css.match(/[\d.]+/g) ?? []).map(Number);
  return [r / 255, g / 255, b / 255, a];
}

const widths = new Map<string, number>();
let ruler: CanvasRenderingContext2D | null = null;
/** How wide a word is in the font of the board. */
function widthOf(text: string, isName: boolean): number {
  const key = `${isName} ${text}`;
  let width = widths.get(key);
  if (width === undefined) {
    ruler ??= document.createElement('canvas').getContext('2d')!;
    ruler.font = isName ? `italic ${NAME}px KaTeX_Math, "CMU Serif", Georgia, serif` : `${NUMBER}px "CMU Serif", Georgia, serif`;
    width = ruler.measureText(text).width;
    widths.set(key, width);
  }
  return width;
}
