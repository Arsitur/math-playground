import { num, walk, type CmpOp, type Node } from '../ast';
import { certain, simplify, substitute } from '../cas';
import { ABOUT, bothSides, isMet } from '../discover';
import { formatNumber } from '../format';
import { largeIn, largeOf, writeLarge, type Large } from '../num/large';
import { isList, type Value } from '../value';
import type { Verdict } from '../world-types';
import type { Entry } from './entry';
import { numberFrom, writtenOut } from './formula';
import type { World } from './world';

/**
 * A computer's numbers end at about 10^308, and everything larger is ∞ for it. Here is what that
 * can stand for.
 */
export type Endless =
  /** Only too large: `200!`. */
  | Large
  /** It goes on for ever: `∞`, `Σ 1/n`. */
  | 'endless'
  /** It has no value: `1/0`. */
  | 'nothing'
  /** One of these, and nobody can tell which. */
  | 'unclear';

/** What is behind an expression that comes to ∞ or -∞. */
export function behindInfinity(world: World, entry: Entry): Endless {
  const tree = writtenOut(world, entry);
  const valueOf = (node: Node) => numberFrom(world, node, entry);
  if (!isAboutInfinity(entry)) {
    const large = tree && largeIn(tree, valueOf);
    return large === null ? 'nothing' : (large ?? 'unclear');
  }
  if (!tree) return 'endless';
  // the limit of eˣ at 800 is e⁸⁰⁰
  const large = largeIn(simplify(tree), valueOf);
  if (large && large.ln > MOST_LN) return large;
  return isOverflowing(tree, valueOf) ? 'unclear' : 'endless';
}
export const MOST_LN = Math.log(Number.MAX_VALUE);

/** Whether something in it, or behind it, may go on for ever: `∞`, a limit, an area. */
export function isAboutInfinity(entry: Entry, seen = new Set<Entry>()): boolean {
  if (seen.has(entry)) return false;
  seen.add(entry);
  const { st, body } = entry;
  let found = false;
  walk(body ?? (st.k === 'relate' ? st.cmp : num(0)), (n) => {
    if (n.k === 'lim' || n.k === 'int' || (n.k === 'sym' && n.name === 'infinity')) found = true;
    return !found;
  });
  return found || [...entry.deps].some((dep) => isAboutInfinity(dep, seen));
}

/** Whether an area does have an end, and only what is in it is too large: `∫₀³⁰ e^(x²) dx`. */
function isOverflowing(tree: Node, valueOf: (node: Node) => number): boolean {
  let found = false;
  walk(tree, (n) => {
    if (n.k !== 'int' || !n.from || !n.to) return !found;
    const [a, b] = [n.from, n.to].map(valueOf);
    found ||= [a, b, a / 2 + b / 2].some((x) => {
      if (!Number.isFinite(x)) return false;
      const there = substitute(n.body, n.v, num(x));
      return !Number.isFinite(valueOf(there)) && !!largeIn(there, valueOf);
    });
    return !found;
  });
  return found;
}

/** `n! > 2ⁿ` for every `n` in a list, as far as it can be told. */
function betweenLists(op: CmpOp, sides: readonly Value[]): Verdict | undefined {
  const n = Math.max(...sides.map((side) => (isList(side) ? side.items.length : 1)));
  if (sides.some((side) => isList(side) && side.items.length !== n)) return undefined;
  const pairs = Array.from({ length: n }, (_, i) => sides.map((side) => (isList(side) ? side.items[i] : side)));
  const known = pairs.filter(([a, b]) => !areTooLarge(a, b));
  if (known.length === n) return undefined;
  if (!known.length) return { is: 'unknown', say: 'all of them are too large or not defined' };
  const wrong = pairs.findIndex(([a, b]) => !areTooLarge(a, b) && !isMet(op, a, b));
  if (wrong < 0) return { is: 'true', by: 'value', say: asFarAsKnown(n - known.length, n) };
  const [a, b] = pairs[wrong];
  return { is: 'false', by: 'value', say: `false: number ${wrong + 1} is ${bothSides(a, b)}` };
}

/** What can be said when it holds for all but some that are too large. */
export const asFarAsKnown = (skipped: number, all: number): string =>
  `true for ${grouped(all - skipped)} of ${grouped(all)}, the others are too large or not defined`;
/** `1 997` */
export const grouped = (n: number): string => n.toLocaleString('en-US').replaceAll(',', ' ');

const isInfinite = (x: Value): boolean => typeof x === 'number' && Math.abs(x) === Infinity;

/** Two sides about which a computer cannot say anything: both of them are ∞ for it. */
export const areTooLarge = (a: Value, b: Value): boolean => a === b && isInfinite(a);

/** Rounding of a logarithm, as a part of it. */
const ROUNDED = 1e-14;

/**
 * `200! < 2^2000`: the k-th sign of a claim, between numbers that are too large. Undefined when
 * none of them is.
 */
export function betweenLarge(world: World, entry: Entry, k: number, values: readonly Value[]): Verdict | undefined {
  const { ops, nodes } = entry.bound!.sides!;
  const op = ops[k];
  if (values.some(isList)) return betweenLists(op, values);
  if (op === 'in' || !values.some(isInfinite) || !values.every((x) => typeof x === 'number' && x === x)) return undefined;
  const asides = [k, k + 1].map((j) => world.aside(entry, `side ${j}`, () => ({ k: 'show', body: nodes[j] })));
  const found = values.map((x, i) => (isInfinite(x) ? behindInfinity(world, asides[i]) : largeOf(x as number)));
  const which = found.findIndex((x) => x === 'nothing' || x === 'unclear');
  if (which >= 0) {
    const why = found[which] === 'nothing' ? 'not defined' : 'too large, or divided by 0';
    return { is: 'unknown', say: `the ${which ? 'right' : 'left'} side is ${why}` };
  }
  if (!areTooLarge(values[0], values[1]) || found.every((x) => x === 'endless')) return undefined;

  const [a, b] = found.map((x): Large => (x === 'endless' ? { sign: 1, ln: Infinity } : (x as Large)));
  const off = Math.abs(a.ln - b.ln);
  if (off <= ROUNDED * Math.max(a.ln, b.ln)) {
    const [left, right] = asides.map((side) => writtenOut(world, side));
    const shown = left && right ? certain(op, left, right) : null;
    if (shown !== null) return { is: shown ? 'true' : 'false', by: 'proof', say: String(shown) };
    const digits = Math.floor(-Math.log10(ROUNDED * a.ln));
    const isEqual = op === '=' || op === '~';
    return isEqual
      ? { is: 'true', by: 'value', say: `true to ${digits} digits` }
      : { is: 'unknown', say: `the first ${digits} digits are the same` };
  }
  const isLess = a.ln < b.ln === (values[0] as number) > 0;
  const holds = op === '~' ? off <= ABOUT : op === '!=' || (op !== '=' && isLess === op.startsWith('<'));
  if (holds) return { is: 'true', by: 'value', say: 'true' };
  const [x, y] = [a, b].map((side) => (side.ln === Infinity ? formatNumber(values[0] as number) : writeLarge(side)).text);
  const same = `only the first ${Math.floor(-Math.log10(off))} digits are the same`;
  const differ = op === '=' || op === '~' ? `${x} and ${y}` : `${x} is ${isLess ? 'smaller' : 'larger'} than ${y}`;
  return { is: 'false', by: 'value', say: `false: ${x === y ? same : differ}` };
}
