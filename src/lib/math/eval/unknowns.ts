import { add, children, div, flatName, mul, neg, num, pow, sym, type Node } from '../ast';
import { decimal, solve } from '../cas';
import { differences, fraction, isMet, isUndefined, textOf } from '../discover';
import { formatNumber, nameOf, valueText } from '../format';
import { eigen } from '../num/eigen';
import { det, identity, inverse, kernel, matMul, rref, trace } from '../num/linalg';
import {
  isMatrix,
  isVector,
  matrix,
  vector,
  type Complex,
  type FnValue,
  type Matrix,
  type Value
} from '../value';
import type { Verdict } from '../world-types';
import { placesIn, withEntries, type Places } from './entries';
import type { Entry } from './entry';
import { isLikeMatrix, isLikeVector } from './kinds';
import { valueAt, withFunctions } from './open';
import type { World } from './world';

/**
 * Equations with vectors and matrices, solved for what nobody has given a value yet: `Ax = b`,
 * `x v + y w = u`, `AX = I`, `Av = λv`. From the outside every side is a black box. What counts is
 * that the unknowns only ever get stretched and added up, and that shows when a few are tried.
 */

/** What a name could be. */
export interface Shape {
  /** How many numbers it takes. */
  count: number;
  make: (xs: readonly number[]) => Value;
}
interface Unknown extends Shape {
  name: string;
}

export const NUMBER: Shape = { count: 1, make: ([x]) => x };
/** `x_1` next to an unknown `x`: known as soon as that is. */
const ENTRY: Shape = { count: 0, make: () => NaN };
export const vectorOf = (n: number): Shape => ({ count: n, make: (xs) => vector(xs) });
export const matrixOf = (rows: number, cols: number): Shape => ({
  count: rows * cols,
  make: (xs) => matrix(rows, cols, xs)
});

/** Ways to read the names that are looked at. */
const MOST_READINGS = 150;
const MOST_NUMBERS = 40;

/** Undefined when it is not about vectors, or not of a kind that can be solved. */
export function solveArrays(
  world: World,
  entry: Entry,
  names: readonly string[],
  nodes: readonly [Node, Node]
): Verdict | undefined {
  const { sizes, known } = arraysIn(nodes, entry, world);
  const own = placesIn(names, isLikeVector, isLikeMatrix).filter((place) => !place);
  if (!sizes.length || !own.length || own.length > 4) return undefined;
  return withFunctions(world, entry, names, nodes, (f, g) => {
    const gap = gapBetween(f, g);
    for (const unknowns of readings(names, sizes)) {
      const isPlain = unknowns.every(({ make }) => make === NUMBER.make);
      // one number in it is something for algebra
      if (isPlain && unknowns.length === 1) return undefined;
      const system = new System(unknowns, gap);
      if (!system.makesSense) continue;
      const found = system.solve();
      return found ?? (isPlain ? undefined : system.tried(f, g, known));
    }
    return undefined;
  });
}

/** Values for which both sides agree, looked for step by step. Undefined when none turn up. */
export function someSolution(
  names: readonly string[],
  shapeOf: (name: string) => Shape,
  places: Places,
  f: FnValue,
  g: FnValue
): Value[] | undefined {
  const unknowns = names.map((name, i) => ({ ...(places[i] ? ENTRY : shapeOf(name)), name }));
  return new System(unknowns, gapBetween(f, g)).someSolution();
}

/** How far apart two sides are, number by number. Undefined where they make no sense. */
const gapBetween = (f: FnValue, g: FnValue) => (at: readonly Value[]) => {
  const [a, b] = [valueAt(f, at), valueAt(g, at)];
  const off = a === undefined || b === undefined ? null : differences(a, b);
  return off?.every(Number.isFinite) ? off : undefined;
};

/** Everything the names could be, vectors and matrices first. */
function* readings(names: readonly string[], sizes: readonly number[]): Generator<Unknown[]> {
  const places = placesIn(names, isLikeVector, isLikeMatrix);
  const shapes = names.map((name, i): Shape[] => {
    if (places[i]) return [ENTRY, NUMBER];
    if (name === 'I') return sizes.map((n) => ({ count: 0, make: () => identity(n) }));
    if (isLikeMatrix(name)) {
      const all = sizes.flatMap((rows) => sizes.map((cols) => ({ rows, cols })));
      all.sort((a, b) => Math.abs(a.rows - a.cols) - Math.abs(b.rows - b.cols));
      return [...all.map(({ rows, cols }) => matrixOf(rows, cols)), NUMBER];
    }
    return isLikeVector(name) ? [...sizes.map(vectorOf), NUMBER] : [NUMBER];
  });
  let left = MOST_READINGS;
  const pick = function* (k: number, had: Unknown[]): Generator<Unknown[]> {
    if (k === names.length) {
      if (left-- > 0) yield had;
      return;
    }
    for (const shape of shapes[k]) {
      if (left <= 0) return;
      yield* pick(k + 1, [...had, { ...shape, name: names[k] }]);
    }
  };
  yield* pick(0, []);
}

