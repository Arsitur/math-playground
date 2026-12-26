/**
 * Areas under curves, also when they reach to infinity.
 *
 * What happens on the way to infinity, or towards a singular point, is measured in octaves and
 * continued by `heading`. Waves that never end are faded out instead of being cut off.
 */

import { asOne } from '../choices';
import { erfc } from '../special';
import { begin, isInside, measuring, outermost, precisely, refuse } from './accuracy';
import { Area, DOWN, peak, UP, type Part, type Singular, type Work } from './area';
import { doubter, FARTHEST, hasSteps, isCutOff, lastBefore, type Doubt } from './digits';
import { heading, LOST, neat, type Guess } from './heading';
import type { Routine } from './routine';
import { stretches } from './scale';
import { fades, swinging, wavesBeyond } from './waves';

type Fn = (x: number) => number;

const EPS = Number.EPSILON;
/** The error up to which something is called an answer. */
const PASSABLE = 1e-6;
/** Areas are not told apart from less than this. Numbers below 10⁻³⁰⁸ lose their digits. */
const TINY = 1e-290;
/** Where the way to infinity begins. */
const NEAR = 2;
const FAR = 2 ** 1000;

/**
 * The area under f from a to b, also when it is infinite. NaN when there is none, and `TooMany` when
 * nobody can tell. `routine`: what is remembered about areas that are asked for by the function of
 * another one, again and again.
 */
export function integral(f: Fn, a: number, b: number, routine?: Routine): number {
  if (a !== a || b !== b) return NaN;
  if (a === b) return 0;
  if (a > b) return 0 - integral(f, b, a, routine);
  const width = b - a;
  const ends = a > -Infinity && b < Infinity;
  // the largest numbers are too far apart for a difference
  if (ends && width === Infinity) return integral(f, a, 0) + integral(f, 0, b);
  // so narrow that there are hardly any numbers in between
  if (ends && width <= 1e-14 * Math.abs(a)) return width * f(a + width / 2);
  if (width < 1e-250) return width * integral((u) => f(a + u * width), 0, 1);
  // only a hair beyond 0: each side by itself, because their sizes have nothing in common
  const hair = 1e-250 * Math.max(1, Math.min(width, 1e200));
  if (a < 0 && b > 0 && Math.min(-a, b) < hair) return integral(f, a, 0) + integral(f, 0, b);
  // there is nothing to remember about an area that is only asked for once
  const known = outermost() && routine;
  const work = () => measuring((room) => whole(f, a, b, room, known));
  // where it never ends, leaving out digits saves nothing
  const careful = ends ? work : () => precisely(work);
  return asOne(() => {
    if (!outermost()) return begin(() => careful().value);
    return known ? known.area(f, a, b, careful) : careful().value;
  });
}

/** An area, how far off it may be, and how much there would be if nothing of it were taken away. */
interface Whole extends Guess {
  abs: number;
}

const UNDEFINED: Whole = { value: NaN, error: Infinity, abs: NaN };

/** Things tend to happen around 0, or at the end that is closest to it. */
const middleOf = (a: number, b: number): number => Math.min(Math.max(0, a), b);

function whole(f: Fn, a: number, b: number, room: number, routine?: Routine): Whole {
  const found = ordinary(f, a, b, room, routine);
  const { value, abs } = found;
  const o = middleOf(a, b);
  // nothing at all is suspicious, but there is no doubt about too much
  const isAnswer = Number.isFinite(value) && value !== 0;
  if ((isAnswer && o) || Math.abs(value) === Infinity) return found;
  const ways = [-1, 1].map((sign) => {
    const g = (u: number) => f(o + sign * u);
    const end = sign < 0 ? o - a : b - o;
    return { g, end, parts: end ? stretches(g, o, end, isAnswer ? abs : undefined) : [] };
  });
  if (!ways.some(({ parts }) => parts?.length)) return found;
  const all: Whole = { value: 0, error: 0, abs: 0 };
  for (const { g, end, parts } of ways) {
    for (const { from, to, size } of parts ?? [{ from: 0, to: end, size: 1 }]) {
      const part = ordinary((u) => size * g(size * u), from / size, to / size, room);
      all.value += part.value;
      all.error += part.error;
      all.abs += part.abs;
    }
  }
  return { ...all, value: neat(all, all.abs) };
}

