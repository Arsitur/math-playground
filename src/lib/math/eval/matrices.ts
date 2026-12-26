import { children, COUNTING, flatName, type CmpOp, type Node } from '../ast';
import { isUndefined } from '../discover';
import { nameOf, valueText } from '../format';
import { spelled } from '../names';
import { identity } from '../num/linalg';
import { matrix, vector, type FnValue, type Value } from '../value';
import type { Verdict } from '../world-types';
import { pairOf, placesIn, withEntries, type Places } from './entries';
import type { Entry } from './entry';
import { isLikeMatrix, isLikeVector } from './kinds';
import { valueAt, withFunctions } from './open';
import { matrixOf, NUMBER, someSolution, vectorOf, type Shape } from './unknowns';
import type { World } from './world';

/**
 * Algebra takes every letter for a number, and for numbers `AB` is `BA`. But a capital letter that
 * nobody has given a value may well be meant to be a matrix, and the `u` and `v` of `u × v` to be
 * vectors. So whatever was found out about numbers is tried with those as well.
 */

/** How many numbers a vector has. Those in the plane and in space come first. */
type Size = number;
const SIZES: readonly Size[] = [2, 3];
/** Only for vectors, when something is about their fourth or tenth number. */
const LONGER: readonly Size[] = [4, 6, 10];
type Rows = readonly (readonly number[])[];

/** Small ones to begin with: they may end up in a sentence. No two of them commute. */
const MATRICES: Readonly<Record<number, Rows>> = {
  2: [[1, 2, 0, 1], [0, 1, 1, 1], [2, 0, 1, 1], [1, -1, 2, 1], [3, 1, 1, 0], [-1, 2, 1, 3], [2, 5, -1, 1]],
  3: [
    [1, 2, 0, 0, 1, 1, 1, 0, 1],
    [0, 1, 0, 1, 1, 2, 2, 0, 1],
    [2, 0, 1, 1, 1, 0, 0, 1, 3],
    [1, -1, 0, 2, 1, 1, 0, 1, 1],
    [3, 1, 1, 0, 1, -2, 1, 0, 2]
  ]
};
const VECTORS: Rows = [
  [1, 2, 0, 1, 3, 1, 0, 2, 1, 1],
  [3, 0, 1, 2, 1, 0, 1, 1, 2, 3],
  [0, 1, 1, 3, 0, 2, 1, 0, 1, 2],
  [2, -1, 1, 0, 1, 1, 3, 1, 0, 1],
  [1, 1, 3, 1, 2, 0, 2, 0, 1, 1]
];
const NUMBERS: readonly number[] = [2, 3, 0.5, -1, 1.5];
const ROUNDS = 4;
const MOST_PLACES = 27;

/**
 * Matrices with a talent, for equations that few of them solve: they swap, mirror, turn, flatten,
 * or are zero the second time. What numbers can do as well comes last.
 */
const SPECIAL: Readonly<Record<'matrices' | 'vectors' | 'numbers', Rows>> = {
  matrices: [
    [0, 1, 1, 0], [1, 0, 0, -1], [0, -1, 1, 0], [1, 0, 0, 0], [0, 0, 0, 1], [0, 1, 0, 0], [0, 0, 1, 0],
    [0, -1, 1, -1], [1, 1, 1, -1], [1, 1, 1, 1], [1, 1, 0, 1],
    [1, 0, 0, 1], [-1, 0, 0, -1], [0, 0, 0, 0]
  ],
  vectors: [[1, 0], [0, 1], [1, 1], [1, -1], [0, 0]],
  numbers: [[1], [-1], [0], [2]]
};
/** How many of them numbers have nothing like. */
const TALENTS = { matrices: 11, vectors: 4, numbers: 2 } as const;
const MOST_TRIES = 1500;

const pick = <T>(from: readonly T[], k: number): T => from[k % from.length];

/** What the letters stand for: matrices, vectors, and numbers for the rest. */
interface Reading {
  what: string;
  is: (name: string) => 'matrices' | 'vectors' | 'numbers';
}

