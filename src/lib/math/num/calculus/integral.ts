/**
 * Areas under curves, also when they reach to infinity.
 *
 * What happens on the way to infinity, or towards a singular point, is measured in octaves and
 * continued by `heading`. Waves that never end are faded out instead of being cut off.
 */

import { erfc } from '../special';
import { Area, type Part, type Singular, type Work } from './area';
import { heading, LOST, neat, type Guess } from './heading';

type Fn = (x: number) => number;

const EPS = Number.EPSILON;
/** The error up to which something is called an answer. */
const PASSABLE = 1e-7;
/** Where the way to infinity begins. */
const NEAR = 2;
const FAR = 2 ** 1000;

/** The area under f from a to b. NaN when there is no finite one. */
export function integral(f: Fn, a: number, b: number): number {
  if (a !== a || b !== b) return NaN;
  if (a === b) return 0;
  if (a > b) return 0 - integral(f, b, a);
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

  const work: Work = { scale: 0, left: 500_000, lost: false, jumps: 0 };
  // things tend to happen around 0, or at the end that is closest to it
  const o = Math.min(Math.max(0, a), b);
  const l = a === -Infinity ? o - NEAR : a;
  const r = b === Infinity ? o + NEAR : b;
  const least = l < o && o < r ? 4 : 8;
  const stops = l < o ? stopsFrom(o, l, least).reverse() : [o];
  if (o < r) stops.push(...stopsFrom(o, r, least).slice(1));

  const area = new Area(f, work, towards).over(stops, (x) => x === a || x === b || x === o);
  if (work.scale === 0 && !work.lost) search(f, area, l, r);
  if (a === -Infinity) add(area, tail((u) => f(o - u), NEAR, FAR, work, true), work);
  if (b === Infinity) add(area, tail((u) => f(o + u), NEAR, FAR, work, true), work);
  return !work.lost && area.error <= PASSABLE * work.scale ? neat(area, work.scale) : NaN;
}

function add(area: Area, part: Part | null, work: Work): void {
  if (part) area.add(part.value, part.abs, part.error);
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
    d += d < 32 ? 2 : d < 128 ? 8 : 2 ** Math.floor(Math.log2(d) - 2);
    stops.push(d < all ? o + sign * d : end);
  }
  return stops;
}

/** Zero everywhere is suspicious: perhaps there is one narrow peak. */
function search(f: Fn, area: Area, l: number, r: number): void {
  const n = 2001;
  const step = (r - l) / n;
  for (let i = 0; i < n; i++) {
    const x = l + (i + 0.5) * step;
    if (f(x) === 0) continue;
    area.over([l, x - step, x + step, r].filter((y) => y >= l && y <= r));
    return;
  }
}

/** With u = 1/distance a singular point moves to infinity. */
const towards: Singular = (f, at, sign, width, work) => {
  const g = (u: number) => f(at + sign / u) / u / u;
  const from = 1 / width;
  const last = at === 0 ? FAR : 2 ** 46 / Math.abs(at);
  return tail(g, from, Math.max(last, from * 2 ** 12), work, false);
};

/** Places inside an octave. Uneven, so that they do not keep pace with a wave. */
const INSIDE = [1.2917, 1.6183, 2];

/**
 * From `from` to infinity, one octave after the other. Null when that is not a finite number.
 * `keen`: small steps at the beginning, not to miss a bell curve.
 */
function tail(g: Fn, from: number, last: number, work: Work, keen: boolean): Part | null {
  const area = new Area(g, work, towards);
  const s: number[] = [];
  const marks: number[][] = [];
  const parts: number[] = [];
  const costs: number[] = [];
  const done = (guess: Guess): Part => ({
    value: guess.value,
    abs: area.abs,
    error: guess.error + area.error
  });
  let best = LOST;
  let u = from;
  let waves = false;
  for (; u < last && s.length < 48 && !waves; u *= 2) {
    const before = area.abs;
    const { left, jumps } = work;
    const step = !keen || u >= 128 ? Infinity : u >= 32 ? 8 : 2;
    const mark: number[] = [];
    let l = u;
    for (const k of INSIDE) {
      const r = u * k;
      area.over(between(l, r, step));
      mark.push(area.value);
      l = r;
    }
    const nothing = EPS * 0.1 * work.scale;
    if (work.lost) {
      // too large for the computer: fine when there was nothing left already
      const [a, b] = parts.slice(-2);
      if (!(a <= nothing && b <= nothing)) return null;
      work.lost = false;
      return done({ value: s[s.length - 1], error: a + b });
    }
    marks.push(mark);
    s.push(area.value);
    parts.push(area.abs - before);
    costs.push(left - work.left);
    const n = s.length;
    const late = Math.max(parts[n - 1], n > 1 ? parts[n - 2] : Infinity);
    if (late <= nothing) {
      if (calm(g, 2 * u, last, nothing)) return done({ value: area.value, error: late });
      continue;
    }
    // the pattern begins where the octaves add the most
    const peak = parts.indexOf(Math.max(...parts));
    if (n - peak > 5) {
      const guess = heading(s.slice(peak));
      const other = Math.abs(guess.value - best.value) > 4 * best.error;
      // very close to a point like 0 in (1 - cos x)/x² the digits run out: trust what came first
      if (other && best.error <= 1e-10 * work.scale) return done(best);
      if (guess.error < best.error && follows(s, marks, guess.value, work.scale)) {
        if (calm(g, 2 * u, last, 2 * late)) best = guess;
      }
      if (best.error <= 1e-14 * work.scale) return done(best);
    }
    if (n > 8 && endless(g, 2 * u, last, parts, s)) return null;
    // steps are often at whole numbers, and there the octaves still show a pattern
    const much = work.jumps - jumps > 4 ? 60_000 : 3000;
    waves = costs[n - 1] > much && (n > 1 ? costs[n - 2] > much / 4 : costs[0] > 4 * much);
  }
  if (best.error <= 1e-12 * work.scale) return done(best);
  if (!waves && last === FAR) {
    const slow = crawl(area, s, from, work);
    if (slow.error < best.error) best = slow;
  }
  if (best.error > 1e-12 * work.scale) {
    const soft = faded(g, from, s.length, work);
    if (soft.error < best.error) best = soft;
  }
  return best.error <= PASSABLE * work.scale ? done(best) : null;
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
  if (near > Math.max(0.99 * far, room)) return false;
  return marks[n - 1].every((y) => off(y) <= 4 * Math.max(near, off(s[n - 2])) + room);
}