/** The vectors and matrices that already have a value, and how large they are. */
function arraysIn(
  nodes: readonly Node[],
  { line }: Entry,
  world: World
): { sizes: number[]; known: Value[] } {
  const sizes = new Set<number>();
  const known = new Set<Value>();
  const add = (v: Value | undefined): void => {
    if (v === undefined || typeof v !== 'object') return;
    if (isVector(v)) sizes.add(v.v.length);
    else if (isMatrix(v)) sizes.add(v.rows).add(v.cols);
    else return;
    known.add(v);
  };
  const seen = new Set<Entry>();
  const look = (node: Node, from: Entry['line']): void => {
    if (node.k === 'vec') sizes.add(node.items.length);
    if (node.k === 'mat') sizes.add(node.rows.length).add(node.rows[0].length);
    const name = flatName(node);
    const entry = name === null ? undefined : world.lookup(name, from);
    if (entry?.role === 'value') add(entry.value);
    else if (entry?.role === 'function' && entry.body && !seen.has(entry)) {
      seen.add(entry);
      look(entry.body, entry.line);
    }
    if (name === null) for (const child of children(node)) look(child, from);
  };
  for (const node of nodes) look(node, line);
  return { sizes: [...sizes].sort((a, b) => a - b), known: [...known] };
}

// ------------------------------------------------------------------ one way to read the names

/** Nothing special about any of them. */
const ANY = [0.83, -1.37, 2.19, 0.46, -0.71, 1.93, 3.11, -2.57];

/** Where to look for simple solutions: what does nothing, then zeros, then ones. */
const STARTS = [
  { matrix: (i: number, side: number) => Number(i % (side + 1) === 0), vector: (i: number) => Number(i === 0), number: 1 },
  { matrix: () => 0, vector: () => 0, number: 0 },
  { matrix: () => 1, vector: () => 1, number: 1 }
] as const;
/** 1, −1, 2, −2, … */
const WHOLES = Array.from({ length: 24 }, (_, i) => (i % 2 ? -1 : 1) * (1 + Math.floor(i / 2)));

class System {
  readonly makesSense: boolean;
  private readonly count: number;
  private readonly places: Places;

  constructor(
    private readonly unknowns: readonly Unknown[],
    private readonly gap: (at: readonly Value[]) => readonly number[] | undefined
  ) {
    this.count = unknowns.reduce((sum, { count }) => sum + count, 0);
    const isEntry = (name: string) => unknowns.some((u) => u.name === name && u.make === ENTRY.make);
    const all = placesIn(unknowns.map(({ name }) => name), isLikeVector, isLikeMatrix);
    this.places = all.map((place, i) => (isEntry(unknowns[i].name) ? place : undefined));
    this.makesSense = this.count > 0 && this.count <= MOST_NUMBERS && !!this.at(this.some(0));
  }

  private some = (from: number): number[] =>
    Array.from({ length: this.count }, (_, i) => ANY[(i + from) % ANY.length] + 0.01 * i);

  /** How far apart the sides are when the unknowns are made of these numbers. */
  private at(xs: readonly number[]): readonly number[] | undefined {
    const values = this.made(xs);
    return values && this.gap(values);
  }

  private made(xs: readonly number[]): Value[] | undefined {
    return withEntries(this.split(xs).map((own, k) => this.unknowns[k].make(own)), this.places);
  }

  private split(xs: readonly number[]): number[][] {
    let from = 0;
    return this.unknowns.map(({ count }) => xs.slice(from, (from += count)));
  }

  solve(): Verdict | null {
    return this.linear() ?? this.kept();
  }

  // ---------------------------------------------------------------- stretched and added up

