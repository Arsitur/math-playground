import { CELL, UNIT, type Lattice } from './lattice';
import type { Path } from './sample';

/**
 * Where a function comes to 0 and turns back: `(x - y)²` along a line, `x² + y²` in one point. Its
 * sign does not change there, so nobody finds out by looking at that.
 */
export interface Touching {
  lines: Path[];
  /** Places that stand alone: x, y, x, y … */
  points: Path;
}

type Place = readonly [x: number, y: number];
type Way = readonly [dx: number, dy: number];

/** Of three values in a row the one in the middle is worth a closer look when it is this small. */
const DEEP = 0.6;
/** The same as 0, next to the values around. */
const NOTHING = 1e-10;
/** Pixels from one place of a line to the next, and how far to look for it on both sides of the way. */
const STEP = 2;
const BESIDE = 1.5;
/** Two places closer than this belong to the same line, in pixels. */
const SAME = 1.6;
/** Enough for any picture. A function that touches 0 everywhere stays rough. */
const MOST_STEPS = 12_000;
const MOST_PLACES = 800;

const EIGHT: readonly Way[] = Array.from({ length: 8 }, (_, k) => [
  Math.cos((k * Math.PI) / 4),
  Math.sin((k * Math.PI) / 4)
]);

/** `below`: only where it comes from below 0, `both` when that does not matter. */
export const touching = (lattice: Lattice, from: 'below' | 'both'): Touching =>
  new Search(lattice, from).all();

class Search {
  /** One pixel of the screen, in board units. */
  private readonly px: number;
  private readonly lines: Path[] = [];
  private readonly points: Place[] = [];
  /** Places on lines by the square they are in, two pixels wide. */
  private readonly taken = new Map<string, Place[]>();
  private steps = 0;

  constructor(
    private readonly lattice: Lattice,
    private readonly from: 'below' | 'both'
  ) {
    this.px = lattice.frame.grain;
  }

  all(): Touching {
    const { cols, rows } = this.lattice;
    const alone: { at: Place; side: number }[] = [];
    for (let j = 0; j <= rows; j += CELL) {
      for (let i = 0; i <= cols; i += CELL) {
        const [across, down] = [this.dips(i, j, CELL, 0), this.dips(i, j, 0, CELL)];
        if (!across && !down) continue;
        const { x, y } = this.place(i, j);
        const [wide, high] = [this.place(i + CELL, j).x - x, this.place(i, j + CELL).y - y];
        const found =
          (across && this.touch([x - wide, y], [x + wide, y])) || (down && this.touch([x, y - high], [x, y + high]));
        if (found && this.follow(found)) continue;
        if (across && down && this.isLowest(i, j)) alone.push({ at: [x, y], side: Math.sign(this.lattice.value(i + CELL, j)) });
      }
    }
    for (const { at, side } of alone.slice(0, MOST_PLACES)) this.lookAround(at, side);
    return { lines: this.lines, points: this.points.flat() };
  }

  private place(i: number, j: number): { x: number; y: number } {
    return { x: this.lattice.x(i), y: this.lattice.y(j) };
  }

  // ---------------------------------------------------------------- where to look

  /** Whether a node is much closer to 0 than the ones on both sides of it. */
  private dips(i: number, j: number, di: number, dj: number): boolean {
    const { lattice } = this;
    if (i < di || j < dj || i + di > lattice.cols || j + dj > lattice.rows) return false;
    const v = lattice.value(i, j);
    const [a, b] = [lattice.value(i - di, j - dj), lattice.value(i + di, j + dj)];
    // it has to come from one side of 0, and go back there
    if (!(a * b > 0) || v * a < 0 || (this.from === 'below' && a > 0)) return false;
    const [low, high] = [Math.min(Math.abs(a), Math.abs(b)), Math.max(Math.abs(a), Math.abs(b))];
    return Math.abs(v) <= low && Math.abs(v) <= DEEP * high;
  }

  /** Whether none of the eight nodes around it is closer to 0. */
  private isLowest(i: number, j: number): boolean {
    const least = Math.abs(this.lattice.value(i, j));
    for (const di of [-CELL, 0, CELL]) {
      for (const dj of [-CELL, 0, CELL]) if (Math.abs(this.lattice.value(i + di, j + dj)) < least) return false;
    }
    return true;
  }

