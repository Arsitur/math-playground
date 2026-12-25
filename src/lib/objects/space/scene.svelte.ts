import { SvelteMap } from 'svelte/reactivity';
import { board, live } from '../../board/current.svelte';
import type { Color, MathRow, Point, SpaceObject } from '../../board/types';
import { mix } from '../../draw/colors';
import type { Ctx } from '../../draw/picture';
import { brushFor } from '../../draw/plane';
import { fontOf } from '../../draw/shapes';
import type { Sight } from '../../draw/sight';
import { ticksFor } from '../../draw/ticks';
import type { Grip, View, ViewOf } from '../../math/world-types';
import { theme } from '../../theme/theme.svelte';
import { colorOf } from '../plane/scene.svelte';
import { axesOf, floorGrid, NAME, NUMBER, ticksAlong } from './axes';
import type { Bundle, Ink, Shot } from './card/painter';
import { Lens, Room, type V3 } from './lens';
import { groundOf, shownOf } from './looks';
import { pack, Pen, type Piece, type Word } from './model';
import { alongRay, meetsBlock, meetsLevel, meetsSkin, onCurve, onShapes } from './near';
import { better, pieceOf } from './pieces';
import { placed, type Setting } from './setting';
import { sightOf } from './sight';
import { stage } from './stage.svelte';
import { trail } from './trail';
import { Workshop } from './workshop';

/** One thing in a space, ready to be painted. */
export interface Drawn {
  row: MathRow;
  color: Color;
  /** What its line is called, when it has a name. */
  name?: string;
  view: View;
  piece: Piece;
}

/** What somebody points at. */
export interface Hit {
  drawn: Drawn;
  /** In the measure of the box. */
  at: V3;
  /** What there is to know about it: `x = 1.2`, `f = 1.44`. */
  says: readonly (readonly [name: string, value: number])[];
  /** The function whose surface it is on. */
  on?: (x: number, y: number) => number;
}

/** A point whose coordinates are numbers that somebody wrote, so it can be dragged. */
export interface Held {
  key: string;
  row: string;
  /** Which of the points of that row. */
  i: number;
  /** Its two or three coordinates, and where that is in the box. */
  p: readonly number[];
  at: V3;
  grips: { readonly [K in 'x' | 'y' | 'z']?: Grip };
  /** Nothing is drawn there: it is the corner of something, or its middle. */
  part?: true;
  color: Color;
}

/** What somebody is doing with a space. */
export interface Mood {
  /** Playing with it, and wants to know more than from outside. */
  isInside(): boolean;
  /** Turning it, or moving something else: nobody points at anything. */
  isBusy(): boolean;
}

interface Made {
  /** Everything it depends on. */
  key: string;
  room: Room;
  ground: Setting['ground'];
  quick: boolean;
  piece: Piece;
}

/** Close enough to a line or a point to mean it, in CSS pixels. */
const REACH = 16;

/** How steep a function is, seen from both sides. */
function slopeAt(f: (u: number) => number, u: number, half: number): number {
  const h = 1e-5 * half;
  return Number(((f(u + h) - f(u - h)) / (2 * h)).toPrecision(5));
}

/** What lies on the one surface there is, when it has only two coordinates. */
const LIES: ReadonlySet<View['k']> = new Set(['trace', 'shapes']);
/** Into how many pieces a surface is cut along each side, at rest and while something moves. */
const FINE = 128;
const ROUGH = 60;

/** The spaces that are on the page now, by their objects. Their panels ask them what can be seen. */
export const scenes = new SvelteMap<string, Scene>();

/** What is in a space, and how it looks from where it is seen. */
export class Scene {
  readonly #space: () => SpaceObject;
  readonly #mood: Mood;
  readonly #made = new WeakMap<View, Made>();
  readonly #workshop = new Workshop();
  #bundle: Bundle | null = null;

  /** How far maps have moved space, from 0 to 1. */
  progress = $state(1);
  /** Goes up when something looks better than before, although nothing has changed. */
  #polished = $state(0);
  /** Where the pointer is, in board units from the corner of the space. */
  pointer = $state.raw<Point | null>(null);
  /** The point that is being dragged. */
  held = $state<string | null>(null);

