import {
  flatName,
  isAtPlace,
  isSum,
  walk,
  type Bin,
  type BinOp,
  type Call,
  type Deriv,
  type Node
} from '../ast';
import { isNameLike, sharesNames } from './grammar';
import { nudgeOf } from './spelling';
import type { Vocabulary } from './vocabulary';

/** What both printers need to know about a tree: what needs brackets where. */

/**
 * How tightly something holds together, from loose to tight. A part that is looser than its place
 * allows gets brackets.
 */
export const LEVEL = {
  /** Only between commas or right before a closing bracket: `iterate(cos, 1, 20)`. */
  argument: 0,
  whole: 1,
  full: 2,
  or: 3,
  and: 4,
  not: 5,
  relation: 6,
  arrow: 7,
  sum: 8,
  term: 9,
  product: 10,
  factor: 11
} as const;

/** Tighter than anything there is: always in brackets. */
export const BRACKETS = LEVEL.factor + 1;

const PRODUCTS = new Set<BinOp>(['*', 'dot', 'cross', 'odot', 'mod']);

export const isProduct = (node: Node): node is Bin =>
  node.k === 'bin' && PRODUCTS.has(node.op) && !unitOf(node);

/** The level at which the first part of a sum or a product stands: `(a + b) + c` keeps its brackets. */
export const levelOfFirst = (node: Node, level: number): number =>
  node.k === 'bin' && node.apart ? level + 1 : level;

export function levelOf(node: Node, words: Vocabulary): number {
  switch (node.k) {
    case 'num':
      return node.v < 0 || Object.is(node.v, -0) ? LEVEL.term : LEVEL.factor;
    case 'sym':
      return words.isFunction(node.name) ? LEVEL.argument : LEVEL.factor;
    case 'str':
    case 'run':
      return LEVEL.arrow;
    case 'list':
      // [x] next to other math is x in brackets
      return node.items.length === 1 ? LEVEL.arrow : LEVEL.factor;
    case 'neg':
      return LEVEL.term;
    case 'bin':
      if (isSum(node)) return LEVEL.sum;
      return isProduct(node) ? LEVEL.product : LEVEL.factor;
    case 'when':
      return isTest(node.cond) ? LEVEL.sum : LEVEL.whole;
    case 'cmp':
      return LEVEL.relation;
    case 'logic':
      return LEVEL[node.op];
    case 'fun':
      return LEVEL.full;
    default:
      return LEVEL.factor;
  }
}

/** Σ, lim and d/dx go on until the product ends. An integral has an end, but a brittle one. */
export function isOpen(node: Node): boolean {
  switch (node.k) {
    case 'big':
    case 'lim':
    case 'int':
      return true;
    case 'deriv':
      return !isClosed(node);
    default:
      return false;
  }
}

export const isTest = (cond: Node): boolean => cond.k === 'cmp' || cond.k === 'logic';

/** 90° and 5%, which are products and quotients with a number nobody typed. */
export function unitOf(node: Bin): '°' | '%' | null {
  const { op, b } = node;
  if (op === '/' && b.k === 'num' && b.v === 100 && b.raw === undefined) return '%';
  if (op !== '*' || node.quiet || b.k !== 'bin' || b.op !== '/') return null;
  const isPi = b.a.k === 'sym' && b.a.name === 'pi';
  return isPi && b.b.k === 'num' && b.b.v === 180 && b.b.raw === undefined ? '°' : null;
}

/** Whether brackets right after it would be the brackets of a call. */
export const isCallable = (node: Node): boolean =>
  isNameLike(node) ||
  node.k === 'fun' ||
  // \nabla f(1, 2)
  (node.k === 'call' && isGradient(node) && flatName(node.args[0]) !== null);

export const isGradient = ({ f }: Call): boolean => f.k === 'sym' && f.name === 'nabla';

/**
 * `x^3 + x|_{x=2}` does not say what the bar belongs to. The last part of a sum gets brackets when
 * it has a bar and shares a name with what comes before.
 */
export function isUnclear(before: Node, last: Node): boolean {
  if (last.k === 'neg') return isUnclear(before, last.a);
  if (isProduct(last)) return isUnclear(before, last.a) || isUnclear(before, last.b);
  // Σ f|_{x=2} ends with a bar as well
  const isSign = last.k === 'big' || last.k === 'int' || last.k === 'lim' || last.k === 'deriv';
  if (isSign) return isUnclear(before, last.body);
  return isAtPlace(last) && sharesNames(before, last.f.body);
}

/** `\sqrt{x}`, `\nabla f` and `x|_{x=2}` do not end in brackets, all other calls do. */
export function endsInBracket(node: Call): boolean {
  const { f, args, maybe } = node;
  if (isAtPlace(node)) return false;
  if (f.k !== 'sym' || maybe) return true;
  return !isGradient(node) && f.name !== 'sqrt' && !(f.name === 'root' && args.length === 2);
}

// -------------------------------------------------------------------- calculus

/** Whether a node is a nudge, or a name that could be one if somebody defines the rest of it. */
export function isNudge(node: Node, words: Vocabulary): boolean {
  if (node.k === 'index') return isNudge(node.of, words);
  if (node.k !== 'sym' || node.name[0] !== 'd' || node.name.length < 2) return false;
  return nudgeOf(node.name, words.own) !== null || !words.own.has(node.name);
}

/** Whether a `d…` in an integrand would be taken for the end of the integral. */
export function hasLooseNudge(body: Node, words: Vocabulary): boolean {
  let found = false;
  walk(body, (n) => {
    // dy/dx belongs together
    if (n.k === 'bin' && n.op === '/' && isNudge(n.a, words) && isNudge(n.b, words)) return false;
    if (isNudge(n, words)) found = true;
    return !found;
  });
  return found;
}

/** Whether `a/b` would be read as the operator d/dx, because `a` starts with a quantity `d`. */
export function looksLikeOperator(a: Node, b: Node, words: Vocabulary): boolean {
  const first = leftmost(a);
  return first.k === 'sym' && first.name === 'd' && isNudge(leftmost(b), words);
}

/** The first thing one reads in an expression. */
function leftmost(node: Node): Node {
  if (node.k === 'bin') return leftmost(node.a);
  if (node.k === 'index') return leftmost(node.of);
  return node.k === 'prime' || node.k === 'fact' ? leftmost(node.a) : node;
}

/** `\frac{\partial^2f}{\partial x\partial y}` as one thing: what it is by, and of what. */
export function flatDeriv(node: Deriv): { by: { v: string; n: number }[]; n: number; body: Node } {
  const by = [{ v: node.v, n: node.n }];
  let { body } = node;
  while (node.partial && body.k === 'deriv' && body.partial) {
    by.push({ v: body.v, n: body.n });
    body = body.body;
  }
  return { by, n: by.reduce((sum, { n }) => sum + n, 0), body };
}

/** Whether a derivative is written with the function above the line, which closes it. */
export function isClosed(node: Deriv): boolean {
  const { body, n } = flatDeriv(node);
  return (node.partial || n > 1) && flatName(body) !== null;
}

/** The name a factor starts with, when it starts with one. */
export function leadName(node: Node): string | null {
  switch (node.k) {
    case 'sym':
      return node.name;
    case 'index':
      return leadName(node.of);
    case 'prime':
    case 'fact':
      return leadName(node.a);
    case 'bin':
      return node.op === '^' || unitOf(node) ? leadName(node.a) : null;
    case 'call':
      return node.maybe ? leadName(node.f) : null;
    default:
      return null;
  }
}