function readingsOf(names: readonly string[], nodes: readonly Node[]): Reading[] {
  const rows = new Set(nodes.flatMap((node) => namesWithEntries(node, false)));
  const tables = new Set(nodes.flatMap((node) => namesWithEntries(node, true)));
  const sure = new Set([...nodes.flatMap(namesOfVectors), ...rows]);
  const couldBeMatrix = (name: string) => tables.has(name) || (!sure.has(name) && isLikeMatrix(name));
  const couldBeVector = (name: string) => sure.has(name) || isLikeVector(name);
  const entries = placesIn(names, couldBeVector, couldBeMatrix);
  const whole = names.filter((_, i) => !entries[i]);
  const hasMatrix = whole.some(couldBeMatrix);
  const isAboutVectors = whole.some((name) => rows.has(name)) || nodes.some(multipliesVectors);
  const hasVector = whole.some(couldBeVector) && (hasMatrix || isAboutVectors);
  const make = (withVectors: boolean): Reading => ({
    what: [hasMatrix && 'matrices', withVectors && 'vectors'].filter(Boolean).join(' and '),
    is: (name) =>
      couldBeMatrix(name) ? 'matrices' : withVectors && couldBeVector(name) ? 'vectors' : 'numbers'
  });
  return [...(hasVector ? [make(true)] : []), ...(hasMatrix ? [make(false)] : [])];
}

/** What is only ever done with vectors, whichever letter they have. */
const ONLY_VECTORS = new Set(['dot', 'cross', 'norm', 'unit', 'proj', 'outer', 'similarity']);
const vectorsGiven = (node: Node): readonly Node[] =>
  node.k === 'call' && ONLY_VECTORS.has(flatName(node.f) ?? '') ? node.args : [];

function namesOfVectors(node: Node): string[] {
  const given = vectorsGiven(node).map(flatName).filter((name) => name !== null);
  return [...given, ...children(node).flatMap(namesOfVectors)];
}

/** What numbers are taken out of, one by one, as in `Σ_i x_i`. */
function namesWithEntries(node: Node, isMatrix: boolean): string[] {
  const own = node.k === 'index' && !!(node.sub.length > 1 || pairOf(node)) === isMatrix ? flatName(node.of) : null;
  return [...(own === null ? [] : [own]), ...children(node).flatMap((n) => namesWithEntries(n, isMatrix))];
}

/** For the k-th name, in vectors and matrices of this size. */
function valueOf({ is }: Reading, name: string, k: number, size: Size): Value {
  if (name === 'I') return identity(size);
  switch (is(name)) {
    case 'matrices':
      return matrix(size, size, pick(MATRICES[size], k));
    case 'vectors':
      return vector(pick(VECTORS, k).slice(0, size));
    case 'numbers':
      return pick(NUMBERS, k);
  }
}

/** Whether numbers are taken out of something at places that are still to be said: `x_i`. */
const hasPlaces = (node: Node): boolean =>
  (node.k === 'index' && (pairOf(node) ?? node.sub).some(({ k }) => k !== 'num')) || children(node).some(hasPlaces);

/** The i and j of `A_{ij}`, which count rows and columns, and the n that a sum goes up to. */
export function countingIn(node: Node): string[] {
  const places = node.k === 'index' ? (pairOf(node) ?? node.sub) : node.k === 'big' && node.to ? [node.to] : [];
  const own = places.map(flatName).filter((name) => name !== null && COUNTING.has(name)) as string[];
  return [...own, ...children(node).flatMap(countingIn)];
}

/** `u · v`, `u × v` and `‖u‖` with something open in it. */
function multipliesVectors(node: Node): boolean {
  if (node.k === 'bars' && node.double && hasLetter(node.a)) return true;
  if (vectorsGiven(node).some((given) => flatName(given) !== null || hasLetter(given))) return true;
  if (node.k === 'bin' && (node.op === 'dot' || node.op === 'cross')) {
    if ([node.a, node.b].every(hasLetter)) return true;
  }
  return children(node).some(multipliesVectors);
}
const hasLetter = (node: Node): boolean => isLikeVector(flatName(node) ?? '') || children(node).some(hasLetter);

