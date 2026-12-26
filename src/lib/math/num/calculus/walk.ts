/**
 * One walk towards the place where a limit is, in steps that halve.
 *
 * Going as close as possible is not the best way: (1 - cos x)/x² is 0 at x = 10⁻⁹, because the
 * digits have run out. So the first part of the way that already points somewhere decides, and
 * places in between have to agree with it.
 *
 * But nothing before it may show that it is only rounding, and nothing further on may lead away from
 * there. That can be rounding as well, and then it does not count, or something that begins later,
 * like the 1 in x²/(10⁸ + x²).
 */

import { ifQuick } from '../../clock';
import { MathError } from '../../value';
import type { Jump } from './digits';
import { heading, LOST, neat, type Guess } from './heading';
import { BETWEEN, largest, sprinkle, Steps, STEPS, type Way } from './steps';

type Fn = (x: number) => number;

/** `size` is how large the values were on the way: rounding is measured against that. */
export interface Arrival extends Guess {
  size: number;
}

/** Where a walk has led to. */
export type Walk =
  | { is: 'there'; so: Arrival }
  /** Nowhere: there is no pattern in it. */
  | { is: 'lost' }
  /** There are no values on this side. */
  | { is: 'nothing' }
  /** Something in it becomes too large for the computer before anything is clear. */
  | { is: 'cut'; h: number }
  /** It looked like `so`, but something else begins at distance `h`. */
  | { is: 'later'; h: number; so?: Arrival }
  /** From distance `h` on it is all rounding, and nothing was clear before that. */
  | { is: 'fuzzy'; h: number };

const away = (sign: number): Walk => ({ is: 'there', so: { value: sign * Infinity, error: 0, size: Infinity } });

const WINDOWS = [8, 11, 14, 18, 22, 27, 33, 40, STEPS];
/** How exactly the way has to point somewhere. Less will do when the function itself is noisy. */
const STRICT = [1e-11, 1e-9, 1e-7];
/** What has stood still for fewer steps than this may just not have begun: max(0, x - 200). */
const STILL = 14;
/** How long to look whether something else comes later, in milliseconds. */
const GLANCE = 50;

const distances = (s: readonly number[], value: number): number[] => s.map((y) => Math.abs(y - value));

/** Goes from `far` towards the goal. */
export function follow(f: Fn, way: Way): Walk {
  const steps = new Steps(f, way);
  const found = missing(steps) ?? search(steps);
  if (found && found.is !== 'fuzzy') return found;
  const grown = growing(steps);
  if (grown && grown.is !== 'fuzzy') return grown;
  if (found ?? grown) return found ?? grown!;
  const s = steps.first(STEPS);
  const last = s[s.length - 1];
  if (steps.refusal) {
    if (goesOn(s)) return away(Math.sign(last));
    throw steps.refusal;
  }
  const isOver = way.isEndless ? !Number.isFinite(last) : Math.abs(last) === Infinity;
  const end = noisy(steps, 1 + s.findLastIndex(Number.isFinite));
  const clear = s.slice(0, end);
  const wild = isOver ? null : (fades(steps, clear) ?? endless(steps, clear));
  if (wild) return wild;
  if (end !== undefined) return calmAfter(steps, end, s.length) ?? { is: 'fuzzy', h: steps.h(end) };
  return isOver ? tooLarge(steps, s) : { is: 'lost' };
}

/**
 * Whether there are no values towards the goal, and if so, whether there are any further on. Close to
 * it both sides of a fraction can be 0 because the digits have run out: of x - sin x nothing is left
 * below 10⁻⁸. That is not the end of a function, and neither is a number that has become too large.
 */