  // ---------------------------------------------------------------- on a way across

  /** The place between two others where it comes to 0 and turns back, if there is one. */
  private touch(a: Place, b: Place): Place | undefined {
    const { lattice } = this;
    const at = (t: number): Place => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const side = Math.sign(lattice.at(...a));
    if (this.from === 'below' && side > 0) return undefined;
    // below 0 is then the other side, where a line crosses it that is found elsewhere
    const g = (t: number) => side * lattice.at(...at(t));
    const [ga, gb] = [g(0), g(1)];
    if (!(ga > 0 && gb > 0)) return undefined;
    const { t, v } = lowest(g, ga, gb);
    const isNear = (d: number) => [t - d, t + d].map((s) => (s < 0 || s > 1 ? Infinity : g(s)));
    // it is 0 when it goes on getting smaller, however close one looks
    const isZero = Math.abs(v) <= NOTHING * Math.max(ga, gb) || Math.abs(v) <= 0.1 * Math.min(...isNear(1e-4));
    // and it touches 0 when it does not stay there
    return isZero && isNear(0.04).every((x) => x > 1e3 * Math.abs(v)) ? at(t) : undefined;
  }

  // ---------------------------------------------------------------- along a line

  /** All of the line that a place is on. False when there is no line. */
  private follow(start: Place): boolean {
    if (this.isTaken(start) || !this.isOnFrame(start)) return true;
    const way = this.wayFrom(start);
    if (!way) return false;
    const ahead = this.walk(start, way);
    const isClosed = ahead.length > 4 && distance(ahead[ahead.length - 1], start) < 1e-9;
    const behind = isClosed ? [] : this.walk(start, [-way[0], -way[1]]);
    const line = [...behind.reverse(), start, ...ahead];
    for (const p of line) this.take(p);
    if (line.length > 1) this.lines.push(line.flat());
    return true;
  }

  /** In which direction a line goes on. */
  private wayFrom(p: Place): Way | undefined {
    const r = this.px;
    const around = Array.from({ length: 24 }, (_, k): Place => {
      const turn = ((k + 0.31) * Math.PI) / 12;
      return [p[0] + r * Math.cos(turn), p[1] + r * Math.sin(turn)];
    });
    const heights = around.map((q) => Math.abs(this.lattice.at(...q)));
    const order = heights.map((_, k) => k).sort((a, b) => heights[a] - heights[b]);
    for (const k of order.slice(0, 4)) {
      const next = this.touch(around[(k + 22) % 24], around[(k + 2) % 24]);
      if (next) return unit([next[0] - p[0], next[1] - p[1]]);
    }
    return undefined;
  }

  private walk(start: Place, way: Way): Place[] {
    const line: Place[] = [];
    let [at, ahead] = [start, way];
    let known = 0;
    while (this.steps++ < MOST_STEPS) {
      const next = this.next(at, ahead);
      if (!next) break;
      line.push(next);
      if (!this.isOnFrame(next)) break;
      if (line.length > 4 && distance(next, start) < STEP * this.px) {
        line.push(start);
        break;
      }
      // it has come to a line that is there already
      known = this.isTaken(next) ? known + 1 : 0;
      if (known > 3) return line.slice(0, -known);
      ahead = unit([next[0] - at[0], next[1] - at[1]]);
      at = next;
    }
    return line;
  }

  /** One step further: a shorter one at a corner, a longer one where another line comes through. */
  private next(p: Place, [dx, dy]: Way): Place | undefined {
    const side = BESIDE * this.px;
    for (const step of [1, 0.5, 0.2, 0.05, 1.5, 2.5]) {
      const long = step * STEP * this.px;
      const [x, y] = [p[0] + long * dx, p[1] + long * dy];
      const wide = Math.max(0.2 * side, side * Math.min(1, step));
      const found = this.touch([x - wide * dy, y + wide * dx], [x + wide * dy, y - wide * dx]);
      if (found && step >= 0.2) return found;
      // no more than the last bit before the end
      if (found) return undefined;
    }
    return undefined;
  }