const ONLY_MATRICES = new Set(['det', 'trace', 'inv', 'transpose', 'rank', 'rref', 'kernel', 'eigenvalues', 'eigenvectors', 'svd']);

/** Whether something in there is only ever done with matrices or vectors: `A^T`, `det A`, `‖v‖`. */
export function isAboutArrays(node: Node): boolean {
  if (node.k === 'bin' && node.op === '^' && node.b.k === 'sym' && node.b.name === 'T') return true;
  if (node.k === 'bars' && node.double) return true;
  if (vectorsGiven(node).length) return true;
  if (node.k === 'call' && ONLY_MATRICES.has(flatName(node.f) ?? '')) return true;
  return children(node).some(isAboutArrays);
}

interface Try {
  names: readonly string[];
  places: Places;
  at: readonly Value[];
  sides: readonly Value[];
}

export interface Tries {
  what: string;
  /** Some things are only true in the plane, or only in space. */
  sizes: { size: Size; tried: number; held: number }[];
  /** The first time the two sides did not agree. */
  wrong?: Try;
  /** The first time they did, or else special ones for which they do. */
  right?: Try;
  /** Special ones for which they do not, although they did for all ordinary ones. */
  except?: Try;
  /** Whether those are more than 0 and 1 in another form. */
  isTalent?: boolean;
  /** Whether it can only be about matrices and vectors. */
  isSure: boolean;
  /** Whether it has an `I` that must be the identity matrix. */
  hasI: boolean;
  /** Whether letters are multiplied the way vectors are: `u · v`. */
  hasDot: boolean;
}

/**
 * Milliseconds for all of them together, which is plenty. Only slopes of slopes, worked out for
 * every entry of every entry, would go on for hours.
 */
export const TRYING = 400;

/** Undefined when the two sides make no sense for anything but numbers. */
export function tryMatrices(
  world: World,
  near: Entry,
  names: readonly string[],
  nodes: readonly [Node, Node],
  holds: (a: Value, b: Value) => boolean,
  isEquation: boolean
): Tries | undefined {
  const readings = names.length ? readingsOf(names, nodes) : [];
  if (!readings.length) return undefined;
  const counting = new Set(nodes.flatMap(countingIn));
  const ways = readings.flatMap((reading) => {
    const { is } = reading;
    const places = placesIn(names, (name) => is(name) === 'vectors', (name) => is(name) === 'matrices');
    // the first of the arrows v_1, v_2, …, if v_1 cannot be a number in v
    const apart = places.map(() => undefined);
    return places.some(Boolean) ? [{ reading, places }, { reading, places: apart }] : [{ reading, places }];
  });
  return withFunctions(world, near, names, nodes, (f, g) => {
    for (const { reading, places } of ways) {
      const { is } = reading;
      const tries: Tries = {
        what: reading.what,
        sizes: [],
        isSure: nodes.some(isAboutArrays) || places.some(Boolean) || nodes.some(hasPlaces),
        hasI: names.includes('I') && nodes.some(addsI),
        hasDot: nodes.some(multipliesVectors)
      };
      const numbers = names.filter((name) => counting.has(spelled(name)));
      const canBeLonger = names.every((name) => is(name) !== 'matrices');
      for (const size of canBeLonger ? [...SIZES, ...LONGER] : SIZES) {
        if (size > 3 && tries.sizes.length) break;
        const now = { size, tried: 0, held: 0 };
        const rounds = Math.max(ROUNDS, Math.min(MOST_PLACES, size ** numbers.length));
        for (let round = 0; round < rounds; round++) {
          const own = names.map((name, k) => {
            const which = numbers.indexOf(name);
            // every row with every column
            if (which >= 0) return 1 + (Math.floor(round / size ** which) % size);
            return valueOf(reading, name, k + round, size);
          });
          const at = withEntries(own, places);
          const sides = at && sidesAt(f, g, at);
          if (!sides) continue;
          now.tried++;
          if (holds(...sides)) {
            now.held++;
            tries.right ??= { names, places, at, sides };
          } else tries.wrong ??= { names, places, at, sides };
        }
        if (now.tried) tries.sizes.push(now);
      }
      if (!tries.sizes.length) continue;
      if (!tries.wrong) {
        tries.except = special(f, g, names, reading, places, (a, b) => !holds(a, b)).right;
      } else if (tries.right) tries.isTalent = true;
      else {
        Object.assign(tries, special(f, g, names, reading, places, holds));
        const [{ size }] = tries.sizes;
        const isSmooth = isEquation && !names.some((name) => counting.has(spelled(name)));
        if (!tries.right && isSmooth) {
          const at = someSolution(names, (name) => shapeOf(reading, name, size), places, f, g);
          const sides = at && sidesAt(f, g, at);
          if (sides && holds(...sides)) Object.assign(tries, { right: { names, places, at, sides }, isTalent: true });
        }
      }
      return tries;
    }
    return undefined;
  });
}

