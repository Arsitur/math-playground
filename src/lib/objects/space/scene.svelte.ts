import { SvelteMap } from 'svelte/reactivity';
import { board, live } from '../../board/current.svelte';
import type { Color, MathRow, Point, SpaceObject } from '../../board/types';
import { mix } from '../../draw/colors';
import type { Draft } from '../../draw/draft';
import { memoryOf } from '../../draw/memory';
import { Breath } from '../../draw/patience';
import type { Ctx } from '../../draw/picture';
import { brushFor } from '../../draw/plane';
import { fontOf } from '../../draw/shapes';
import type { Sight } from '../../draw/sight';
import { ticksFor } from '../../draw/ticks';
import type { Grip, View, ViewOf } from '../../math/world-types';
import { theme } from '../../theme/theme.svelte';
import { colorOf } from '../plane/scene.svelte';
import { seenIn, type Seen } from '../rows/views';
import { sightIn, Studio, unfinishedIn } from '../studio.svelte';
import { axesOf, floorGrid, NAME, NUMBER, ticksAlong } from './axes';
import type { Bundle, Ink, Shot } from './card/painter';
import { carried, faded } from './carried';
import { inSpace } from './craft';
import { Lens, Room, type V3 } from './lens';
import { groundOf, isFlat, shownOf } from './looks';
import { pack, Pen, type Piece, type Word } from './model';
import { alongRay, amongKnown, heightOf, meetsBlock, meetsLevel, meetsSkin, onCurve, onShapes } from './near';
import { placed, type Ground, type Setting } from './setting';
import { sightOf } from './sight';
import { stage } from './stage.svelte';
import { trail } from './trail';

/** One thing in a space, ready to be painted. */
export interface Drawn {
  row: MathRow;
  color: Color;
  /** What its line is called, when it has a name. */
  name?: string;
  view: View;
  piece: Piece;
  /** What draws it, when that takes a while. */
  draft?: Draft<Setting, Piece>;
  /** The view itself is from before, so it must not be asked for anything. */
  isLate?: boolean;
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

/** Close enough to a line or a point to mean it, in CSS pixels. */
const REACH = 16;

/** How steep a function is, seen from both sides. */
function slopeAt(f: (u: number) => number, u: number, half: number): number {
  const h = 1e-5 * half;
  return Number(((f(u + h) - f(u - h)) / (2 * h)).toPrecision(5));
}

/** What lies on the one surface there is, when it has only two coordinates. */
const LIES: ReadonlySet<View['k']> = new Set(['trace', 'shapes']);
const NOWHERE: V3 = [NaN, NaN, NaN];

/** The spaces that are on the page now, by their objects. Their panels ask them what can be seen. */
export const scenes = new SvelteMap<string, Scene>();

/** What is in a space, and how it looks from where it is seen. */
export class Scene {
  readonly #space: () => SpaceObject;
  readonly #mood: Mood;
  readonly #studio = new Studio<Setting, Piece>(inSpace, {});
  readonly #breath = new Breath();
  #bundle: Bundle | null = null;

  /** How far maps have moved space, from 0 to 1. */
  progress = $state(1);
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
  readonly #seen = $derived.by(() => seenIn(this.#rows, this.#names, shownOf));

  /** The one surface over the floor, when there is only one, and what shows it. */
  readonly #surface = $derived.by(() => {
    const view = groundOf(this.#seen.flatMap(({ views }) => views));
    const seen = view && this.#seen.find(({ views }) => views.includes(view));
    return view && seen ? { f: view.f, row: seen.row.id, i: seen.views.indexOf(view), isOld: seen.isOld } : null;
  });
  /** Its heights. Nobody may ask for them as long as they are from before. */
  readonly #ground = $derived(this.#surface?.isOld ? null : (this.#surface?.f ?? null));

  readonly drawn = $derived.by((): Drawn[] => {
    const all = this.#seen.flatMap(({ views }) => views);
    const surfaces = Math.max(1, all.filter(({ k }) => k === 'height' || k === 'sheet').length);
    return this.#studio.open(this.#rows, () => this.#seen.flatMap((seen) => this.#draw(seen, surfaces)));
  });