/** The same, for whatever is about as large as 1. */
function ordinary(f: Fn, a: number, b: number, room: number, routine?: Routine): Whole {
  const places: number[] = [];
  const work: Work = { room, scale: TINY, left: 500_000, lost: false, jumps: 0, places, noise: 0, fuzz: 0 };
  const o = middleOf(a, b);
  const l = a === -Infinity ? o - NEAR : a;
  const r = b === Infinity ? o + NEAR : b;
  const least = l < o && o < r ? 4 : 8;
  const stops = l < o ? stopsFrom(o, l, least).reverse() : [o];
  if (o < r) stops.push(...stopsFrom(o, r, least).slice(1));

  let area = new Area(f, work, towards, [l, r]).over(cutAt(stops, routine), (x) => x === a || x === b || x === o);
  if (routine && places.length) routine.jumps = places;
  if (a === -Infinity) add(area, tail((u) => f(o - u), NEAR, FAR, work, true), work);
  if (b === Infinity) add(area, tail((u) => f(o + u), NEAR, FAR, work, true), work);
  if (!area.far && !work.lost && work.scale < 1e-99 * Math.min(1, b - a) && !isInside()) {
    const again: Work = { ...work, scale: TINY };
    const found = search(f, a, b, again);
    if (found && !again.lost && found.abs > 2 * area.abs) [area, work.scale] = [found, again.scale];
  }
  if (work.lost) return withoutBursts(f, a, b, room) ?? UNDEFINED;
  if (!(area.error < Infinity)) return UNDEFINED;
  const { error, abs } = area;
  if (area.far) return { value: endOf(area.far), error: 0, abs };
  const { fuzz } = work;
  const scale = Math.max(TINY, abs);
  // where nothing is left but the last digits, exact numbers would be 0 everywhere
  if (fuzz > 0.05 * abs && areCrumbs(f, l, r, abs / (r - l))) return { value: 0, error, abs };
  // otherwise an area is as good as the values of its function
  if (fuzz > 1e-3 * scale) refuse('The values in there jump about too much to measure this area.');
  else if (error - fuzz <= PASSABLE * scale) return { value: neat(area, scale), error, abs };
  else if (work.left <= 0) refuse('There are too many waves or steps in there to measure this area.');
  return UNDEFINED;
}

const endOf = (far: number): number => (far === UP ? Infinity : far === DOWN ? -Infinity : NaN);

/**
 * e^(1/x) is too large for a computer next to 0, and so is the area there. Then it only matters
 * whether there is one everywhere else. Undefined when nothing of that kind is in the way.
 */
function withoutBursts(f: Fn, a: number, b: number, room: number): Whole | undefined {
  const o = middleOf(a, b);
  const sides = [[a, o], [o, b]].filter(([l, r]) => l < r).map(([l, r]) => {
    const width = Math.min(1, r - l);
    const [first, last] = [burst(f, l, width), burst(f, r, -width)];
    return { l: l + first.width, r: r - last.width, far: first.far | last.far };
  });
  if (!sides.some(({ far }) => far)) return undefined;
  const all: Whole = { value: 0, error: 0, abs: 0 };
  for (const { l, r, far } of sides) {
    const rest = ordinary(f, l, r, room);
    if (Number.isNaN(rest.value)) return undefined;
    all.value += rest.value + (far ? endOf(far) : 0);
    all.abs += rest.abs;
  }
  return all;
}

/** How wide the part next to `at` is where f is too large, or nearly so, and which way it goes there. */
function burst(f: Fn, at: number, width: number): { width: number; far: number } {
  const places = Array.from({ length: 60 }, (_, k) => width * 2 ** -(k + 3)).filter((d) => at + d !== at);
  const y = places.map((d) => f(at + d)).reverse();
  const sign = Math.sign(y[0]);
  if (!Number.isFinite(at) || !y.slice(0, 4).every((value) => value * sign === Infinity)) return { width: 0, far: 0 };
  const n = y.findIndex((value) => !(value * sign > 1e100));
  return { width: Math.abs(places[Math.max(0, places.length - n)]), far: sign > 0 ? UP : DOWN };
}

/**
 * Whether the values of f, about as large as `height`, are what is left when numbers of the same
 * size are taken away from each other: next to nothing, or small multiples of one last digit.
 */
function areCrumbs(f: Fn, l: number, r: number, height: number): boolean {
  if (height < 1e-9) return true;
  const y = Array.from({ length: 48 }, (_, k) => Math.abs(f(l + ((r - l) * (k + 0.4142)) / 48)));
  const least = Math.min(...y.filter((value) => value > 0));
  return y.every((value) => {
    const times = value / least;
    return times < 1e6 && Math.abs(times - Math.round(times)) < 1e-9 * times + 1e-12;
  });
}

/**
 * The function was only a little different the last time. Where it had jumped it may do so again, and
 * what was narrow between two of them may be narrower now: easy to miss for who does not know that.
 */
function cutAt(stops: number[], routine: Routine | undefined): number[] {
  if (!routine?.jumps.length) return stops;
  const jumps = [...routine.jumps].sort((s, t) => s - t);
  const between = jumps.slice(1).map((x, i) => x / 2 + jumps[i] / 2);
  const [l, r] = [stops[0], stops[stops.length - 1]];
  const all = [...stops, ...[...jumps, ...between].filter((x) => x > l && x < r)].sort((s, t) => s - t);
  // the first and the last one stay what they are
  const least = 1e-9 * (r - l);
  return all.filter((x, i) => stops.includes(x) || !all.some((y, j) => j !== i && Math.abs(y - x) < least && (stops.includes(y) || j < i)));
}

function add(area: Area, part: Part | null, work: Work): void {
  if (part) area.add(part.value, part.abs, part.error, part.far);
  else work.lost = true;
}

function between(l: number, r: number, step: number): number[] {
  const n = Math.max(1, Math.ceil((r - l) / step));
  const stops = [l];
  for (let i = 1; i < n; i++) stops.push(l + ((r - l) * i) / n);
  stops.push(r);
  return stops;
}

