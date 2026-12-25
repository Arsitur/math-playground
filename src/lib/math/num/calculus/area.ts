/**
 * The area under one stretch of a curve.
 *
 * Fifteen values per stretch, placed by Gauss and Kronrod, give an area and an idea of its error;
 * bad stretches are halved. That is quick for smooth functions and hopeless at a jump or a pole.
 * So jumps are looked up and cut at, and what happens towards a singular point is handed over.
 */

import { beat } from '../../clock';
import { closeBy, jitter } from './digits';

type Fn = (x: number) => number;

const EPS = Number.EPSILON;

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

/** What the parts of one integral share. */
export interface Work {
  /** An error below this part of the whole area is as good as none. */
  readonly room: number;
  /** The area so far with everything counted as positive. Errors are compared with it. */
  scale: number;
  /** How many more values may be asked for. */
  left: number;
  /** Not defined somewhere on the way, or without an end. */
  lost: boolean;
  jumps: number;
  /** How many stretches were taken as they are, because the digits of f have run out there. */
  noise: number;
  /** The part of the error that comes from that, and that no closer look would make any smaller. */
  fuzz: number;
}

export interface Part {
  value: number;
  /** The same with everything counted as positive. */
  abs: number;
  error: number;
  /** What there is besides that and has no end: UP, DOWN, or both of them, and then there is no area. */
  far?: number;
}

export const UP = 1;
export const DOWN = 2;

/** Which ends of a stretch may be special: a bound, a jump, a pole, or 0. */
export const LEFT = 1;
export const RIGHT = 2;

/** From a singular point to `width` further, to the right for sign 1. Null without an area. */
export type Singular = (f: Fn, at: number, sign: number, width: number, w: Work) => Part | null;

interface Stretch extends Part {
  l: number;
  r: number;
  /** The area between the curve and its own mean. */
  spread: number;
  /** What the two rules differ by. */
  apart: number;
  /** Two neighbouring places that most of the change lies between. */
  gap: readonly [number, number] | null;
  open: number;
}

export class Area implements Part {
  abs = 0;
  error = 0;
  far = 0;
  /** How far off a single value may be, as a part of itself, because its place had to be rounded. */
  grain = 0;
  private sum = 0;
  private rest = 0;
  private readonly ys = new Float64Array(COUNT);
  // about the stretch that was measured last
  private value1 = 0;
  private abs1 = 0;
  private error1 = 0;
  private spread1 = 0;
  private apart1 = 0;

  constructor(
    private readonly f: Fn,
    private readonly work: Work,
    private readonly singular: Singular
  ) {}

  get value(): number {
    return this.sum + this.rest;
  }

  add(value: number, abs: number, error: number, far = 0): void {
    this.far |= far;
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
    if (n === 1 && !special) return this.stretch(stops[0], stops[1]);
    // of every stretch: value, abs, error, and what may be hidden at an end
    const seen = new Float64Array(4 * n);
    let { abs } = this;
    let more = 0;
    for (let i = 0; i < n; i++) {
      beat();
      const l = stops[i];
      const r = stops[i + 1];
      this.measure(l, r);
      if (work.lost) return this;
      seen[4 * i] = this.value1;
      seen[4 * i + 1] = this.abs1;
      seen[4 * i + 2] = this.error1;
      abs += this.abs1;
      if (!special) continue;
      const before = special(l) ? this.hidden(l, 1, r - l) : 0;
      const after = special(r) ? this.hidden(r, -1, r - l) : 0;
      seen[4 * i + 3] = after > before ? -after : before;
      more = Math.max(more, before, after);
    }
    // without what is hidden, rounding could be all there is to compare errors with
    work.scale = Math.max(work.scale, abs, more / 16);
    const room = work.room * work.scale;
    const later: [l: number, r: number, open: number, hidden: boolean][] = [];
    for (let i = 0; i < n && !work.lost; i++) {
      const error = seen[4 * i + 2];
      const hidden = seen[4 * i + 3];
      const l = stops[i];
      const r = stops[i + 1];
      if (Math.abs(hidden) > 1e-7 * work.scale) later.push([l, r, hidden > 0 ? LEFT : RIGHT, true]);
      else if (error <= room || this.isGrain(error, seen[4 * i + 1])) this.add(seen[4 * i], seen[4 * i + 1], error);
      else {
        const open = (special?.(l) ? LEFT : 0) | (special?.(r) ? RIGHT : 0);
        if (open) later.push([l, r, open, false]);
        else this.settle(this.look(l, r, 0), 0, 0);
      }
    }
    // the ends come last: by now it is known what kind of function this is
    for (const [l, r, open, hidden] of later) {
      const part = this.look(l, r, open);
      if (hidden) this.ending(part);
      else this.settle(part, 0, 0);
    }
    return this;
  }