  /** What is not as it should be in it: still being drawn, only drawn roughly, or not at all. */
  readonly unfinished = $derived(this.#seen.some(({ isOld }) => isOld) ? 'soon' : unfinishedIn(this.drawn));

  /** The one surface takes long to work out. */
  readonly #isGroundSlow = $derived(
    this.drawn.some(({ view, draft }) => draft && view.k === 'height' && view.f === this.#ground)
  );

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
    if (this.#seen.some((seen) => seen.isOld && seen.row.id === row)) return 'soon';
    const own = this.drawn.filter((drawn) => drawn.row.id === row);
    return sightIn(own, ({ view, piece }) => sightOf(view, piece, this.room));
  }

  /** Where something is that has two or three coordinates. */
  place(p: readonly number[], as?: MathRow['as']): V3 {
    return placed({ room: this.room, ground: this.#heights, as }, p);
  }

  /** How high the one surface is over a place: as it was drawn last, when nobody may ask it now. */
  readonly #heights = $derived.by((): Ground | null => {
    const { room } = this;
    const [surface, ground] = [this.#surface, this.#ground];
    if (!surface) return null;
    if (ground) return this.#isGroundSlow ? memoryOf(ground, NaN).more : ground;
    const made = this.#studio.made(surface.row, surface.i);
    const { skins = [] } = made ? carried(made.picture, made.setting.room, room) : {};
    return (x, y) => {
      const [u, v] = room.place([x, y]);
      return room.out(2, heightOf(skins, u, v));
    };
  });

  /** The same for one of many, all of which are drawn: nowhere when that takes long and is not known yet. */
  #known(p: readonly number[], as?: MathRow['as']): V3 {
    const ground = this.#ground;
    if (!ground || !this.#isGroundSlow || p.length > 2 || as === 'floor') return this.place(p, as);
    const z = memoryOf(ground, NaN).known(p[0], p[1]);
    return z === undefined ? NOWHERE : placed({ room: this.room, ground: () => z }, p);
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
    const all = this.drawn.filter(({ isLate }) => !isLate);
    for (const drawn of all) {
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
    for (const drawn of all) {
      const { view, row, draft } = drawn;
      if (view.k === 'trace') {
        const known = draft && memoryOf<readonly number[]>(view.f, NOWHERE);
        const f = known ? known.one : view.f;
        const found = known
          ? amongKnown(known.all(), (p) => this.#known(p, row.as), lens, x, y)
          : onCurve((t) => this.place(f(t), row.as), view.domain, lens, x, y);
        if (!found || found.off > least || isHidden(found.at)) continue;
        least = found.off;
        hit = { drawn, at: found.at, says: [[view.name, found.what], ...this.#coordinates(f(found.what))] };
      } else if (view.k === 'shapes') {
        const found = onShapes(view, (p) => this.#known(p, row.as), lens, x, y);
        if (!found || found.off > least || isHidden(found.at)) continue;
        least = found.off;
        const [axis] = view.axes;
        const { i, p } = found.what;
        const runs = view.axes.length === 1 && i < axis.values.length ? [[axis.name, axis.values[i]] as const] : [];
        hit = { drawn, at: found.at, says: [...runs, ...this.#coordinates(p)] };
      }
    }
    // an arrow for every place: what there is on the floor under the pointer
    const flat = hit ? undefined : all.find(({ view }) => view.k === 'field');
    const at = flat && meetsLevel(ray, room.base[2]);
    if (flat && at) {
      const { f } = flat.view as ViewOf<'field'>;
      const [x, y] = [room.out(0, at[0]), room.out(1, at[1])];
      const slowly = () => this.#breath.ask(() => memoryOf<readonly number[]>(f, NOWHERE).more(x, y), () => NOWHERE);
      const arrow = flat.draft ? slowly() : f(x, y);
      const strength = Math.hypot(...arrow);
      if (arrow.length === 2 && Number.isFinite(strength)) {
        return { drawn: flat, at, says: [...this.#coordinates(arrow), ['length', strength]] };
      }
    }
    return hit;
  }

  #onSurface(drawn: Drawn, at: V3): Hit {
    const { room } = this;
    const { view, name, draft } = drawn;
    const names = this.#names;
    if (view.k !== 'height') return { drawn, at, says: this.#coordinates(room.numbers(at)) };
    const { f } = view;
    // at round numbers: nobody wants to know what happens at 1.98374
    const [x, y] = [0, 1].map((k) => this.round(room.out(k, at[k]), k, at));
    const z = draft ? this.#breath.ask(() => memoryOf(f, NaN).more(x, y), () => NaN) : f(x, y);
    if (!Number.isFinite(z)) return { drawn, at, says: this.#coordinates(room.numbers(at)) };
    const says: [string, number][] = [
      [names[0], x],
      [names[1], y]
    ];
    if (this.#mood.isInside() && !draft) {
      const slopes = [0, 1].map((k) => slopeAt((u) => (k ? f(x, u) : f(u, y)), k ? y : x, room.half[k]));
      slopes.forEach((slope, k) => Number.isFinite(slope) && says.push([`slope along ${names[k]}`, slope]));
    }
    says.push([name ?? names[2], z]);
    return { drawn, at: room.place([x, y, z]), says, on: draft ? undefined : f };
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
        pen.path(trail(course, room.out(along, -1), room.out(along, 1), { parts: 64 }), look);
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

  /** Nobody looks at it any more: gives back what the card holds for it. */
  free(): void {
    this.#studio.stop();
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

  #draw({ row, views, isOld: isRowLate }: Seen, surfaces: number): Drawn[] {
    const { room } = this;
    const names = this.#names;
    const color = colorOf(row);
    const name = live.read(row.id).parts.find((part) => part.name)?.name;
    const { width, opacity, chosen, as } = row;
    const quick = live.moving;
    return views.map((view, i) => {
      const progress = view.k === 'map' ? this.progress : 1;
      const brush = brushFor(theme.colors, color, { width, opacity, isChosen: chosen }, view.member);
      const lies = LIES.has(view.k);
      const ground = lies ? this.#ground : null;
      const setting = { room, names, name, as, brush, progress, quick, rough: 1, surfaces, ground };
      const key = [color, theme.name, width, opacity, chosen, as, name, progress, surfaces, ...names].join();
      // what lies on a surface stays with it
      const isLate = isRowLate || (lies && as !== 'floor' && !!this.#surface?.isOld && isFlat(view));
      if (isLate) return { row, color, name, view, piece: faded(this.#studio.last(row.id, i, setting)), isLate };
      const { picture, draft, isOld } = this.#studio.show(view, row.id, i, setting, key);
      return { row, color, name, view, piece: isOld ? faded(picture) : picture, draft };
    });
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
