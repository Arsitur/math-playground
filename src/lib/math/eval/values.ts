import { flatName, type Node } from '../ast';
import { derivative, integral, Routine, timesDoubted, zeros } from '../num/calculus';
import { isWatched } from '../num/choices';
import { lower } from '../num/complex';
import { truthy } from '../num/ops';
import {
  complex,
  isComplex,
  isList,
  isMatrix,
  isVector,
  list,
  MathError,
  matrix,
  vector,
  type FnValue,
  type Matrix,
  type Value,
  type Vector
} from '../value';

/** Small things compiled code does with values. */

export function plainNumber(x: Value): number {
  if (typeof x === 'number') return x;
  throw new MathError('This has to be a single number.');
}

/** 0.30000000000000004 is 0.3. */
export const tidy = (x: number): number => {
  const short = Number(x.toPrecision(15));
  return Math.abs(short - x) <= 4e-16 * Math.abs(x) ? short : x;
};

/** How a piece of math is called in a message. */
export const textOf = (node: Node): string =>
  node.k === 'prime' ? textOf(node.a) + '′'.repeat(node.n) : (flatName(node) ?? 'This');

export const howManyInputs = (name: string, n: number): string =>
  `${name} takes ${n === 0 ? 'no inputs' : n === 1 ? 'one input' : `${n} inputs`}.`;

/** One vector given to a function of several numbers: its entries are the inputs. */
export function spreadOut(inputs: readonly Value[], arity: number): readonly Value[] {
  if (inputs.length !== 1 || arity < 2) return inputs;
  const [x] = inputs;
  if (isVector(x) && x.v.length === arity) return x.v;
  if (isList(x) && x.items.length === arity) return x.items;
  return inputs;
}

/** `(L, 0)` with a list `L` is a list of points. */
export function looseVector(items: readonly Value[], col: boolean): Value {
  const lists = items.filter(isList);
  if (!lists.length) {
    if (items.every((x) => typeof x === 'number')) return vector(items, col);
    throw new MathError('The entries of a vector have to be numbers.');
  }
  const n = sameLength(lists.map((l) => l.items.length));
  const at = (x: Value, j: number) => (isList(x) ? x.items[j] : x);
  return list(Array.from({ length: n }, (_, j) => looseVector(items.map((x) => at(x, j)), col)));
}

export function sameLength(sizes: readonly number[]): number {
  const [n] = sizes;
  if (sizes.every((m) => m === n)) return n;
  throw new MathError(`These have different lengths (${[...new Set(sizes)].join(' and ')}).`);
}

/** Combines two conditions, member by member when one of them is a list of answers. */
export function both(a: Value, b: Value, f: (p: boolean, q: boolean) => boolean): Value {
  if (!isList(a) && !isList(b)) return f(truthy(a), truthy(b));
  const n = isList(a) ? a.items.length : (b as { items: readonly Value[] }).items.length;
  const at = (x: Value, j: number) => truthy(isList(x) ? (x.items[j] ?? false) : x);
  return list(Array.from({ length: n }, (_, j) => f(at(a, j), at(b, j))));
}

/** One entry of whatever came out: numbers have only one. */
export function numberAt(x: Value, k: number): number {
  if (typeof x === 'number') return x;
  if (isVector(x)) return x.v[k] ?? NaN;
  if (isMatrix(x)) return x.d[k] ?? NaN;
  return NaN;
}

/** Does something to each entry of a vector-valued function, or just to a function of numbers. */
export function eachEntry(
  sample: Value,
  f: (x: number) => Value,
  work: (g: (x: number) => number) => number
): Value {
  // each of them asks about the same places
  if (typeof sample !== 'number') f = remembering(f);
  const entry = (k: number) => work((u) => numberAt(f(u), k));
  if (isVector(sample)) return vector(sample.v.map((_, k) => entry(k)), sample.col);
  if (isMatrix(sample)) return matrix(sample.rows, sample.cols, sample.d.map((_, k) => entry(k)));
  if (isList(sample)) {
    const item = (x: Value, k: number): Value => (isList(x) ? (x.items[k] ?? NaN) : NaN);
    return list(sample.items.map((x, k) => eachEntry(x, (u) => item(f(u), k), work)));
  }
  // e^(iπx) is a plain number at some places
  let isTurned = isComplex(sample);
  const re = work((u) => {
    const x = f(u);
    if (isComplex(x)) isTurned = true;
    return partOf(x, 're');
  });
  return isTurned ? lower(complex(re, work((u) => partOf(f(u), 'im')))) : re;
}

