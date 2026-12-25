import { SvelteMap } from 'svelte/reactivity';
import { board, live } from '../../board/current.svelte';
import type { Color, MathRow, PlaneObject } from '../../board/types';
import { ticksOf, type AxesLook } from '../../draw/axes';
import { Frame } from '../../draw/frame';
import type { Brush, Ctx, Near, Picture } from '../../draw/picture';
import { brushFor, chosen, paintPlane, pictureOf } from '../../draw/plane';
import { best, sightOf, type Sight } from '../../draw/sight';
import { ticksFor } from '../../draw/ticks';
import type { Grip, View } from '../../math/world-types';
import { theme } from '../../theme/theme.svelte';
import { written } from '../show';
import { windowOf } from './window';

/** One thing on a plane, ready to be painted. */
export interface Drawn {
  row: MathRow;
  color: Color;
  /** What its line is called, when it has a name. */
  name?: string;
  view: View;
  picture: Picture;
  brush: Brush;
}

/** What somebody points at. */
export interface Hit {
  drawn: Drawn;
  near: Near;
}

/** A point whose coordinates are numbers that somebody wrote, so it can be dragged. */
export interface Held {
  key: string;
  row: string;
  /** Which of the points of that row. */
  i: number;
  at: readonly [u: number, v: number];
  x?: Grip;
  y?: Grip;
  /** Nothing is drawn there: it is the corner of something, or its middle. */
  part?: true;
  color: Color;
}

interface Made {
  frame: Frame;
  /** Everything else it depends on. */
  key: string;
  quick: boolean;
  picture: Picture;
}

/** No finer than this many places on a plane, however close somebody looks (square root). */
const FINEST = 1100;

/** The planes that are on the page now, by their objects. Their panels ask them what can be seen. */
export const scenes = new SvelteMap<string, Scene>();

/** What is on a plane and where. Follows the plane, the math on it and the theme. */
export class Scene {
  readonly #plane: () => PlaneObject;
  /** Pictures are kept for as long as what they show stays the same. */
  readonly #made = new WeakMap<View, Made>();

  /** How far maps have moved the plane, from 0 to 1. */
  progress = $state(1);
  /** The point that is being dragged. */
  held = $state<string | null>(null);

  constructor(plane: () => PlaneObject) {
    this.#plane = plane;
  }

  // each part on its own: moving the plane over the board must not work anything out again
  readonly #w = $derived.by(() => this.#plane().w);
  readonly #h = $derived.by(() => this.#plane().h);
  readonly #view = $derived.by(() => this.#plane().view);
  readonly #even = $derived.by(() => this.#plane().even);
  readonly #rows = $derived.by(() => this.#plane().rows);
  readonly #names = $derived.by(() => this.#plane().names);
  readonly #grid = $derived.by(() => this.#plane().grid);
  readonly #axes = $derived.by(() => this.#plane().axes);
  readonly #ticks = $derived.by(() => this.#plane().ticks);

  readonly look = $derived.by((): AxesLook => {
    return { names: this.#names, grid: this.#grid, axes: this.#axes, ticks: this.#ticks };
  });

  /** In steps, so that a slightly different zoom does not work everything out again. */
  readonly #grain = $derived.by(() => {
    const pixel = 2 ** Math.ceil(Math.log2(1 / board.camera.rest) - 0.2);
    const finest = Math.sqrt(this.#w * this.#h) / FINEST;
    return Math.min(4, Math.max(pixel, finest));
  });