  /** The same without any stops in between. */
  private stretch(l: number, r: number): this {
    const { work } = this;
    beat();
    this.measure(l, r);
    if (work.lost) return this;
    work.scale = Math.max(work.scale, this.abs + this.abs1);
    if (this.error1 <= work.room * work.scale) this.add(this.value1, this.abs1, this.error1);
    else this.settle(this.measured(l, r, 0), 0, 0);
    return this;
  }

  /** As good as it gets with rounded places. */
  private isGrain(error: number, abs: number): boolean {
    const { grain } = this;
    return grain > 0 && error <= abs * (4 * grain + (100 * grain) ** 1.5);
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
      if (y - y !== 0) y = this.around(x, Math.max(h * 1e-6, 4e-16 * Math.abs(x)));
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
    this.spread1 = spread * h;
    this.apart1 = Math.abs(fine - rough) * h;
    this.error1 = (inside + 2 * MARGIN * (left + right)) * h;
    if (this.error1 !== this.error1) work.lost = true;
  }

  /**
   * How much the value at an end really differs from the expected one. Next to a place like 0 in
   * (1 - cos x)/x² the digits run out, which looks like a jump and is none.
   */
  private edge(end: number, h: number, expected: number, abs: number, off: number): number {
    this.work.left -= 2;
    if (Number.isFinite(this.f(end))) return off;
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
    beat();
    this.measure(l, r);
    return this.measured(l, r, open);
  }