  /** `J x + g`, or null when the sides do not come to that. */
  private flat(at: (xs: readonly number[]) => readonly number[] | undefined, count: number) {
    const none = new Array<number>(count).fill(0);
    const g = at(none);
    if (!g) return null;
    const columns = none.map((_, j) => at(none.map((x, i) => (i === j ? 1 : x))));
    if (!columns.every((c) => c?.length === g.length)) return null;
    const J = g.map((off, i) => columns.map((c) => c![i] - off));
    for (const from of [0, 3]) {
      const xs = this.some(from).slice(0, count);
      const is = at(xs);
      if (is?.length !== g.length) return null;
      const isFlat = J.every((row, i) => {
        const parts = [g[i], ...row.map((c, j) => c * xs[j])];
        const size = parts.reduce((sum, p) => sum + Math.abs(p), Math.abs(is[i]));
        return Math.abs(parts.reduce((sum, p) => sum + p, 0) - is[i]) <= 1e-10 * size;
      });
      if (!isFlat) return null;
    }
    return { J, g };
  }

  private linear(): Verdict | null {
    const { count } = this;
    const found = this.flat((xs) => this.at(xs), count);
    if (!found) return null;
    const { J, g } = found;
    const names = this.names();
    const { d } = rref(matrix(J.length, count + 1, J.flatMap((row, i) => [...row, -g[i]])));
    const rows = J.map((_, i) => d.slice(i * (count + 1), (i + 1) * (count + 1)));
    const pivots = rows.map((row) => row.findIndex((x) => x !== 0)).filter((k) => k >= 0);
    if (pivots.includes(count)) {
      return { is: 'never', by: 'value', say: `no ${names.join(' and ')} can make this true` };
    }
    if (!pivots.length) return { is: 'always', by: 'value', say: 'always true' };

    const at = new Array<number>(count).fill(0);
    pivots.forEach((column, i) => (at[column] = rows[i][count]));
    const free = at.map((_, j) => j).filter((j) => !pivots.includes(j));
    const arrays = this.unknowns.filter((u) => u.count > 0 && u.make !== NUMBER.make);
    if (free.length && arrays.length > 1) return this.oneForEach(J);
    const along = free.map((j) => {
      const way = at.map((_, i) => Number(i === j));
      pivots.forEach((column, i) => (way[column] = -rows[i][j]));
      return inWholes(way);
    });
    return { is: 'sometimes', by: 'value', say: this.written(at, along) };
  }

  /** `Ax = y` with neither of them known. */
  private oneForEach(J: readonly (readonly number[])[]): Verdict {
    const [first, ...others] = this.unknowns.filter((u) => u.count > 0);
    const rest = matrix(J.length, this.count - first.count, J.flatMap((row) => row.slice(first.count)));
    const isGiven = J.length === rest.cols && inverse(rest).d.every(Number.isFinite);
    const [x, ys] = [nameOf(first.name).text, others.map(({ name }) => nameOf(name).text)];
    const say = isGiven
      ? `true for every ${x}, with one ${ys.join(' and one ')} for each`
      : `not for all ${this.names().join(' and ')}, only for some`;
    return { is: 'sometimes', by: 'value', say };
  }

  private names(): string[] {
    return this.unknowns.filter((u) => u.count > 0).map(({ name }) => nameOf(name).text);
  }

  /** What is left when it cannot be solved. */
  tried(f: FnValue, g: FnValue, known: readonly Value[]): Verdict {
    let [below, above, isTried] = [false, false, false];
    let right = '';
    let wrong = '';
    let sides = '';
    const look = (xs: readonly number[]): boolean => {
      const at = this.made(xs);
      if (!at) return false;
      const [a, b] = [valueAt(f, at), valueAt(g, at)];
      if (a === undefined || b === undefined || isUndefined(a) || isUndefined(b)) return false;
      isTried = true;
      if (isMet('=', a, b)) {
        right ||= this.shown(xs);
        return true;
      }
      if (typeof a === 'number' && typeof b === 'number') {
        if (a < b) below = true;
        else above = true;
      }
      wrong ||= this.shown(xs);
      sides ||= `it is ${valueText(a)} and ${valueText(b)}`;
      return false;
    };
    for (const xs of this.choices(known)) look(xs);
    const names = this.names().join(' and ');
    const isMetByZero = !right && look(new Array<number>(this.count).fill(0));
    if (!isTried) return { is: 'unknown', say: `not defined for any ${names} tried` };
    if (!wrong) return { is: 'always', by: 'test', say: `true for every ${names} tried` };
    const sometimes = (say: string): Verdict => ({ is: 'sometimes', by: 'test', say });
    if (isMetByZero) {
      return sometimes(`true for ${this.names().join(' = ')} = 0, but not for any other ${names} tried`);
    }
    if (right) return sometimes(`true for ${right}, but not for ${wrong}`);
    const found = this.simple() ?? this.searched();
    if (found) return sometimes(`true for ${this.shown(found)} (there may be more)`);
    // on the way from one to the other the two sides are equal somewhere
    if (below && above) return sometimes(`not always: with ${wrong} ${sides}`);
    return { is: 'never', by: 'test', say: `false for every ${names} tried: with ${wrong} ${sides}` };
  }

