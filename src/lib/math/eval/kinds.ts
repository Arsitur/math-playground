import { flatName, sym, walk, type Call, type Node } from '../ast';
import { builtin, CONSTANTS, isNudge, soundsLikeFunction } from '../names';
import type { Line } from '../world-types';
import { pairOf } from './entries';
import type { Entry } from './entry';
import { isChangeOf, reread } from './reread';

/**
 * What something will come to, going by how it is written. This is known before anything is worked
 * out, and it is enough to tell that `AB` is no product when A and B are points, or that a formula
 * must not take M for a number.
 */
export type Kind = 'number' | 'complex' | 'vector' | 'matrix' | 'shape' | 'list' | 'function' | 'other';

interface Names {
  lookup(name: string, from: Line): Entry | undefined;
}

/** Names with a meaning of their own here, and what they are if that is known. */
export interface Inputs {
  has(name: string): boolean;
  get?(name: string): Kind | undefined;
}

/** The same, where an input with a small letter is probably a number: `M(t) = (1 - t) I + t A`. */
export const guessing = (inputs: Inputs): Inputs => ({
  has: (name) => inputs.has(name),
  get: (name) => inputs.get?.(name) ?? (isLikeMatrix(name) ? undefined : 'number')
});

/** Letters that usually stand for a matrix. Not T, which turns one over. */
export const isLikeMatrix = (name: string): boolean => /^[A-SU-Z]$/.test(name);
/** Letters that can well stand for a vector, also `v_1`. */
export const isLikeVector = (name: string): boolean => /^[abpqru-z](_\w+)?$/.test(name);

const RESULTS: readonly (readonly [Kind, string])[] = [
  ['number', 'dot norm det trace rank area length argmax argmin entropy crossentropy similarity mse angle'],
  ['vector', 'unit proj row column solve softmax onehot center point'],
  ['matrix', 'inv transpose rref identity rotation diag outer eigenvectors'],
  ['list', 'sort reverse hist shuffle eigenvalues kernel svd']
];
const RESULT = new Map(RESULTS.flatMap(([kind, names]) => names.split(' ').map((n) => [n, kind])));

/** What makes a plain number out of a complex one. */
const PARTS = new Set(['re', 'im', 'arg', 'abs']);

/** What comes out when two numbers are put together, of which some may be complex. */
function scalar(a: Kind | undefined, b: Kind | undefined): Kind | undefined {
  const isNumber = (kind: Kind | undefined) => kind === 'number' || kind === 'complex';
  if (!isNumber(a) || !isNumber(b)) return undefined;
  return a === 'complex' ? a : b;
}