function missing(steps: Steps): Walk | null {
  if (steps.way.isWhole) return null;
  for (let k = Math.max(0, steps.most - 8); k < steps.most; k++) if (!Number.isNaN(steps.ask(k))) return null;
  const s = steps.first(steps.most);
  const end = s.findLastIndex((y) => y === y);
  if (steps.way.isEndless && end < 0) return null;
  if (end >= 0 && (noisy(steps, end + 1) !== undefined || !isTyped(lastPlace(steps, end)))) return null;
  for (const k of places(s.length, steps.last)) {
    if (!Number.isNaN(steps.off(k, 0))) return { is: 'later', h: steps.h(k - 1) };
  }
  return { is: 'nothing' };
}

/** The last place that has a value, when there is one at step k and none at the next. */
function lastPlace(steps: Steps, k: number): number {
  const { f, way } = steps;
  let [none, some] = [steps.h(k + 1), steps.h(k)];
  for (let i = 0; i < 60; i++) {
    const m = none + (some - none) / 2;
    if (m <= none || m >= some) break;
    if (Number.isNaN(f(way.at(m)))) none = m;
    else some = m;
  }
  return way.at(some);
}

/**
 * Whether somebody may have meant x, or its square: a number with only a few digits. But not 102.4,
 * where 2¹⁰ˣ becomes too large for the computer.
 */
const isTyped = (x: number): boolean =>
  [x, x * x, 1 / x].some((y) => isShort(y, 6)) && !isShort(1024 / x, 3) && !isShort(1024 / (x * x), 3);

const isShort = (x: number, digits: number): boolean =>
  Math.abs(Number(x.toPrecision(digits)) - x) <= 4 * Number.EPSILON * Math.abs(x);

// ——— a pattern ———

/** The part of the way that points somewhere goes up to step `last`. */
interface Found extends Arrival {
  last: number;
  /** Places in between did not agree here, and then suddenly they did. */
  odd?: number;
}

/** Null when nothing points anywhere. */
function search(steps: Steps): Walk | null {
  let end: number | undefined;
  for (;;) {
    const found = pattern(steps);
    if (!found) return end === undefined ? null : { is: 'fuzzy', h: steps.h(end) };
    const rounded = end === undefined ? (found.odd ?? roundedFrom(steps, found)) : undefined;
    if (rounded === undefined) {
      const { error, size, last } = found;
      const so: Arrival = { value: neat(found, size), error, size, last };
      const later = ifQuick(GLANCE, () => changeAfter(steps, found, so.value), () => undefined);
      return later === undefined ? { is: 'there', so } : { is: 'later', h: steps.h(later), so };
    }
    // that is what rounding has left: only what comes before it counts
    end = rounded;
    if (end < 6) return { is: 'fuzzy', h: steps.h(end) };
    steps.most = end;
  }
}

