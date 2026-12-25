import { cubicOut } from 'svelte/easing';
import { Tween } from 'svelte/motion';
import { SvelteMap } from 'svelte/reactivity';
import { board, live } from '../../board/current.svelte';
import type { Gesture } from '../../board/store.svelte';
import type { Color, MapsObject, MathRow, Point } from '../../board/types';
import { ticksFor, type Ticks } from '../../draw/ticks';
import { derivative } from '../../math/num/calculus';
import { nameLatex } from '../../math/parse';
import type { OwnLine } from '../registry';
import { givenBy, lookedUp, TOO_LONG, whyNot } from '../given';
import { mainPart } from '../inputs';
import { Later, paceOf, type Ask, type Found } from '../later.svelte';
import { colorOf } from '../plane/scene.svelte';
import { linesOf } from '../rows/rows';
import { written } from '../show';
import type { Unfinished } from '../studio.svelte';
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
  /** Which of the lines it is built on. -1 for the first. */
  from: number;
}

/** Where the point is on a line, and the end of its step. Null on none: it is not about numbers. */
type Spot = { here: number; there: number } | null;
/** Where many points are, for those on the first line. */
interface Crowd {
  of: string;
  us: readonly number[];
  /** Some of them are not there, because nobody would wait for them. */
  hasGaps?: boolean;
}

