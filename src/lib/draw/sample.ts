import { pace, type Frame } from './frame';

/** An unbroken line in board units: x, y, x, y … Just x, y when it is a single point. */
export type Path = number[];

export interface Traced {
  paths: Path[];
  /** The input at every point of every path. */
  times: number[][];
  /** Single points that are missing from an otherwise unbroken line: x, y, x, y … */
  holes: number[];
}

/** Pixels between the first samples. Wherever the line bends more are added. */
const STEP = 2;
/** How far the drawn line may be from the real one, in pixels. */
const FLAT = 0.12;
const DEEPEST = 8;
/** Where to stop looking for the exact end of a line, as a part of everything that is drawn. */
const FINEST = 1e-7;
/** The same for a first idea of it, for every time that is coarser: about a tenth of a pixel. */
const ROUGHLY = 1 / 4096;
/** Coordinates beyond this many pixels are only "far away". */
const FAR = 20_000;
/** How often a function may be asked. More than any picture needs; a wild one stays rough. */
const MOST = 40_000;

/**
 * The graph of a function. `along` is the axis of the input. `places` are inputs that have to be
 * hit exactly: a gap in the line at `x = 2` is only seen by asking about 2 itself.
 */
export function graph(
  f: (u: number) => number,
  frame: Frame,
  along: 'x' | 'y' = 'x',
  places: readonly number[] = []
): Traced {
  const { window, kx, ky, grain } = frame;
  const flat = along === 'x';
  const [from, to] = flat ? [window.x0, window.x1] : [window.y0, window.y1];
  const inputs = [from, ...inputsBetween(from, to, (STEP * grain) / (flat ? kx : ky)), to];
  const others = places.filter((u) => u > from && u < to);
  const all = Float64Array.from([...inputs, ...others]).sort();
  const at = flat
    ? (u: number): Spot => ({ t: u, x: frame.x(u), y: frame.y(f(u)) })
    : (u: number): Spot => ({ t: u, x: frame.x(f(u)), y: frame.y(u) });
  return new Walk(at, frame, to - from).through(all.filter((u, i) => u !== all[i - 1]));
}

/** Inputs about `step` apart, without the two ends. They are the same whatever the ends are. */
function inputsBetween(from: number, to: number, step: number): number[] {
  const apart = pace(step);
  const [first, last] = [Math.floor(from / apart) + 1, Math.ceil(to / apart) - 1];
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => (first + i) * apart);
}

/** How many pieces a path is first cut into. */
const PIECES = 160;

/**
 * The path of a point while `t` goes from one end of `domain` to the other. With `isPart` they are
 * not its real ends, only where somebody has stopped looking.
 */
export function path(
  f: (t: number) => readonly number[],
  frame: Frame,
  [from, to]: readonly [number, number],
  isPart = false
): Traced {
  if (!Number.isFinite(to - from)) return { paths: [], times: [], holes: [] };
  const at = (t: number): Spot => {
    const p = f(t);
    return { t, x: frame.x(p[0]), y: frame.y(p[1]) };
  };
  const n = Math.ceil(PIECES / frame.rough);
  const inputs = isPart
    ? [from, ...inputsBetween(from, to, (to - from) / n), to]
    : Array.from({ length: n + 1 }, (_, i) => (i === n ? to : from + ((to - from) * i) / n));
  return new Walk(at, frame, to - from).through(inputs);
}

/** A place on the line, or with NaN in it: nothing there. */
interface Spot {
  readonly t: number;
  readonly x: number;
  readonly y: number;
}

const isThere = (p: Spot): boolean => Number.isFinite(p.x) && Number.isFinite(p.y);

/** Walks along a line and writes down enough of it to draw it. */
class Walk {
  private readonly paths: Path[] = [];
  private readonly times: number[][] = [];
  private readonly holes: number[] = [];
  private open: Path | null = null;
  private last: Spot | null = null;
  /** Where the line stopped last. */
  private end: Spot | null = null;
  /** How many more questions this part of the line may take. What is left over goes to the next. */
  private room = 0;
  private readonly flat: number;
  private readonly far: number;
  private readonly tiny: number;
  /** How close to a jump: a number has more digits than anybody can see. */
  private readonly least: number;
  private readonly deepest: number;

  constructor(
    private readonly find: (t: number) => Spot,
    private readonly frame: Frame,
    span: number
  ) {
    const { grain, rough } = frame;
    this.flat = FLAT * grain;
    this.far = FAR * grain;
    this.tiny = Math.abs(span) * (rough > 1 ? rough * ROUGHLY : FINEST);
    this.least = rough > 1 ? this.tiny : this.tiny / 1000;
    this.deepest = Math.max(2, Math.round(DEEPEST - Math.log2(rough)));
  }

  private at(t: number): Spot {
    this.room--;
    return this.find(t);
  }

  through(inputs: ArrayLike<number>): Traced {
    const share = MOST / inputs.length;
    let a = this.at(inputs[0]);
    if (isThere(a)) this.to(a);
    for (let i = 1; i < inputs.length; i++) {
      this.room += share;
      const b = this.at(inputs[i]);
      this.step(a, b, 0);
      a = b;
    }
    return { paths: this.paths, times: this.times, holes: this.holes };
  }