function pattern(steps: Steps): Found | null {
  interface Try extends Guess {
    /** The number of the first step that counts. */
    from: number;
    run: readonly number[];
  }
  const tries: Try[] = [];
  const tryAt = (i: number): Try => {
    if (tries[i]) return tries[i];
    const seen = steps.first(WINDOWS[i]);
    // the numbers can become too large or too small to work with, and then what came before counts
    const known = seen.slice(0, seen.findLastIndex(Number.isFinite) + 1);
    let from = 1 + known.findLastIndex((y) => !Number.isFinite(y));
    for (;;) {
      const guess = begun(known.slice(from));
      from += guess.from;
      const run = known.slice(from);
      const { value, last = 0 } = guess;
      if (!(guess.error < Infinity) || settles(run.slice(0, last + 1), value)) return (tries[i] = { ...guess, from, run });
      // that is where it comes from
      from += Math.max(1, last - 1);
    }
  };
  const isThere = (i: number) => i < WINDOWS.length && (i === 0 || WINDOWS[i - 1] < steps.most);
  /** Rounding can look like a pattern, and then the error looks smaller than it is. */
  const errorOf = ({ value, error, last = 0, from }: Try) =>
    Math.max(error, steps.grain(from + last), doubt(steps, from, from + last, value));

  for (const strict of STRICT) {
    /** The last time places in between did not agree. */
    let odd: { k: number; off: number } | undefined;
    for (let i = 0; isThere(i); i++) {
      const guess = tryAt(i);
      const { from, run, value, last = 0 } = guess;
      const size = sizeAt(run.slice(0, last + 1), value);
      // what goes to 0 step by step has no size of its own, only the one it has had on the way
      const all = steps.isTurned ? 0 : beforeIt(run.slice(0, last + 1));
      const isClear = (error: number) =>
        error <= strict * size ||
        (Math.abs(value) <= 8 * error && error <= Math.min(1e-3 * size, 0.01 * strict * all));
      if (!isClear(guess.error)) continue;
      const error = errorOf(guess);
      if (!isClear(error)) continue;
      // 1 over it was never meant to lead anywhere else
      if (steps.isTurned && neat({ value, error }, size) !== 0) continue;
      const found: Found = { value, error, size, last: from + last };
      const end = goesUpTo(steps, found, from + run.length - 1);
      if (end - from + 1 < STILL && run.slice(0, end - from + 1).every((y) => y === run[0])) continue;
      if (!between(steps, found.last, value, size).isFine) {
        const { off, isFine } = between(steps, end, value, size);
        if (!isFine) {
          odd = { k: end, off };
          continue;
        }
        // cos 2πx is 1 at every power of two, and far enough out all numbers are whole
        if (odd && off < odd.off * 2 ** (-4 * (end - odd.k) - 4)) return { ...found, odd: odd.k };
      }
      // later values may sharpen the answer, but not contradict it
      for (let j = i + 1; j < i + 4 && isThere(j); j++) {
        // a sum of a million terms only for one more digit is not worth it
        if (found.error <= (WINDOWS[j] > 14 ? 1e-13 : 4e-16) * size) break;
        const next = tryAt(j);
        if (!(next.error < found.error && Math.abs(next.value - value) <= 16 * error)) continue;
        const now = errorOf(next);
        if (now < found.error) [found.value, found.error] = [next.value, now];
      }
      return found;
    }
  }
  return null;
}

/**
 * Where they are heading from entry `from` on. ⌊x⌋ is 0 a few times on the way from 0.5 to 1.01, and
 * that does not lead anywhere yet: when others follow soon, only those count.
 */
function begun(s: readonly number[]): Guess & { from: number } {
  for (let from = 0; ; ) {
    const run = s.slice(from);
    const guess = run.length < 6 ? LOST : heading(run);
    const { last = 0 } = guess;
    const y = run[last];
    const next = run.findIndex((z, k) => k > last && z !== y);
    const n = next - 1 - run.slice(0, last).findLastIndex((z) => z !== y);
    if (!(guess.error < Infinity && n > 3 && n < STILL && Math.abs(run[next] - y) > 1e-10 * Math.abs(y))) return { ...guess, from };
    from += next;
  }
}

/**
 * The values themselves have to get closer. Without this 2, 4, 8, 16 … would lead to 0: that is
 * where it comes from, not where it goes. And something that comes back every 20 steps would lead to
 * its average.
 */
function settles(run: readonly number[], value: number): boolean {
  const off = distances(run, value);
  const near = largest(off.slice(-3));
  return near <= 1e-8 * sizeAt(run, value) || (near < largest(off.slice(-6, -3)) && near < 0.6 * largest(off));
}

/** How large the values are at the end: what is rounded in them is measured against that. */
const sizeAt = (run: readonly number[], value: number): number => largest([...run.slice(-2), value]);

/** Where that has come from: the first of the last values that get smaller all the time. */
function beforeIt(run: readonly number[]): number {
  let k = run.length - 1;
  while (k > 0 && Math.abs(run[k - 1]) > Math.abs(run[k])) k--;
  return Math.abs(run[k]);
}