  private isOnFrame([x, y]: Place): boolean {
    const { w, h } = this.lattice.frame;
    return x >= 0 && y >= 0 && x <= w && y <= h;
  }

  private take(p: Place): void {
    const key = this.square(p);
    const all = this.taken.get(key);
    if (all) all.push(p);
    else this.taken.set(key, [p]);
  }

  private isTaken([x, y]: Place): boolean {
    const wide = 2 * this.px;
    for (const dx of [-wide, 0, wide]) {
      for (const dy of [-wide, 0, wide]) {
        const near = this.taken.get(this.square([x + dx, y + dy]));
        if (near?.some((q) => distance(q, [x, y]) < SAME * this.px)) return true;
      }
    }
    return false;
  }

  private square([x, y]: Place): string {
    const wide = 2 * this.px;
    return `${Math.floor(x / wide)} ${Math.floor(y / wide)}`;
  }

  // ---------------------------------------------------------------- one place

  /** The lowest place around. If it is 0 only there it stands alone, or else a line goes through it. */
  private lookAround(start: Place, side: number): void {
    const { px } = this;
    const g = (p: Place) => side * this.lattice.at(...p);
    const around = ([x, y]: Place, r: number) =>
      EIGHT.map(([dx, dy]): Place => [x + dx * r, y + dy * r]).map((p) => ({ p, v: g(p) }));
    let [at, least] = [start, g(start)];
    const wide = CELL * UNIT * px;
    const high = Math.max(...around(at, wide).map(({ v }) => v || 0));
    for (let step = wide / 2; step > 1e-6 * px && least > 0; ) {
      const best = around(at, step).reduce((a, b) => (b.v < a.v ? b : a));
      if (best.v < least) [at, least] = [best.p, best.v];
      else step /= 2;
      if (distance(at, start) > 2 * wide) return;
    }
    const nearby = Math.min(...around(at, 1e-3 * px).map(({ v }) => v));
    const isZero = least >= 0 && (least <= NOTHING * high || least <= 0.1 * nearby);
    if (!isZero || !this.isOnFrame(at) || this.isTaken(at)) return;
    if (!this.follow(at) && !this.points.some((p) => distance(p, at) < px)) this.points.push(at);
  }
}

const distance = (a: Place, b: Place): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

function unit([x, y]: Way): Way {
  const long = Math.hypot(x, y) || 1;
  return [x / long, y / long];
}

const GOLDEN = (3 - Math.sqrt(5)) / 2;

/** Where a function is lowest between 0 and 1. `g0` and `g1` is how high it is at the two ends. */
function lowest(g: (t: number) => number, g0: number, g1: number): { t: number; v: number } {
  let best = { t: 0.5, v: Infinity };
  const look = (t: number): number => {
    const v = t > 0 && t < 1 ? g(t) : NaN;
    if (v < best.v) best = { t, v };
    return v;
  };
  /** It is the place itself, and not only somewhere on a flat ground. */
  const isThere = () => {
    const { t, v } = best;
    return v <= 0 || (v <= NOTHING * Math.max(g0, g1) && [-1e-3, 1e-3].every((d) => !(g(t + d) < 100 * v)));
  };
  // most of them touch like a parabola does, and then the roots of its heights lead there
  const steep = Math.sqrt(g0) + Math.sqrt(g1);
  look(Math.sqrt(g0) / steep);
  for (let k = 0; k < 4 && best.v > 0 && best.v < Infinity; k++) {
    const { t, v } = best;
    const away = Math.sqrt(v) / steep;
    look(t - away);
    look(t + away);
    if (best.v > 0.2 * v) break;
  }
  if (isThere()) return best;
  // others are found by the golden section
  look(g0 / (g0 + g1));
  if (!(best.v < Math.min(g0, g1))) look(0.5);
  if (!(best.v < Math.min(g0, g1))) return best;
  let [a, b] = [0, 1];
  while (b - a > 1e-9 && best.v > 0) {
    const { t, v } = best;
    const next = b - t > t - a ? t + GOLDEN * (b - t) : t - GOLDEN * (t - a);
    const w = look(next);
    if (w < v) next > t ? (a = t) : (b = t);
    else next > t ? (b = next) : (a = next);
  }
  return best;
}