function shapeOf({ is }: Reading, name: string, size: Size): Shape {
  if (name === 'I') return { count: 0, make: () => identity(size) };
  const kind = is(name);
  return kind === 'matrices' ? matrixOf(size, size) : kind === 'vectors' ? vectorOf(size) : NUMBER;
}

function sidesAt(f: FnValue, g: FnValue, at: readonly Value[]): [Value, Value] | undefined {
  const [a, b] = [valueAt(f, at), valueAt(g, at)];
  if (a === undefined || b === undefined || isUndefined(a) || isUndefined(b)) return undefined;
  return [a, b];
}

/** Looks for matrices and vectors with a talent that solve what ordinary ones do not. */
function special(
  f: FnValue,
  g: FnValue,
  names: readonly string[],
  { is }: Reading,
  places: Places,
  holds: (a: Value, b: Value) => boolean
): Pick<Tries, 'right' | 'isTalent'> {
  const isFixed = (i: number) => names[i] === 'I' || places[i] !== undefined;
  const most = Math.floor(MOST_TRIES ** (1 / names.filter((_, i) => !isFixed(i)).length));
  const choices = names.map((name, i) => (isFixed(i) ? 1 : Math.min(most, SPECIAL[is(name)].length)));
  const all = choices.reduce((product, n) => product * n, 1);
  const ways = Array.from({ length: all }, (_, way) =>
    choices.map((n) => {
      const k = way % n;
      way = Math.floor(way / n);
      return k;
    })
  );
  // the most surprising ones first
  const isDull = (k: number, i: number) => !isFixed(i) && k >= TALENTS[is(names[i])];
  const rank = (way: readonly number[]) => way.reduce((sum, k, i) => sum + k + (isDull(k, i) ? 20 : 0), 0);
  ways.sort((a, b) => rank(a) - rank(b));
  for (const way of ways) {
    const chosen = names.map((name, i): Value => {
      const kind = is(name);
      if (name === 'I') return identity(2);
      const own = SPECIAL[kind][way[i]];
      return kind === 'numbers' ? own[0] : kind === 'vectors' ? vector(own) : matrix(2, 2, own);
    });
    const at = withEntries(chosen, places);
    const sides = at && sidesAt(f, g, at);
    if (!sides || !holds(...sides)) continue;
    const isTalent = names.some((name, i) => !isFixed(i) && is(name) !== 'numbers' && !isDull(way[i], i));
    return { right: { names, places, at, sides }, isTalent };
  }
  return {};
}