/** What a guess from other places does not agree on. Those are nearly a step behind. */
function doubt(steps: Steps, from: number, last: number, value: number): number {
  if (steps.way.isWhole) return 0;
  const run: number[] = [];
  for (let k = from; k <= Math.min(last + 2, steps.most - 1); k++) run.push(steps.near(k, 1));
  const off = Math.min(Math.abs(begun(run).value - value), Math.abs(run[run.length - 1] - value));
  return off === off ? off : 0;
}

/** How far off places in between are around step k: about as close as their neighbours, when it `isFine`. */
function between(steps: Steps, k: number, value: number, size: number): { off: number; isFine: boolean } {
  let [off, isFine, some] = [0, true, 0];
  BETWEEN.forEach((_, i) => {
    const d = Math.abs(steps.near(k - i, i) - value);
    if (d !== d) return;
    some++;
    off = Math.max(off, d / size || 0);
    const near = Math.max(...[k - i, k - i - 1, k - i - 2].map((j) => (j < 0 ? 0 : steps.off(j, value))).filter(Number.isFinite));
    if (d > 4 * near + 1e-8 * size) isFine = false;
  });
  return { off, isFine: isFine && some > 0 };
}

// ——— whether it goes on like that ———

/** How the values get closer to where they lead, and how close that is at every step. */
class Trend {
  /** The last step that is as it should be. */
  last: number;
  /** How close that is. */
  private off: number;
  /** All of these are powers of two. How much closer it gets with every step: */
  private readonly pace: number;
  /** Of h + 10⁶h³ first one part counts and then the other. */
  private readonly slower: number;
  private readonly near: number;
  /** The closest it has been, seen from step 0. A bit slower than before will do. */
  private least: number;
  private readonly from: number;
  private readonly floor: number;
  /** 1 over something may not jump to the other side of 0. */
  private readonly sign: number;

  constructor(
    private readonly steps: Steps,
    { last, error }: Found,
    readonly value: number
  ) {
    const off = (k: number) => steps.off(k, value);
    const back = Math.max(1, Math.min(4, last - 1));
    const [near, before] = [Math.max(off(last), off(last - 1)), Math.max(off(last - back), off(last - back - 1))];
    // by chance the last few can be equally close, but not half of them
    let most = last >> 1;
    for (let k = most + 1; k < last; k++) if (off(k) > off(most)) most = k;
    const all = Math.log2(near / off(most)) / (last - most) / 2;
    this.pace = Math.max(-1000, Math.min(0, near < before ? Math.log2(near / before) / back : 0, all < 0 ? all : 0));
    [this.last, this.from, this.off, this.near] = [last, last, off(last), Math.log2(near)];
    this.slower = Math.max(SLOWER * this.pace, -0.5);
    this.least = this.near - this.slower * last;
    this.floor = value ? 1e-10 * Math.abs(value) + 8 * error : 0;
    this.sign = steps.isTurned ? Math.sign(steps.ask(last)) : 0;
  }

  /** How far off step k may be. */
  room(k: number): number {
    const { steps, value, least, slower, floor } = this;
    // close to the goal all that is left of sin x/(x - π) is made of the digits that π has not got
    const grain = (8 * steps.way.grain) / steps.h(k);
    return 2 ** (3 + least + slower * k) * (1 + grain) + floor + grain * Math.abs(value);
  }

  /** Whether step k is as close as it should be. Where there is no value nobody can tell. */
  allows(k: number): boolean {
    const { steps, value } = this;
    const d = steps.off(k, value);
    if (d > this.room(k)) return false;
    if (d === d) {
      if (this.sign && Math.sign(steps.ask(k)) === -this.sign) return false;
      // one alone can be close by chance
      const least = Math.max(Math.log2(d), Math.log2(this.off) + 1.5 * this.pace * (k - this.last));
      this.least = Math.min(this.least, least - this.slower * k);
      [this.last, this.off] = [k, d];
    }
    return true;
  }

