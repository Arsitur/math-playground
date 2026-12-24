import { call, mapChildren, num, type Bin, type Node } from '../ast';
import type { Kind } from './kinds';

/** What something probably is. Inputs of functions may be taken for numbers here. */
type KindOf = (node: Node) => Kind | undefined;

/** For an `I` that nobody has given a value: `A - λI` and `Iv` without it. */
export function withoutI(node: Bin, kind: KindOf): Node {
  const { op, a, b } = node;
  if (op === '+' || op === '-') {
    const sides = withIdentity(a, b, kind);
    return sides ? { ...node, a: sides[0], b: sides[1] } : node;
  }
  return op === '*' || op === 'dot' ? (besideIdentity(node, kind) ?? node) : node;
}

/**
 * `A - λI`: next to a matrix, `I` is the matrix that does nothing, as large as the other one.
 * Returns both with that in its place.
 */
export function withIdentity(a: Node, b: Node, kind: KindOf): [Node, Node] | undefined {
  const [isLeft, isRight] = [a, b].map((side) => isMultipleOfI(side, kind));
  if (isLeft === isRight) return undefined;
  const other = isLeft ? b : a;
  if (kind(other) !== 'matrix') return undefined;
  return isLeft ? [filled(a, other), b] : [a, filled(b, other)];
}

/** `I`, `λI`, `-I/2`. The `λ` can be anything as long as nothing is known about it. */
function isMultipleOfI(node: Node, kind: KindOf): boolean {
  if (node.k === 'sym') return node.name === 'I';
  if (node.k === 'neg') return isMultipleOfI(node.a, kind);
  if (node.k !== 'bin') return false;
  const { op, a, b } = node;
  if (op === '/') return isMultipleOfI(a, kind);
  if (op !== '*' && op !== 'dot') return false;
  const isNumber = (side: Node) => ['number', 'complex'].includes(kind(side) ?? 'number');
  return (isMultipleOfI(a, kind) && isNumber(b)) || (isNumber(a) && isMultipleOfI(b, kind));
}

const filled = (node: Node, like: Node): Node =>
  node.k === 'sym' && node.name === 'I'
    ? { ...call('identity', like), at: node.at }
    : mapChildren(node, (n) => filled(n, like));

/** `Iv` and `AI`: nothing happens. `3Iv` is `3v`. */
function besideIdentity(node: Bin, kind: KindOf): Node | undefined {
  const { a, b } = node;
  const isI = (node: Node) => node.k === 'sym' && node.name === 'I';
  const isArray = (node: Node) => kind(node) === 'matrix' || kind(node) === 'vector';
  const isMultiple = (node: Node) => isMultipleOfI(node, kind);
  if (isMultiple(a) && isArray(b)) return isI(a) ? b : { ...node, a: withOne(a) };
  if (isMultiple(b) && isArray(a)) return isI(b) ? a : { ...node, b: withOne(b) };
  return undefined;
}

/** `3I` next to something that `I` leaves alone. */
const withOne = (node: Node): Node =>
  node.k === 'sym' && node.name === 'I' ? { ...num(1), at: node.at } : mapChildren(node, withOne);
