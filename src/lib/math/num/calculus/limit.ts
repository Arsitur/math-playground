/**
 * Limits, found by walking towards the goal and working out where that leads: see `follow`.
 *
 * Nobody knows at which size a function does what matters. Of (1 - cos(x/10⁹))/x² nothing but
 * rounding is left at x = 1, so the walk has to begin much further out, and 1/(1 + 10³⁰x²) has not
 * even begun to go to 1 where others have long been there. So there can be more than one walk.
 */

import { beat, ifQuick } from '../../clock';
import { asOne } from '../choices';
import { closely } from './accuracy';
import { heading, LOST, neat, type Guess } from './heading';
import { BETWEEN, sprinkle, STEPS, type Way } from './steps';
import { follow, tooFar, type Arrival, type Walk } from './walk';

type Fn = (x: number) => number;

const odd = (x: number): number => 2 * Math.floor(x / 2) + 1;

/**
 * From the right when `side` is 1, from the left when it is -1, otherwise both have to agree. Where f
 * chooses something it has to say so (see `chose`): any other jump counts as rounding.
 */
export function limit(f: Fn, a: number, side?: 1 | -1): number {
  return a === a ? asOne(() => closely(() => limitAt(f, a, side))) : NaN;
}

function limitAt(f: Fn, a: number, side?: 1 | -1): number {
  beat();
  if (Math.abs(a) === Infinity) {
    const sign = Math.sign(a);
    const at = (h: number) => sign / h;
    const beside = (h: number, i: number) => (i || h > 0.25 ? at(h) : sign * odd(1 / h));
    return arrive(f, { at, beside, far: 1, close: 2 ** -1022, grain: 0, isEndless: true })?.value ?? NaN;
  }
  const far = 2 ** Math.floor(Math.log2(Math.max(1, Math.abs(a))) - 1);
  const close = a === 0 ? 2 ** -1022 : 2 ** Math.max(-1022, Math.ceil(Math.log2(Math.abs(a)) - 50));
  const grain = Number.EPSILON * Math.abs(a);
  const from = (sign: 1 | -1) => {
    const at = (h: number) => a + sign * h;
    return arrive(f, { at, beside: at, far, close, grain, isEndless: false });
  };
  if (side) return from(side)?.value ?? NaN;

  const [left, right] = [from(-1), from(1)];
  // at the end of a domain there is only one way to go: √x tends to 0
  if (!left || !right) return (left ?? right)?.value ?? NaN;
  if (left.value === right.value) return left.value;
  if (!Number.isFinite(left.value) || !Number.isFinite(right.value)) return NaN;
  const size = Math.max(left.size, right.size);
  const room = 8 * (left.error + right.error) + 1e-9 * Math.abs(left.value);
  if (!(Math.abs(left.value - right.value) <= room)) return NaN;
  if (!left.value || !right.value) return 0;
  const best = left.error < right.error ? left : right;
  return best.error > 4e-16 * size ? sharpen(f, a, Math.min(left.far, right.far), best, size) : best.value;
}

/** The average of both sides loses its odd powers of h and half of its noise. */
function sharpen(f: Fn, a: number, far: number, known: Guess, size: number): number {
  const s: number[] = [];
  for (let k = 0; k < 16; k++) s.push((f(a + far / 2 ** k) + f(a - far / 2 ** k)) / 2);
  const guess = heading(s.slice(1 + s.findLastIndex((y) => !Number.isFinite(y))));
  const agree = Math.abs(guess.value - known.value) <= 8 * known.error;
  return agree && guess.error < known.error ? neat(guess, size) : known.value;
}

/**
 * The limit of a sequence that only exists for whole n. `last` is the largest n that can be asked
 * for, which matters when every term is made from the one before.
 */
export function limitOfTerms(term: (n: number) => number, last = 2 ** 52): number {
  beat();
  const way: Way = {
    at: (h) => Math.round(1 / h),
    // (-1)ⁿ looks constant at 2, 4, 8, 16 …
    beside: (h) => odd(1 / h),
    far: 1,
    close: 1 / last,
    grain: 0,
    isEndless: true,
    isWhole: true
  };
  return asOne(() => closely(() => arrive(term, way))?.value ?? NaN);
}

/** Together with where the walk began that has found it. */
interface End extends Arrival {
  far: number;
}

/** This many steps further in there is a bit of both, old and new. */
const FURTHER = STEPS - 8;
/**
 * So many doublings before the digits have run out something may be clear: 52 in all is what there
 * is, and of √x two for every digit. But not from as far out as the walk has begun, because more than
 * one thing can happen on the way.
 */
const BEFORE = [16, 29, 42, 55, 68, 94];
const FARTHEST = 2 ** 1000;
/** Walks after the first one: more are not worth it. */
const WALKS = 40;
/** And not longer than this (ms). */
const LONGEST = 200;
/** Good enough. Otherwise there may be more digits further out. */
const EXACT = 1e-12;

/** Walks until it is clear where that leads to. Null when there is nothing on this side at all. */
function arrive(f: Fn, way: Way): End | null {
  const begin = performance.now();
  const first = follow(f, way);
  if (first.is === 'nothing') {
    if (way.isEndless) throw tooFar();
    return null;
  }
  const found = first.is === 'there' ? { ...first.so, far: way.far } : ifQuick(LONGEST, () => again(f, way, first), () => null);
  // a few more digits are not worth more time than all the others: far away an area is a lot of work
  if (found) return ifQuick(Math.max(4, performance.now() - begin), () => clearer(f, way, found), () => found);
  if (first.is === 'cut' && way.isEndless) throw tooFar();
  return { ...LOST, size: 0, far: way.far };
}