  /** The step where it began to be different, when it is by step k. */
  turn(k: number): number {
    const { steps, value, near, pace, from, floor } = this;
    while (k - 1 > from && steps.off(k - 1, value) > 2 ** (1 + near + pace * (k - 1 - from)) + floor) k--;
    return Math.max(0, k - 1);
  }
}

const SLOWER = 0.75;

/** The last step up to `end` that is as it should be, all those before it included. */
function goesUpTo(steps: Steps, found: Found, end: number): number {
  const trend = new Trend(steps, found, found.value);
  for (let k = found.last + 1; k <= end; k++) if (!trend.allows(k)) break;
  return trend.last;
}

/**
 * Steps to look at from the nth on: ever fewer, up to the last one. But close to the goal, when that
 * is not 0, only fifty are left before different places become the same number.
 */
function* places(n: number, last: number): Generator<number> {
  const inner = last < 900 ? last - 56 : last;
  for (let k = n; k <= last; ) {
    yield k;
    if (k < 64 || k >= inner) k += 4;
    else k = Math.min(inner, k + (k < 128 ? 8 : 64));
  }
}

/** The step before the values lead away from `value`, when they do and it is not only rounding. */
function changeAfter(steps: Steps, found: Found, value: number): number | undefined {
  const trend = new Trend(steps, found, value);
  for (const k of places(found.last + 1, steps.last)) {
    const isFine = trend.allows(k);
    if (steps.refusal) return undefined;
    if (isFine) continue;
    let bad = k;
    while (bad - trend.last > 1) {
      const m = (trend.last + bad) >> 1;
      if (!trend.allows(m) || trend.last !== m) bad = m;
    }
    if (isRounding(steps, bad, value, steps.off(bad, value))) return undefined;
    if (!isCut(steps, trend, bad)) return trend.turn(bad);
    return stillBefore(steps, found, value, bad);
  }
  return undefined;
}

/**
 * The numbers are too large from step `bad` on. ln(1 + eˣ)/x is 1 for a few steps before that, too
 * few to notice from far apart. Returns the first of the last steps that are not closer any more.
 */
function stillBefore(steps: Steps, found: Found, value: number, bad: number): number | undefined {
  const from = Math.max(found.last, bad - 12);
  const trend = new Trend(steps, { ...found, last: from }, value);
  for (let k = from + 1; k < bad; k++) if (!trend.allows(k)) return trend.turn(k);
  return undefined;
}

/** So close to the goal, or so far out, that powers can be too large or too small for the computer. */
const EXTREME = 100;

/**
 * Whether the values lead away from one number to the very next, because something in them has become
 * too large or too small for the computer.
 */
function isCut(steps: Steps, trend: Trend, bad: number): boolean {
  const { way } = steps;
  const [room, off] = [trend.room(bad), steps.off(bad, trend.value)];
  if (Math.abs(Math.log2(steps.h(bad))) < EXTREME && off < Infinity) return false;
  let [l, r, there, here] = [steps.h(bad), steps.h(trend.last), off, steps.off(trend.last, trend.value)];
  // where there was nothing but 0 it only begins
  if (here === 0 && trend.value === 0 && off < Infinity) return false;
  for (let k = 0; k < 60; k++) {
    const m = l + (r - l) / 2;
    if (m <= l || m >= r) break;
    const d = Math.abs(steps.value(way.at(m)) - trend.value);
    if (d > room) [l, there] = [m, d];
    else [r, here] = [m, d];
  }
  return there - here > 0.1 * Math.min(off, Number.MAX_VALUE);
}

// ——— rounding ———

/** As a part of how far off a value is, what may be rounding in it before it counts as nothing else. */
const NOISY = 0.03;
const TINY = 1e-290;