/** Stops from `o` to `end`: close together first, wider further out. */
function stopsFrom(o: number, end: number, least: number): number[] {
  const all = Math.abs(end - o);
  if (all <= 2 * least) return between(o, end, (end - o) / least);
  const sign = Math.sign(end - o);
  const stops = [o];
  let d = 0;
  while (d < all) {
    d += d < 128 ? 2 : d < 512 ? 8 : 2 ** Math.floor(Math.log2(d) - 4);
    stops.push(d < all ? o + sign * d : end);
  }
  return stops;
}

/** Zero everywhere is suspicious: perhaps there is one narrow peak. Undefined when there is none. */
function search(f: Fn, a: number, b: number, work: Work): Area | undefined {
  const l = Math.max(a, -1e5);
  const r = Math.min(b, 1e5);
  const o = Math.min(Math.max(0, l), r);
  let top = NaN;
  let most = 0;
  let near = 0;
  const look = (x: number, step: number) => {
    const y = Math.abs(f(x));
    if (y > most && y < Infinity) [top, most, near] = [x, y, step];
  };
  for (const [end, sign] of [
    [o - l, -1],
    [r - o, 1]
  ]) {
    for (let d = Math.min(0.35, end / 8002); d < end; ) {
      const step = end <= 2800 ? end / 4001 : d < 1000 ? 0.7 : d < 1e4 ? 7 : 50;
      look(o + sign * d, step);
      d += step;
    }
  }
  if (top !== top) return undefined;
  return new Area(f, work, towards).over(peak(f, top, near, l, r).stops);
}

/** With u = 1/distance a singular point moves to infinity. */
const towards: Singular = (f, at, sign, width, work, reach) => {
  const g = (u: number) => f(at + sign / u) / u / u;
  const from = 1 / width;
  const last = at === 0 ? FAR : 2 ** 46 / Math.abs(at);
  const grain = (EPS / 2) * Math.abs(at);
  if (last <= 2 ** 8 * from) return rest(g, from, last, work, grain);
  return tail(g, from, last, work, false, grain, 1 / reach);
};

/**
 * The same so close to the point that there are hardly any numbers left in between, and so few
 * octaves that a pattern cannot be trusted.
 */
function rest(g: Fn, from: number, last: number, work: Work, grain: number): Part | null {
  const area = new Area(g, work, towards);
  if (last <= from) return about(g(from) * from);
  const s = [0];
  for (let u = from; u < last; u *= 2) {
    area.grain = 2 * u * grain;
    area.over([u, 2 * u]);
    if (work.lost) return null;
    s.push(area.value);
  }
  const more = missing(s, work.scale);
  return { value: area.value + more, abs: area.abs, error: area.error + Math.abs(more), far: area.far };
}

const about = (value: number): Part => ({ value, abs: Math.abs(value), error: Math.abs(value) });

/** About what comes after the last of these areas: every step is a part of the one before. */
function missing(s: readonly number[], scale: number): number {
  const n = s.length;
  const step = s[n - 1] - s[n - 2];
  if (n < 3 || Math.abs(step) <= EPS * scale) return step;
  const part = Math.max(step / (s[n - 2] - s[n - 3]), 0.5);
  return part < 0.95 ? (step * part) / (1 - part) : Infinity;
}

/** An octave that takes more values than this is likely to be full of waves. */
const MANY = 400;

/** Places inside an octave. Uneven, so that they do not keep pace with a wave. */
const INSIDE = [1.2917, 1.6183, 2];

/** A guess, what it was made from, and what has to be so for it to be more than a guess. */
interface Found {
  guess: Guess;
  /** How far off the area was that it was made from. */
  off: number;
  /** Where the octaves begin that it was made from. */
  from: number;
  octaves: number;
  /** None after them may add much more than this. */
  most: number;
}

const NOTHING: Found = { guess: LOST, off: 0, from: 0, octaves: 0, most: 0 };

/**
 * From `from` to infinity, one octave after the other. Null when there is no such area.
 * `keen`: small steps at the beginning, not to miss a bell curve. `grain`: what the places close to
 * a singular point are rounded to; next to 1 no two numbers are closer together than 10⁻¹⁶. `first`:
 * from there on g may be looked at.
 */
