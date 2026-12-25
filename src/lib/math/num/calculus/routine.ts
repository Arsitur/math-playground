/**
 * An area inside another one is asked for thousands of times, and most likely always about the same
 * kind of function. When that is a smooth one, a few dozen values do instead of hundreds: two areas
 * inside each other take a tenth of the time, and three of them a hundredth.
 *
 * But who looks at fewer places misses more. So it is all or nothing. A routine is good for one
 * outermost area only as long as it has an answer for every single one inside, and every now and
 * then it is compared with the careful way. If they do not agree, everything begins again without.
 */

import { beat } from '../../clock';
import { doubt, measuring, outermost, type Outermost } from './accuracy';
import { neat, type Guess } from './heading';

type Fn = (x: number) => number;

/** An area, and the same with everything counted as positive. */
interface Found {
  value: number;
  abs: number;
}

const EPS = Number.EPSILON;
/** How well it has to agree with the careful way, as a part of everything that was added up. */
const CLOSE = 1e-11;
/** So many are compared one by one in short distances, and then ever fewer. */
const FIRST = 150;
const OFTEN = 17;
/** Zero everywhere is suspicious: so many times it is looked at again. */
const EMPTY = 200;
/** It may have no answer now and then, for a function that is not quite like the others. */
const FAILED = 5;

/** Where the function of the last one had most of what there is under it, and how wide that was. */
interface Place {
  middle: number;
  wide: number;
}

/** It gets better and better, but would take longer than the careful way. */
const TOO_MANY = Symbol('too many');

export class Routine {
  /** Where the function of the last one that had any jumped. */
  jumps: readonly number[] = [];
  /** For which one all of this is. */
  #outermost: Outermost | undefined;
  #count = 0;
  #next = 1;
  #empty = 0;
  #failed = 0;
  /** The last one had no area: 1/(x + y) has none where y is 0, and a little further on neither. */
  #isEndless = false;
  #way = 0;
  #place: Place = { middle: 0, wide: 1 };