/** Whether step k is `off` only because of rounding. By chance a single step can be exact. */
function isRounding(steps: Steps, k: number, value: number, off: number, nearby = [0, -1, -3, 1]): boolean {
  for (const d of nearby) {
    const at = k + d;
    const now = steps.noise(at, value, NOISY);
    // the last digit is always rounded, and that explains nothing. A step before it can be a lot less
    const least = NOISY * off * 2 ** Math.min(0, 5 * d);
    if (!now || (now.part * now.off < least && !steps.isTurned)) continue;
    // the smallest numbers there are have hardly any digits, and more of them the larger they become
    if (now.off < TINY) return false;
    // a number that becomes too large does so once, and corners need not be rounding
    if (!now.isAlone && !now.isCorner) return true;
    // but something with that many of them does not just grow in the end
    if (now.isCorner && steps.isTurned && steps.noise(at - 8, 0, now.part / 8)) return true;
    const by = now.part * now.off;
    if (isGradual(steps, at, now, Math.max(now.off, Math.abs(value)))) return true;
    // √(x² + x) - x is exact for a long time, then it only is 0 or 1, and then nothing is left
    const next = steps.noise(at + 8, value, 1e-6);
    if (next) return next.part * next.off > by / 8;
    const there = [6, 8, 10].map((d) => steps.ask(at + d)).filter((y) => y === y);
    return there.every((y) => y === there[0] && Math.abs(y) < Infinity);
  }
  return false;
}

/**
 * Digits run out one by one on the way in: around step k `now` is noise, and a bit further out it was
 * less, but there was some. The jumps in x ⌊5 sin(1/x)⌋ all begin at once, and then they get smaller.
 */
function isGradual(steps: Steps, k: number, now: Jump, size: number): boolean {
  // of 1 over something, every value has its own size
  const partOf = ({ part, off }: Jump) => (steps.isTurned ? part : (part * off) / size);
  const part = partOf(now);
  let [some, none] = [k, -Infinity];
  for (let back = 4; some - none > 1; ) {
    const at = none > -Infinity ? (none + some) >> 1 : k - back;
    const then = steps.noise(at, 0, Math.max(8 * Number.EPSILON, part * 2 ** -26), steps.isTurned ? undefined : size);
    if (then && partOf(then) < part / 8) return true;
    if (then) some = at;
    else none = at;
    if ((back *= 2) > 64 && none === -Infinity) return false;
  }
  return part < 64 * Number.EPSILON;
}

const isNoisy = (steps: Steps, k: number): boolean => steps.noise(k, 0, 1e-4) !== undefined;

/** Without noise, and not only because nothing is left of it. */
function isCalm(steps: Steps, k: number): boolean {
  const s = [k - 2, k, k + 2].map((j) => steps.off(j, 0));
  return s.every(Number.isFinite) && s.some((y) => y !== s[0]) && !isNoisy(steps, k);
}

/**
 * Of a large number there is no sine: one digit more or less, and it is another one. So it can be
 * all noise further out, and none is left close by. Then that is where to go on.
 */
function calmAfter(steps: Steps, end: number, n: number): Walk | null {
  if (steps.way.isWhole || isCalm(steps, end - 8)) return null;
  for (let k = n + 8; k < steps.last - 8; k += k - n) {
    if (isCalm(steps, k)) return { is: 'later', h: steps.h(k) };
  }
  return null;
}

/** The first of the steps before the nth from which on hardly a digit is left. */
function noisy(steps: Steps, n: number): number | undefined {
  // where nothing at all is left, there is not a single jump any more
  let bad = -1;
  for (let back = 1; back <= n; back *= 2) {
    if (!isNoisy(steps, n - back)) continue;
    bad = n - back;
    break;
  }
  if (bad < 0) return undefined;
  let good = -1;
  while (bad - good > 1) {
    const k = (good + bad) >> 1;
    if (isNoisy(steps, k)) bad = k;
    else good = k;
  }
  return bad;
}

/**
 * Whether the values have got there only because the digits have run out: (1 - cos x)/x² jumps about
 * and then stays at 0. Something that gets there by itself does so step by step, or without a jump,
 * like e^(-1/x²). Returns the first step from which on hardly a digit is left.
 */