/** No octave from here on looks like it adds more than `most`. */
function calm(g: Fn, from: number, last: number, most: number): boolean {
  for (let k = 0; k < 40; k++) {
    for (const j of INSIDE) {
      const u = from * 2 ** k * j;
      if (u >= last) return true;
      if (Math.abs(g(u)) * u > 2 * most) return false;
    }
  }
  return true;
}

/** Every octave adds as much as the one before, always with the same sign, and that stays so. */
function endless(
  g: Fn,
  from: number,
  last: number,
  parts: readonly number[],
  s: readonly number[]
): boolean {
  const n = parts.length;
  for (let k = n - 6; k < n; k++) {
    if (!(parts[k] >= 0.9999 * parts[k - 1])) return false;
    if (Math.abs(s[k] - s[k - 1]) < 0.9999 * parts[k]) return false;
  }
  const least = parts[n - 1] / 2;
  for (let k = 1; from * 2 ** k < last / 2; k = Math.ceil(k * 1.3)) {
    const u = from * 2 ** k * 1.2917;
    if (Math.abs(g(u)) * u < least) return false;
  }
  return least > 0;
}

/** For tails like 1/(x ln² x), which only change when x is squared. */
function crawl(area: Area, s: number[], from: number, work: Work): Guess {
  for (let u = from * 2 ** s.length; s.length < 511 && u < FAR && !work.lost; u *= 2) {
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
function faded(g: Fn, from: number, octaves: number, work: Work): Guess {
  const v: number[] = [];
  let best = LOST;
  for (let x = 2.5 * from; work.left > 0 && v.length < 24; x *= 2) {
    // 1 for u far below x, 0 far above it, and always the same shape when u is measured in x
    const soft = (u: number) => (g(u) * erfc(3 * (u / x - x / u))) / 2;
    const { left } = work;
    const area = new Area(soft, work, towards).over(between(from, 2.4 * x, x / 4));
    if (work.lost || work.left <= 0) break;
    v.push(area.value);
    const n = v.length;
    if (n < 2) continue;
    const apart = 2 * Math.abs(v[n - 1] - v[n - 2]) + area.error;
    if (apart < best.error) best = { value: v[n - 1], error: apart };
    if (n > 4) {
      const guess = heading(v);
      if (guess.error < best.error) best = guess;
      const steps = v.slice(-4).map((y, i, all) => (i ? Math.abs(y - all[i - 1]) : 0));
      if (steps[3] > 0.98 * steps[2] && steps[2] > 0.98 * steps[1]) break;
    }
    if (best.error <= (left - work.left > 20_000 ? 1e-11 : 1e-13) * work.scale) break;
  }
  work.lost = false;
  if (best === LOST) return best;
  // sin x, which has no area, gets one by fading as well: the waves have to become smaller
  const early = swing(g, from, 0, best.value, work.scale);
  const late = swing(g, from, octaves - 1, best.value, work.scale);
  return late <= 0.9 * early || late <= 1e-9 * work.scale ? best : LOST;
}

/** How far the area up to u still moves away from its final value during one octave. */
function swing(g: Fn, from: number, octave: number, value: number, scale: number): number {
  const area = new Area(g, { scale, left: 200_000, lost: false, jumps: 0 }, towards);
  let l = from * 2 ** octave;
  if (octave > 0) area.over(between(from, l, l / 8));
  let most = 0;
  for (let i = 1; i <= 24; i++) {
    const r = from * 2 ** (octave + (i + 0.3 * Math.sin(5 * i)) / 24);
    area.over([l, r]);
    most = Math.max(most, Math.abs(area.value - value));
    l = r;
  }
  return most;
}