const IN_SIZE: Readonly<Record<string, readonly [string, string]>> = {
  matrices: ['for 2 × 2 matrices', 'for 3 × 3 matrices'],
  vectors: ['for vectors in the plane', 'for vectors in space'],
  'matrices and vectors': ['in 2 dimensions', 'in 3 dimensions']
};

/** `A = [0, 1; 1, 0], v = (1, 1)` */
const choice = ({ names, places, at }: Try): string =>
  names
    .flatMap((name, i) => {
      const isChosen = name !== 'I' && !places[i];
      return isChosen ? [`${nameOf(name).text} = ${valueText(at[i])}`] : [];
    })
    .join(', ');

/** What the verdict about numbers becomes when matrices and vectors are taken into account. */
export function besides(about: Verdict, op: CmpOp, tries: Tries | undefined): Verdict {
  if (!tries) return about;
  const { what, sizes, wrong, right, except, isTalent, isSure, hasI, hasDot } = tries;
  if (!wrong) {
    if (about.is === 'true') return about;
    if (except) {
      return { is: 'sometimes', by: 'test', say: `true for all ${what} tried but ${choice(except)}` };
    }
    const isProven = about.is === 'always' && about.by === 'proof';
    if (about.is === 'always' && (isProven || !isSure)) return { ...about, say: `${about.say}, for ${what} too` };
    const isEnough = sizes.some(({ tried }) => tried >= ROUNDS);
    return isEnough ? { is: 'always', by: 'test', say: `true for all ${what} tried` } : about;
  }
  const good = sizes.find(({ tried, held }) => held === tried);
  if (good) {
    const [plane, space] = IN_SIZE[what];
    const [yes, no] = good.size === 2 ? [plane, space] : [space, plane];
    return { is: 'sometimes', by: 'test', say: `true ${yes}, but not ${no}` };
  }
  if (about.is === 'always' && !isSure) {
    return { is: 'sometimes', by: 'test', say: `true for numbers, but not for ${what}` };
  }
  // no number has the square -1, but a quarter turn does
  if (isTalent && !isSure && about.is === 'never') {
    const say = `never true for numbers, but for some ${what}, like ${choice(right!)}`;
    return { is: 'sometimes', by: 'test', say };
  }
  if (isTalent && !isSure && about.solutions) {
    return { ...about, say: `${about.say}, and for some ${what}, like ${choice(right!)}` };
  }
  if (about.is !== 'unknown' && !isSure && !hasI && !(hasDot && isTalent)) return about;

  const [a, b] = wrong.sides.map((side) => valueText(side));
  const isNot = choice(wrong);
  const say = `${isNot && `with ${isNot} `}it is ${a}${op === '=' ? ` and ${b}` : `, and the other side ${b}`}`;
  if (!right) return { is: 'never', by: 'test', say: `false for all ${what} tried: ${say}` };
  const some = isTalent ? `for some ${what}, like ${choice(right)}` : `for ${choice(right)}`;
  return { is: 'sometimes', by: 'test', say: `true ${some}, but not for ${isNot}` };
}

/**
 * Whether an `I` without a value is the matrix that does nothing, and not a current: when that
 * makes the equation true, or when it stands next to matrices as only that one does.
 */
export function isIdentity(tries: Tries | undefined): boolean {
  return !!tries && (!tries.wrong || tries.isSure || tries.hasI);
}

/** `A^2 - I`, `λI`, and `I` on one side of the equation: not `IR`, which could be a voltage. */
function addsI(node: Node): boolean {
  switch (node.k) {
    case 'sym':
      return node.name === 'I';
    case 'neg':
      return addsI(node.a);
    case 'bin':
      if (node.op === '+' || node.op === '-') return addsI(node.a) || addsI(node.b);
      if (node.op !== '*' && node.op !== 'dot') return false;
      return (addsI(node.a) && !hasCapital(node.b)) || (addsI(node.b) && !hasCapital(node.a));
    default:
      return false;
  }
}
const hasCapital = (node: Node): boolean => isLikeMatrix(flatName(node) ?? '') || children(node).some(hasCapital);