  /** What there is to know about the stretch that was measured last. */
  private measured(l: number, r: number, open: number): Stretch {
    const { value1: value, abs1: abs, error1: error, spread1: spread, apart1: apart } = this;
    const gap = error > 1e-9 * abs ? this.widest(l, r) : null;
    return { l, r, value, abs, error, spread, apart, gap, open };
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

  /**
   * Takes a stretch as it is when it is good enough, otherwise looks closer. `alone`: how many times
   * nearly all of the error was in one of the halves, or below 0, how many times a tiny one stayed.
   */
  private settle(part: Stretch, depth: number, alone: number): void {
    const { work } = this;
    const { l, r, value, abs, error, apart, gap, open } = part;
    if (work.lost) return;
    if (error <= work.room * work.scale || this.isGrain(error, abs) || work.left <= 0 || depth > 60) {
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
    // many jumps get closer together towards an end, as in 1/x - ⌊1/x⌋
    if (open && depth >= (work.jumps > 3 ? 0 : 3)) {
      this.ending(part);
      return;
    }
    // something that small is a jump of one digit rather than a singular point: halving gets there
    if (alone >= 5 && error > 1e-6 * abs) {
      this.instead(abs, 0);
      this.beside(this.culprit(l, r), l, r);
      return;
    }

    const m = (l + r) / 2;
    const left = this.look(l, m, open & LEFT);
    const right = this.look(m, r, open & RIGHT);
    this.instead(abs, left.abs + right.abs);
    if (left.abs + right.abs < 1e-3 * abs && !work.lost && depth < 40) {
      // one place met something narrow, and now none does
      const { top, width, stops } = peak(this.f, this.highest(l, r), (r - l) / 16, l, r);
      const at = this.culprit(Math.max(l, top - width), Math.min(r, top + width));
      if (this.isPole(at)) this.beside(at, l, r);
      else this.over(stops);
      return;
    }
    const least = Math.min(left.error, right.error);
    const most = Math.max(left.error, right.error);
    // against noise in f itself halving does not help, it even makes it worse
    if (least + most >= error && error <= 1e-9 * abs) {
      this.add(value, abs, error);
      return;
    }
    const noise = depth > 0 && least + most > 0.2 * error ? this.noise(part, depth > 1) : 0;
    if (noise) {
      work.noise++;
      this.add(left.value + right.value, left.abs + right.abs, noise);
      return;
    }
    if (least > 0.1 * error && error <= 1e-9 * abs) {
      this.add(left.value, left.abs, left.error);
      this.add(right.value, right.abs, right.error);
      return;
    }
    // half of it is smooth, the other half is not at all: perhaps that is only a corner
    const bent = least <= 1e-4 * most ? (left.error < right.error ? right : left) : null;
    const corner = bent ? this.corner(bent.l, bent.r) : NaN;
    if (bent && corner === corner) {
      this.settle(bent === left ? right : left, depth + 1, 0);
      this.settle(this.look(bent.l, corner, bent.open & LEFT), depth + 1, 0);
      this.settle(this.look(corner, bent.r, bent.open & RIGHT), depth + 1, 0);
      return;
    }
    const isTiny = apart <= 1e-6 * abs;
    const isAlone = least <= (isTiny ? 1e-4 : 0.1) * most && most > 0.25 * error;
    const isStuck = isTiny && !isAlone && least + most > 0.2 * error;
    // many tiny jumps, where the last digit changes only every now and then
    if (isStuck && alone < -2) {
      work.noise++;
      this.add(left.value, left.abs, Math.min(left.error, left.apart));
      this.add(right.value, right.abs, Math.min(right.error, right.apart));
      return;
    }
    // a pole that happens to be next to where it was cut is not alone in its half, but still there,
    // and so it is when only one of the places was very close to it
    const wasClose = left.abs + right.abs < abs / 2;
    const stays = alone > 0 && (wasClose || least + most > 0.2 * error) ? alone : 0;
    const again = isAlone ? Math.max(alone, 0) + 1 : isStuck ? Math.min(alone, 0) - 1 : stays;
    this.settle(left, depth + 1, again);
    this.settle(right, depth + 1, again);
  }

  /**
   * There is `now` where `before` was. One place right next to a pole is enough to make a stretch
   * look so large that no error seems to count any more.
   */
  private instead(before: number, now: number): void {
    const { work } = this;
    if (before > work.scale / 2 && now < before / 2) work.scale += now - before;
    work.scale = Math.max(work.scale, this.abs + now);
  }

  /**
   * How far off the area is because the digits of f have run out, as in 1/(1 - 0.999999999x) just
   * before 1, or in (x + 1)² - x² - 2x - 1. 0 when they have not, or not enough to be the reason for
   * the error. `again`: also when that shows only in larger steps, as in 1/x² + 1000 - 1000, which
   * goes down in stairs.
   */
  private noise({ l, r, error, spread }: Stretch, again: boolean): number {
    const { f, work, grain } = this;
    const width = r - l;
    const isReason = (off: number) => {
      // the same as the error in `measure`, for values that are off by so much
      const apart = (100 * off) / spread;
      return error <= 4 * spread * Math.min(1, apart * Math.sqrt(apart));
    };
    const seen = WITHIN.map((place) => {
      const x = l + width * place;
      return jitter(f, x, closeBy(x, grain, 1e-4 * width)) * width;
    });
    work.left -= 7 * WITHIN.length;
    // next to a pole a single one of them can be as large as it likes
    const off = seen.sort((a, b) => b - a)[1];
    if (off < Infinity && isReason(off)) {
      const noise = Math.min(error, off);
      work.fuzz += noise;
      return noise;
    }
    if (!again) return 0;
    let most = 0;
    for (const place of WITHIN) {
      const here = jitter(f, l + width * place, 1e-6 * width) * width;
      work.left -= 7;
      // infinite when one of the places is just where a pole is
      if (!(here > 1e-3 * error && here < Infinity)) return 0;
      most = Math.max(most, here);
    }
    return isReason(most) ? Math.min(error, most) : 0;
  }

  /** The place with the largest value, of those that `measure` looks at. */
  private highest(l: number, r: number): number {
    let top = (l + r) / 2;
    let most = 0;
    for (let i = 0; i < COUNT; i++) {
      const x = (l + r) / 2 + ((r - l) / 2) * NODE[i];
      const y = Math.abs(this.f(x));
      if (y > most && y < Infinity) [top, most] = [x, y];
    }
    this.work.left -= COUNT;
    return top;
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
    if (!(Math.abs(yr - yl) > 0.3 * all) || this.isPole(r) || this.flickers(l, r)) return NaN;
    work.jumps++;
    return r;
  }

  /** Whether f goes back and forth next to a jump, so that it is only the last digit that changes. */
  private flickers(l: number, r: number): boolean {
    const { f, work } = this;
    const step = Math.max(r - l, 2 * EPS * Math.abs(r));
    const [yl, yr] = [f(l), f(r)];
    work.left -= 8;
    return [1, 32, 1024].some(
      (k) => Math.abs(f(l - k * step) - yl) + Math.abs(f(r + k * step) - yr) > Math.abs(yr - yl) / 2
    );
  }

  /**
   * Where f has a corner between l and r, like |x| at 0: straight lines from both sides meet there,
   * and closer up f is ever more like them. NaN when it is something else.
   */
  private corner(l: number, r: number): number {
    const { f, work } = this;
    let [a, b] = [f(l), f(r)];
    let at = NaN;
    for (let turn = 0; turn < 7; turn++) {
      const d = (r - l) / 64;
      const up = (f(l + d) - a) / d;
      const down = (b - f(r - d)) / d;
      at = l + (b - a - down * (r - l)) / (up - down);
      const [left, right] = [at - 2 * d, at + 2 * d];
      if (!(left > l && right < r)) return NaN;
      const [here, there] = [f(left), f(right)];
      work.left -= 4;
      const off = Math.abs(here - a - up * (left - l)) + Math.abs(there - b + down * (r - right));
      if (!(off <= (Math.abs(up - down) * d) / 2)) return NaN;
      [l, a, r, b] = [left, here, right, there];
    }
    return at;
  }

  /**
   * The point between l and r where f leaves for infinity, ever closer: where it bends the most.
   * How large it is says nothing. In 1/√|x - 2| - 100x² it is smaller there than anywhere else.
   */
  private culprit(l: number, r: number): number {
    const { f, work } = this;
    const y = new Float64Array(17);
    let top = (l + r) / 2;
    for (let turn = 0; turn < 60; turn++) {
      const step = (r - l) / 16;
      if (l + step <= l) break;
      for (let i = 0; i <= 16; i++) {
        const x = i === 16 ? r : l + i * step;
        y[i] = f(x);
        if (y[i] - y[i] !== 0) return x;
      }
      work.left -= 17;
      let most = -1;
      for (let i = 1; i < 16; i++) {
        const bend = Math.abs(y[i - 1] - 2 * y[i] + y[i + 1]);
        if (bend > most) [most, top] = [bend, l + i * step];
      }
      // it can be one place further on that f bends more, but not two
      l = Math.max(l, top - 2 * step);
      r = Math.min(r, top + 2 * step);
      if (l <= 0 && r >= 0 && r - l < 1e-200) return 0;
    }
    return this.sharpest(l, r, top);
  }

  /** Of the last few numbers between l and r the one that f changes most next to. */
  private sharpest(l: number, r: number, top: number): number {
    const { f } = this;
    const step = (Math.abs(top) * EPS) / 2;
    let most = -1;
    let place = top;
    for (let k = -4; k <= 4; k++) {
      const x = top + k * step;
      const y = f(x);
      if (x < l || x > r) continue;
      if (y - y !== 0) return x;
      const change = Math.abs(y - f(x - 3 * step)) + Math.abs(y - f(x + 3 * step));
      if (change > most) [most, place] = [change, x];
    }
    this.work.left -= 27;
    return place;
  }

  /** A stretch with one or two open ends, which do not matter when it has a pole of its own. */
  private ending({ l, r, abs, open }: Stretch): void {
    this.instead(abs, 0);
    const at = this.culprit(l, r);
    const isEnd = isNext(at, l) || isNext(at, r);
    if (!isEnd && this.isSharp(at, at - l > r - at ? l - at : r - at)) {
      const before = open & LEFT ? (l + at) / 2 : l;
      const after = open & RIGHT ? (at + r) / 2 : r;
      if (before > l) this.settle(this.look(l, before, LEFT), 0, 0);
      this.towards(before, at, RIGHT);
      this.towards(at, after, LEFT);
      if (after < r) this.settle(this.look(after, r, RIGHT), 0, 0);
    } else if (open !== (LEFT | RIGHT)) this.towards(l, r, open);
    else {
      const m = (l + r) / 2;
      this.towards(l, m, LEFT);
      this.towards(m, r, RIGHT);
    }
  }

  /**
   * On both sides of a singular point between l and r. When it is next to one of them, then it is
   * there: whoever comes from the other side of that end cannot tell the difference either, and has
   * already counted what is in between.
   */
  private beside(at: number, l: number, r: number): void {
    if (!isNext(at, l)) this.towards(l, isNext(at, r) ? r : at, RIGHT);
    if (!isNext(at, r)) this.towards(isNext(at, l) ? l : at, r, LEFT);
  }

  /** Whether f still changes when it is already very close to x, on the side of x + width. */
  private isSharp(x: number, width: number): boolean {
    const [a, b, c] = [1, 1e-4, 1e-9].map((part) => this.f(x + part * width));
    return !(Math.abs(c - b) <= 0.1 * Math.abs(b - a));
  }

  /** Whether f changes ever faster up to the last digits that numbers have. */
  private isPole(x: number): boolean {
    const step = 8 * EPS * Math.abs(x) || 1e-300;
    return [step, -step].some((d) => {
      const [a, b, c] = [16, 4, 1].map((k) => this.f(x + k * d));
      const change = Math.abs(c - b);
      return !(change <= 0.9 * Math.abs(b - a) || change <= 1e-6 * Math.abs(c));
    });
  }

  /** From one end of a stretch to its other end, which is a singular point. */
  private towards(l: number, r: number, open: number): void {
    const { f, work } = this;
    if (work.lost || !(r > l)) return;
    const [at, sign] = open & LEFT ? [l, 1] : [r, -1];
    const found = this.singular(f, at, sign, r - l, work);
    if (found) this.add(found.value, found.abs, found.error, found.far);
    else work.lost = true;
  }
}

/** The last few numbers before π/2 are as good as π/2 itself. */
const isNext = (a: number, b: number): boolean => Math.abs(a - b) <= 8 * EPS * Math.abs(b);

/** Some places within a stretch. */
const WITHIN = [0.2137, 0.4871, 0.6719, 0.8923];

export interface Peak {
  top: number;
  /** Not further away from the top than that it still has a quarter of its height. */
  width: number;
  /** From l to r. Away from the top they are twice as far apart every time. */
  stops: number[];
}

/** The narrow peak that `x` is on: from there it goes uphill, in steps of at most `step`. */
export function peak(f: Fn, x: number, step: number, l: number, r: number): Peak {
  const height = (at: number) => (at > l && at < r ? Math.abs(f(at)) : NaN);
  let top = x;
  let most = height(x);
  for (let near = step; near > 1e-9 * step; near /= 2) {
    for (let k = 0; k < 40; k++) {
      const [before, after] = [height(top - near), height(top + near)];
      if (before > most && !(after > before)) [top, most] = [top - near, before];
      else if (after > most) [top, most] = [top + near, after];
      else break;
    }
  }
  let width = step;
  const isPast = () => !(height(top - width) > most / 4 || height(top + width) > most / 4);
  while (width > 1e-9 * step && isPast()) width /= 2;
  const stops = [top];
  for (let d = width; top - d > l; d *= 2) stops.unshift(top - d);
  for (let d = width; top + d < r; d *= 2) stops.push(top + d);
  return { top, width, stops: [l, ...stops, r] };
}

/** The number between l and r that somebody would have typed, if there is exactly one. */
function simplest(l: number, r: number): number {
  for (const n of [1, 2, 10, 20, 100]) {
    const first = Math.floor(l * n) + 1;
    if (first / n < r) return (first + 1) / n < r ? NaN : first / n;
  }
  return NaN;
}