function tail(
  g: Fn,
  from: number,
  last: number,
  work: Work,
  keen: boolean,
  grain = 0,
  first = from
): Part | null {
  const area = new Area(g, work, towards);
  const s: number[] = [];
  const marks: number[][] = [];
  const parts: number[] = [];
  const errors: number[] = [];
  const costs: number[] = [];
  /** Which octaves have a pole or a jump in them. */
  const broken: boolean[] = [];
  const done = (guess: Guess, error = area.error): Part => ({
    value: guess.value,
    abs: area.abs,
    error: guess.error + error,
    far: area.far
  });
  const without = (sign: number): Part => ({
    ...done({ value: 0, error: 0 }),
    far: area.far | (sign > 0 ? UP : DOWN)
  });
  /** The same as a guess from fewer octaves, or from more of them, when that is better. */
  const clearer = (guess: Guess, off: number): [Guess, number] => {
    const { scale } = work;
    // after a crawl there are too many of them, and they do not get any clearer
    if (guess.error + off <= 1e-10 * scale || s.length > errors.length) return [guess, off];
    const few = clearest(s.slice(fresh), marks.slice(fresh), errors.slice(fresh), scale);
    const [other, error] = few[0].error + few[1] < guess.error + off ? few : [guess, off];
    if (other.error + error <= 1e-10 * scale || fresh || !(first < from)) return [other, error];
    const all = withEarlier(g, first, from, s, marks, errors, work);
    return all[0].error + all[1] < other.error + error ? all : [other, error];
  };
  // what goes round in circles looks as if it had an end as well: sin(ln x)/x
  const likely = ({ guess, off, from }: Found) => {
    const waves = ahead();
    if (!fades(g, waves ? u : from || u, last, waves, doubts())) return null;
    return done(...clearer(guess, off));
  };
  const doubts = () => doubter(g, grain, keen);
  let best = NOTHING;
  let u = from;
  let waves = false;
  /** The octave from which on there is a new pattern: 1/√(x + 10⁻⁹) only looks like 1/√x at first. */
  let begin = 0;
  /** The first octave after the last one that is broken. */
  let fresh = 0;
  let most = 48;
  /** How often to look for waves that come and go at regular distances. */
  let looks = 3;
  // a wave takes a few dozen values
  const ahead = (from = u) => wavesBeyond(g, from, (8 * from) / costs[costs.length - 1]);
  for (; u < last && s.length < most && !waves; u *= 2) {
    const { abs: before, error: sure } = area;
    const { left, jumps, noise, fuzz, scale } = work;
    const step = !keen || u >= 128 ? Infinity : u >= 32 ? 8 : 2;
    const mark: number[] = [];
    area.grain = 2 * u * grain;
    area.isNearZero = !keen && !grain && u > 2 ** 12;
    let l = u;
    for (const k of INSIDE) {
      const r = u * k;
      area.over(between(l, r, step));
      mark.push(area.value);
      l = r;
    }
    // where the digits have run out nothing helps, it takes long, or there is more and more
    const isFuzzy = work.fuzz - fuzz > 0.05 * (area.abs - before);
    const isMore = area.abs - before > 1.5 * parts[parts.length - 1];
    const isHard = work.lost || left - work.left > 100 || isMore;
    const isStepping = () => 512 * u < last && hasSteps(g, u);
    if ((isFuzzy || (isHard && isOut(u, doubts()) && !isStepping())) && isRounding(2 * u, last, doubts())) {
      const part = area.abs - before;
      Object.assign(work, { lost: false, scale, fuzz });
      Object.assign(area, { abs: before, error: sure });
      const [guess, off] = clearer(best.guess, best.off);
      // what is missing is somewhere below the last digits
      const late = Math.max(part, parts[parts.length - 1] ?? Infinity);
      const isGone = late <= 1e-9 * scale;
      const more = isGone ? late : s.length > 1 ? Math.abs(missing(s, scale)) : 0;
      if (guess.error < part + more) return done(guess, off);
      work.fuzz += part;
      return done({ value: s[s.length - 1] ?? 0, error: part + more });
    }
    if (work.lost) {
      // too large for the computer: fine when there was nothing left already
      const [a, b] = parts.slice(-2);
      const isOver = Math.max(a, b) <= EPS * 0.1 * scale && !Number.isFinite(g(2 * u)) && !Number.isFinite(g(8 * u));
      // or so close to a singular point that the next numbers are the point itself
      if (!isOver && grain && s.length > 2) break;
      const sign = isOver ? 0 : bursts(g, 2 * u);
      if (!isOver && !sign) return s.length ? upToLast(g, u, area, s[s.length - 1], work) : null;
      work.lost = false;
      return isOver ? done({ value: s[s.length - 1], error: a + b }) : without(sign);
    }
    const nothing = EPS * 0.1 * work.scale;
    marks.push(mark);
    s.push(area.value);
    parts.push(area.abs - before);
    errors.push(area.error);
    costs.push(left - work.left);
    broken.push(work.jumps > jumps || left - work.left > 500);
    const n = s.length;
    const late = Math.max(parts[n - 1], n > 1 ? parts[n - 2] : Infinity);
    if (late <= nothing) {
      if (!calm(g, 2 * u, last, 2 * nothing, doubts())) continue;
      // it was not on its way to nothing: perhaps e^x has become too large, and there would be more
      const isSudden = parts.findLast((part) => part > nothing)! > 1e-12 * work.scale;
      if (!isSudden || !isCutOff(g, 2 * u)) return done({ value: area.value, error: late });
      return best.guess.error <= PASSABLE * work.scale ? likely(best) : null;
    }
    // what came before a pole or a jump says nothing about what comes now
    if (broken[n - 2] && costs[n - 1] < 100) {
      begin = fresh = n - 1;
      best = NOTHING;
    }
    // the pattern begins where the octaves add the most
    const length = n - Math.max(begin, parts.indexOf(Math.max(...parts)));
    if (length > 5 && (length < 12 || length % 3 === 0)) {
      const guess = heading(s.slice(-length), true);
      const { value, error } = best.guess;
      const other = Math.abs(guess.value - value) > 4 * error;
      const isBetter = guess.error < error && follows(s, marks, guess.value, work.scale);
      const start = (2 * u) / 2 ** length;
      const now = isBetter ? { guess, off: area.error, from: start, octaves: length, most: 2 * late } : best;
      // very close to a point like 0 in (1 - cos x)/x² the digits run out: trust what came first
      const isLast = other && error <= 1e-10 * work.scale;
      // or more octaves would not make it any better
      if (isLast || now.guess.error <= Math.max((work.room / 2) * work.scale, area.error)) {
        const found = isLast ? best : now;
        if (goesOn(g, found, last, work.scale, grain, doubts())) return likely(found);
        best = NOTHING;
        begin = n - 1;
      } else best = now;
    }
    const off = 1e-9 + 4 * area.grain;
    if (n > 6 && endless(g, 2 * u, last, parts, s, off, doubts())) return without(s[n - 1] - s[n - 2]);
    if (looks && costs[n - 1] > MANY && costs[n - 1] > 1.5 * (costs[n - 2] ?? 0)) {
      looks--;
      const found = ahead(2 * u);
      // the last digits of 1 - cos x go up and down like a wave, soon there is nothing else
      const isRounded = [2, 16].some((k) => isRounding(k * u, last, doubts()));
      if (found && !isRounded) {
        looks = 0;
        if (!fades(g, 2 * u, last, found, doubts())) return null;
        const guess = found.isRegular ? swinging(g, 2 * u, found, area.value, work, towards) : LOST;
        if (guess.error <= Math.max(1e-12, 8 * work.room) * work.scale) return done(guess);
      }
    }
    // steps are often at whole numbers, and there the octaves still show a pattern
    const much = work.jumps - jumps > 4 || work.noise - noise > 4 ? 60_000 : 3000;
    waves = costs[n - 1] > much && (n > 1 ? costs[n - 2] > much / 4 : costs[0] > 4 * much);
    // a new pattern shortly before the end gets its chance as well: 1/√|x - 10⁻¹³|
    if (n === most && n < 90 && parts[n - 1] < 0.9 * parts[n - 2]) {
      most = n + 16;
      if (best === NOTHING || goesOn(g, best, last, work.scale, grain, doubts())) continue;
      best = NOTHING;
      begin = n - 1;
    }
  }
  work.lost = false;
  const up = waves && last === FAR ? pilesUp(g, from) : 0;
  if (up) return without(up);
  if (best !== NOTHING && !goesOn(g, best, last, work.scale, grain, doubts())) best = NOTHING;
  const enough = Math.max(1e-12, work.room) * work.scale;
  if (best.guess.error <= enough) return likely(best);
  if (!waves && last === FAR) {
    // at first there is more in it than that, like the 1000 in 1/(x + 1000)^1.001
    const far = u * 2 ** 30;
    const left = slowPower(g, far, last);
    if (left) {
      for (; u < far; u *= 2) area.over([u, 2 * u]);
      const all = done({ value: area.value + left.value, error: left.error });
      return work.lost ? null : { ...all, abs: area.abs + Math.abs(left.value) };
    }
    const slow = crawl(area, s, from, work);
    // 1/√(x² + 10⁻⁴⁰) has come to an end by now
    u = from * 2 ** s.length;
    if (slow.error < best.guess.error) best = { ...NOTHING, guess: slow, off: area.error };
  }
  if (waves && best.guess.error > enough) {
    const { fuzz } = work;
    const soft = faded(g, from, work);
    if (soft.error < best.guess.error) best = { ...NOTHING, guess: soft, off: area.error };
    // what was tried in vain does not make anything worse
    else work.fuzz = fuzz;
  }
  if (best.guess.error <= PASSABLE * work.scale) return likely(best);
  // so close to a point that what is missing does not count
  const more = waves ? Infinity : missing(s, work.scale);
  const little = PASSABLE * work.scale;
  const isLittle = Math.abs(more) <= little && calm(g, u, last, little, doubts());
  return isLittle ? done({ value: s[s.length - 1] + more, error: Math.abs(more) }) : null;
}