/** Values looked at to find out where a line goes: fewer when they take longer than this (ms). */
const SAMPLES = { most: 240, fewest: 12, time: 1500 };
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
  readonly #later = new Later();

  constructor(object: () => MapsObject) {
    this.#object = object;
  }

  /** Nobody looks at it any more. */
  stop(): void {
    this.#later.stop();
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

  readonly #home = $derived.by(() => givenBy(this.name, this.#rows, inputLine(this.#id)));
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
      from: -1
    };
    const ids = this.#shown.map(lineOf);
    return [first, ...this.#shown.map((row, i) => this.#line(row, builtOn(ids, i) + 1))];
  });

  readonly #shown = $derived.by(() => this.#rows.filter((row) => !row.hidden));

  #line(row: MathRow, from: number): Line {
    const { name = null, params = [] } = mainPart(live.read(row.id)) ?? {};
    const latex = name === null ? null : nameLatex(name);
    const args = params.length ? `\\left(${params.map((p) => nameLatex(p)).join(',')}\\right)` : '';
    return {
      id: row.id,
      row,
      says: (row.ref === undefined ? undefined : written(row.ref)?.line.src) ?? row.src,
      name,
      value: latex && latex + args,
      color: colorOf(row),
      from
    };
  }

  // ——— what they are worth, which can take a while to find out ———

  /** What each line after the first is worth for a number on that one. */
  readonly #asked = $derived.by((): Asked[] =>
    this.#shown.map(({ id }) => {
      const { params = [] } = mainPart(live.read(id)) ?? {};
      // a function is one whatever its input is called
      return live.ask(id, params.length === 1 ? params : [this.name]);
    })
  );

  readonly #found = $derived.by(() =>
    this.#later.open(live.moving, () => {
      const each = <T>(find: (id: string, f: Asked) => Found<T>): Found<T>[] =>
        this.#shown.map(({ id }, i) => find(id, this.#asked[i]));
      // what one looks at first is worked out first
      return {
        spots: each((id, f) => this.#spotOn(id, f)),
        spans: each((id, f) => this.#spanOn(id, f)),
        speeds: this.mode === 'neighbours' ? each((id, f) => this.#speedOn(id, f)) : [],
        crowds: this.mode === 'all' ? each((id, f) => this.#crowdOn(id, f)) : []
      };
    })
  );

  /** `nothing`: what there is of a line that says nothing. */
  #find<T>(key: string, f: Asked, nothing: T, by: readonly unknown[], run: (ask: Ask, f: Fn) => T): Found<T> {
    if (f === 'later') return this.#later.wait(key);
    if (!f) return { is: 'there', value: nothing };
    return this.#later.find(key, [f, ...by], (ask) => run(ask, f));
  }

  #spotOn(id: string, f: Asked): Found<Spot> {
    const { at, step } = this;
    const [from, to] = this.#range;
    const hasStep = this.mode === 'neighbours';
    return this.#find<Spot>(`${id} spot`, f, null, [at, step, hasStep, from, to], (ask, f) => {
      const asked = ask(f);
      if (typeof asked((from + to) / 2) !== 'number') return null;
      return { here: numberIn(asked(at)), there: hasStep ? numberIn(asked(at + step)) : NaN };
    });
  }

  /** What a line does over the whole of the first one. */
  #spanOn(id: string, f: Asked): Found<Range | null> {
    const [from, to] = this.#range;
    let n = 0;
    return this.#find<Range | null>(`${id} span`, f, null, [from, to], (ask, f) => {
      const asked = ask(f, NaN);
      asked(from);
      n ||= Math.round(Math.min(SAMPLES.most, Math.max(SAMPLES.fewest, SAMPLES.time / paceOf(f))));
      return spanOf(Array.from({ length: n + 1 }, (_, k) => numberIn(asked(from + ((to - from) * k) / n))));
    });
  }

  #speedOn(id: string, f: Asked): Found<number> {
    const { at } = this;
    return this.#find(`${id} speed`, f, NaN, [at], (ask, f) => {
      const asked = ask(f);
      return derivative((x) => numberIn(asked(x)), at);
    });
  }

  #crowdOn(id: string, f: Asked): Found<Crowd> {
    const xs = this.#starts;
    const of = xs.join();
    return this.#find<Crowd>(`${id} crowd`, f, { of, us: [] }, [of], (ask, f) => {
      const asked = ask(f, null);
      const all = xs.map((x) => asked(x));
      return { of, us: all.map(numberIn), hasGaps: all.includes(null) };
    });
  }

  /** Why there is nothing on a line, for the person who wrote it. */
  readonly problems = $derived.by((): (string | null)[] => [
    null,
    ...this.#found.spots.map(({ is, value }, i) => {
      if (is === 'never') return TOO_LONG;
      if (value !== null) return null;
      const { id } = this.#shown[i];
      return whyNot(live.read(id), this.name, 'This is not a number, so it is on no line.');
    })
  ]);
  /** What there is on the lines: how it is now, how it was before something has changed, or nothing yet. */
  readonly states = $derived.by((): ('now' | 'before' | 'nothing')[] => [
    'now',
    ...(this.mode === 'all' ? this.#found.crowds : this.#found.spots).map(({ is, value }, i) => {
      if (is !== 'soon') return 'now';
      return value && this.#hasRange(i + 1) ? 'before' : 'nothing';
    })
  ]);
  /** What there is to say about all of it when some is not there. */
  readonly unfinished = $derived.by((): Unfinished | undefined => {
    const { spots, spans, crowds } = this.#found;
    const all: Found<unknown>[] = [...spots, ...spans, ...crowds];
    if (all.some(({ is }) => is === 'soon')) return 'soon';
    const hasGaps = crowds.some(({ is, value }, i) => value?.hasGaps || (is === 'never' && !this.problems[i + 1]));
    return hasGaps ? 'partly' : undefined;
  });

  /** Whether it is known which numbers should be seen on a line. */
  #hasRange(i: number): boolean {
    const { is, value } = this.#found.spans[i - 1];
    return is !== 'soon' || !!value || Array.isArray(this.#same) || !!this.#ranges[this.lines[i].id];
  }

  /** What each line does over the whole of the first one. */
  readonly #spans = $derived.by((): (Range | null)[] => [
    this.#range,
    ...this.#found.spans.map(({ is, value }, i): Range | null => {
      if (is !== 'never') return value ?? null;
      // at least around the point
      const { here = NaN } = this.#found.spots[i].value ?? {};
      return Number.isFinite(here) ? [here, here] : null;
    })
  ]);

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

  /** Where the point is on every line, and where the end of its step. NaN where it is not. */
  readonly here = $derived.by(() => [this.at, ...this.#found.spots.map(({ value }) => value?.here ?? NaN)]);
  readonly there = $derived.by(() => [
    this.at + this.step,
    ...this.#found.spots.map(({ is, value }) => (is === 'there' && value ? value.there : NaN))
  ]);
  readonly steps = $derived(this.there.map((y, i) => y - this.here[i]));
  /** How fast each line moves when the first one does. NaN as long as nobody knows. */
  readonly speeds = $derived.by(() => [
    1,
    ...this.#found.speeds.map(({ is, value }) => (is === 'there' ? value : NaN))
  ]);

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

  /** Points at equal distances on the first line. */
  readonly #starts = $derived.by((): readonly number[] => {
    const [from, to] = this.#range;
    const real = Math.abs(this.#nudge.value ?? 0);
    const count = real > 0 ? (to - from) / real : 0;
    const isUseful = count >= POINTS.few && count <= POINTS.many;
    if (!isUseful) return ticksFor(from, to, (to - from) / POINTS.usual).major;
    return Array.from({ length: Math.floor(count + 1e-9) + 1 }, (_, k) => Number((from + k * real).toPrecision(12)));
  });
  /** These, and where each of them lands. NaN where it does not, or nobody knows yet. */
  readonly many = $derived.by((): (readonly number[])[] => {
    if (this.mode !== 'all') return [];
    const xs = this.#starts;
    const of = xs.join();
    // from before, but for other points: that says nothing
    const landed = this.#found.crowds.map(({ value }) => (value?.of === of ? value.us : []));
    return [xs, ...landed.map((us) => (us.length ? us : xs.map(() => NaN)))];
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

type Asked = ReturnType<typeof live.ask>;
type Fn = Exclude<Asked, 'later' | null>;

const numberIn = (value: unknown): number => (typeof value === 'number' ? value : NaN);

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

/** A step that can be seen, and that divides well. */
const stepFor = ([from, to]: Range): number => ticksFor(0, 1, (to - from) / 50).step;
