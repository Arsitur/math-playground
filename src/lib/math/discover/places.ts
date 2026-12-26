/** Numbers that make a claim true, as exact as they can be had, and how to say which they are. */

import { div, mul, neg, num, sym, type Node, type Num } from '../ast';
import { certain, decimal, solve, substitute } from '../cas';
import { formatNumber } from '../format';
import { toLatex } from '../parse';
import type { Verdict } from '../world-types';
import { signOf, type Claim, type Trial } from './claim';
import { fraction } from './recognize';
import { named, written } from './written';

export interface Place {
  readonly at: number;
  readonly exact?: Node;
}

/** Everything that solves it, by algebra. Null when that does not find it all. */
export function solutionsOf({ trees, names }: Claim, trial: Trial): Place[] | null {
  const found = trees && solve(trees.left, trees.right, names[0]);
  if (!found) return null;
  const places = found.map((exact) => ({ exact, at: decimal(exact) }));
  if (!places.every(({ at }) => Number.isFinite(at))) return null;
  // the board may see less than algebra does: factorials only of whole numbers, say
  const valid = places.filter(({ at }) => isEqualAt(at, trial));
  return places.length && !valid.length ? null : valid.sort((a, b) => a.at - b.at);
}

function isEqualAt(x: number, trial: Trial): boolean {
  const gapAt = (at: number): number => Math.abs(trial.run([at]).gap);
  const here = trial.run([x]);
  if (signOf(here, 1e-9) === 0) return true;
  // no decimal is exactly √2, so there is always something left over
  const step = 1e-6 * Math.max(1, Math.abs(x));
  const around = [x - step, x + step].map(gapAt).filter((gap) => !Number.isNaN(gap));
  if (!around.length) return false;
  const gaps = [Math.abs(here.gap), gapAt(x * (1 + 1e-12)), gapAt(x * (1 - 1e-12))];
  return Math.min(...gaps.filter((gap) => !Number.isNaN(gap))) <= 0.01 * Math.max(...around);
}

/** The same place as a fraction or a part of a turn, if algebra agrees that it solves it. */
export function exactly(at: number, { trees, names, op }: Claim): Place {
  if (!trees || op === '~' || op === 'in') return { at };
  const [name] = names;
  for (const tree of nearby(at)) {
    if (isTurn(at, decimal(tree))) return { at, exact: tree };
    const [left, right] = [trees.left, trees.right].map((side) => substitute(side, name, tree));
    if (certain('=', left, right)) return { at: decimal(tree), exact: tree };
  }
  return { at };
}

/** Nothing is a part of a turn down to the last digit by chance. Algebra may not get there. */
const isTurn = (x: number, turn: number): boolean =>
  !Number.isInteger(turn) && turn !== Number(turn.toPrecision(12)) && Math.abs(x - turn) <= 4e-16 * Math.abs(x);

function* nearby(x: number): Generator<Node> {
  const size = Math.abs(x);
  if (size === 0) return yield num(0);
  for (const [unit, most] of [[1, 1000], [Math.PI, 60], [1 / Math.PI, 60]] as const) {
    const found = fraction(size / unit, 1e-11, most);
    if (!found) continue;
    const [above, below] = found.map((n) => num(n));
    const turns = (n: Num): Node => (n.v === 1 ? sym('pi') : mul(n, sym('pi')));
    const tree = unit < 1 ? div(above, turns(below)) : over(unit === 1 ? above : turns(above), below);
    yield x < 0 ? neg(tree) : tree;
  }
}

const over = (above: Node, below: Num): Node => (below.v === 1 ? above : div(above, below));

/** Longer formulas are left to the decimals, and so are those with large numbers in them. */
const LONGEST = 14;
const isPlain = (text: string): boolean => /^−?\d+$/.test(text);

/** `√2`, or `1.414214` when there is no short formula. */
export function textOf({ at, exact }: Place): { text: string; isExact: boolean } {
  const form = exact && !isClumsy(exact) ? written(exact) : null;
  if (form && (isPlain(form.text) || (form.text.length <= LONGEST && !/\d{4}/.test(form.text)))) {
    return { text: form.text, isExact: true };
  }
  return { text: formatNumber(at).text, isExact: Number(at.toPrecision(7)) === at };
}

/** 2/3 says more than 0.6666667, but 17/1275 says less than 0.01333333. */
function isClumsy(n: Node): boolean {
  if (n.k === 'neg') return isClumsy(n.a);
  return n.k === 'bin' && n.op === '/' && n.a.k === 'num' && n.b.k === 'num' && n.a.v + n.b.v > 50;
}

const MOST_LISTED = 5;

/** `x = −2, x = 2` */
export function listed(places: readonly Place[], name: string, isAll: boolean): string {
  const shown = named(name).text;
  const each = (some: readonly Place[]): string =>
    some
      .map((place) => {
        const { text, isExact } = textOf(place);
        return `${shown} ${isExact ? '=' : '≈'} ${text}`;
      })
      .join(', ');
  if (places.length <= MOST_LISTED) return each(places) + (isAll ? '' : ' (there may be more)');
  const middle = [...places].sort((a, b) => Math.abs(a.at) - Math.abs(b.at)).slice(0, 3);
  const rest = places.length - middle.length;
  return `${each(middle.sort((a, b) => a.at - b.at))} and ${isAll ? `${rest} more` : 'more'}`;
}

export function asSolutions(places: readonly Place[], name: string): Verdict['solutions'] {
  const at = places.map((place) => place.at);
  const exact = places.map((place) => place.exact && toLatex(place.exact));
  return exact.every((latex) => latex !== undefined) ? { name, at, exact } : { name, at };
}
