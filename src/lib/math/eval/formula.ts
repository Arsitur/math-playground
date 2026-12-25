import { bin, children, flatName, isSum, sub, walk, type Bin, type Node } from '../ast';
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
    const asked = unfold(body, entry.line, world, { ...how, moving });
    const full = settled(asked, !!how.numbers);
    // 2x dx + dx^2 shows the pieces of a change, dx(2x + dx) hides them
    const pieces = moving?.size ? expand(full) : undefined;
    const tree = pieces && isSumOfPieces(pieces) ? pieces : simplify(full);
    return isWorthSaying(tree, asked, how) ? tree : undefined;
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
function isWorthSaying(tree: Node, asked: Node, { numbers }: How): boolean {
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
  return isFine && !(numbers && hasCall && toLatex(tree) === toLatex(asked));
}

/**
 * Integrals, limits and sums replaced by what they come to. `isChecked`: what comes out is compared
 * with a value afterwards, so a guess is fine where nothing can be shown.
 */
function settled(tree: Node, isChecked: boolean): Node {
  const inside = (node: Node): Node => settled(node, isChecked);
  if ((tree.k === 'int' && tree.from) || tree.k === 'lim' || tree.k === 'big') {
    const found = simplify(tree);
    return isUnsettled(found) ? guessed(tree, isChecked) : found;
  }
  if (tree.k === 'bin') return { ...tree, a: inside(tree.a), b: inside(tree.b) };
  if (tree.k === 'neg') return { ...tree, a: inside(tree.a) };
  if (tree.k === 'call') return { ...tree, args: tree.args.map(inside) };
  if (tree.k === 'vec') return { ...tree, items: tree.items.map(inside) };
  if (children(tree).some(isUnsettled)) throw new NoFormula('inside');
  return tree;
}

/** As if there were no gaps on the way from one end to the other, and none at the limit. */
function guessed(tree: Node, isChecked: boolean): Node {
  if (!isChecked) throw new NoFormula('not shown');
  const inside = (node: Node): Node => settled(node, isChecked);
  if (tree.k === 'int' && tree.from && tree.to) {
    const whole = antiderivative(inside(tree.body), tree.v);
    const ends = [inside(tree.from), inside(tree.to)];
    if (!whole || ends.some(isEndless)) throw new NoFormula('integral');
    return sub(substitute(whole, tree.v, ends[1]), substitute(whole, tree.v, ends[0]));
  }
  if (tree.k === 'lim') {
    const to = inside(tree.to);
    if (isEndless(to)) throw new NoFormula('limit');
    return substitute(simplify(inside(tree.body)), tree.v, to);
  }
  throw new NoFormula('sum');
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

/**
 * Whether two formulas have the same parts and only differ in what comes first: `c + bx` and
 * `bx + c`. That is no news to anybody who can see one of them.
 */
export const isReordered = (a: Node, b: Node): boolean => partsOf(a) === partsOf(b);

function partsOf(node: Node): string {
  if (node.k === 'sym') return node.name;
  if (node.k === 'num') return String(node.v);
  if (isSum(node) || node.k === 'neg') return `(${termsOf(node, '+').sort().join(' ')})`;
  if (isTimes(node)) return `(${factorsOf(node).sort().join('*')})`;
  const own = Object.entries(node).filter(([key, x]) => !JUST_WRITTEN.has(key) && isPlain(x));
  return `${own.map(([, x]) => String(x)).join(' ')}[${children(node).map(partsOf).join()}]`;
}

/** What is only about how something was written. */
const JUST_WRITTEN = new Set(['at', 'maybe', 'quiet', 'raw', 'brackets', 'apart']);
/** Not another node: a name, a sign, a number, or a list of names. */
const isPlain = (x: unknown): boolean => typeof (Array.isArray(x) ? x[0] : x) !== 'object';

const isTimes = (node: Node): node is Bin => node.k === 'bin' && (node.op === '*' || node.op === 'dot');

function termsOf(node: Node, sign: '+' | '-'): string[] {
  const other = sign === '+' ? '-' : '+';
  if (node.k === 'neg') return termsOf(node.a, other);
  if (!isSum(node)) return [sign + partsOf(node)];
  return [...termsOf(node.a, sign), ...termsOf(node.b, node.op === '-' ? other : sign)];
}

const factorsOf = (node: Node): string[] =>
  isTimes(node) ? [...factorsOf(node.a), ...factorsOf(node.b)] : [partsOf(node)];

/** `+ C`, for an antiderivative standing on its own. */
export const withConstant = (tree: Node): Node => bin('+', tree, { k: 'sym', name: 'C' });

