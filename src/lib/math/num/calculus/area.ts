/**
 * The area under one stretch of a curve.
 *
 * Fifteen values per stretch, placed by Gauss and Kronrod, give an area and an idea of its error;
 * bad stretches are halved. That is quick for smooth functions and hopeless at a jump or a pole.
 * So jumps are looked up and cut at, and what happens towards a singular point is handed over.
 */

type Fn = (x: number) => number;

/** Where to look in a stretch from -1 to 1, with the weights of both rules. */
const HALF = [
  [0.9914553711208126, 0.022935322010529224, 0],
  [0.9491079123427585, 0.06309209262997856, 0.1294849661688697],
  [0.8648644233597691, 0.10479001032225019, 0],
  [0.7415311855993945, 0.14065325971552592, 0.27970539148927664],
  [0.5860872354676911, 0.1690047266392679, 0],
  [0.4058451513773972, 0.19035057806478542, 0.3818300505051189],
  [0.20778495500789848, 0.20443294007529889, 0]
] as const;
const MIDDLE = [0, 0.20948214108472782, 0.4179591836734694] as const;
const SPOTS = [...HALF.map(([x, k, g]) => [-x, k, g]), MIDDLE, ...HALF.toReversed()];
const NODE = Float64Array.from(SPOTS, ([x]) => x);
const FINE = Float64Array.from(SPOTS, ([, k]) => k);
const ROUGH = Float64Array.from(SPOTS, ([, , g]) => g);
const COUNT = NODE.length;
const LAST = COUNT - 1;
/** Between an end and the first place, as a part of the stretch. */
const MARGIN = (1 - HALF[0][0]) / 2;
/** What the polynomial through all places is at the right end. Mirrored, at the left one. */
const AT_END = NODE.map((x, i) =>
  NODE.reduce((p, y, j) => (j === i ? p : (p * (1 - y)) / (x - y)), 1)
);

/** An error below this part of the whole area is as good as none. */
const ROOM = 2e-14;

/** What the parts of one integral share. */
export interface Work {
  /** The area so far with everything counted as positive. Errors are compared with it. */
  scale: number;
  /** How many more values may be asked for. */
  left: number;
  /** Not defined somewhere on the way, or without an end. */
  lost: boolean;
  jumps: number;
}

export interface Part {
  value: number;
  /** The same with everything counted as positive. */
  abs: number;
  error: number;
}

/** Which ends of a stretch may be special: a bound, a jump, a pole, or 0. */
export const LEFT = 1;
export const RIGHT = 2;

/** From a singular point to `width` further, to the right for sign 1. Null without an area. */
export type Singular = (f: Fn, at: number, sign: number, width: number, w: Work) => Part | null;

interface Stretch extends Part {
  l: number;
  r: number;
  /** Two neighbouring places that most of the change lies between. */
  gap: readonly [number, number] | null;
  open: number;
}

export class Area implements Part {
  abs = 0;
  error = 0;
  private sum = 0;
  private rest = 0;
  private readonly ys = new Float64Array(COUNT);
  // about the stretch that was measured last
  private value1 = 0;
  private abs1 = 0;
  private error1 = 0;

  constructor(
    private readonly f: Fn,
    private readonly work: Work,
    private readonly singular: Singular
  ) {}

  get value(): number {
    return this.sum + this.rest;
  }

  add(value: number, abs: number, error: number): void {
    const sum = this.sum + value;
    const big = Math.abs(this.sum) >= Math.abs(value);
    this.rest += big ? this.sum - sum + value : value - sum + this.sum;
    this.sum = sum;
    this.abs += abs;
    this.error += error;
  }

  /** Adds everything between the first and the last stop. `special` ones deserve a closer look. */
  over(stops: readonly number[], special?: (stop: number) => boolean): this {
    const { work } = this;
    const n = stops.length - 1;
    // of every stretch: value, abs, error, and what may be hidden at an end
    const seen = new Float64Array(4 * n);
    let { abs } = this;
    for (let i = 0; i < n; i++) {
      const l = stops[i];
      const r = stops[i + 1];
      this.measure(l, r);
      if (work.lost) return this;
      seen[4 * i] = this.value1;
      seen[4 * i + 1] = this.abs1;
      seen[4 * i + 2] = this.error1;
      abs += this.abs1;
      if (!special) continue;
      if (special(l)) seen[4 * i + 3] = this.hidden(l, 1, r - l);
      if (special(r)) {
        const more = this.hidden(r, -1, r - l);
        if (more > seen[4 * i + 3]) seen[4 * i + 3] = -more;
      }
    }
    work.scale = Math.max(work.scale, abs);
    const room = ROOM * work.scale;
    const later: [l: number, r: number, open: number, hidden: boolean][] = [];
    for (let i = 0; i < n && !work.lost; i++) {
      const error = seen[4 * i + 2];
      const hidden = seen[4 * i + 3];
      const l = stops[i];
      const r = stops[i + 1];
      if (Math.abs(hidden) > 1e-7 * work.scale) later.push([l, r, hidden > 0 ? LEFT : RIGHT, true]);
      else if (error <= room) this.add(seen[4 * i], seen[4 * i + 1], error);
      else {
        const open = (special?.(l) ? LEFT : 0) | (special?.(r) ? RIGHT : 0);
        if (open) later.push([l, r, open, false]);
        else this.settle(this.look(l, r, 0), 0, 0);
      }
    }
    // the ends come last: by now it is known what kind of function this is
    for (const [l, r, open, hidden] of later) {
      if (hidden) this.towards(l, r, open);
      else this.settle(this.look(l, r, open), 0, 0);
    }
    return this;
  }

