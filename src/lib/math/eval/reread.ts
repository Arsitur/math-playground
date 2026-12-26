import { call, flatName, mapChildren, sym, walk, type Bin, type Call, type Node } from '../ast';
import { isNudge } from '../names';
import type { Kind } from './kinds';
import { literal } from './roles';

/**
 * What stands side by side, read again now that it is known what everything is. For whoever only
 * sees the letters, `(f + g)(2)` is a product, and so are `u · A v` and `f dx`.
 */

/** What the parts of an expression are. */
export interface Sense {
  kind(node: Node): Kind | undefined;
  /** What the inputs of a function that is written without them are called. */
  inputs(node: Node): readonly string[];
}

/** Hands back the same node when it already says what it means. */
export const reread = (node: Bin, sense: Sense): Node =>
  calledIn(node, sense) ?? valued(regrouped(node, sense), sense);

/**
 * `(f + g)(2)`. Brackets after brackets are a product, `(x + 1)(x - 1)`, unless what is in the
 * first ones is a function.
 */
function calledIn(node: Bin, { kind }: Sense): Node | undefined {
  const { op, brackets, a: f, b, at } = node;
  if (op !== '*' || !brackets || kind(f) !== 'function') return undefined;
  const whole = (input: Node): Call => ({
    k: 'call',
    f,
    args: input.k === 'vec' ? input.items : [input],
    at
  });
  // (f + g)(2)^2 is the square of (f + g)(2)
  return brackets === 'base' && b.k === 'bin' ? { ...b, a: whole(b.a), at } : whole(b);
}

/**
 * `u · A v` is `u · (A v)`, and `u · 2v` is `u · (2v)`: what stands side by side belongs together,
 * except for `u · v w`, which can only be `(u · v) w`. For numbers it makes no difference.
 */
function regrouped(node: Bin, { kind }: Sense): Bin {
  const { a, b, at } = node;
  if (node.op !== '*' || !node.quiet || a.k !== 'bin' || (a.op !== 'dot' && a.op !== 'cross')) return node;
  if (isBracketed(a, node) || kind(a.b) === 'vector' || kind(a.b) === 'function') return node;
  return { ...a, b: { ...node, a: a.b, b }, at };
}

/** `(u · v) w`, as it was written. */
const isBracketed = (inner: Node, outer: Node): boolean =>
  !!inner.at && !!outer.at && inner.at[0] !== outer.at[0];

/**
 * `f dx` is `f(x) dx`, and `f dg + g df` is about the values of f and g too. A function without its
 * input stands for all of its values, but next to a step there is only the one from which it goes.
 */
function valued(node: Bin, { kind, inputs }: Sense): Bin {
  const value = (side: Node, other: Node): Node => {
    if (kind(side) !== 'function') return side;
    const names = inputs(side);
    return names.length && hasStep(other, names, kind) ? withInputs(side, names, kind) : side;
  };
  const a = value(node.a, node.b);
  const b = value(node.b, node.a);
  return a === node.a && b === node.b ? node : { ...node, a, b };
}

/** Whether one of these inputs moves in it, or a function: `dx`, `df`, `d(fg)`. */
export function hasStep(node: Node, inputs: readonly string[], kind: Sense['kind']): boolean {
  let found = false;
  walk(node, (n) => {
    const name = flatName(n);
    const of = isChangeOf(n) ? n.args[0] : name !== null && isNudge(name) ? sym(name.slice(1)) : undefined;
    if (of && ((of.k === 'sym' && inputs.includes(of.name)) || kind(of) === 'function')) found = true;
    return !found;
  });
  return found;
}

/** `d(x^2)`, unless `d` turns out to be something else. */
export const isChangeOf = (node: Node): node is Call =>
  node.k === 'call' && node.args.length === 1 && flatName(node.f) === 'd';

// ------------------------------------------------------------------ functions made of functions

/** What functions come to for these inputs. `(fg)′` is `d/dx (f(x) g(x))`. */
export function withInputs(node: Node, inputs: readonly string[], kind: Sense['kind']): Node {
  if (kind(node) !== 'function') return node;
  const inside = (n: Node) => withInputs(n, inputs, kind);
  if (isCombined(node)) {
    if (node.k === 'prime') {
      return { k: 'deriv', v: inputs[0], n: node.n, body: inside(node.a), at: node.at };
    }
    if (node.k !== 'call') return mapChildren(node, inside);
    if (node.args.some((n) => kind(n) === 'function')) return { ...node, args: node.args.map(inside) };
  }
  return { ...call(node, ...inputs.map(sym)), at: node.at };
}

/** The `f` of `f^{-1}`, which undoes `f` and is not `1/f`. */
export function undoneIn(node: Node): Node | undefined {
  if (node.k !== 'bin' || node.op !== '^' || literal(node.b) !== -1) return undefined;
  return node.a.k === 'prime' || flatName(node.a) !== null ? node.a : undefined;
}

/** `f + g`, `(fg)′` and `sin(f)`. But `f`, `f′`, `f^{-1}` and `x ↦ x²` are functions of their own. */
export function isCombined(node: Node): boolean {
  switch (node.k) {
    case 'neg':
    case 'bars':
      return true;
    case 'bin':
      return !undoneIn(node);
    case 'call':
      return flatName(node.f) !== 'nabla';
    case 'prime':
      return flatName(node.a) === null && node.a.k !== 'fun';
    default:
      return false;
  }
}