/**
 * With what there is in the octave from u on before the numbers get too large for the computer. That
 * is all when nothing is left there, as in xⁿ e⁻ˣ, and otherwise nobody can tell. `sum`: up to u.
 */
function upToLast(g: Fn, u: number, { abs, error }: Area, sum: number, work: Work): Part | null {
  const last = lastBefore(g, 2 * u);
  if (last === undefined) return null;
  work.lost = false;
  const end = new Area(g, work, towards).over(between(u, last, Infinity));
  const left = Math.abs(g(last) * last);
  if (!work.lost && left <= EPS * work.scale && !isCutOff(g, last)) {
    return { value: sum + end.value, abs: abs + end.abs, error: error + end.error + left };
  }
  refuse('The numbers in there get too large to measure this area.');
  return null;
}

/** Whether most of what there is in the octave from u on is rounding. */
const isOut = (u: number, isRounded: Doubt): boolean => INSIDE.filter((k) => isRounded(u * k)).length > 1;

/**
 * Where some of the first octaves are heading, and how far off they are themselves: the last ones
 * may be good for a few digits only. These have to fit all the same.
 */
function clearest(
  s: readonly number[],
  marks: readonly (readonly number[])[],
  errors: readonly number[],
  scale: number
): [Guess, number] {
  let best: [Guess, number] = [LOST, 0];
  if (s.length < 5) return best;
  const left = 4 * Math.abs(missing(s, scale)) + 4 * errors[errors.length - 1] + 1e-12 * scale;
  for (let n = s.length; n > 4; n--) {
    const some = s.slice(0, n);
    const guess = heading(some, true);
    if (!(guess.error + errors[n - 1] < best[0].error + best[1])) continue;
    const isFit = Math.abs(guess.value - s[s.length - 1]) <= left;
    if (isFit && follows(some, marks.slice(0, n), guess.value, scale)) best = [guess, errors[n - 1]];
  }
  return best;
}

