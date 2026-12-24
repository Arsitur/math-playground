import { asProduct, call, flatName, sym, type Node } from '../ast';
import { builtin } from '../names';
import { MathError } from '../value';
import type { Line } from '../world-types';
import type { Entry } from './entry';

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
      return entry?.role === 'value' && defined(entry);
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
  body: Node,
  coords: readonly string[],
  line: Line,
  names: Names
): Node | undefined {
  const inputs = inputsOf(body, line, names);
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

/** How many numbers the function that `node` names takes. Zero when it does not name one. */
function inputsOf(node: Node, line: Line, names: Names): number {
  if (node.k === 'prime') return inputsOf(node.a, line, names) === 1 ? 1 : 0;
  if (node.k === 'fun') return node.params.length;
  if (node.k === 'call' && node.f.k === 'sym' && node.f.name === 'nabla') {
    return node.args.length === 1 ? inputsOf(node.args[0], line, names) : 0;
  }
  const name = flatName(node);
  if (name === null) return 0;
  const entry = names.lookup(name, line);
  if (entry) return entry.role === 'function' ? entry.params.length : 0;
  const known = builtin(name);
  return known?.how === 'each' ? known.args[0] : 0;
}

/** Pieces `f(x) dx` of a quantity that runs: on a plane they stand next to each other as strips. */
export const isStrip = (node: Node, across: string, line: Line, names: Names): boolean =>
  names.lookup(across, line)?.role === 'running' && hasFactor(node, `d${across}`);