  constructor(space: () => SpaceObject, mood: Mood) {
    this.#space = space;
    this.#mood = mood;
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
  readonly #ground = $derived.by(() => groundOf(this.#shown.flatMap(({ views }) => views)));

  readonly drawn = $derived.by((): Drawn[] => {
    const all = this.#shown.flatMap(({ views }) => views);
    this.#workshop.only(new Set(all));
    const surfaces = all.filter(({ k }) => k === 'height' || k === 'sheet').length;
    return this.#shown.flatMap(({ row, views }) => {
      const color = colorOf(row);
      const name = live.read(row.id).parts.find((part) => part.name)?.name;
      return views.map((view) => ({
        row,
        color,
        name,
        view,
        piece: this.#piece(view, row, color, name, Math.max(1, surfaces))
      }));
    });
  });

  /** There is a map in it, which can be played. */
  readonly moves = $derived(this.drawn.some(({ view }) => view.k === 'map'));

  /** How many maps act one after the other, in the longest product in it. */
  readonly steps = $derived(
    Math.max(1, ...this.drawn.map(({ view }) => (view.k === 'map' ? (view.steps?.length ?? 1) : 1)))
  );

  /** What can be dragged in it. */
  readonly points = $derived.by((): Held[] =>
    this.#rows
      .filter((row) => !row.hidden)
      .flatMap((row) =>
        live.handles(row.id).flatMap(({ at: p, part, ...grips }, i) => {
          if (!p.every(Number.isFinite)) return [];
          const at = this.place(p, row.as);
          return [{ key: `${row.id} ${i}`, row: row.id, i, p, at, grips, part, color: colorOf(row) }];
        })
      )
  );

  /** What can be seen of a row. Undefined when there is nothing to draw, or when it is hidden. */
  sight(row: string): Sight | undefined {
    return sightOf(this.drawn.filter((drawn) => drawn.row.id === row), this.room);
  }

  /** Where something is that has two or three coordinates. */
  place(p: readonly number[], as?: MathRow['as']): V3 {
    return placed({ room: this.room, ground: this.#ground, as }, p);
  }

  readonly hit = $derived.by((): Hit | null => {
    if (this.held !== null) return this.#heldHit(this.held);
    return this.pointer && !this.#mood.isBusy() ? this.near(this.pointer, REACH / board.camera.z) : null;
  });

  /** A point that is being dragged says where it is, wherever the pointer is. */
  #heldHit(key: string): Hit | null {
    const point = this.points.find((p) => p.key === key);
    const drawn = this.drawn.find((d) => d.row.id === point?.row);
    return point && drawn ? { drawn, at: point.at, says: this.#coordinates(point.p) } : null;
  }

  readonly #coordinates = (p: readonly number[]): Hit['says'] =>
    p.slice(0, 3).map((x, k) => [this.#names[k], x] as const);

  /**
   * What is under a pointer: a point or a curve that is close enough, unless something is in front
   * of it, or else the first surface or column that a line of sight meets.
   */
  near({ x, y }: Point, reach: number): Hit | null {
    const { lens, room } = this;
    const ray = lens.ray(x, y);
    let first = Infinity;
    let hit: Hit | null = null;
    for (const drawn of this.drawn) {
      const { skins = [], blocks } = drawn.piece;
      const { view } = drawn;
      const column = blocks && view.k === 'cells' ? meetsBlock(blocks, ray) : null;
      if (column && column.t < first) {
        first = column.t;
        hit = this.#onColumn(drawn, view as ViewOf<'cells'>, alongRay(ray, column.t));
      }
      if (view.k !== 'height' && view.k !== 'sheet' && view.k !== 'solid') continue;
      for (const { skin } of skins) {
        const t = meetsSkin(skin, ray);
        if (!(t < first)) continue;
        first = t;
        hit = this.#onSurface(drawn, alongRay(ray, t));
      }
    }
    let least = reach;
    const isHidden = (at: V3) => first < Infinity && lens.project(at)[2] < lens.project(alongRay(ray, first))[2] - 0.03;
    for (const drawn of this.drawn) {
      const { view, row } = drawn;
      if (view.k === 'trace') {
        const found = onCurve((t) => this.place(view.f(t), row.as), view.domain, lens, x, y);
        if (!found || found.off > least || isHidden(found.at)) continue;
        least = found.off;
        hit = { drawn, at: found.at, says: [[view.name, found.what], ...this.#coordinates(view.f(found.what))] };
      } else if (view.k === 'shapes') {
        const found = onShapes(view, (p) => this.place(p, row.as), lens, x, y);
        if (!found || found.off > least || isHidden(found.at)) continue;
        least = found.off;
        const [axis] = view.axes;
        const { i, p } = found.what;
        const runs = view.axes.length === 1 && i < axis.values.length ? [[axis.name, axis.values[i]] as const] : [];
        hit = { drawn, at: found.at, says: [...runs, ...this.#coordinates(p)] };
      }
    }
    // an arrow for every place: what there is on the floor under the pointer
    const flat = hit ? undefined : this.drawn.find(({ view }) => view.k === 'field');
    const at = flat && meetsLevel(ray, room.base[2]);
    if (flat && at) {
      const f = (flat.view as ViewOf<'field'>).f(room.out(0, at[0]), room.out(1, at[1]));
      const strength = Math.hypot(...f);
      if (f.length === 2 && Number.isFinite(strength)) {
        return { drawn: flat, at, says: [...this.#coordinates(f), ['length', strength]] };
      }
    }
    return hit;
  }

  #onSurface(drawn: Drawn, at: V3): Hit {
    const { room } = this;
    const { view, name } = drawn;
    const names = this.#names;
    if (view.k !== 'height') return { drawn, at, says: this.#coordinates(room.numbers(at)) };
    const { f } = view;
    // at round numbers: nobody wants to know what happens at 1.98374
    const [x, y] = [0, 1].map((k) => this.round(room.out(k, at[k]), k, at));
    const z = f(x, y);
    if (!Number.isFinite(z)) return { drawn, at, says: this.#coordinates(room.numbers(at)) };
    const says: [string, number][] = [
      [names[0], x],
      [names[1], y]
    ];
    if (this.#mood.isInside()) {
      const slopes = [0, 1].map((k) => slopeAt((u) => (k ? f(x, u) : f(u, y)), k ? y : x, room.half[k]));
      slopes.forEach((slope, k) => Number.isFinite(slope) && says.push([`slope along ${names[k]}`, slope]));
    }
    says.push([name ?? names[2], z]);
    return { drawn, at: room.place([x, y, z]), says, on: f };
  }

  #onColumn(drawn: Drawn, { x, y, h }: ViewOf<'cells'>, at: V3): Hit {
    const { room } = this;
    const isTurned = x.name === this.#names[1] || y.name === this.#names[0];
    const [u, v] = isTurned ? [room.out(1, at[1]), room.out(0, at[0])] : [room.out(0, at[0]), room.out(1, at[1])];
    const index = ({ values, step }: typeof x, w: number) =>
      Math.min(values.length - 1, Math.max(0, Math.floor((w - values[0]) / step + 1e-6)));
    const [i, j] = [index(x, u), index(y, v)];
    const height = h[i * y.values.length + j];
    return {
      drawn,
      at,
      says: [
        [x.name, x.values[i]],
        [y.name, y.values[j]],
        ['height', height],
        ['volume', height * x.step * y.step]
      ]
    };
  }

  /**
   * The number that somebody means who points at `u` on an axis, seen from `at`: a round number of
   * the axis when it is close, and otherwise as many digits as one can point at.
   */
  round(u: number, axis: number, at: V3, { step = 0.9, reach = 4 } = {}): number {
    const { lens, room } = this;
    const [a, b] = [-0.01, 0.01].map((d) => lens.project(at.map((x, k) => (k === axis ? x + d : x)) as unknown as V3));
    // seen from its end an axis is a point, and every number on it is as good as the next
    const long = Math.max(0.2, Math.hypot(b[0] - a[0], b[1] - a[1]));
    const k = (long / (0.02 * room.half[axis])) * board.camera.z;
    const { major, minor } = ticksAlong(lens, axis);
    const line = (all: readonly number[], far: number) => all.find((t) => Math.abs(t - u) * k <= far);
    const near = line(major, reach) ?? line(minor, reach / 2);
    if (near !== undefined) return near;
    const digits = ticksFor(0, 1, step / k).step;
    return Number((Math.round(u / digits) * digits).toPrecision(12)) + 0;
  }

  /** A dot where somebody points, how to get there along the axes, and what goes through it. */
  readonly #mark = $derived.by((): Piece | null => {
    const { hit, room } = this;
    if (!hit) return null;
    const { colors } = theme;
    const { at, on, drawn } = hit;
    const pen = new Pen();
    const thin = { ink: pack(colors.ink, 0.6), width: 1.1, dashed: true };
    const floor = room.base[2];
    const foot: V3 = [at[0], at[1], floor];
    pen.line(at, foot, thin);
    pen.line(foot, [at[0], room.base[1], floor], thin);
    pen.line(foot, [room.base[0], at[1], floor], thin);
    if (on) {
      // the two curves through it: one where only x changes, and one where only y does
      const [x, y] = [room.out(0, at[0]), room.out(1, at[1])];
      const look = { ink: pack(colors.ink), width: 2 };
      for (const along of [0, 1]) {
        const course = (u: number): V3 | null => {
          const p = along ? room.place([x, u, on(x, u)]) : room.place([u, y, on(u, y)]);
          return Number.isFinite(p[2]) ? p : null;
        };
        pen.path(trail(course, room.out(along, -1), room.out(along, 1), { parts: 60 }), look);
      }
    }
    pen.dot(at, pack(colors.paper), 6.5);
    pen.dot(at, pack(on ? colors.ink : colors[drawn.color]), 4.5);
    return pen.piece;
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

  readonly #pieces = $derived.by(() => {
    const all = [this.#axes, ...this.drawn.map(({ piece }) => piece)];
    return this.#mark ? [...all, this.#mark] : all;
  });

  /** Everything that is written into the picture. */
  readonly #written = $derived.by((): Word[] => {
    const { colors } = theme;
    // see-through ink rather than grey: it can be read on paper and on a surface
    const [ink, muted] = [pack(colors.ink), pack(colors.ink, 0.66)];
    const onAxes = this.#words.words.map(({ text, at, x, y, isName }): Word => {
      const [px, py] = this.lens.project(at);
      const size = isName ? NAME : NUMBER;
      return { text, at, off: [x - px, y - py], size, italic: isName, ink: isName ? ink : muted };
    });
    return [...onAxes, ...this.#pieces.flatMap(({ words = [] }) => words)];
  });

  readonly paint = (ctx: Ctx): void => {
    const { colors } = theme;
    ctx.fillStyle = colors.paper;
    ctx.fillRect(0, 0, this.lens.w, this.lens.h);
    const { painter } = stage;
    if (!painter || stage.turn < 0) return;
    this.#bundle ??= painter.open();
    this.#bundle.hold(this.#pieces);
    this.#bundle.paint(ctx as CanvasRenderingContext2D, this.#shot(ctx));
  };

  /** Gives back what the card holds for it. */
  free(): void {
    this.#workshop.stop();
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
      thread: inkOf(colors.ink),
      shade: theme.name === 'night' ? 0.34 : 0.62,
      words: this.#written
    };
  }

  #piece(view: View, row: MathRow, color: Color, name: string | undefined, surfaces: number): Piece {
    const { room } = this;
    const names = this.#names;
    const quick = live.moving;
    const progress = view.k === 'map' ? this.progress : 1;
    const ground = LIES.has(view.k) ? this.#ground : null;
    if (view.k === 'solid') void this.#polished;
    const { width, opacity, chosen, as } = row;
    const key = [color, theme.name, width, opacity, chosen, as, name, progress, surfaces, ...names].join();
    const known = this.#made.get(view);
    if (
      known?.key === key &&
      known.room === room &&
      known.ground === ground &&
      (quick || !known.quick)
    ) {
      return known.piece;
    }
    const setting: Setting = {
      room,
      names,
      brush: brushFor(theme.colors, color, { width, opacity, isChosen: chosen }, view.member),
      as,
      progress,
      quick,
      detail: Math.max(20, Math.round((quick ? ROUGH : FINE) / Math.sqrt(surfaces))),
      ground
    };
    const piece = pieceOf(view, setting, name);
    this.#made.set(view, { key, room, ground, quick, piece });
    const work = better(view, setting);
    if (work) {
      this.#workshop.begin(view, work, (piece) => {
        this.#made.set(view, { key, room, ground, quick, piece });
        this.#polished++;
      });
    }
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
    ruler.font = fontOf(isName ? NAME : NUMBER, isName);
    width = ruler.measureText(text).width;
    widths.set(key, width);
  }
  return width;
}