/** Undefined when it cannot be told. */
export function kindOf(
  node: Node,
  line: Line,
  names: Names,
  inputs: Inputs = new Map(),
  depth = 0
): Kind | undefined {
  if (depth > 12) return undefined;
  const of = (n: Node): Kind | undefined => kindOf(n, line, names, inputs, depth + 1);
  // an input reaches into everything that is used, but the inputs of that come first
  const given = (params: readonly string[], kinds: readonly (Kind | undefined)[] = []): Inputs => ({
    has: (name) => params.includes(name) || inputs.has(name),
    get: (name) => (params.includes(name) ? kinds[params.indexOf(name)] : inputs.get?.(name))
  });
  const defined = ({ body, line }: Entry, all = inputs): Kind | undefined =>
    body && kindOf(body, line, names, all, depth + 1);
  // df and d/dx f are about what f comes to
  const valueOf = (n: Node): Kind | undefined => {
    const name = flatName(n);
    const entry = name === null || inputs.has(name) ? undefined : names.lookup(name, line);
    if (entry?.role !== 'function') return of(n);
    return defined(entry, given(entry.params));
  };
  const name = flatName(node);
  if (name !== null) {
    if (inputs.has(name)) return inputs.get?.(name);
    const entry = names.lookup(name, line);
    if (entry?.role === 'function' || entry?.role === 'sequence') return 'function';
    if (entry) return entry.role === 'value' ? defined(entry) : 'number';
  }
  switch (node.k) {
    case 'num':
      return 'number';
    case 'sym':
      if (node.name === 'i') return 'complex';
      if (CONSTANTS.has(node.name)) return 'number';
      if (isNudge(node.name)) return valueOf(sym(node.name.slice(1)));
      if (builtin(node.name)) return 'function';
      return isLikeMatrix(node.name) ? undefined : 'number';
    case 'index': {
      const base = flatName(node.of);
      const sequence = base === null || inputs.has(base) ? undefined : names.lookup(`${base}_`, line);
      if (sequence && node.sub.length === 1) {
        // what it begins with says it best
        const start = names.lookup(`${base}_0`, sequence.line) ?? names.lookup(`${base}_1`, sequence.line);
        return start ? (start.role === 'value' ? defined(start) : 'number') : defined(sequence);
      }
      const whole = of(node.of);
      if (whole === 'matrix') return node.sub.length === 1 && !pairOf(node) ? 'vector' : 'number';
      return whole === 'function' ? undefined : 'number';
    }
    case 'vec':
      return 'vector';
    case 'mat':
      return 'matrix';
    case 'list':
    case 'dots':
    case 'run':
      return 'list';
    case 'fun':
      return 'function';
    case 'neg':
    case 'fact':
    case 'prime':
      return of(node.a);
    case 'bars': {
      const inside = of(node.a);
      return inside && (inside === 'list' || inside === 'function' ? inside : 'number');
    }
    case 'deriv':
      if (flatName(node.body) !== null) return valueOf(node.body);
    // falls through
    case 'when':
    case 'big':
    case 'int':
    case 'lim': {
      const v = 'v' in node ? node.v : undefined;
      const inside: Inputs = {
        has: (name) => name === v || inputs.has(name),
        get: (name) => (name === v ? 'number' : inputs.get?.(name))
      };
      return kindOf(node.body, line, names, inside, depth + 1);
    }
    case 'cases': {
      const [first, ...others] = node.rows.map(({ value }) => of(value));
      return others.every((kind) => kind === first) ? first : undefined;
    }
    case 'bin': {
      const inputsHere = (n: Node) => inputsOf(n, line, names, inputs, depth + 1);
      const meant = reread(node, { kind: of, inputs: inputsHere });
      if (meant !== node) return of(meant);
      const [a, b] = [of(node.a), of(node.b)];
      if (a === 'function' || b === 'function') return 'function';
      // a vector stands upright, so v^T is a matrix with one row and v^T w a number
      if (turnedIn(node)) return a === 'vector' ? 'matrix' : a;
      const row = turnedIn(node.a);
      if (row && b === 'vector' && of(row) === 'vector') return 'number';
      switch (node.op) {
        case '+':
        case '-':
          if (a === b) return a;
          return scalar(a, b) ?? [a, b].find((kind) => kind === 'vector' || kind === 'matrix');
        case '^':
          return a === 'matrix' ? a : scalar(a, b);
        case '/':
          return b === 'number' ? a : scalar(a, b);
        case 'dot':
          return a === 'vector' && b === 'vector' ? 'number' : times(a, b);
        case 'cross':
          return a === 'vector' && b === 'vector' ? undefined : times(a, b);
        default:
          return node.op === '*' || a !== b ? times(a, b) : a;
      }
    }
    case 'call': {
      if (isChangeOf(node) && !inputs.has('d') && !names.lookup('d', line)) return valueOf(node.args[0]);
      const args = node.args.map(of);
      if (args.includes('function') && isChained(node, line, names, inputs)) return 'function';
      // the slope of a function is what the function is: r'(t) is a vector
      const isSlope = node.f.k === 'prime';
      const called = flatName(node.f.k === 'prime' ? node.f.a : node.f);
      if (called === null || inputs.has(called)) return undefined;
      const entry = names.lookup(called, line);
      if (entry && isSlope && entry.role !== 'function') return defined(entry);
      if (entry?.role === 'function') {
        return defined(entry, given(entry.params, args.length === entry.params.length ? args : []));
      }
      if (entry) return node.maybe && args.length === 1 ? times(of(node.f), args[0]) : undefined;
      const known = builtin(called);
      if (!known) return undefined;
      const [first] = args;
      // the running total of numbers is a number for each of them
      if (known.how === 'scan') return first;
      if (RESULT.has(called)) return RESULT.get(called);
      if (first === 'complex' && PARTS.has(called)) return 'number';
      if (known.how === 'each') return args.find((kind) => kind !== 'number') ?? (args.includes(undefined) ? undefined : 'number');
      if (known.how === 'fold') {
        if (args.length === 1) return first === 'number' || first === 'complex' ? first : undefined;
        return args.includes('complex') ? 'complex' : 'number';
      }
      if (known.group === 'shapes') return 'shape';
      return known.group === 'moves' ? (first === 'vector' ? 'vector' : 'shape') : undefined;
    }
    default:
      return 'other';
  }
}