/** As many places as an ordinary integral looks at, and then some. */
const MOST_KNOWN = 20_000;

function remembering(f: (x: number) => Value): (x: number) => Value {
  const known = new Map<number, Value>();
  let doubted = timesDoubted();
  return (x) => {
    if (isWatched()) return f(x);
    if (doubted !== timesDoubted()) known.clear();
    doubted = timesDoubted();
    let y = known.get(x);
    if (y !== undefined) return y;
    y = f(x);
    if (known.size < MOST_KNOWN) known.set(x, y);
    return y;
  };
}

const partOf = (x: Value, which: 're' | 'im'): number =>
  isComplex(x) ? x[which] : typeof x === 'number' ? (which === 're' ? x : 0) : NaN;

export function slopeOf(f: (x: Value) => Value, at: Value, order: number): Value {
  if (isVector(at) || isMatrix(at)) return slopesOf(f, at, order);
  const x = plainNumber(at);
  return eachEntry(f(x), f, (g) => derivative(g, x, order));
}

/**
 * How `f` changes with each entry of a vector or a matrix. For a number that depends on it these
 * are as many numbers in the same shape, and for a vector the table of `∂f_a/∂x_b`.
 */
function slopesOf(f: (x: Value) => Value, at: Vector | Matrix, order: number): Value {
  if (order > 1) {
    throw new MathError('With a vector, only the first derivative works. Take its entries one by one.');
  }
  const entries = isVector(at) ? at.v : at.d;
  const like = (all: readonly number[]): Value =>
    isVector(at) ? vector(all, true) : matrix(at.rows, at.cols, all);
  const slopes = Array.from(entries, (x, k) =>
    slopeOf((u) => f(like(Array.from(entries, (was, i) => (i === k ? plainNumber(u) : was)))), x, 1)
  );
  if (slopes.every((s) => typeof s === 'number')) return like(slopes);
  const n = isVector(slopes[0]) ? slopes[0].v.length : 0;
  if (!isVector(at) || !n || !slopes.every((s) => isVector(s) && s.v.length === n)) {
    throw new MathError('This has too many directions for one table. Take its entries one by one.');
  }
  const rows = Array.from({ length: n }, (_, a) => slopes.map((s) => (s as Vector).v[a]));
  return matrix(n, slopes.length, rows.flat());
}

/** `routines`: what is remembered about it from one time to the next, for every entry by itself. */
export function integralOf(f: (x: number) => Value, a: number, b: number, routines: Routine[]): Value {
  let k = 0;
  return eachEntry(f(somewhereIn(a, b)), f, (g) => integral(g, a, b, (routines[k++] ??= new Routine())));
}

export function limitOf(
  f: (x: number) => Value,
  at: number,
  side: 1 | -1,
  work: (g: (x: number) => number) => number
): Value {
  const near = Number.isFinite(at) ? at + side * 0.01 * Math.max(1, Math.abs(at)) : Math.sign(at) * 16;
  return eachEntry(f(near), f, work);
}

function somewhereIn(a: number, b: number): number {
  if (Number.isFinite(a) && Number.isFinite(b)) return (a + b) / 2;
  if (Number.isFinite(a)) return a + 1;
  return Number.isFinite(b) ? b - 1 : 0;
}

/** The `y` with `f(y) = x`, the one closest to zero when there are several. */
export function undo(f: FnValue, x: number): number {
  const g = (y: number) => numberAt(f.call(y), 0) - x;
  const closest = (found: readonly number[]) => {
    const y = found.reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a));
    // of -√2 and √2 the second one
    return y < 0 && Math.abs(g(-y)) <= Math.abs(g(y)) ? -y : y;
  };
  for (const reach of REACHES) {
    const found = zeros(g, -reach, reach);
    if (found.length) return closest(found);
  }
  // so far out only functions that always go the same way matter, like ln
  const last = REACHES[REACHES.length - 1];
  const sides = [1, -1].map((side) => ({ side, before: g(side * last) }));
  for (let near = last; near < 1e300; near *= 8) {
    const found = sides.flatMap((s) => {
      const [from, y] = [s.before, g(s.side * 8 * near)];
      s.before = y;
      if (!(from * y <= 0)) return [];
      return zeros(g, Math.min(s.side * near, s.side * 8 * near), Math.max(s.side * near, s.side * 8 * near));
    });
    if (found.length) return closest(found);
  }
  return NaN;
}
const REACHES = [10, 1e3, 1e6];