/**
 * The same together with octaves from `first` on, before `from`. Those have been counted already, but
 * they show better what is going on: of (e^x - 1 - x - x²/2)/x³ not much is left closer to 0.
 */
function withEarlier(
  g: Fn,
  first: number,
  from: number,
  s: readonly number[],
  marks: readonly (readonly number[])[],
  errors: readonly number[],
  work: Work
): [Guess, number] {
  const own: Work = { ...work, left: 10_000 };
  const area = new Area(g, own, towards);
  const sums: number[] = [];
  const inside: number[][] = [];
  const off: number[] = [];
  const octaves = Math.min(8, Math.floor(Math.log2(from / first) + 1e-9));
  for (let u = from / 2 ** octaves; u < 0.75 * from; u *= 2) {
    const mark = INSIDE.map((k, i) => area.over([u * (INSIDE[i - 1] ?? 1), u * k]).value);
    if (own.lost || own.left <= 0) return [LOST, 0];
    sums.push(area.value);
    inside.push(mark);
    off.push(area.error);
  }
  const { value: all, error: sure } = area;
  sums.push(...s.map((y) => all + y));
  inside.push(...marks.map((mark) => mark.map((y) => all + y)));
  off.push(...errors.map((error) => sure + error));
  const [{ value, error }, wrong] = clearest(sums, inside, off, work.scale);
  return [{ value: value - all, error }, wrong];
}

/**
 * Whether there is nothing but rounding from `from` on. For a while is enough: in the end x + 1 is
 * the same as x, and all that is left of ln(1 + x) - ln x - 1/x is -1/x.
 */
function isRounding(from: number, last: number, isRounded: Doubt): boolean {
  const octaves = Math.min(Math.log2(last / from), 8);
  for (let k = 0; k < octaves; k++) {
    if (!INSIDE.some((place) => isRounded(from * 2 ** k * place))) return false;
  }
  return true;
}

/** The area really gets there: closer with every octave, and in between as well. */
function follows(
  s: readonly number[],
  marks: readonly (readonly number[])[],
  value: number,
  scale: number
): boolean {
  const n = s.length;
  const off = (y: number) => Math.abs(y - value);
  const [far, near] = [off(s[n - 4]), off(s[n - 1])];
  const room = 1e-12 * scale;
  if (near > Math.max(0.9999 * far, room)) return false;
  // 1/√(x + 10⁻⁷) looks like 1/√x for a long time. Then there is more missing than still comes
  const left = [n - 1, n].map((k) => Math.abs(missing(s.slice(0, k), scale)));
  if (near > 4 * Math.max(...left) + room) return false;
  return marks[n - 1].every((y) => off(y) <= 4 * Math.max(near, off(s[n - 2])) + room);
}

/** No octave from here on looks like it adds more than `most`, apart from the last digits of g. */
function calm(g: Fn, from: number, last: number, most: number, isRounded: Doubt): boolean {
  // what comes that far out takes many octaves to do so
  for (let k = 0; ; k = k < 40 ? k + 1 : Math.min(Math.ceil(1.08 * k), k + 16)) {
    for (const j of k < 40 ? INSIDE : [1]) {
      const u = from * 2 ** k * j;
      if (u >= last) return true;
      if (Math.abs(g(u)) * u > most && !isRounded(u)) return false;
    }
  }
}

/**
 * Whether the pattern that a guess was made from goes on until there is nothing left. A jump or a
 * pole just before the end is easy to miss: ∫ (1 when x² + 0.002 < 1, else 0) from 0 to 1. So f is
 * looked at once per octave, also in those that nobody has been to.
 */
function goesOn(
  g: Fn,
  { from, octaves, most }: Found,
  last: number,
  scale: number,
  grain: number,
  isRounded: Doubt
): boolean {
  const at = from * INSIDE[0];
  const values: number[] = [];
  let quiet = 0;
  for (let u = at; u < last && values.length < 900 && quiet < 4; u *= 2) {
    const value = g(u) * u;
    if (value - value !== 0) break;
    values.push(value);
    quiet = Math.abs(value) < 1e-17 * scale ? quiet + 1 : 0;
  }
  if (!calm(g, from * 2 ** octaves, last, 2 * most, isRounded)) return false;
  return isPower(g, at, values, octaves, grain) ?? addsUp(values, octaves, scale);
}

/**
 * Every value follows from the two before, as it does for any power of u. At first there is more in
 * it than that, 1/u for example, which halves every time. So from the last of the first `n` values
 * on it has to get better and better. Later the digits can run out. Undefined when it never was one,
 * and false when it was one until something else came.
 */
