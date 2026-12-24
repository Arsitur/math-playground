import { cubicOut } from 'svelte/easing';
import { Tween } from 'svelte/motion';
import { SvelteMap } from 'svelte/reactivity';
import { board, live } from '../../board/current.svelte';
import type { Gesture } from '../../board/store.svelte';
import type { Color, MapsObject, MathRow, Point } from '../../board/types';
import { ticksFor, type Ticks } from '../../draw/ticks';
import { derivative } from '../../math/num/calculus';
import { nameLatex } from '../../math/parse';
import type { Reading, Tune } from '../../math/world-types';
import type { OwnLine } from '../registry';
import { colorOf } from '../plane/scene.svelte';
import { linesOf } from '../rows/rows';
import { written } from '../show';
import { mainPart } from './inputs';
import { Axis, layoutOf, roomForText, scaleFor, zoomOf, type Look, type Zoom } from './layout';
import { around, canStay, rounded, spanOf, type Range } from './ranges';
import { lengthOf } from './say';

/** A number line, and how to get from the first one to it. */
export interface Line {
  /** Of its row; the first line has the id of the object. */
  id: string;
  row: MathRow | null;
  /** What it is, in LaTeX. */
  says: string;
  /** What it is called, when it has a name: `h`. */
  name: string | null;
  /** The name with what it depends on: `f(x)`. */
  value: string | null;
  color: Color;
  /** What it is worth for a number on the first line. NaN where it is not defined. */
  f: (x: number) => number;
  /** Which of the lines it is built on. -1 for the first. */
  from: number;
  /** Why there is nothing on it, for the person who wrote it. */
  problem: string | null;
}

/** A number that somebody else on the board looks after. */
interface Elsewhere {
  value: number | undefined;
  tune: Tune | undefined;
  color: Color | undefined;
}

const NOBODY: Elsewhere = { value: undefined, tune: undefined, color: undefined };

/** Values looked at to find out where a line goes. */
const SAMPLES = 240;
/** Room for one number under a line, in board units. */
const NUMBER = 52;
/** A step shorter than this on the first line cannot be seen, in board units. */
const SMALL = 7;
/** Of the points that are sent along, about so many, and never more than this. */
const POINTS = { few: 7, usual: 32, many: 160 };

/** How far from a point one can still mean it, in board units. */
const REACH = 16;

/** Lines that only ask what the names mean from where the object is. */
const inputLine = (id: string) => `${id}:at`;
const stepLine = (id: string) => `${id}:step`;

/** Everything the board has to know about: the rows, and two that only look up names. */
export const ownLines = ({ id, name, rows }: MapsObject): OwnLine[] => {
  const latex = nameLatex(name);
  return [
    ...linesOf(rows),
    { id: inputLine(id), src: latex, order: rows.length },
    { id: stepLine(id), src: `d${latex}`, order: rows.length + 1 }
  ];
};

/** What is on the number lines and where. Follows the object, the math in it and the camera. */
export class Scene {
  readonly #object: () => MapsObject;
  /** What is being dragged: the point, or the end of the step. */
  held = $state<'at' | 'step' | null>(null);
  /** How far the points have been sent, from 0 to 1. */
  progress = $state(1);
  /** Which of many points somebody is looking at. */
  #looked = $state<number | null>(null);
  /** How wide each text on the left is. Known as soon as it has been there once. */
  readonly widths = new SvelteMap<string, number>();

  readonly #lens = new Tween(0, { duration: 260, easing: cubicOut });
  /** While the end of the step is dragged between the magnified lines, they stay as they are. */
  #frozen = $state.raw<Zoom | null>(null);
  #thawed = $state.raw<Zoom | null>(null);
  readonly #thaw = new Tween(1, { duration: 320, easing: cubicOut });

  /** The range each line had when numbers began to move. */
  readonly #before = new Map<string, Range>();

  constructor(object: () => MapsObject) {
    this.#object = object;
  }