/**
 * Whether a formula with numbers for these names would be wrong for arrows: with a matrix `A`,
 * `Av` is a matrix for a number `v`, and an arrow for an arrow. And `w · (1, 2)` is an arrow for a
 * number `w`, and a number for an arrow.
 */
export function isAboutArrows(node: Node, line: Line, names: Names, open: readonly string[]): boolean {
  const arrows = open.filter(isLikeVector);
  if (!arrows.length) return false;
  const [asNumber, asArrow] = (['number', 'vector'] as const).map((kind) => {
    const inputs = guessing({
      has: (name) => open.includes(name),
      get: (name) => (arrows.includes(name) ? kind : undefined)
    });
    return (n: Node) => kindOf(n, line, names, inputs);
  });
  let found = false;
  walk(node, (n) => {
    if (asNumber(n) === 'matrix' && asArrow(n) === 'vector') found = true;
    if (n.k === 'bin' && n.op === 'dot' && asNumber(n) === 'vector' && asArrow(n) === 'number') found = true;
    return !found;
  });
  return found;
}

/**
 * Whether `f(g)` with a function `g` is one that works on what g gives, like `sin(g)`, and not one
 * that takes a function to do something with it, like `iterate(g, 1, 20)`.
 */
function isChained({ f, args }: Call, line: Line, names: Names, inputs: Inputs): boolean {
  const name = flatName(f.k === 'prime' ? f.a : f);
  if (name === null || inputs.has(name)) return name !== null && inputs.get?.(name) === 'function';
  const entry = names.lookup(name, line);
  if (!entry) return builtin(name) ? builtin(name)!.how === 'each' : soundsLikeFunction(name, args.length);
  if (entry.role !== 'function' || !entry.body) return false;
  let takesOne = false;
  walk(entry.body, (n) => {
    const used = n.k === 'call' ? flatName(n.f) : n.k === 'prime' ? flatName(n.a) : null;
    if (used !== null && entry.params.includes(used)) takesOne = true;
    return !takesOne;
  });
  return !takesOne;
}

/** What the inputs of a function that is written without them are called. None for anything else. */
export function inputsOf(
  node: Node,
  line: Line,
  names: Names,
  inputs: Inputs = new Map(),
  depth = 0
): readonly string[] {
  if (depth > 12) return [];
  const of = (n: Node) => inputsOf(n, line, names, inputs, depth + 1);
  switch (node.k) {
    case 'fun':
      return node.params;
    case 'neg':
    case 'bars':
      return of(node.a);
    case 'prime':
      return of(node.a).length === 1 ? of(node.a) : [];
    case 'bin': {
      if (kindOf(node, line, names, inputs) !== 'function') return [];
      return [node.a, node.b].map(of).find((all) => all.length > 0) ?? [];
    }
    case 'call':
      if (flatName(node.f) !== 'nabla') {
        const isFunction = isChained(node, line, names, inputs);
        return (isFunction && node.args.map(of).find((all) => all.length > 0)) || [];
      }
      return node.args.length === 1 ? of(node.args[0]) : [];
  }
  const name = flatName(node);
  if (name === null) return [];
  if (inputs.has(name)) return inputs.get?.(name) === 'function' ? ['x'] : [];
  const entry = names.lookup(name, line);
  if (entry?.role === 'function') return entry.params;
  if (entry) {
    // g = f′ is as much of a function as g(x) = f′(x)
    const { role, body, line } = entry;
    return role === 'value' && body ? inputsOf(body, line, names, undefined, depth + 1) : [];
  }
  const known = builtin(name);
  return known?.how === 'each' ? ['x', 'y', 'z'].slice(0, known.args[0]) : [];
}

/** The `A` of `A^T`. */
const turnedIn = (node: Node): Node | undefined =>
  node.k === 'bin' && node.op === '^' && node.b.k === 'sym' && node.b.name === 'T' ? node.a : undefined;

/** Two of them side by side. Undefined as well when there is no such product. */
function times(a: Kind | undefined, b: Kind | undefined): Kind | undefined {
  if (a === 'number') return b;
  if (b === 'number') return a;
  if (a === 'complex' && b === 'complex') return a;
  if (a === 'vector' && b === 'matrix') return b;
  if (a !== 'matrix') return undefined;
  return b === 'vector' || b === 'matrix' || b === 'shape' ? b : undefined;
}