function roundedFrom(steps: Steps, found: Found): number | undefined {
  return ifQuick(GLANCE, () => roundingBefore(steps, found), () => undefined);
}

function roundingBefore(steps: Steps, found: Found): number | undefined {
  const { value, error, last, size } = found;
  // it can lead somewhere step by step, and then it is all jumps where it still is far from there
  let far = last;
  while (far > 0 && !(steps.off(far, value) > 1e3 * error)) far--;
  if (far > 0 && isRounding(steps, far, value, steps.off(far, value), [0])) return noisy(steps, far) ?? far;
  const isStill = steps.off(last, value) <= 1e-12 * size;
  // what is the same all along, or 1 over what grows all along, may have been rounding from the beginning
  const least = steps.way.isWhole || !(isStill || steps.isTurned) ? 0 : steps.last - 2000;
  const floor = 1e-10 * Math.abs(value);
  let [good, ref] = [last, steps.off(last, value)];
  const back = Math.max(1, Math.min(4, last - 1));
  const before = steps.off(last - back, value);
  const growth = ref > 0 && before > ref ? (before / ref) ** (1 / back) : 1;
  // further out nothing is known yet, and cos 2πx is 1 at every power of two
  const offAt = (k: number) => (k < 0 ? Math.abs(steps.near(k, 0) - value) : steps.off(k, value));
  const isGood = (k: number): boolean => {
    const d = offAt(k);
    if (d !== d) return true;
    const want = ref * growth ** (good - k);
    const room = 8 * 2 ** (0.3 * (good - k));
    if (d > want * room + floor || d < want / room - floor) return false;
    [good, ref] = [k, d];
    return true;
  };
  for (const back of backwards(last, least)) {
    if (isGood(back)) continue;
    let bad = back;
    while (good - bad > 1) {
      const m = Math.ceil((good + bad) / 2);
      if (!isGood(m) || good !== m) bad = m;
    }
    if (!isRounding(steps, bad, value, offAt(bad))) return undefined;
    return good > 0 ? (noisy(steps, good) ?? good) : good;
  }
  return undefined;
}

/** The steps before `last`, one by one down to the first one, and ever fewer before that. */
function* backwards(last: number, least: number): Generator<number> {
  for (let k = last - 1; k >= 0; k--) yield k;
  for (const k of places(1, -least)) yield -k;
}

// ——— ever larger ———

/** What grows without an end is 1 over something that goes to 0 and never changes its sign. */
function growing(steps: Steps): Walk | null {
  const turned = new Steps(steps.f, steps.way, steps);
  const found = search(turned);
  if (!found || found.is === 'fuzzy') return found;
  if (found.is === 'later') return { is: 'later', h: found.h };
  if (found.is !== 'there') return null;
  // further on there may be only rounding left, and 1/0 has no sign
  const { last = 0 } = found.so;
  const there = [0, 1, 2].flatMap((i) => [steps.ask(last - i), steps.near(last - i, i)]).filter((y) => y === y);
  const sign = Math.sign(there[0]);
  return there.every((y) => Math.sign(y) === sign) ? away(sign) : null;
}

/** Growing beyond everything, always with the same sign, and quickly enough to be sure. */
function endless(steps: Steps, s: readonly number[]): Walk | null {
  const n = s.length;
  if (n < 32) return null;
  const late = [...s.slice(-4), ...sprinkle(steps.f, steps.way, n - 6, n - 1)].filter((y) => y === y);
  const sign = Math.sign(late[0]);
  if (sign === 0 || late.length < 8 || !late.every((y) => Math.sign(y) === sign)) return null;
  const least = Math.min(...late.map(Math.abs));
  const [early, middle] = [largest(s.slice(-32, -26)), largest(s.slice(-20, -14))];
  // 1/0 is what rounding makes
  if (!(middle > 2 * early && least > 4 * middle && least < Infinity)) return null;
  // and it has to go on like that, up to the end: it could also have settled
  const pace = Math.log2(least / middle) / 40;
  if (least < largest(s.slice(-12, -8)) * 2 ** (4 * pace)) return null;
  if (Math.min(...s.slice(-2).map(Math.abs)) < largest(s.slice(-8, -5)) * 2 ** (4 * pace)) return null;
  let before = n - 1;
  for (const k of places(n, steps.last)) {
    const y = steps.off(k, 0);
    if (y === Infinity) return steps.off(before, 0) > 1e150 ? away(sign) : null;
    if (y < least * 2 ** (pace * (k - n) - 2)) return { is: 'later', h: steps.h(before) };
    before = k;
  }
  return away(sign);
}