  /** The area under f from a to b, inside another one. `careful` is how to find out without this. */
  area(f: Fn, a: number, b: number, careful: () => Guess): number {
    if (this.#outermost !== outermost()) this.#begin();
    if (outermost()?.unfit.has(this)) return careful().value;
    beat();
    const count = ++this.#count;
    if (this.#isEndless) {
      const { value } = careful();
      this.#isEndless = !Number.isFinite(value);
      return value;
    }
    const before = this.#way;
    const found = this.#find(f, a, b);
    if (found === TOO_MANY) return careful().value;
    if (!found) {
      const { value } = careful();
      this.#way = before;
      this.#isEndless = !Number.isFinite(value);
      if (!this.#isEndless && ++this.#failed > FAILED + count / 16) outermost()?.unfit.add(this);
      return value;
    }

    const { value, abs } = found;
    const isEmpty = abs === 0 && (++this.#empty < EMPTY || this.#empty % 8 === 0);
    if (count >= this.#next || isEmpty || this.#way !== before) {
      if (count >= this.#next) this.#next = count < FIRST ? count + OFTEN : Math.ceil(1.5 * count);
      const { value: exact, error } = careful();
      if (!(Math.abs(exact - value) <= CLOSE * abs + 2 * error)) return this.#stop(exact);
    }
    return neat({ value, error: EPS * abs }, abs);
  }

  #begin(): void {
    this.#outermost = outermost();
    this.#count = this.#empty = this.#failed = this.#way = 0;
    this.#isEndless = false;
    this.#next = 1;
    this.#place = { middle: 0, wide: 1 };
    this.jumps = [];
  }

  /** The first way that does. Who comes to it later does not go back: it can do all the others can. */
  #find(f: Fn, a: number, b: number): Found | null | typeof TOO_MANY {
    const ways = a === -Infinity || b === Infinity ? ENDLESS : FINITE;
    const before = this.#way;
    let isClose = false;
    for (; this.#way < ways.length; this.#way++) {
      const way = ways[this.#way];
      const found = measuring((room) => way(f, a, b, room, this.#count % 2 === 0, this.#place));
      if (found && found !== TOO_MANY) return found;
      isClose ||= found === TOO_MANY;
    }
    if (!isClose) return null;
    this.#way = before;
    return TOO_MANY;
  }

  /** Wrong for this kind of function. When it is the first one, all is well with `exact`. */
  #stop(exact: number): number {
    if (this.#count > 1) doubt(this);
    outermost()?.unfit.add(this);
    return exact;
  }
}

/** One way to work out an area with few values. Null when this function is not made for it. */
type Way = (
  f: Fn,
  a: number,
  b: number,
  room: number,
  isOther: boolean,
  place: Place
) => Found | null | typeof TOO_MANY;

// ------------------------------------------------------------------ smooth functions

/** Values at the places where cos(kθ) has its highest and lowest points, close together at the ends. */
interface Places {
  /** From -1 to 1. */
  readonly at: Float64Array;
  /** How much each of them counts, after Clenshaw and Curtis. */
  readonly weight: Float64Array;
  /** What the last few terms of the polynomial through all of them are made of. */
  readonly last: readonly Float64Array[];
}

const LEAST = [32, 40];
const MOST = 512;
/** How many of the last terms have to be next to nothing. */
const TERMS = 6;

const known = new Map<number, Places>();

function placesFor(n: number): Places {
  let places = known.get(n);
  if (places) return places;
  const wave = Float64Array.from({ length: 2 * n }, (_, k) => Math.cos((Math.PI * k) / n));
  const cos = (k: number) => wave[k % (2 * n)];
  const at = Float64Array.from({ length: n + 1 }, (_, j) => (2 * j === n ? 0 : -cos(j)));
  const isEnd = (j: number) => j === 0 || j === n;
  const weight = Float64Array.from({ length: n + 1 }, (_, j) => {
    let sum = 1;
    for (let k = 1; k <= n / 2; k++) sum -= ((2 * k === n ? 1 : 2) * cos(2 * j * k)) / (4 * k * k - 1);
    return ((isEnd(j) ? 1 : 2) * sum) / n;
  });
  const last = Array.from({ length: TERMS }, (_, k) =>
    Float64Array.from({ length: n + 1 }, (_, j) => ((isEnd(j) ? 1 : 2) * cos(j * (n - k))) / n)
  );
  known.set(n, (places = { at, weight, last }));
  return places;
}

/**
 * The area under g from -1 to 1. A smooth function is as good as a polynomial, and one can see when
 * its terms have come to an end. `tries`: how often to double the number of places. `size`: of what
 * this is only a part.
 */
function smooth(g: Fn, room: number, isOther: boolean, tries = 5, size = 0): Found | null {
  let before: Float64Array | undefined;
  for (let n = LEAST[+isOther], k = 0; n <= MOST && k < tries; n *= 2, k++) {
    const { at, weight, last } = placesFor(n);
    const y = new Float64Array(n + 1);
    let value = 0;
    let abs = 0;
    for (let j = 0; j <= n; j++) {
      y[j] = before && j % 2 === 0 ? before[j / 2] : g(at[j]);
      if (y[j] - y[j] !== 0) return null;
      value += weight[j] * y[j];
      abs += weight[j] * Math.abs(y[j]);
    }
    const isOver = last.every((part) => {
      let term = 0;
      for (let j = 0; j <= n; j++) term += part[j] * y[j];
      return Math.abs(term) <= Math.max(room, 1e-13) * Math.max(abs, size);
    });
    if (isOver) return { value, abs };
    before = y;
  }
  return null;
}

/** The value where f has none, as in sin(x)/x, from right next to it. */
function valueAt(f: Fn, x: number, near: number): number {
  const y = f(x);
  if (y - y === 0) return y;
  const step = Math.max(near, 4 * EPS * Math.abs(x));
  const [before, after] = [f(x - step), f(x + step)];
  if (before - before !== 0) return after;
  return after - after !== 0 ? before : before / 2 + after / 2;
}

const plain: Way = (f, a, b, room, isOther) => {
  const h = (b - a) / 2;
  const c = a + h;
  const g = (u: number) => {
    if (u === -1) return valueAt(f, a, 1e-15 * h);
    return u === 1 ? valueAt(f, b, 1e-15 * h) : valueAt(f, c + h * u, 1e-8 * h);
  };
  return times(h, smooth(g, room, isOther));
};

/** On a circle, what goes up like a root at the ends is smooth: √(1 - x²). */
const round: Way = (f, a, b, room, isOther) => {
  const h = (b - a) / 2;
  const c = a + h;
  const g = (u: number) => {
    if (Math.abs(u) === 1) return 0;
    const turn = (Math.PI / 2) * u;
    return valueAt(f, c + h * Math.sin(turn), 1e-8 * h) * Math.cos(turn);
  };
  return times((h * Math.PI) / 2, smooth(g, room, isOther));
};

const times = (h: number, found: Found | null): Found | null =>
  found && { value: h * found.value, abs: h * found.abs };

// ------------------------------------------------------------------ anything at the ends

/** The distance between two places on the first try. Every other one halves it. */
const STEP = 1 / 8;
const TRIES = 5;

/** What has been seen of a function with equal steps in between. */
interface Seen {
  sum: number;
  abs: number;
  /** From where to where there is something. */
  from: number;
  to: number;
  /** Every value. */
  y: Map<number, number>;
}

/** Looks at g in large steps, from the middle outwards: as far as there is something to see. */
function look(g: Fn, from: number, to: number): Seen | null {
  const y = new Map([[0, g(0)]]);
  let sum = y.get(0)!;
  let abs = Math.abs(sum);
  const ends = [from, to].map((end) => {
    const step = Math.sign(end) * STEP;
    let quiet = 0;
    let t = step;
    for (; Math.abs(t) <= Math.abs(end) && quiet < 5; t += step) {
      const value = g(t);
      y.set(t, value);
      sum += value;
      abs += Math.abs(value);
      quiet = abs > 0 && Math.abs(value) <= 1e-19 * abs ? quiet + 1 : 0;
    }
    return t - step;
  });
  return sum - sum === 0 ? { sum, abs, from: ends[0], to: ends[1], y } : null;
}

/**
 * The area under g over the whole line, for functions that fall off to both sides faster than any
 * exponential. Nothing is quicker there than equal steps.
 */
function falling(g: Fn, seen: Seen, room: number): Found | null | typeof TOO_MANY {
  let { sum, abs } = seen;
  if (abs === 0) return { value: 0, abs };
  let value = sum * STEP;
  let off = Infinity;
  let steady = 0;
  for (let k = 1; k < TRIES; k++) {
    const step = STEP / 2 ** k;
    for (let t = seen.from + step; t < seen.to; t += 2 * step) {
      const y = g(t);
      sum += y;
      abs += Math.abs(y);
    }
    if (sum - sum !== 0) return null;
    const now = Math.abs(sum * step - value) / (abs * step);
    value = sum * step;
    if (now <= Math.max(room, 1e-13)) return { value, abs: abs * step };
    // next to a jump or a corner every try is only twice or four times as good as the one before
    steady = now < off / 20 ? steady + 1 : 0;
    off = now;
  }
  // or very close to an end the digits run out
  return steady > 1 || off < 1e-7 ? TOO_MANY : null;
}

const add = (a: ReturnType<Way>, b: ReturnType<Way>): ReturnType<Way> => {
  if (!a || !b) return null;
  if (a === TOO_MANY || b === TOO_MANY) return TOO_MANY;
  return { value: a.value + b.value, abs: a.abs + b.abs };
};

/** Closer and closer to both ends, twice as fast every time: for what is only special there. */
const toEnds: Way = (f, a, b, room) => {
  const h = (b - a) / 2;
  const g = (t: number) => {
    const u = (Math.PI / 2) * Math.sinh(Math.abs(t));
    // how far it is to the end, without losing its digits
    const near = (h * Math.exp(-u)) / Math.cosh(u);
    const x = t < 0 ? a + near : b - near;
    if (x === a || x === b) return 0;
    return (valueAt(f, x, 1e-8 * near) * h * (Math.PI / 2) * Math.cosh(t)) / Math.cosh(u) ** 2;
  };
  // next to 0 there are always smaller numbers
  const seen = look(g, a === 0 ? -5.75 : -3.25, b === 0 ? 5.75 : 3.25);
  return seen && falling(g, seen, room);
};

/** The same on both sides of 0, where things tend to happen. */
const toZero: Way = (f, a, b, room, isOther, place) =>
  a < 0 && b > 0 ? add(toEnds(f, a, 0, room, isOther, place), toEnds(f, 0, b, room, isOther, place)) : null;

/** How often a stretch may be halved. */
const HALVES = 8;

/**
 * Octave by octave towards both ends and towards 0: for whatever is special a little before that.
 * Every octave of 1/√(x² + 10⁻²⁰) has as much in it as the one before, and that ends at 10⁻¹⁰.
 */
const inOctaves: Way = (f, a, b, room, isOther) => {
  const all: Found = { value: 0, abs: 0 };
  /** Adds what there is from s to t. */
  const over = (g: Fn, s: number, t: number, halves: number): boolean => {
    const h = (t - s) / 2;
    const found = smooth((u) => g(s + h * (1 + u)), room, isOther, 2, all.abs / h);
    if (found) {
      all.value += h * found.value;
      all.abs += h * found.abs;
      return true;
    }
    const m = s + h;
    return halves > 0 && over(g, s, m, halves - 1) && over(g, m, t, halves - 1);
  };
  /** Adds what there is from `end` up to `width` further, where nothing is special. */
  const from = (end: number, width: number): boolean => {
    const all0 = all.abs;
    const near = (x: number) => valueAt(f, end + x, 1e-8 * Math.abs(x));
    if (over((x) => near(Math.sign(width) * x), 0, Math.abs(width), 0)) return true;
    const g = (s: number) => {
      const x = width * Math.exp(-s);
      return end + x === end ? 0 : near(x) * Math.abs(x);
    };
    // next to 0 there are always smaller numbers
    const last = end ? 37 : 740;
    for (let s = 0, step = 1; s < last; s += step, step *= 2) {
      const before = all.abs;
      if (!over(g, s, Math.min(s + step, last), HALVES)) return false;
      if (step > 8 && all.abs > all0 && all.abs - before <= (room / 8) * all.abs) return true;
    }
    return true;
  };
  const m = a + (b - a) / 2;
  const isOver = a < 0 && b > 0;
  const parts = isOver ? [[a, -a / 2], [0, a / 2], [0, b / 2], [b, -b / 2]] : [[a, m - a], [b, m - b]];
  return parts.every(([end, width]) => from(end, width)) ? all : null;
};

/**
 * With infinity at one end, or at both. Large and small numbers are as easy, once it is known how
 * large: that is most likely about the same as the last time.
 */
const toInfinity: Way = (f, a, b, room, _, place) => {
  const isBoth = a === -Infinity && b === Infinity;
  const [end, sign] = a === -Infinity ? [b, -1] : [a, 1];
  for (let turn = 0; turn < 12; turn++) {
    const { middle, wide } = place;
    const placeOf = (t: number) => {
      const u = (Math.PI / 2) * Math.sinh(t);
      return isBoth ? middle + wide * Math.sinh(u) : end + sign * wide * Math.exp(u);
    };
    const g = (t: number) => {
      const x = placeOf(t);
      if (!isBoth && x === end) return 0;
      const y = f(x);
      const u = (Math.PI / 2) * Math.sinh(t);
      // what is nothing stays nothing, however far out it is
      return y && y * wide * (Math.PI / 2) * Math.cosh(t) * (isBoth ? Math.cosh(u) : Math.exp(u));
    };
    const seen = look(g, -5.5, 5.5);
    if (!seen || seen.abs === 0) return seen && { value: 0, abs: 0 };
    const [low, half, high] = quarters(seen).map(placeOf);
    // all of it may be at a single place
    const least = Math.abs(placeOf(STEP / 4) - placeOf(-STEP / 4));
    const now = isBoth ? Math.max((high - low) / 2, least / 8) : Math.abs(half - end);
    const isFar = isBoth && Math.abs(half - middle) > 2 * wide;
    if (!isFar && now < 8 * wide && now > wide / 8) return falling(g, seen, room);
    if (!(now > 0 && now < Infinity)) return null;
    [place.middle, place.wide] = [isBoth ? half : 0, now];
  }
  return null;
};

/** Up to where a quarter, half and three quarters of everything is. */
function quarters({ abs, y }: Seen): number[] {
  const all = [...y].sort(([s], [t]) => s - t);
  return [1, 2, 3].map((k) => {
    let sum = 0;
    return all.find(([, value]) => (sum += Math.abs(value)) >= (k * abs) / 4)?.[0] ?? 0;
  });
}

const fromZero: Way = (f, a, b, room, isOther, place) => {
  if (a > -Infinity || b < Infinity) return null;
  const there = toInfinity(f, 0, b, room, isOther, place);
  return add(toInfinity(f, a, 0, room, isOther, place), there);
};

const FINITE: readonly Way[] = [plain, round, toEnds, toZero, inOctaves];
const ENDLESS: readonly Way[] = [toInfinity, fromZero];