  someSolution(): Value[] | undefined {
    const found = this.makesSense ? (this.simple() ?? this.searched()) : undefined;
    return found && this.made(found);
  }

  /** `x = (1, 2), θ = 0` */
  private shown = (xs: readonly number[]): string =>
    this.split(xs)
      .flatMap((own, k) => {
        const { name, count, make } = this.unknowns[k];
        return count ? [`${nameOf(name).text} = ${arrayText(make(own))}`] : [];
      })
      .join(', ');

  /** One whole number among zeros and ones, if that is enough: `(5, 0)` has the length 5. */
  private simple(): readonly number[] | undefined {
    for (const all of STARTS) {
      const base = this.unknowns.flatMap(({ count, make }) => {
        const side = make === NUMBER.make || make === ENTRY.make ? 0 : Math.round(Math.sqrt(count));
        const isTable = side > 1 && side * side === count && isMatrix(make(new Array<number>(count).fill(0)));
        return Array.from({ length: count }, (_, i) => (isTable ? all.matrix(i, side) : side ? all.vector(i) : all.number));
      });
      for (let k = 0; k < base.length; k++) {
        for (const t of WHOLES) {
          const xs = base.map((x, i) => (i === k ? t : x));
          const off = this.at(xs);
          if (off && lengthOf(off) <= 1e-12) return xs;
        }
      }
    }
    return undefined;
  }

  /** Steps downhill from a few places until nothing is left between the two sides. */
  private searched(): readonly number[] | undefined {
    for (const from of this.starts()) {
      let xs = from;
      let off = this.at(xs);
      let damping = 1e-3;
      for (let step = 0; off && step < MOST_STEPS; step++) {
        const size = lengthOf(off);
        if (size <= 1e-11 * Math.max(1, lengthOf(xs))) return xs.some((x) => x !== 0) ? xs : undefined;
        const next = this.downhill(xs, off, damping);
        const then = next && this.at(next);
        if (then && lengthOf(then) < size) {
          [xs, off, damping] = [next, then, damping / 10];
        } else if ((damping *= 10) > 1e8) break;
      }
    }
    return undefined;
  }

  private *starts(): Generator<readonly number[]> {
    yield WHOLE.slice(0, 1).concat(new Array<number>(this.count - 1).fill(1));
    for (let round = 0; round < 5; round++) yield this.some(round);
  }

  /** Where both sides would agree if everything went on as it does here. */
  private downhill(xs: readonly number[], off: readonly number[], damping: number) {
    const n = xs.length;
    const h = 1e-6 * Math.max(1, lengthOf(xs));
    const columns = xs.map((x, j) => {
      const [up, down] = [h, -h].map((d) => this.at(xs.map((y, i) => (i === j ? x + d : y))));
      return up?.map((u, i) => (u - (down?.[i] ?? NaN)) / (2 * h));
    });
    if (!columns.every((column) => column?.length === off.length && column.every(Number.isFinite))) return null;
    const dot = (a: readonly number[], b: readonly number[]) => a.reduce((sum, x, i) => sum + x * b[i], 0);
    const J = columns as number[][];
    const rows = J.map((a, i) => [
      ...J.map((b, j) => dot(a, b) + (i === j ? damping * (1 + dot(a, a)) : 0)),
      -dot(a, off)
    ]);
    const { d } = rref(matrix(n, n + 1, rows.flat()));
    return xs.map((x, i) => x + d[i * (n + 1) + n]);
  }