  // each part on its own: moving the object over the board must not work anything out again
  readonly #id = $derived.by(() => this.#object().id);
  readonly name = $derived.by(() => this.#object().name);
  readonly mode = $derived.by(() => this.#object().mode);
  readonly #rows = $derived.by(() => this.#object().rows);
  readonly #range = $derived.by(() => this.#object().range);
  readonly #ranges = $derived.by(() => this.#object().ranges);
  readonly #same = $derived.by(() => this.#object().same);
  readonly #at = $derived.by(() => this.#object().at);
  readonly #step = $derived.by(() => this.#object().step);

  // ——— the point and its step ———

  /** The input where it is written, as the rows see it, or else as it is seen from here. */
  readonly #home = $derived.by((): Elsewhere => {
    const { name } = this;
    const seen = new Set<string>();
    const next = this.#rows.map(({ id, ref }) => ref ?? id);
    for (let line = next.shift(); line !== undefined; line = next.shift()) {
      if (seen.has(line)) continue;
      seen.add(line);
      if (live.read(line).parts.some((part) => part.name === name && part.kind !== 'function')) {
        return elsewhere(line, name);
      }
      next.push(...live.sources(line));
    }
    return lookedUp(inputLine(this.#id), name);
  });
  readonly #nudge = $derived(lookedUp(stepLine(this.#id), `d${this.name}`));

  readonly at = $derived(this.#home.value ?? this.#at);
  readonly step = $derived(this.#nudge.value ?? this.#step ?? stepFor(this.#range));
  /** A number that follows from others cannot be dragged. */
  readonly canMove = $derived(this.#home.value === undefined || this.#home.tune !== undefined);
  readonly canStep = $derived(this.#nudge.value === undefined || this.#nudge.tune !== undefined);

  /** Puts the point somewhere else: in the note where its number is written, or only here. */
  setAt(x: number, gesture: Gesture): void {
    const { tune } = this.#home;
    if (tune) live.tune(tune, x, gesture);
    else if (this.canMove) gesture.update(this.#id, { at: x });
  }
  setStep(step: number, gesture: Gesture): void {
    if (step === 0) return;
    const { tune } = this.#nudge;
    if (tune) live.tune(tune, step, gesture);
    else if (this.canStep) gesture.update(this.#id, { step });
  }

  // ——— the lines ———

  readonly lines = $derived.by((): Line[] => {
    const { name } = this;
    const latex = nameLatex(name);
    const first: Line = {
      id: this.#id,
      row: null,
      says: latex,
      name,
      value: latex,
      color: this.#home.color ?? 'ink',
      f: (x) => x,
      from: -1,
      problem: null
    };
    const shown = this.#rows.filter((row) => !row.hidden);
    const ids = shown.map(lineOf);
    return [first, ...shown.map((row, i) => this.#line(row, builtOn(ids, i) + 1))];
  });

  #line(row: MathRow, from: number): Line {
    const { name: input } = this;
    const reading = live.read(row.id);
    const { name = null, params = [] } = mainPart(reading) ?? {};
    // a function is one whatever its input is called
    const asked = live.ask(row.id, params.length === 1 ? params : [input]);
    const isNumber = asked && typeof asked((this.#range[0] + this.#range[1]) / 2) === 'number';
    const f = (x: number): number => {
      const y = asked?.(x);
      return typeof y === 'number' ? y : NaN;
    };
    const latex = name === null ? null : nameLatex(name);
    const args = params.length ? `\\left(${params.map((p) => nameLatex(p)).join(',')}\\right)` : '';
    return {
      id: row.id,
      row,
      says: (row.ref === undefined ? undefined : written(row.ref)?.line.src) ?? row.src,
      name,
      value: latex && latex + args,
      color: colorOf(row),
      f,
      from,
      problem: isNumber ? null : whyNot(reading, input)
    };
  }

  /** What each line does over the whole of the first one. */
  readonly #spans = $derived.by((): (Range | null)[] => {
    const [from, to] = this.#range;
    const xs = Array.from({ length: SAMPLES + 1 }, (_, k) => from + ((to - from) * k) / SAMPLES);
    return this.lines.map(({ f }, i) => (i ? spanOf(xs.map(f)) : this.#range));
  });

  /** The numbers that can be seen on each line. */
  readonly ranges = $derived.by((): Range[] => {
    const same = this.#same;
    const { moving } = live;
    const found = (id: string, now: () => Range): Range => {
      const before = this.#before.get(id);
      const range = now();
      const stays = moving && before && canStay(before, range) ? before : rounded(range);
      this.#before.set(id, stays);
      return stays;
    };
    if (same) {
      const all = this.#spans.filter((span) => span !== null);
      const range = same === true ? found('', () => around(all)) : same;
      return this.lines.map(() => range);
    }
    return this.lines.map(({ id }, i) => {
      if (i === 0) return this.#range;
      const span = this.#spans[i];
      return this.#ranges[id] ?? (span ? found(id, () => span) : this.#range);
    });
  });

  /** The lines one passes on the way back from the last one to the first, which is not in it. */
  readonly way = $derived.by((): number[] => {
    const way: number[] = [];
    for (let i = this.lines.length - 1; i > 0; i = this.lines[i].from) way.push(i);
    return way;
  });

  // ——— where everything is ———

  /** What stands under the last line. */
  readonly #under = $derived.by((): Look['under'] => {
    if (this.mode === 'all') return this.lines.length > 1 ? 'mover' : 'nothing';
    return this.mode === 'neighbours' && this.way.length > 1 ? 'product' : 'nothing';
  });
  /** How much smaller than life all of it is, to fit into the object. Words never overlap. */
  readonly scale = $derived.by(() => {
    const { w, h } = this.#object();
    const says = this.mode === 'all' ? 'nothing' : this.mode === 'point' ? 'words' : 'steps';
    return scaleFor(w, h, this.lines.length, this.#under, says);
  });
  /** The size of the object, as large as everything on it is drawn. All places are in this. */
  readonly w = $derived.by(() => this.#object().w / this.scale);
  readonly h = $derived.by(() => this.#object().h / this.scale);

  /** What stands on the left of each line: what it is, or only its name when that is too long. */
  readonly texts = $derived.by((): string[] => {
    const room = roomForText(this.w);
    return this.lines.map(({ says, value }) => {
      const width = this.widths.get(says) ?? 9 * lengthOf(says);
      return width <= room || value === null ? says : value;
    });
  });

  readonly #look = $derived.by((): Look => {
    const { texts } = this;
    return {
      w: this.w,
      h: this.h,
      n: texts.length,
      text: Math.max(...texts.map((text) => this.widths.get(text) ?? 9 * lengthOf(text))),
      ratios: this.mode === 'neighbours' && texts.length > 1,
      under: this.#under,
      lens: 0
    };
  });

  readonly #still = $derived(layoutOf(this.#look));
  readonly layout = $derived(
    this.#lens.current > 0 ? layoutOf({ ...this.#look, lens: this.#lens.current }) : this.#still
  );
  readonly axes = $derived(
    this.ranges.map((range) => new Axis(range, this.layout.main.left, this.layout.main.right))
  );
  readonly ticks = $derived(
    this.axes.map(({ range: [from, to], k }): Ticks => ticksFor(from, to, NUMBER / k))
  );

  // ——— what a step does ———

  /** Where the point is on every line, and where the end of its step. */
  readonly here = $derived(this.lines.map(({ f }) => f(this.at)));
  readonly there = $derived(this.lines.map(({ f }) => f(this.at + this.step)));
  readonly steps = $derived(this.there.map((y, i) => y - this.here[i]));
  /** How fast each line moves when the first one does. */
  readonly speeds = $derived(
    this.mode === 'neighbours' ? this.lines.map(({ f }, i) => (i ? derivative(f, this.at) : 1)) : []
  );

  /** The step is too small to be seen on the first line. */
  readonly isSmall = $derived.by(() => {
    if (this.mode !== 'neighbours' || this.lines.length < 2) return false;
    const { left, right } = this.#still.main;
    const [from, to] = this.ranges[0];
    return (Math.abs(this.step) * (right - left)) / (to - from) < SMALL;
  });

  /** How much there is to see of the magnified lines, from 0 to 1. */
  get open(): number {
    return this.#lens.current;
  }

  /** Magnified lines come and go calmly, and never while the step is in somebody's hand. */
  follow(): void {
    if (this.held === 'step') return;
    const open = this.isSmall ? 1 : 0;
    if (this.#lens.target !== open) void this.#lens.set(open);
  }
  /** As it is from the first moment on. */
  settle(): void {
    void this.#lens.set(this.isSmall ? 1 : 0, { duration: 0 });
  }

  readonly #fit = $derived.by((): Zoom | null => {
    const { lens } = this.layout;
    return lens && zoomOf(this.steps, this.steps[0], { left: lens.left + 6, right: lens.right - 6 });
  });
  /** How the magnified lines are magnified. */
  readonly zoom = $derived.by((): Zoom | null => {
    if (this.#frozen) return this.#frozen;
    const [was, now, part] = [this.#thawed, this.#fit, this.#thaw.current];
    if (!was || !now || part >= 1) return now;
    const between = (a: number, b: number) => a + (b - a) * part;
    return {
      k: Math.exp(between(Math.log(was.k), Math.log(now.k))),
      zero: between(was.zero, now.zero)
    };
  });

  /** Keeps the magnified lines as they are until it is called again with false. */
  hold(still: boolean): void {
    if (still) {
      this.#frozen = this.zoom;
      return;
    }
    this.#thawed = this.#frozen;
    this.#frozen = null;
    void this.#thaw.set(0, { duration: 0 }).then(() => this.#thaw.set(1));
  }

  // ——— many points ———

  /** Points at equal distances on the first line, and where each of them lands. */
  readonly many = $derived.by((): number[][] => {
    if (this.mode !== 'all') return [];
    const [from, to] = this.#range;
    const real = Math.abs(this.#nudge.value ?? 0);
    const count = real > 0 ? (to - from) / real : 0;
    const isUseful = count >= POINTS.few && count <= POINTS.many;
    const xs: number[] = [];
    if (isUseful) {
      for (let k = 0; k <= count + 1e-9; k++) xs.push(Number((from + k * real).toPrecision(12)));
    } else {
      const { major } = ticksFor(from, to, (to - from) / POINTS.usual);
      xs.push(...major);
    }
    return this.lines.map(({ f }, i) => (i ? xs.map(f) : xs));
  });

  /** The one of many points that somebody points at, by its number. */
  get chosen(): number | null {
    return this.#looked !== null && this.#looked < (this.many[0]?.length ?? 0) ? this.#looked : null;
  }

  /** Looks at the point that is closest to a place, or at none when that is too far away. */
  lookAt(place: Point | null): void {
    this.#looked = null;
    if (!place || this.mode !== 'all') return;
    const { ys, gap } = this.layout;
    const line = ys.findIndex((y) => Math.abs(y - place.y) <= gap / 2);
    if (line < 0) return;
    let least = REACH;
    this.many[line]?.forEach((u, j) => {
      const away = Math.abs(this.axes[line].x(u) - place.x);
      if (away >= least) return;
      least = away;
      this.#looked = j;
    });
  }

  /**
   * The number somebody means who points at `u` on a line: the one that is written there when it
   * is close, and otherwise one with as many digits as one can point at.
   */
  round(u: number, i: number, { step = 1, reach = 5 } = {}): number {
    return snapped(u, this.axes[i].k * this.scale * board.camera.z, this.ticks[i], step, reach);
  }
  /** The same for the length of a step, when one unit is `k` board units long. */
  roundStep(step: number, k: number): number {
    const digits = ticksFor(0, 1, 3 / (k * this.scale * board.camera.z)).step;
    const size = Math.max(1, Math.round(Math.abs(step) / digits)) * digits;
    return Number((Math.sign(step) * size).toPrecision(12));
  }
}

/** `k`: pixels for one unit. `reach`: how far round numbers reach out, in pixels. */
export function snapped(
  u: number,
  k: number,
  { major, minor }: Pick<Ticks, 'major' | 'minor'>,
  step: number,
  reach: number
): number {
  const close = (all: readonly number[], far: number) => all.find((t) => Math.abs(t - u) * k <= far);
  const near = close(major, reach) ?? close(minor, reach / 2);
  if (near !== undefined) return near;
  const digits = ticksFor(0, 1, step / k).step;
  return Number((Math.round(u / digits) * digits).toPrecision(12)) + 0;
}

/** The line that a row is about: the one in a note that it shows, or its own. */
export const lineOf = ({ id, ref }: MathRow): string => (ref !== undefined && written(ref) ? ref : id);

/** Which of the lines before it a line is built on, however far back. -1: none of them. */
export function builtOn(ids: readonly string[], i: number): number {
  const seen = new Set<string>();
  let level = live.sources(ids[i]);
  while (level.length) {
    const found = Math.max(...level.map((line) => ids.lastIndexOf(line, i - 1)));
    if (i > 0 && found >= 0) return found;
    level.forEach((line) => seen.add(line));
    level = [...new Set(level.flatMap((line) => live.sources(line)))].filter((l) => !seen.has(l));
  }
  return -1;
}

/** What a name means for a line that consists of nothing else. */
function lookedUp(line: string, name: string): Elsewhere {
  const [token] = live.tokens(line);
  if (!token?.ref) return { ...NOBODY, color: token?.color as Color | undefined };
  const { color, ...found } = elsewhere(token.ref, name);
  return { ...found, color: (token.color as Color | undefined) ?? color };
}

/** A name where it is written. */
function elsewhere(line: string, name: string): Elsewhere {
  const part = live.read(line).parts.find((p) => p.name === name);
  const { value, tune } = part ?? {};
  const color = written(line)?.line.color as Color | undefined;
  return { value: typeof value === 'number' && Number.isFinite(value) ? value : undefined, tune, color };
}

/** Why a line has no numbers to show, when it is about `input`. */
function whyNot({ state, problem }: Reading, input: string): string | null {
  if (state === 'empty' || state === 'incomplete') return null;
  // that the input has no value is nothing to complain about: here it has one
  const missing = problem?.missing?.filter((name) => name !== input) ?? [];
  if (missing.length) return `${missing.join(', ')} ${missing.length > 1 ? 'have' : 'has'} no value yet.`;
  return (state === 'error' && problem?.message) || 'This is not a number, so it is on no line.';
}

/** A step that can be seen, and that divides well. */
const stepFor = ([from, to]: Range): number => ticksFor(0, 1, (to - from) / 50).step;
