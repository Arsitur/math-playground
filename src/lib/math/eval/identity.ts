import { call, mapChildren, type Bin, type Node } from '../ast';
import type { Kind } from './kinds';

type KindOf = (node: Node) => Kind | undefined;

/** For an `I` that nobody has given a value: `A - λI` and `Iv` without it. */
export function withoutI(node: Bin, kind: KindOf): Node {
  const { op, a, b } = node;
  if (op === '+' || op === '-') {
    const sides = withIdentity(a, b, kind);
    return sides ? { ...node, a: sides[0], b: sides[1] } : node;
  }
  return op === '*' || op === 'dot' ? (besideIdentity(a, b, kind) ?? node) : node;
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

/** `I`, `λI`, `-I/2` */
function isMultipleOfI(node: Node, kind: KindOf): boolean {
  if (node.k === 'sym') return node.name === 'I';
  if (node.k === 'neg') return isMultipleOfI(node.a, kind);
  if (node.k !== 'bin') return false;
  const { op, a, b } = node;
  if (op === '/') return isMultipleOfI(a, kind);
  if (op !== '*' && op !== 'dot') return false;
  const isNumber = (side: Node) => kind(side) === 'number';
  return (isMultipleOfI(a, kind) && isNumber(b)) || (isNumber(a) && isMultipleOfI(b, kind));
}

const filled = (node: Node, like: Node): Node =>
  node.k === 'sym' && node.name === 'I'
    ? { ...call('identity', like), at: node.at }
    : mapChildren(node, (n) => filled(n, like));

/** `Iv` and `AI`: nothing happens. */
function besideIdentity(a: Node, b: Node, kind: KindOf): Node | undefined {
  const isI = (node: Node) => node.k === 'sym' && node.name === 'I';
  const isArray = (node: Node) => kind(node) === 'matrix' || kind(node) === 'vector';
  if (isI(a) && isArray(b)) return b;
  return isI(b) && isArray(a) ? a : undefined;
}
