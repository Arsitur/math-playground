import { bin, children, flatName, sub, walk, type Node } from '../ast';
import { antiderivative, expand, freeNames, simplify, substitute } from '../cas';
import { builtin } from '../names';
import { toLatex } from '../parse';
import { MathError } from '../value';
import { Compiler } from './compile';
import { Entry } from './entry';
import { isChangeOf } from './reread';
import { NoFormula, unfold, type How } from './unfold';
import type { World } from './world';

/** The formula behind a line, as far as there is one. */

/** Longer than this is no longer an answer. */
const LONGEST = 60;

/**
 * The expression written out in full and simplified. Undefined when it has no formula, or none that
 * says more than the line itself.
 */
export function formulaOf(
  world: World,
  entry: Entry,
  how: How = {},
  body = entry.body
): Node | undefined {
  if (!body) return undefined;
  try {
    const { moving } = entry.bound ?? {};
    const full = settled(unfold(body, entry.line, world, { ...how, moving }));
    // 2x dx + dx^2 shows the pieces of a change, dx(2x + dx) hides them
    const pieces = moving?.size ? expand(full) : undefined;
    const tree = pieces && isSumOfPieces(pieces) ? pieces : simplify(full);
    return isWorthSaying(tree, full, how) ? tree : undefined;
  } catch (e) {
    if (e instanceof NoFormula || e instanceof MathError) return undefined;
    throw e;
  }
}

/** The same with the value of every number in it, as it stands. */
export function writtenOut(world: World, entry: Entry): Node | undefined {
  try {
    return entry.body && unfold(entry.body, entry.line, world, { numbers: true });
  } catch (e) {
    if (e instanceof NoFormula || e instanceof MathError) return undefined;
    throw e;
  }
}

const MOST_IN_PIECES = 32;

function isSumOfPieces(tree: Node): boolean {
  let isPlain = sizeOf(tree) <= MOST_IN_PIECES;
  walk(tree, (n) => {
    if (n.k === 'call' || (n.k === 'bin' && n.op === '/')) isPlain = false;
    return isPlain;
  });
  return isPlain;
}

export function sizeOf(tree: Node): number {
  let size = 0;
  walk(tree, () => void size++);
  return size;
}

/**
 * Shapes and measurements have no formula to show. With numbers put in, `cos 1` is only `cos x`
 * over again, and a form with decimals in it is not exact.
 */
function isWorthSaying(tree: Node, full: Node, { numbers }: How): boolean {
  let hasCall = false;
  let isFine = true;
  walk(tree, (n) => {
    if (n.k === 'call') {
      hasCall = true;
      const known = n.f.k === 'sym' ? builtin(n.f.name) : undefined;
      if (known && known.how !== 'each') isFine = false;
    }
    // [a, b; c, d]^9 is what was asked, and no answer
    if (n.k === 'bin' && n.op === '^' && (n.a.k === 'mat' || n.b.k === 'mat')) isFine = false;
    if (numbers && n.k === 'num' && !Number.isInteger(n.v)) isFine = false;
    return isFine;
  });
  return isFine && !(numbers && hasCall && toLatex(tree) === toLatex(full));
}

/** Integrals and limits replaced by what they come to. */
function settled(tree: Node): Node {
  let changed = tree;
  if (tree.k === 'int' && tree.from && tree.to) {
    const body = settled(tree.body);
    const whole = antiderivative(body, tree.v);
    const ends = [settled(tree.from), settled(tree.to)];
    if (!whole || ends.some(isEndless)) throw new NoFormula('integral');
    return sub(substitute(whole, tree.v, ends[1]), substitute(whole, tree.v, ends[0]));
  }
  if (tree.k === 'lim') {
    // the values nearby are compared with the numeric limit afterwards, so a wrong guess is caught
    const body = simplify(settled(tree.body));
    const to = settled(tree.to);
    if (isEndless(to)) throw new NoFormula('limit');
    return substitute(body, tree.v, to);
  }
  if (tree.k === 'big') throw new NoFormula('sum');
  if (tree.k === 'bin') changed = { ...tree, a: settled(tree.a), b: settled(tree.b) };
  else if (tree.k === 'neg') changed = { ...tree, a: settled(tree.a) };
  else if (tree.k === 'call') changed = { ...tree, args: tree.args.map(settled) };
  else if (tree.k === 'vec') changed = { ...tree, items: tree.items.map(settled) };
  else if (children(tree).some(isUnsettled)) throw new NoFormula('inside');
  return changed;
}

const isUnsettled = (node: Node): boolean =>
  node.k === 'int' || node.k === 'lim' || node.k === 'big' || children(node).some(isUnsettled);

const isEndless = (node: Node): boolean =>
  (node.k === 'sym' && node.name === 'infinity') || children(node).some(isEndless);

export const isTooLong = (tree: Node): boolean => widthOf(tree) > LONGEST;

/** What stands above each other takes no room: a fraction, and the columns of a matrix. */
function widthOf(node: Node): number {
  if (node.k === 'mat') {
    const [first] = node.rows;
    return 1 + totalOf(first.map((_, j) => Math.max(...node.rows.map((row) => widthOf(row[j])))));
  }
  const inside = children(node).map(widthOf);
  const isFraction = node.k === 'bin' && node.op === '/';
  return 1 + (isFraction ? Math.max(...inside) : totalOf(inside));
}

const totalOf = (sizes: readonly number[]): number => sizes.reduce((total, size) => total + size, 0);

/** Works out a formula where the line is, to compare it with what came out some other way. */
export function numberFrom(world: World, tree: Node, near: Entry): number {
  if (freeNames(tree).size) return NaN;
  const entry = new Entry(`${near.id}?`, near.line, { k: 'show', body: tree });
  try {
    const bound = new Compiler(world, entry).bind();
    const x = bound.needs.size ? NaN : bound.run(new Array(bound.size));
    return typeof x === 'number' ? x : NaN;
  } catch (e) {
    if (e instanceof MathError) return NaN;
    throw e;
  } finally {
    for (const dep of entry.deps) dep.users.delete(entry);
  }
}

/**
 * Whether there is something in it that a formula would make clearer: `d/dx`, `∫`, `f(x + 1)`, or
 * something to be done with a matrix that is written out.
 */
export function hidesAFormula(node: Node, isDefined: (name: string) => boolean): boolean {
  let found = false;
  walk(node, (n) => {
    if (n.k === 'deriv' || n.k === 'int' || n.k === 'lim' || n.k === 'prime') found = true;
    if (isChangeOf(n)) found = true;
    const isWork = n.k === 'bin' || n.k === 'bars' || n.k === 'call';
    if (isWork && children(n).some(({ k }) => k === 'vec' || k === 'mat')) found = true;
    const name = n.k === 'call' ? flatName(n.f) : n.k === 'sym' ? n.name : null;
    if (name !== null && isDefined(name)) found = true;
    if (n.k === 'call' && name !== null && MATRICES_OF_NUMBERS.has(name)) found = true;
    return !found;
  });
  return found;
}

/** What `rotation(t)` stands for is no secret, even when nobody knows `t`. */
const MATRICES_OF_NUMBERS = new Set(['rotation', 'diag']);

/** `+ C`, for an antiderivative standing on its own. */
export const withConstant = (tree: Node): Node => bin('+', tree, { k: 'sym', name: 'C' });