  /** Numbers to make the unknowns of: easy ones, small ones, large ones, and what is there already. */
  private *choices(known: readonly Value[]): Generator<readonly number[]> {
    const whole = (round: number, size: number): number[] =>
      Array.from({ length: this.count }, (_, i) => size * WHOLE[(3 * round + i) % WHOLE.length]);
    for (let round = 0; round < WHOLE.length; round++) yield whole(round, 1);
    for (const size of [0.1, 10]) for (let round = 0; round < 3; round++) yield whole(round, size);
    for (const value of known.slice(0, 3)) {
      const own = isVector(value) ? value.v : isMatrix(value) ? value.d : [];
      if (!own.some((x) => x !== 0) || !own.every(Number.isFinite)) continue;
      // the same one, one the other way, and one across
      const turned = own.length === 2 ? [[-own[1], own[0]]] : [];
      for (const like of [own, own.map((x) => -x), ...turned]) {
        const rest = whole(0, 1);
        yield this.split(rest).flatMap((xs) => (xs.length === like.length ? like : xs.map(() => 0)));
      }
    }
  }

  /** `x = (1, 0) + t (−2, 1)` */
  private written(at: readonly number[], along: readonly (readonly number[])[]): string {
    if (along.length > MOST_WAYS) return `not for all ${this.names().join(' and ')}, only for some`;
    const letters = LETTERS.filter((x) => !this.unknowns.some(({ name }) => name === x));
    const bases = this.split(at);
    const ways = along.map((way) => this.split(way));
    const used = new Set<string>();
    const all = this.unknowns.flatMap(({ name, count, make }, k) => {
      if (!count) return [];
      const parts = ways.flatMap((way, i) => {
        if (way[k].every((x) => x === 0)) return [];
        used.add(letters[i]);
        return [{ letter: letters[i], way: way[k] }];
      });
      return [`${nameOf(name).text} = ${sumOf(bases[k], parts, make)}`];
    });
    if (!used.size && at.every((x) => x === 0)) return `true only for ${all.join(', ')}`;
    const freely = used.size ? `, for every ${[...used].join(' and ')}` : '';
    return `true for ${all.join(', ')}${freely}`;
  }

  // ---------------------------------------------------------------- Av = λv

  /** Directions that a matrix keeps, and what it stretches them by. */
  private kept(): Verdict | null {
    const real = this.unknowns.filter((u) => u.count > 0);
    if (real.length !== 2) return null;
    const by = real.findIndex(({ make }) => make === NUMBER.make);
    const of = 1 - by;
    if (by < 0 || real[of].make === NUMBER.make) return null;
    const { count: n } = real[of];
    const at = (s: number) => (xs: readonly number[]) => this.at(by === 0 ? [s, ...xs] : [...xs, s]);
    const slices = [0, 1, 2.3].map((s) => this.flat(at(s), n));
    if (!slices.every((slice) => slice !== null && slice.g.every((x) => x === 0))) return null;
    const [first, second, third] = slices.map((slice) => slice!.J.flat());
    if (first.length !== n * n) return null;
    // A - λB
    const B = first.map((x, i) => x - second[i]);
    if (third.some((x, i) => Math.abs(x - (first[i] - 2.3 * B[i])) > 1e-9)) return null;
    const A = matMul(inverse(matrix(n, n, B)), matrix(n, n, first));
    if (A.d.some(Number.isNaN)) return null;
    return { is: 'sometimes', by: 'value', say: this.directions(A, real[by].name, real[of]) };
  }

  private directions(A: Matrix, by: string, of: Unknown): string {
    const { values, vectors } = eigen(A);
    const [l, v] = [nameOf(by).text, nameOf(of.name).text];
    const lone = values.filter(({ im }) => im === 0);
    if (!lone.length) {
      const turned = values.map((x: Complex) => valueText(x)).join(' or ');
      return `true only for ${v} = 0: ${l} would have to be ${turned}`;
    }
    const exact = exactRoots(A);
    const seen: number[] = [];
    const said = values.flatMap(({ re, im }, k) => {
      if (im !== 0 || seen.some((x) => Math.abs(x - re) <= 1e-9 * Math.max(1, Math.abs(re)))) return [];
      seen.push(re);
      const less = identity(A.rows).d.map((x, i) => A.d[i] - re * x);
      const own = kernel(matrix(A.rows, A.cols, less));
      const ways = own.length ? own : [vectors[k].map((x) => x.re)];
      const text = `${l} = ${exact.find(({ at }) => Math.abs(at - re) <= 1e-9)?.text ?? numberText(re)}`;
      if (ways.length === A.rows) return [`${text} with any ${v}`];
      const along = ways.map((way) => arrayText(of.make(inWholes(way))));
      return [`${text} with ${v} ${along.length > 1 ? 'made of' : 'along'} ${along.join(' and ')}`];
    });
    return `true for ${said.slice(0, MOST_SAID).join(', ')}${said.length > MOST_SAID ? ', …' : ''}`;
  }
}