/** Goes on from where the first walk has led to. */
function again(f: Fn, way: Way, first: Walk): End | null {
  let { far } = way;
  let walk = first;
  let so: End | undefined;
  let [tried, outwards, inwards] = [0, 13, 1];
  const begun = new Set([far]);
  /** From here on there was nothing but rounding. */
  let end = 0;
  for (let k = 0; k < WALKS; k++) {
    if (walk.is === 'there') {
      const now = { ...walk.so, far };
      return so && now.value && isSame(so, now) && so.error < now.error ? so : now;
    }
    if (walk.is === 'nothing') return null;
    if (walk.is === 'fuzzy') {
      end = walk.h;
      if (4 * end >= far) {
        // nothing is known of where they have run out
        far *= 2 ** outwards;
        outwards *= 2;
      } else {
        while (begun.has(end * 2 ** BEFORE[tried])) tried++;
        far = end * 2 ** BEFORE[tried++];
      }
      if (way.isWhole || !(far <= FARTHEST)) return null;
    } else if (walk.is === 'cut') {
      const next = walk.h * 2 ** FURTHER;
      if (way.isWhole || !(next > far && next <= FARTHEST)) return null;
      far = next;
    } else {
      if (!k) {
        const slow = slowly(f, way);
        if (slow) return { ...slow, far };
      }
      if (walk.is === 'later') {
        so = walk.so && { ...walk.so, far };
        far = Math.min(far / 2, walk.h);
      } else {
        far /= 2 ** (FURTHER * inwards);
        inwards *= 2;
        if (far <= end) return null;
      }
    }
    // so close that not enough steps are left to see anything, or back again
    if (!(far > way.close * 2 ** 8) || begun.has(far)) return null;
    begun.add(far);
    walk = follow(f, { ...way, far });
  }
  return null;
}

const isSame = (s: Arrival, t: Arrival): boolean => Math.abs(s.value - t.value) <= 8 * (s.error + t.error);

/** Has another look when only a few digits of it are certain. */
function clearer(f: Fn, way: Way, found: End): End {
  let { value, error, size, far } = found;
  if (way.isWhole || !(size < Infinity)) return found;
  // x + 10⁻¹⁵ was so much larger where that began, and everything else further out
  if (value && Math.abs(value) < size / 16 && error > EXACT * Math.abs(value)) far *= 2 ** Math.floor(Math.log2(Math.abs(value) / size));
  else if (error > EXACT * size) far *= 2 ** 16;
  else return found;
  const walk = follow(f, { ...way, far });
  if (walk.is !== 'there' || !isSame(walk.so, found)) return found;
  return walk.so.error < error ? { ...walk.so, far } : found;
}

/** Something slow, or 1 over something that slowly grows beyond everything. */
function slowly(f: Fn, way: Way): Arrival | null {
  const found = crawl(f, way);
  if (found) return found;
  const over = crawl((x) => 1 / f(x), way);
  return over?.size === Infinity ? { value: 0, error: 0, size: 1 } : null;
}

/**
 * Slow things like 1/ln x change only when the distance goes from h to h². From here on every
 * step squares it.
 */
function crawl(f: Fn, way: Way): Arrival | null {
  const s: number[] = [];
  const h0 = way.far;
  const off = (ys: readonly number[], value: number) => ys.reduce((m, y) => Math.max(m, Math.abs(y - value)), 0);
  // far away all numbers are whole and even. What is between them has to be seen before that:
  // cos(2πx) is 1 at every power of two
  const reach = Math.min(46, Math.floor(Math.log2(h0 / way.close)) - 1);
  const inside = [0, 1].map((k) => f(way.at(h0 * 2 ** -(reach + k))));
  const between = BETWEEN.map((k, i) => f(way.beside(h0 * 2 ** -reach * k, i))).filter((y) => y === y);
  if (!between.length) return null;
  for (let power = 2; ; power *= 2) {
    const h = h0 * 2 ** -power;
    if (!(h >= way.close)) break;
    s.push(f(way.at(h)));
  }
  const n = s.length;
  if (n < 4 || !s.slice(-4).every((y) => y === y)) return null;
  const guess = heading(s);
  const size = off(s, 0);
  const late = s.slice(-4).map((y) => Math.abs(y - guess.value));
  // what is slow never is there, and takes small steps
  const isSlow = late.every((d, i) => d > 0 && (!i || (d < 0.97 * late[i - 1] && d > SLOW * late[i - 1])));
  if (guess.error <= 1e-7 * size && isSlow) {
    const probe = f(way.at(h0 * 2 ** -(1.4 * 2 ** (n - 1))));
    const isLike = (ys: readonly number[], room: number) => off(ys, guess.value) <= 4 * room + 1e-6 * size;
    const isSmooth = isLike(between, off(inside, guess.value));
    if (isSmooth && (probe !== probe || isLike([probe], late[1]))) {
      return { value: neat(guess, size), error: guess.error, size };
    }
  }
  // not settling: is it on its way to infinity? Then its strides grow in proportion
  const strides = s.slice(1).map((y, i) => y - s[i]);
  const after = strides[n - 2];
  const [first, second] = strides.slice(1).map((d, i) => d / strides[i]).slice(-2);
  const away = after * s[n - 1] > 0;
  const grows = away && first > 0 && second > 0.9 && second < 2 ** 12 && Math.max(first / second, second / first) < 4;
  const steady = [...between, ...sprinkle(f, way, 2 ** (n - 1), 2 ** n)].every((y) => !(y * s[n - 1] <= 0));
  return grows && steady ? { value: Math.sign(s[n - 1]) * Infinity, error: 0, size: Infinity } : null;
}

/** From one step to the next, 1/(ln x)¹⁰ gets 1000 times smaller. */
const SLOW = 2 ** -24;