  readonly frame = $derived.by(() => {
    const [w, h] = [Math.max(1, this.#w), Math.max(1, this.#h)];
    return new Frame(windowOf({ view: this.#view, w, h, even: this.#even }), w, h, this.#grain);
  });

  /** Everything there is to paint, back to front. */
  readonly drawn = $derived.by((): Drawn[] => {
    const all = this.#rows.flatMap((row) => (row.hidden ? [] : this.#draw(row)));
    const edges = all.filter(({ view }) => view.edge);
    return edges.length ? [...edges, ...all.filter(({ view }) => !view.edge)] : all;
  });

  /** There is a map on it, which can be played. */
  readonly moves = $derived(this.drawn.some(({ view }) => view.k === 'map'));

  /** How many maps act one after the other, in the longest product on it. */
  readonly steps = $derived(
    Math.max(1, ...this.drawn.map(({ view }) => (view.k === 'map' ? (view.steps?.length ?? 1) : 1)))
  );

  /** What can be dragged on it. */
  readonly points = $derived.by((): Held[] =>
    this.#rows
      .filter((row) => !row.hidden)
      .flatMap((row) =>
        live.handles(row.id).flatMap(({ at: [u, v, more], x, y, part }, i) => {
          // what has a third coordinate is not on this plane
          if (more !== undefined || !Number.isFinite(u + v)) return [];
          return [{ key: `${row.id} ${i}`, row: row.id, i, at: [u, v] as const, x, y, part, color: colorOf(row) }];
        })
      )
  );

  readonly paint = (ctx: Ctx): void => {
    paintPlane(ctx, this.frame, this.look, theme.colors, this.drawn);
  };

  /** What can be seen of a row. Undefined when there is nothing to draw, or when it is hidden. */
  sight(row: string): Sight | undefined {
    const own = this.drawn.filter((drawn) => drawn.row.id === row);
    return best(own.map(({ view, picture }) => sightOf(view, picture, this.frame, this.#names[1])));
  }

  /**
   * What is closest to a place, no further away than `reach`. What is everywhere, like a field,
   * only counts where nothing else is.
   */
  near(x: number, y: number, reach: number): Hit | null {
    let best: Hit | null = null;
    for (const drawn of this.drawn) {
      const near = drawn.picture.near?.(x, y);
      if (!near || (near.off > reach && near.off !== Infinity)) continue;
      if (!best || near.off <= best.near.off) best = { drawn, near };
    }
    return best && { ...best, near: this.#rounded(best) };
  }

  /** A curve at a round number close by: nobody wants to know what happens at 1.98374. */
  #rounded({ drawn: { picture, view }, near }: Hit): Near {
    if (view.k !== 'curve' || !picture.over) return near;
    const [[name, u], [value]] = near.says;
    return this.at(picture, this.round(u, 'x'), [name, value]) ?? near;
  }

  /**
   * The number that somebody means who points at `u` on an axis: the number of a grid line when it
   * is close, and otherwise as many digits as one can point at.
   */
  round(u: number, axis: 'x' | 'y', { step = 0.9, reach = 4 } = {}): number {
    const { frame } = this;
    const k = (axis === 'x' ? frame.kx : frame.ky) * board.camera.z;
    const { major, minor } = ticksOf(frame, this.look)[axis === 'x' ? 0 : 1];
    const line = (all: readonly number[], far: number) => all.find((t) => Math.abs(t - u) * k <= far);
    const near = line(major, reach) ?? line(minor, reach / 2);
    if (near !== undefined) return near;
    const digits = ticksFor(0, 1, step / k).step;
    return Number((Math.round(u / digits) * digits).toPrecision(12)) + 0;
  }

  /** The place of a curve over a number on the first axis. */
  at(picture: Picture, u: number, [name, value]: readonly [string, string]): Near | null {
    const v = picture.over?.(u) ?? NaN;
    if (!Number.isFinite(v)) return null;
    const says = [
      [name, u],
      [value, v]
    ] as const;
    return { x: this.frame.x(u), y: this.frame.y(v), off: 0, says };
  }

  #draw(row: MathRow): Drawn[] {
    const names = this.#names;
    const views = chosen(live.view(row.id, names), row.as);
    if (!views.length) return [];
    const name = live.read(row.id).parts.find((part) => part.name)?.name;
    const color = colorOf(row);
    const { width, opacity, chosen: isChosen } = row;
    return views.map((view) => ({
      row,
      color,
      name,
      view,
      picture: this.#picture(view, name, row.as),
      brush: brushFor(theme.colors, color, { width, opacity, isChosen }, view.member)
    }));
  }

  #picture(view: View, name: string | undefined, as: MathRow['as']): Picture {
    const { frame } = this;
    const names = this.#names;
    const progress = view.k === 'map' ? this.progress : 1;
    const quick = live.moving;
    const key = [name, as, progress, ...names].join();
    const known = this.#made.get(view);
    if (known?.frame === frame && known.key === key && (quick || !known.quick)) return known.picture;
    const picture = pictureOf(view, { frame, names, name, as, progress, quick });
    this.#made.set(view, { frame, key, quick, picture });
    return picture;
  }
}

/** Chosen here, or else where the line is written, or else the one it was given here. */
export function colorOf(row: MathRow): Color {
  if (row.chosen && row.color) return row.color;
  const color = row.ref === undefined ? undefined : (written(row.ref)?.line.color as Color);
  return color ?? row.color ?? 'blue';
}