  private to(p: Spot): void {
    const { far } = this;
    if (!this.open) {
      this.paths.push((this.open = []));
      this.times.push([]);
    } else if (p === this.last) {
      return;
    }
    this.last = p;
    this.times.at(-1)!.push(p.t);
    this.open.push(Math.max(-far, Math.min(far, p.x)), Math.max(-far, Math.min(far, p.y)));
  }

  private lift(): void {
    this.open = null;
  }

  /** From `a`, where the line already is, to `b`. */
  private step(a: Spot, b: Spot, depth: number): void {
    const [isA, isB] = [isThere(a), isThere(b)];
    if (!isA && !isB) return;
    if (!isA || !isB) {
      this.border(a, b, depth);
      return;
    }
    const m = this.between(a, b, 0.5);
    if (!isThere(m)) {
      if (depth >= this.deepest) {
        this.lift();
        this.to(b);
        return;
      }
      this.step(a, m, depth + 1);
      this.step(m, b, depth + 1);
      return;
    }
    if (this.room < 0 || this.isStraight(a, m, b) || this.isOutOfSight(a, m, b)) {
      this.to(b);
    } else if (depth >= this.deepest) {
      this.leap(a, b);
    } else {
      this.step(a, m, depth + 1);
      this.step(m, b, depth + 1);
    }
  }

  private between(a: Spot, b: Spot, part: number): Spot {
    return this.at(a.t + (b.t - a.t) * part);
  }

  private isStraight(a: Spot, m: Spot, b: Spot): boolean {
    const { flat } = this;
    const long = Math.hypot(b.x - a.x, b.y - a.y);
    if (long < flat) return Math.hypot(m.x - a.x, m.y - a.y) < 2 * flat;
    if (offLine(a, m, b) > flat || Math.abs(share(a, m, b) - 0.5) > 0.2) return false;
    if (long <= 3 * STEP * this.frame.grain) return true;
    // a jump whose middle happens to lie between its two sides, or a bend the middle has missed
    const quarter = this.between(a, b, 0.25);
    return offLine(a, quarter, b) <= flat && Math.abs(share(a, quarter, b) - 0.25) <= 0.12;
  }

  /** Far outside on one side: it does not matter how it gets from here to there. */
  private isOutOfSight(...spots: readonly Spot[]): boolean {
    const { w, h } = this.frame;
    return (
      spots.every((p) => p.y < -h) ||
      spots.every((p) => p.y > 2 * h) ||
      spots.every((p) => p.x < -w) ||
      spots.every((p) => p.x > 2 * w)
    );
  }

  /** The line ends, or begins, somewhere between the two. */
  private border(a: Spot, b: Spot, depth: number): void {
    const isEnd = isThere(a);
    let inside = isEnd ? a : b;
    let outside = isEnd ? b.t : a.t;
    while (Math.abs(outside - inside.t) > this.tiny) {
      const m = this.at((inside.t + outside) / 2);
      if (isThere(m)) inside = m;
      else outside = m.t;
    }
    const deeper = Math.min(depth + 1, this.deepest);
    if (isEnd) {
      if (inside !== a) this.step(a, inside, deeper);
      this.end = inside;
      this.lift();
      return;
    }
    this.close(inside);
    this.lift();
    this.to(inside);
    if (inside !== b) this.step(inside, b, deeper);
  }

  /** Marks the hole when the line goes on right where it stopped, as far as that is known. */
  private close(start: Spot): void {
    const { end } = this;
    this.end = null;
    if (!end || this.frame.rough > 1 || Math.abs(start.t - end.t) > 4 * this.tiny) return;
    if (Math.hypot(start.x - end.x, start.y - end.y) > this.frame.grain / 2) return;
    this.holes.push((start.x + end.x) / 2, (start.y + end.y) / 2);
  }

  /** Too steep to follow any further: either it really is that steep, or it jumps. */
  private leap(a: Spot, b: Spot): void {
    const whole = Math.hypot(b.x - a.x, b.y - a.y);
    let [l, r] = [a, b];
    while (Math.abs(r.t - l.t) > this.least) {
      const m = this.between(l, r, 0.5);
      if (m.t === l.t || m.t === r.t) break;
      if (!isThere(m)) {
        this.border(l, m, this.deepest);
        this.border(m, r, this.deepest);
        if (r !== b) this.to(b);
        return;
      }
      const [left, right] = [Math.hypot(m.x - l.x, m.y - l.y), Math.hypot(r.x - m.x, r.y - m.y)];
      if (Math.max(left, right) < whole / 2) {
        this.to(b);
        return;
      }
      if (left > right) r = m;
      else l = m;
    }
    this.to(l);
    this.lift();
    this.to(r);
    if (r !== b) this.to(b);
  }
}

/** How far `m` is from the straight line through the other two. */
function offLine(a: Spot, m: Spot, b: Spot): number {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  return Math.abs(dx * (m.y - a.y) - dy * (m.x - a.x)) / Math.hypot(dx, dy);
}

/** How much of the way from `a` to `b` is behind it at `m`. */
function share(a: Spot, m: Spot, b: Spot): number {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  return ((m.x - a.x) * dx + (m.y - a.y) * dy) / (dx * dx + dy * dy);
}