/** Every step is as long as the one before, in the same direction: 1 + 1/2 + 1/3 … */
function goesOn(s: readonly number[]): boolean {
  const steps = s.slice(-8).map((y, i, late) => (i ? y - late[i - 1] : NaN)).slice(1);
  const isAway = steps.length > 6 && steps[0] * s[s.length - 1] > 0;
  return isAway && steps.every((d, i) => !i || d / steps[i - 1] > 0.9999);
}

/**
 * A part of it can be too large for the computer long before it is there, as in n!/nⁿ or in the nth
 * root of n!. What came before that still tells when it was going somewhere quickly enough.
 */
function tooLarge(steps: Steps, s: readonly number[]): Walk {
  const known = s.slice(0, s.findLastIndex(Number.isFinite) + 1);
  const then = s[known.length];
  if (!known.length) {
    for (const k of places(s.length, steps.last)) {
      if (Number.isFinite(steps.ask(k))) return { is: 'later', h: steps.h(k - 1) };
    }
    return { is: 'cut', h: steps.h(0) };
  }
  const run = known.slice(1 + known.findLastIndex((y) => !Number.isFinite(y)));
  const size = largest(run);
  const last = run[run.length - 1];
  const [c, b, a] = run.slice(-3).toReversed().map(Math.abs);
  if (then === then) {
    const grows = run.length < 3 ? c > 1e3 : c > 1.2 * b && b > 1.2 * a;
    if (grows && last * then > 0) return away(Math.sign(then));
  } else if (run.length > 5) {
    if (c <= 1e-20 * size && c < b && b < a) return { is: 'there', so: { value: 0, error: c, size } };
    if (c >= 1e20 && c / b > b / a) return away(Math.sign(last));
  }
  return { is: 'cut', h: steps.h(known.length) };
}

/** What to say when that is all there is. */
export const tooFar = (): MathError => new MathError('There are no values far enough out to tell where this goes.');

// ——— without a pattern ———

/** Squeezed to nothing without any pattern, like x sin(1/x). Rounding is not in `s` any more. */
function fades(steps: Steps, s: readonly number[]): Walk | null {
  const n = s.length;
  const third = Math.floor(n / 3);
  if (third < 5) return null;
  const about = (from: number, to: number) =>
    largest([...s.slice(from, to), ...sprinkle(steps.f, steps.way, from, to - 1)].filter((y) => y === y));
  const [early, middle, late] = [about(0, third), about(third, 2 * third), about(n - 4, n)];
  if (!(early < Infinity && middle < early / 4 && late < middle / 4)) return null;
  // and it has to go on like that, up to the end: it could also have settled
  const pace = Math.log2(late / early) / n / 2;
  if (late > about(n - 12, n - 8) * 2 ** (4 * pace)) return null;
  if (about(n - 2, n) > about(n - 4, n - 2) * 2 ** (2 * pace)) return null;
  let before = n - 1;
  for (const k of places(n, steps.last)) {
    if (steps.off(k, 0) > late * 2 ** (pace * (k - n) + 3)) return { is: 'later', h: steps.h(before) };
    before = k;
  }
  return { is: 'there', so: { value: 0, error: late, size: early } };
}
