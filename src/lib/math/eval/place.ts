import { asProduct, call, flatName, mapChildren, sym, type Index, type Node } from '../ast';
import { builtin } from '../names';
import { MathError } from '../value';
import type { Line } from '../world-types';
import type { Entry } from './entry';
import { inputsOf, kindOf } from './kinds';

interface Names {
  lookup(name: string, from: Line): Entry | undefined;
}

const MEASURES = new Set(['area', 'length']);

/**
 * Whether an expression says by itself where it goes on a plane: a point, a shape, an arrow.
 * `x^2` does not, so inside a plane it is a curve over the axis. Errs on the side of "no".
 */
export function hasPlace(node: Node, line: Line, names: Names, depth = 0): boolean {
  if (depth > 12) return false;
  if (!depth && kindOf(node, line, names) === 'complex') return true;
  const inside = (n: Node) => hasPlace(n, line, names, depth + 1);
  const defined = (e: Entry) => !!e.body && hasPlace(e.body, e.line, names, depth + 1);
  switch (node.k) {
    case 'vec':
    case 'mat':
    case 'list':
    case 'dots':
    case 'str':
    case 'fun':
      return true;
    case 'neg':
    case 'prime':
      return inside(node.a);
    case 'when':
    case 'big':
      return inside(node.body);
    case 'bin':
      return node.op !== 'dot' && node.op !== 'cross' && (inside(node.a) || inside(node.b));
    case 'cases':
      return node.rows.some((r) => inside(r.value));
    case 'sym':
    case 'index': {
      const name = flatName(node);
      const entry = name === null ? undefined : names.lookup(name, line);
      if (entry || node.k === 'sym') return entry?.role === 'value' && defined(entry);
      return isTermWithPlace(node, line, names);
    }
    case 'call': {
      const name = flatName(node.f);
      if (name === null) {
        if (node.f.k === 'bin') return node.maybe === true && inside(asProduct(node));
        return (node.f.k === 'call' || node.f.k === 'prime') && inside(node.f);
      }
      if (name === 'nabla') return true;
      const entry = names.lookup(name, line);
      if (entry?.role === 'function') return defined(entry);
      if (entry) return node.maybe === true && inside(asProduct(node));
      const known = builtin(name);
      if (!known) return false;
      return known.group === 'shapes' || (known.group === 'moves' && !MEASURES.has(name));
    }
    default:
      return false;
  }
}

/** `p_n`, when the terms of `p` are places. */
function isTermWithPlace(node: Index, line: Line, names: Names): boolean {
  const base = flatName(node.of);
  const isTerm = base !== null && node.sub.length === 1 && names.lookup(`${base}_`, line) !== undefined;
  const kind = isTerm ? kindOf(node, line, names) : undefined;
  return kind === 'vector' || kind === 'complex' || kind === 'shape';
}

/** Whether a node is a product with `name` as one of its factors. */
export function hasFactor(node: Node, name: string): boolean {
  if (node.k === 'sym') return node.name === name;
  if (node.k === 'neg') return hasFactor(node.a, name);
  if (node.k !== 'bin') return false;
  if (node.op === '*' || node.op === 'dot' || node.op === 'cross') {
    return hasFactor(node.a, name) || hasFactor(node.b, name);
  }
  return node.op === '/' && hasFactor(node.a, name);
}

/**
 * What a line typed inside a plane says as a function of the axes, or undefined when it stands on
 * its own: a point, a shape or a strip uses whatever `x` runs on the board. `f`, `f′` and `∇f`
 * are drawn as the functions they are.
 */
export function overAxes(
  written: Node,
  coords: readonly string[],
  line: Line,
  names: Names
): Node | undefined {
  // on an axis s, a line that is only `s` still means the function s
  const body = flatName(written) === null ? beside(coords, line, names).read(written) : written;
  const inputs = inputsOf(body, line, names).length;
  if (inputs > 0) {
    if (inputs > coords.length) {
      throw new MathError(
        `This has ${inputs} inputs and here there are only ${coords.length} axes. ` +
          'Give the others a value, like f(x, y, 1).'
      );
    }
    return call(body, ...coords.slice(0, inputs).map(sym));
  }
  if (hasPlace(body, line, names) || coords.some((x) => isStrip(body, x, line, names))) return undefined;
  return body;
}

/** Nobody can type this name. */
const axisOnly = (name: string): string => `${name}|`;

/**
 * On axes `t` and `s`, `s(t)` and `s′(t)` are still about the function `s` when there is one, and
 * `s_n` about the sequence. The axis is what `s` means where it stands alone. Gives the names to bind the axes to, and how to
 * read what is written in there.
 */
export function beside(
  coords: readonly string[],
  line: Line,
  names: Names
): { names: readonly string[]; read: (node: Node) => Node } {
  const shared = coords.filter((name) => {
    const entry = names.lookup(name, line);
    if (entry?.role === 'function' || entry?.body?.k === 'fun') return true;
    return names.lookup(`${name}_`, line)?.role === 'sequence';
  });
  if (!shared.length) return { names: coords, read: (node) => node };
  return {
    names: coords.map((name) => (shared.includes(name) ? axisOnly(name) : name)),
    read: (node) => alone(node, new Set(shared))
  };
}

/** Renames `shared` where it is not used as a function. */
function alone(node: Node, shared: ReadonlySet<string>): Node {
  const inside = (n: Node) => alone(n, shared);
  const isFunction = (n: Node) => n.k === 'sym' && shared.has(n.name);
  switch (node.k) {
    case 'sym':
      return shared.has(node.name) ? { ...node, name: axisOnly(node.name) } : node;
    case 'call': {
      const { f } = node;
      const args = node.args.map(inside);
      if (isFunction(f)) return { ...node, args };
      // s²(t)
      if (f.k === 'bin' && isFunction(f.a)) return { ...node, f: { ...f, b: inside(f.b) }, args };
      return { ...node, f: inside(f), args };
    }
    case 'prime':
      return isFunction(node.a) ? node : mapChildren(node, inside);
    case 'index':
      return { ...node, sub: node.sub.map(inside) };
    case 'fun':
    case 'deriv':
    case 'int':
    case 'lim':
    case 'big': {
      if (node.k === 'deriv' && isFunction(node.body)) return node;
      const own = node.k === 'fun' ? node.params : [node.v, ...namesUnder(node)];
      const rest = new Set([...shared].filter((name) => !own.includes(name)));
      return mapChildren(node, (n) => alone(n, rest));
    }
    default:
      return mapChildren(node, inside);
  }
}

/** What a Σ goes through when only names stand under it. */
const namesUnder = (node: Node): (string | null)[] =>
  node.k === 'big' ? (node.over ?? []).map(flatName) : [];

/** Pieces `f(x) dx` of a quantity that runs: on a plane they stand next to each other as strips. */
export const isStrip = (node: Node, across: string, line: Line, names: Names): boolean =>
  names.lookup(across, line)?.role === 'running' && hasFactor(node, `d${across}`);