  private measure(l: number, r: number): void {
    const { ys, f, work } = this;
    const c = (l + r) / 2;
    const h = (r - l) / 2;
    work.left -= COUNT + 2;
    let fine = 0;
    let rough = 0;
    let abs = 0;
    for (let i = 0; i < COUNT; i++) {
      const x = c + h * NODE[i];
      let y = f(x);
      if (y - y !== 0) y = this.around(x, h * 1e-6);
      ys[i] = y;
      fine += FINE[i] * y;
      rough += ROUGH[i] * y;
      abs += FINE[i] * Math.abs(y);
    }
    let spread = 0;
    let first = 0;
    let last = 0;
    for (let i = 0; i < COUNT; i++) {
      spread += FINE[i] * Math.abs(ys[i] - fine / 2);
      first += AT_END[LAST - i] * ys[i];
      last += AT_END[i] * ys[i];
    }
    // the finer rule is much better than the difference between the two
    const apart = spread > 0 ? (200 * Math.abs(fine - rough)) / spread : 0;
    const inside = spread * Math.min(1, apart * Math.sqrt(apart));
    // a jump between an end and the first place is seen by neither of them
    let left = Math.abs(f(l + h * 1e-10) - first);
    let right = Math.abs(f(r - h * 1e-10) - last);
    if (!(left <= 1e-12 * abs)) left = this.edge(l, h, first, abs, left);
    if (!(right <= 1e-12 * abs)) right = this.edge(r, -h, last, abs, right);
    this.value1 = fine * h;
    this.abs1 = abs * h;
    this.error1 = (inside + 2 * MARGIN * (left + right)) * h;
    if (this.error1 !== this.error1) work.lost = true;
  }

  /**
   * How much the value at an end really differs from the expected one. Next to a place like 0 in
   * (1 - cos x)/x² the digits run out, which looks like a jump and is none.
   */
  private edge(end: number, h: number, expected: number, abs: number, off: number): number {
    this.work.left -= 2;
    if (Number.isFinite(this.f(end))) return Math.min(off, abs);
    const nearby = Math.abs(this.f(end + h * 1e-3) - expected);
    return nearby > 1e-3 * abs ? Math.min(nearby, abs) : 0;
  }

  /** The value at a single point where there is none, from its neighbours. */
  private around(x: number, near: number): number {
    const middle = this.f(x - near) / 2 + this.f(x + near) / 2;
    if (middle - middle !== 0) this.work.lost = true;
    return middle;
  }

  /** The same, remembering what is needed to look closer. */
  private look(l: number, r: number, open: number): Stretch {
    this.measure(l, r);
    const { value1: value, abs1: abs, error1: error } = this;
    const gap = error > 1e-9 * abs ? this.widest(l, r) : null;
    return { l, r, value, abs, error, gap, open };
  }

  /** The two neighbouring places with most of the change between them. */
  private widest(l: number, r: number): readonly [number, number] | null {
    const { ys, f } = this;
    const c = (l + r) / 2;
    const h = (r - l) / 2;
    let before = f(l + h * 1e-10);
    let place = l;
    let all = 0;
    let most = 0;
    let gap: readonly [number, number] | null = null;
    for (let i = 0; i <= COUNT; i++) {
      const x = i < COUNT ? c + h * NODE[i] : r;
      const y = i < COUNT ? ys[i] : f(r - h * 1e-10);
      const change = Math.abs(y - before);
      if (change < Infinity) all += change;
      if (change > most) [most, gap] = [change, [place, x]];
      [before, place] = [y, x];
    }
    return most > 0.45 * all ? gap : null;
  }

  /**
   * How much area may be so close to an end that all places missed it, as with e^(-10⁶x). Uses
   * the values of the last stretch that was measured.
   */
  private hidden(end: number, sign: number, width: number): number {
    const { ys, f, work } = this;
    const first = ys[sign > 0 ? 0 : LAST];
    let span = 0;
    for (let i = 0; i < COUNT; i++) span = Math.max(span, Math.abs(ys[i] - first));
    work.left -= 4;
    let most = 0;
    for (let d = width / 2 ** 10; d > width / 2 ** 45; d /= 2 ** 10) {
      const off = Math.abs(f(end + sign * d) - first);
      if (off > 2 * span) most = Math.max(most, off * d);
    }
    return most;
  }

