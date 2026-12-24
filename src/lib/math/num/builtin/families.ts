/** Many values into one (`fold`), into as many again (`scan`), or into another order. */

import {
  isComplex,
  isFn,
  isList,
  isMatrix,
  isShape,
  isVector,
  list,
  MathError,
  vector,
  type Shape,
  type Value
} from '../../value';
import { cabs } from '../complex';
import { add, div, odot, sub } from '../ops';
import { kindOf } from '../say';
import { group } from '../shapes';
import { Total } from '../total';
import { entriesIn, inPlaceOf, numbersIn, type Args, type Fn, type Table } from './args';
import { through } from './each';

/** Conditions count as 0 and 1, so they can be added up. */
const plain = (x: Value): Value => (typeof x === 'boolean' ? Number(x) : x);

const isText = (x: Value): x is string => typeof x === 'string';

/** What there is to go through: members, entries, or the one thing that was given. */
function membersOf(v: Value): readonly Value[] {
  if (isList(v)) return v.items;
  if (isVector(v)) return v.v;
  if (isMatrix(v)) return v.d;
  if (isShape(v) && v.k === 'group') return v.items;
  if (isFn(v)) throw new MathError('This needs values, not a function. Give it its input: f(x).');
  return [v];
}

function sumOf(items: readonly Value[]): Value {
  // shapes laid next to each other are one shape
  if (items.length && items.every(isShape)) return group(items as readonly Shape[]);
  // text is joined, one piece after the other
  if (items.some(isText)) return items.map(plain).reduce((sum, x) => add(sum, x));
  const total = new Total();
  let numbers = 0;
  let rest: Value | undefined;
  for (const item of items) {
    const x = plain(item);
    if (typeof x === 'number') {
      total.add(x);
      numbers++;
    } else rest = rest === undefined ? x : add(rest, x);
  }
  if (rest === undefined) return total.value;
  return numbers ? add(rest, total.value) : rest;
}

function meanOf(items: readonly Value[]): Value {
  if (!items.length) return NaN;
  const places = items.map((x) => (isShape(x) && x.k === 'point' ? vector(x.p) : x));
  if (places.some(isShape)) throw new MathError('Shapes have no average. Their centers do.');
  if (places.some(isText)) {
    throw new MathError('Only numbers and vectors have an average, and here is text.');
  }
  return div(sumOf(places), items.length);
}

function numbersOnly(items: readonly Value[], what: string): number[] {
  return items.map((item) => {
    const x = plain(item);
    if (typeof x === 'number') return x;
    throw new MathError(`Only numbers have ${what}, and here is ${kindOf(x)}.`);
  });
}

/** The one furthest to one side. Members that are not defined do not take part. */
function furthest(items: readonly Value[], sign: 1 | -1): number {
  let best = NaN;
  for (const x of numbersOnly(items, 'a largest and a smallest')) {
    if (x === x && !(x * sign <= best * sign)) best = x;
  }
  return best;
}

function medianOf(items: readonly Value[]): number {
  const xs = numbersOnly(items, 'one in the middle').filter((x) => x === x);
  xs.sort((a, b) => a - b);
  const half = xs.length >> 1;
  if (!xs.length) return NaN;
  return xs.length % 2 ? xs[half] : (xs[half - 1] + xs[half]) / 2;
}

/** The average square of the distance from the mean. For vectors, of every entry by itself. */
function varianceOf(items: readonly Value[]): Value {
  const mean = meanOf(items);
  return meanOf(
    items.map((x) => {
      const d = sub(plain(x), mean);
      if (typeof d === 'number') return d * d;
      return isComplex(d) ? cabs(d) ** 2 : odot(d, d);
    })
  );
}

type Fold = (items: readonly Value[]) => Value;

/** Several inputs are the members themselves. */
const fold =
  (f: Fold): Fn =>
  ({ all }) =>
    f(all.length === 1 ? membersOf(all[0]) : all);

/** The same for what only numbers have: `max(0, v)` looks at every entry of `v` by itself. */
const ofNumbers =
  (f: (items: readonly Value[]) => number): Fn =>
  (a) =>
    a.all.length === 1 ? f(membersOf(a.all[0])) : through(a, (...xs) => f(xs), f);

const root = (a: Args, v: Value): Value =>
  through(a.with([v]), Math.sqrt, ([x]) => Math.sqrt(x as number));

function cumsum(a: Args): Value {
  const [v] = a.all;
  const xs = entriesIn(v);
  if (xs) {
    const total = new Total();
    return inPlaceOf(
      v,
      xs.map((x) => {
        total.add(x);
        return total.value;
      })
    );
  }
  if (!isList(v)) return a.wrong(0, 'a list or a vector');
  let sum: Value | undefined;
  return list(v.items.map((x) => (sum = sum === undefined ? plain(x) : add(sum, x))));
}

/** One shorter than what it is given: after the last one there is no next. */
function diff(a: Args): Value {
  const [v] = a.all;
  const xs = entriesIn(v);
  if (xs) return inPlaceOf(v, xs.slice(1).map((x, i) => x - xs[i]));
  if (!isList(v)) return a.wrong(0, 'a list or a vector');
  return list(v.items.slice(1).map((x, i) => sub(x, v.items[i])));
}

function sort(a: Args): Value {
  const [v] = a.all;
  if (!isList(v) && !isVector(v)) return a.wrong(0, 'a list of numbers');
  const xs = numbersOnly(membersOf(v), 'an order');
  const known = xs.filter((x) => x === x).sort((x, y) => x - y);
  while (known.length < xs.length) known.push(NaN);
  return inPlaceOf(v, known);
}

function reverse(a: Args): Value {
  const [v] = a.all;
  if (isVector(v)) return vector(v.v.toReversed(), v.col);
  return isList(v) ? list(v.items.toReversed()) : a.wrong(0, 'a list');
}

/** Equal bins from the smallest value to the largest. The largest belongs to the last one. */
function hist(a: Args): Value {
  const xs = numbersIn(a.all[0]) ?? a.wrong(0, 'a list of numbers');
  const n = a.whole(1, 1, 100_000);
  const known = xs.filter(Number.isFinite);
  const [lo, hi] = [furthest(known, -1), furthest(known, 1)];
  const counts = new Array<number>(n).fill(0);
  for (const x of known) {
    // all the same: in the middle
    const at = hi > lo ? ((x - lo) * n) / (hi - lo) : n / 2;
    counts[Math.min(n - 1, Math.floor(at + 1e-12 * n))]++;
  }
  return list(counts);
}

export const families: Table = {
  sum: fold(sumOf),
  mean: fold(meanOf),
  max: ofNumbers((items) => furthest(items, 1)),
  min: ofNumbers((items) => furthest(items, -1)),
  // given conditions: how many of them hold
  count: fold((items) => items.filter((x) => x !== false).length),
  median: ofNumbers(medianOf),
  std: (a) => root(a, fold(varianceOf)(a)),
  var: fold(varianceOf),
  cumsum,
  diff,
  sort,
  reverse,
  hist
};