function isPower(
  g: Fn,
  at: number,
  values: readonly number[],
  n: number,
  grain: number
): boolean | undefined {
  let before = Infinity;
  let isRounded = false;
  for (let k = Math.max(2, n - 3); k < values.length; k++) {
    const [a, b, c] = values.slice(k - 2, k + 1);
    const off = Math.abs((a * c) / b / b - 1);
    if (!(off <= before) && !(off < 1e-7)) {
      const u = at * 2 ** k;
      if (!jumpsAbout(g, u, isRounded ? off / 8 : off, grain)) {
        return isRounded || before <= 1e-7 ? false : undefined;
      }
      // when it is f that has no digits left, then nothing that comes after that says anything
      if (off > 100 * u * grain) return true;
      // but when it is the place, then there are only fewer of them with every octave
      isRounded = true;
    }
    before = isRounded ? 4 * off : Math.max(off, 1e-7);
  }
  return true;
}

/**
 * Where to look next to a place, in steps, and how much each value counts so that nothing is left of
 * anything smooth. Unevenly, because with equal steps rounding can look smooth as well.
 */
const BESIDE = [0, 0.93, 2.17, 3.06, 4];
const COUNTS = BESIDE.map((x) => 24 / BESIDE.reduce((all, y) => (y === x ? all : all * (x - y)), 1));

/** Places close to 1, and the steps to take there. */
const STEPS = [
  [0.51, 1.7e-3],
  [0.59, 0.9e-3],
  [0.67, 1.1e-3],
  [0.78, 1.9e-3],
  [0.89, 0.7e-3],
  [1, 1.3e-3]
];

/** Whether the values close to u differ by about as much as `off` says, as a part of themselves. */
function jumpsAbout(g: Fn, u: number, off: number, grain: number): boolean {
  const seen = STEPS.map(([place, least]) => {
    // very close to a singular point the next number is a large step away
    const step = Math.max(least, 6 * u * grain);
    const y = BESIDE.map((k) => g(u * (place + k * step)));
    const left = y.reduce((sum, value, k) => sum + COUNTS[k] * value, 0);
    return Math.abs(left / y[0]) || 0;
  });
  // at a single place it is a jump, and those come only once
  return seen.sort((s, t) => t - s)[1] > off / 4;
}

/**
 * The same for any pattern: what the first `n` values are heading for when they are added up has
 * to be what comes out when all of them are. That says something only when it is clear enough.
 */
function addsUp(values: readonly number[], n: number, scale: number): boolean {
  let sum = 0;
  const sums = values.map((value) => (sum += value));
  const { value, error } = heading(sums.slice(0, n));
  const left = Math.max(...values.slice(-3).map(Math.abs));
  return error <= 1e-9 * scale && Math.abs(value - sum) <= 4 * error + 8 * left + 1e-13 * scale;
}

/** Too large for the computer from `from` on. The sign of that, 0 when it is not so. */
function bursts(g: Fn, from: number): number {
  const y = g(from);
  for (let k = 1; k < 9; k++) if (g(from * 2 ** k) !== y) return 0;
  return Math.abs(y) === Infinity ? Math.sign(y) : 0;
}

/**
 * Every octave adds as much as the one before, always with the same sign, and that stays so. `off`:
 * how well that can be told.
 */
function endless(
  g: Fn,
  from: number,
  last: number,
  parts: readonly number[],
  s: readonly number[],
  off: number,
  isRounded: Doubt
): boolean {
  const n = parts.length;
  if (parts[n - 1] < 0.9 * parts[n - 2]) return false;
  for (let k = n - 6; k < n; k++) if (Math.abs(s[k] - s[k - 1]) < 0.9999 * parts[k]) return false;
  const growth = parts.map((y, k) => y / parts[k - 1]).slice(-8);
  if (!growth.slice(-4).every((r) => r > 1.2)) {
    // not less than before is not enough: x^-1.001 only looks like 1/x at first, and 1/(x + 10⁻⁹)
    // does so for a long time
    const [a, b, c] = growth.slice(-3).map((r) => Math.abs(r - 1));
    if (c > b + off || b > a + off) return false;
    const { value, error } = heading(growth);
    if (!(error <= off && value > 1 - 2 * off)) return false;
  }
  // e^(-1000/u)/u² grows for quite a while, and then it does not any more
  let highest = parts[n - 1];
  const sign = Math.sign(s[n - 1] - s[n - 2]);
  const adds = (k: number): boolean => {
    let most = 0;
    // enough places not to meet sin² only where it is next to nothing, and never evenly spaced
    for (let j = 0; j < 12; j++) {
      const u = from * 2 ** (k + j / 12);
      const y = g(u) * sign;
      if (!(y >= 0)) return false;
      most = Math.max(most, y * u);
    }
    if (most < highest / 2.5) return false;
    highest = Math.max(highest, most);
    return true;
  };
  // nor is x^-1.001, but that takes some time to show
  if (slowPower(g, Math.min(2 ** 60 * from, Math.sqrt(from) * Math.sqrt(last)), last)) return false;
  // nearly up to the point itself: 1/(1 - x + 10⁻¹⁴) stops growing in the end
  const octaves = Math.floor(Math.log2(last / from)) + 4;
  let good = 0;
  for (let k = 1; k < octaves; k = Math.max(k + 1, Math.min(Math.ceil(1.3 * k), octaves - 8))) {
    if (adds(k)) {
      good = k;
      continue;
    }
    // either the digits have run out, or it is over. That can only be told where it begins: from
    // further out waves look like rounding as well
    let bad = k;
    while (bad - good > 1) {
      const m = Math.floor((good + bad) / 2);
      if (adds(m)) good = m;
      else bad = m;
    }
    const isUnknown = from * 2 ** bad > FARTHEST && !Number.isFinite(g(from * 2 ** (bad + 1)));
    return isUnknown || INSIDE.some((place) => isRounded(from * 2 ** bad * place));
  }
  return highest > 0;
}