const lengthOf = (xs: readonly number[]): number => Math.hypot(...xs);

const MOST_STEPS = 60;
const MOST_SAID = 4;
const MOST_WAYS = 3;
const LETTERS = ['t', 's', 'k', 'm', 'n', 'l'];

/** Easy to work with by hand, and with a bit of everything. */
const WHOLE = [1, 2, -1, 3, 0, 1, -2, 1, 1, 0, 2];

/** What a small matrix stretches by, where that has a short formula: `(1+√5)/2`. */
function exactRoots(A: Matrix): { at: number; text: string }[] {
  const n = A.rows;
  if (n > 3) return [];
  const minors = n === 2 ? [det(A)] : [[0, 1], [0, 2], [1, 2]].map(([i, j]) => A.d[4 * i] * A.d[4 * j] - A.d[3 * i + j] * A.d[3 * j + i]);
  const signs = n === 2 ? [1, -trace(A), minors[0]] : [1, -trace(A), minors.reduce((a, b) => a + b, 0), -det(A)];
  const terms = signs.map((c, k): Node | null => {
    const tree = fractionTree(c);
    return tree && mul(tree, pow(sym('x'), num(n - k)));
  });
  if (!terms.every((term) => term !== null)) return [];
  const found = solve(terms.reduce((a, b) => add(a, b)), num(0), 'x') ?? [];
  return found.map((exact) => {
    const at = decimal(exact);
    return { at, text: textOf({ at, exact }).text };
  });
}

function fractionTree(x: number): Node | null {
  if (x === 0) return num(0);
  const found = fraction(Math.abs(x), 1e-12, 1e4);
  if (!found) return null;
  const tree = found[1] === 1 ? num(found[0]) : div(num(found[0]), num(found[1]));
  return x < 0 ? neg(tree) : tree;
}

// ------------------------------------------------------------------ writing it down

/** The same direction, forwards and without fractions if a small number gets rid of all of them. */
function inWholes(along: readonly number[]): number[] {
  const isNothing = (x: number) => Math.abs(x) <= 1e-12;
  const sign = Math.sign(along.find((x) => !isNothing(x)) ?? 1);
  const way = along.map((x) => (isNothing(x) ? 0 : sign * x));
  const least = Math.min(...way.filter((x) => x !== 0).map(Math.abs));
  const isWhole = (x: number) => Math.abs(x - Math.round(x)) <= 1e-9 && Math.abs(x) < 1000;
  for (const unit of [1, 1 / least]) {
    for (let k = 1; k <= 12; k++) {
      const scaled = way.map((x) => x * unit * k);
      if (scaled.every(isWhole)) return scaled.map((x) => Math.round(x) + 0);
    }
  }
  const last = Math.abs(way.findLast((x) => x !== 0) ?? 1);
  return way.map((x) => x / last);
}

/** `1/3` rather than 0.3333333. */
export function numberText(x: number): string {
  const found = fraction(Math.abs(x), 1e-12, 60);
  if (!found || found[1] === 1) return formatNumber(x).text;
  return `${x < 0 ? '−' : ''}${found[0]}/${found[1]}`;
}

export function arrayText(v: Value): string {
  if (typeof v === 'number') return numberText(v);
  if (typeof v === 'object' && isVector(v)) return `(${v.v.map(numberText).join(', ')})`;
  if (typeof v !== 'object' || !isMatrix(v)) return valueText(v);
  const rows = Array.from({ length: v.rows }, (_, i) => v.d.slice(i * v.cols, (i + 1) * v.cols));
  return `[${rows.map((row) => row.map(numberText).join(', ')).join('; ')}]`;
}

/** `1 − 2t`, `(1, 0) + t (−2, 1)` */
function sumOf(
  base: readonly number[],
  parts: readonly { letter: string; way: readonly number[] }[],
  make: Shape['make']
): string {
  const isNumber = make === NUMBER.make;
  const isNothing = base.every((x) => x === 0);
  let out = isNothing && parts.length ? '' : isNothing && !isNumber ? '0' : arrayText(make(base));
  for (const { letter, way } of parts) {
    const isLess = isNumber && way[0] < 0;
    const size = Math.abs(way[0]);
    const text = isNumber
      ? `${size === 1 ? '' : numberText(size)}${letter}`
      : `${letter} ${arrayText(make(way))}`;
    out += out ? ` ${isLess ? '−' : '+'} ${text}` : `${isLess ? '−' : ''}${text}`;
  }
  return out;
}