  /** Takes a stretch as it is when it is good enough, otherwise looks closer. */
  private settle(part: Stretch, depth: number, alone: number): void {
    const { work } = this;
    const { l, r, value, abs, error, gap, open } = part;
    if (work.lost) return;
    if (error <= ROOM * work.scale || work.left <= 0 || depth > 60) {
      this.add(value, abs, error);
      return;
    }
    const c = gap ? this.jump(Math.max(gap[0], l), Math.min(gap[1], r)) : NaN;
    if (c > l && c < r) {
      const left = this.look(l, c, (open & LEFT) | RIGHT);
      const right = this.look(c, r, LEFT | (open & RIGHT));
      this.settle(left, depth + 1, 0);
      this.settle(right, depth + 1, 0);
      return;
    }
    const m = (l + r) / 2;
    // many jumps get closer together towards an end, as in 1/x - ⌊1/x⌋
    if (open && depth >= (work.jumps > 3 ? 0 : 3)) {
      if (open !== (LEFT | RIGHT)) this.towards(l, r, open);
      else {
        this.towards(l, m, LEFT);
        this.towards(m, r, RIGHT);
      }
      return;
    }
    if (alone >= 5) {
      const at = this.culprit(l, r);
      if (at > l) this.towards(l, at, RIGHT);
      if (at < r) this.towards(at, r, LEFT);
      return;
    }

    const left = this.look(l, m, open & LEFT);
    const right = this.look(m, r, open & RIGHT);
    work.scale = Math.max(work.scale, this.abs + left.abs + right.abs);
    const least = Math.min(left.error, right.error);
    const most = Math.max(left.error, right.error);
    // against noise in f itself halving does not help, it even makes it worse
    if (least + most >= error && error <= 1e-9 * abs) {
      this.add(value, abs, error);
      return;
    }
    if (least > 0.1 * error && error <= 1e-9 * abs) {
      this.add(left.value, left.abs, left.error);
      this.add(right.value, right.abs, right.error);
      return;
    }
    const again = least <= 1e-4 * most && most > 0.4 * error ? alone + 1 : 0;
    this.settle(left, depth + 1, again);
    this.settle(right, depth + 1, again);
  }

  /** Where f jumps between l and r, NaN when it only is steep there. */
  private jump(l: number, r: number): number {
    const { f, work } = this;
    const inside = (r - l) * 1e-9;
    let [yl, yr] = [f(l + inside), f(r - inside)];
    const all = Math.abs(yr - yl);
    const likely = simplest(l, r);
    if (likely > l && likely < r) {
      const near = Math.min(likely - l, r - likely) * 1e-7;
      work.left -= 2;
      if (Math.abs(f(likely + near) - f(likely - near)) > 0.9 * all) {
        work.jumps++;
        return likely;
      }
    }
    for (let i = 0; i < 80; i++) {
      const m = l + (r - l) / 2;
      if (m <= l || m >= r) break;
      const y = f(m);
      work.left--;
      if (y - y !== 0) return m;
      if (Math.abs(y - yl) > Math.abs(yr - y)) [r, yr] = [m, y];
      else [l, yl] = [m, y];
      if (i === 5 && !(Math.abs(yr - yl) > 0.6 * all)) return NaN;
    }
    if (!(Math.abs(yr - yl) > 0.3 * all)) return NaN;
    work.jumps++;
    return r;
  }

  /** The point between l and r where f leaves for infinity: where it is largest, ever closer. */
  private culprit(l: number, r: number): number {
    const { f, work } = this;
    let top = l;
    for (let turn = 0; turn < 60; turn++) {
      const step = (r - l) / 8;
      if (l + step <= l) break;
      let most = -1;
      for (let i = 0; i <= 8; i++) {
        const x = i === 8 ? r : l + i * step;
        const size = Math.abs(f(x));
        if (!(size < Infinity)) return x;
        if (size > most) [most, top] = [size, x];
      }
      work.left -= 9;
      l = Math.max(l, top - step);
      r = Math.min(r, top + step);
      if (l <= 0 && r >= 0 && r - l < 1e-200) return 0;
    }
    return top;
  }

  /** From one end of a stretch to its other end, which is a singular point. */
  private towards(l: number, r: number, open: number): void {
    const { f, work } = this;
    if (work.lost) return;
    const [at, sign] = open & LEFT ? [l, 1] : [r, -1];
    const found = this.singular(f, at, sign, r - l, work);
    if (found) this.add(found.value, found.abs, found.error);
    else work.lost = true;
  }
}

/** The number between l and r that somebody would have typed, if there is exactly one. */
function simplest(l: number, r: number): number {
  for (const n of [1, 2, 10, 20, 100]) {
    const first = Math.floor(l * n) + 1;
    if (first / n < r) return (first + 1) / n < r ? NaN : first / n;
  }
  return NaN;
}