/**
 * What there is from u on under a power that gets only a little less than 1/u, like x^-1.001: octave
 * by octave there would be no end to it. Undefined when it is anything else, or when there is no end.
 */
function slowPower(g: Fn, u: number, last: number): Guess | undefined {
  const far = Math.floor(Math.log2(last / u)) - 1;
  if (far < 20) return undefined;
  const size = (k: number) => Math.log(Math.abs(g(u * 2 ** k) * u * 2 ** k));
  const first = size(0);
  /** By how much it gets less with every octave. */
  const less = (first - size(far)) / far;
  if (!(less > 1e-13)) return undefined;
  const isPower = [0.13, 0.31, 0.5, 0.74, 0.92].every((part) => {
    const k = Math.round(part * far);
    return Math.abs(first - less * k - size(k)) <= 1e-12 * Math.max(1, Math.abs(first));
  });
  if (!isPower) return undefined;
  const value = (g(u) * u * Math.LN2) / less;
  return { value, error: Math.abs(value) * ((4 * EPS * Math.max(1, Math.abs(first))) / (less * far)) };
}

/**
 * Waves that never cross 0 cannot be added up one by one for ever, but it is easy to see that they
 * do not get any less: sin²(3x), or |sin x|/x. Returns their sign then, otherwise 0.
 */
function pilesUp(g: Fn, from: number): number {
  const [looks, places] = [60, 16];
  const octaves = Math.log2(FAR / from) - 1;
  const parts: number[] = [];
  let sign = 0;
  for (let i = 0; i < looks; i++) {
    let part = 0;
    for (let j = 0; j < places; j++) {
      const u = from * 2 ** ((octaves * i) / looks + j / places);
      const y = g(u) * u;
      if (!(y * sign >= 0)) return 0;
      sign ||= Math.sign(y);
      part += y / places;
    }
    parts.push(Math.abs(part));
  }
  const few = looks / 3;
  const some = (k: number) => parts.slice(k, k + few).reduce((sum, y) => sum + y / few, 0);
  return some(looks - few) > 0.8 * some(0) ? sign : 0;
}

/** For tails like 1/(x ln² x), which only change when x is squared. */
function crawl(area: Area, s: number[], from: number, work: Work): Guess {
  for (let u = from * 2 ** s.length; u < FAR && !work.lost; u *= 2) {
    area.over([u, 2 * u]);
    s.push(area.value);
  }
  if (work.lost) {
    work.lost = false;
    return LOST;
  }
  const slow: number[] = [];
  const ahead = Math.round(Math.log2(from));
  for (let power = 2; power - ahead <= s.length; power *= 2) {
    if (power > ahead) slow.push(s[power - ahead - 1]);
  }
  const n = slow.length;
  if (n < 5) return LOST;
  const guess = heading(slow);
  const closer = Math.abs(slow[n - 1] - guess.value) <= 0.9 * Math.abs(slow[n - 3] - guess.value);
  return closer ? guess : LOST;
}

/**
 * For waves that go on for ever, like sin(x)/x: instead of cutting them off somewhere, which is
 * always in the middle of a wave, they are faded out. The value then settles very quickly.
 */
function faded(g: Fn, from: number, work: Work): Guess {
  const v: number[] = [];
  let best = LOST;
  const { fuzz: before } = work;
  let fuzz = before;
  for (let x = 2.5 * from; work.left > 0 && v.length < 24; x *= 2) {
    // 1 for u far below x, 0 far above it, and always the same shape when u is measured in x
    const soft = (u: number) => (g(u) * erfc(3 * (u / x - x / u))) / 2;
    const { left } = work;
    work.fuzz = before;
    const area = new Area(soft, work, towards).over(between(from, 2.4 * x, x / 4));
    if (work.lost || work.left <= 0) break;
    fuzz = work.fuzz;
    v.push(area.value);
    const n = v.length;
    if (n < 2) continue;
    const apart = 2 * Math.abs(v[n - 1] - v[n - 2]);
    if (apart + area.error < best.error) best = { value: v[n - 1], error: apart + area.error };
    if (n > 4) {
      const guess = heading(v);
      if (guess.error < best.error) best = guess;
      const steps = v.slice(-4).map((y, i, all) => (i ? Math.abs(y - all[i - 1]) : 0));
      if (steps[3] > 0.98 * steps[2] && steps[2] > 0.98 * steps[1]) break;
    }
    const enough = left - work.left > 20_000 ? 1e-11 : 1e-13;
    if (best.error <= Math.max(enough, work.room) * work.scale) break;
    // from here on only the small errors of ever more pieces would add up
    if (n > 3 && apart <= area.error) break;
  }
  work.lost = false;
  work.fuzz = fuzz;
  return best;
}
