/**
 * Whether something that was claimed is true: always, sometimes or never, and if not, why not.
 *
 * Algebra comes first, because only that can prove anything. What it cannot settle is tried out at
 * many places, and then the answer says that this is what happened.
 */

import { certain } from '../cas';
import { formatNumber } from '../format';
import { MathError } from '../value';
import type { Verdict } from '../world-types';
import { CLOSE, signOf, Trial, type Claim, type Outcome } from './claim';
import { bothSides, compareKnown } from './known';
import { DENSE, follow, type Course } from './line';
import { asSolutions, exactly, listed, solutionsOf, textOf, type Place } from './places';
import { FRIENDLY, pointsFor } from './points';
import { either, inWords, stretchesOf } from './regions';
import { roundingOf } from './rounding';
import { named } from './written';

export type { Claim } from './claim';

/** Milliseconds for one claim. Without formulas it may come again with every frame of a drag. */
const PATIENCE = 150;
const QUICK_PATIENCE = 30;
/** With areas, limits and endless sums in it. */
const LONG_PATIENCE = 1500;

export function judge(claim: Claim): Verdict {
  try {
    return claim.names.length ? judgeOpen(claim) : compareKnown(claim);
  } catch (e) {
    if (e instanceof MathError) return { is: 'unknown', say: e.message };
    throw e;
  }
}

/** Whether both sides are worked out in a few steps, without an area or an endless sum in them. */
export const isQuick = ({ trees, names }: Claim): boolean => !!trees && !!roundingOf(trees, names);

function judgeOpen(claim: Claim): Verdict {
  const { op, names, trees, whole = [] } = claim;
  const shown = trees ? certain(op, trees.left, trees.right) : null;
  // however long the proof took, there is time for a look
  if (shown !== null) return proven(claim, new Trial(claim, QUICK_PATIENCE), shown);
  const trial = trees
    ? new Trial(claim, PATIENCE, LONG_PATIENCE, roundingOf(trees, names))
    : new Trial(claim, QUICK_PATIENCE);
  if (names.length > 1) return forSeveral(claim, trial);
  return whole.includes(names[0]) ? forWhole(claim, trial) : forOne(claim, trial);
}

const allOf = ({ names }: Claim): string => names.map((name) => named(name).text).join(', ');

/** How many points it takes to see where a proven claim has a meaning at all. */
const FIRST_LOOK = 9;

function proven(claim: Claim, trial: Trial, isTrue: boolean): Verdict {
  let tried = 0;
  for (const at of pointsFor(claim.names, claim.whole ?? [])) {
    if (tried === FIRST_LOOK || (tried > 2 && trial.isPast(0.5))) break;
    trial.run(at);
    tried++;
  }
  if (tried && !trial.defined && trial.problem) return { is: 'unknown', say: trial.problem };
  if (!isTrue) return { is: 'never', by: 'proof', say: `never true for real ${allOf(claim)}` };
  const isEverywhere = trial.defined === tried;
  const say = isEverywhere ? 'always true' : 'true wherever both sides are defined';
  return { is: 'always', by: 'proof', say };
}

// -------------------------------------------------------------------- what tests can say

/** Fewer values than that say nothing about all the others. */
const SEVERAL = 5;

/** Nothing that was tried spoke against it. */
function tested({ defined, problem }: Trial): Verdict {
  if (!defined) return { is: 'unknown', say: problem ?? 'not defined for anything tried' };
  if (defined >= SEVERAL) return { is: 'always', by: 'test', say: `true for all ${defined} values tried` };
  return { is: 'unknown', say: `true for the ${defined === 1 ? 'only value' : `${defined} values`} tried` };
}

/** `with a = 1, b = 1 it is 4 and 2` */
function example({ names }: Claim, { at, left, right }: Outcome): string {
  const where = names.map((name, i) => `${named(name).text} = ${formatNumber(at[i]).text}`);
  const both = bothSides(left, right);
  const [a, b] = both.split(' and ');
  return `with ${where.join(', ')} ${a === b ? `both are ${a}` : `it is ${both}`}`;
}

function counterOf({ names }: Claim, { at, left, right }: Outcome): Verdict['counter'] {
  if (typeof left !== 'number' || typeof right !== 'number') return undefined;
  return { at: Object.fromEntries(names.map((name, i) => [name, at[i]])), left, right };
}

const notAlways = (claim: Claim, wrong: Outcome): Verdict => ({
  is: 'sometimes',
  by: 'test',
  say: `not always: ${example(claim, wrong)}`,
  counter: counterOf(claim, wrong)
});

const notOnce = (claim: Claim, trial: Trial, wrong: Outcome): Verdict => ({
  is: 'never',
  by: 'test',
  say: `false for all ${trial.defined} values tried: ${example(claim, wrong)}`,
  counter: counterOf(claim, wrong)
});

/** With what is left of rounding, moving a hair to the side changes everything. */
function isRounding(claim: Claim, trial: Trial, { at, gap, size }: Outcome): boolean {
  if (claim.names.every((name) => claim.whole?.includes(name))) return false;
  // next to a 0 there is nothing to compare it with
  const isLarge = Math.abs(gap) === size ? size > 1e-6 : Math.abs(gap) > 1e-5 * size;
  if (isLarge) return false;
  const gaps = [-4, -3, -2, -1, 1, 2, 3, 4].map((k) => {
    const near = at.map((x, i) => (claim.whole?.includes(claim.names[i]) ? x : x * (1 + k * 1e-13)));
    return trial.run(near).gap;
  });
  return !(Math.max(...gaps) - Math.min(...gaps) < 0.5 * Math.abs(gap));
}

// -------------------------------------------------------------------- several open names

function forSeveral(claim: Claim, trial: Trial): Verdict {
  let wrong: Outcome | undefined;
  let hasHeld = false;
  let below: Outcome | undefined;
  let above: Outcome | undefined;
  for (const at of pointsFor(claim.names, claim.whole ?? [])) {
    if (trial.isPast(0.9) || (wrong && hasHeld)) break;
    const now = trial.run(at);
    const sign = signOf(now, CLOSE);
    if (sign === undefined || now.isLost) continue;
    if (sign < 0) below ??= now;
    if (sign > 0) above ??= now;
    if (trial.holds(sign)) hasHeld = true;
    else if (!wrong && !isRounding(claim, trial, now)) wrong = now;
  }
  if (!wrong) return tested(trial);
  const isMet = hasHeld || (!!below && !!above && meet(trial, below, above));
  return isMet ? notAlways(claim, wrong) : notOnce(claim, trial, wrong);
}

/** Whether the two sides are equal somewhere on the way from one point to another. */
function meet(trial: Trial, from: Outcome, to: Outcome): boolean {
  const run = (t: number): Outcome => trial.run(from.at.map((x, i) => x + t * (to.at[i] - x)));
  let [low, high] = [0, 1];
  let last = Infinity;
  for (let i = 0; i < 60; i++) {
    const now = run((low + high) / 2);
    if (Number.isNaN(now.gap)) return false;
    last = Math.abs(now.gap);
    if (Math.sign(now.gap) === Math.sign(from.gap)) low = (low + high) / 2;
    else high = (low + high) / 2;
  }
  return last <= CLOSE * Math.max(Math.abs(from.gap), Math.abs(to.gap));
}

// -------------------------------------------------------------------- one open name

function forOne(claim: Claim, trial: Trial): Verdict {
  const { op, names } = claim;
  const holds = trial.holds.bind(trial);
  const isOrder = op !== '~' && op !== 'in';
  const exact = isOrder ? solutionsOf(claim, trial) : null;
  if (exact && op === '=') return solved(names[0], exact, true);
  const course = follow((x) => trial.run([x]), {
    equal: (exact ?? []).map(({ at }) => at),
    isAll: exact !== null,
    isPast: (share) => trial.isPast(share),
    isApproached: () => trial.isApproached,
    isMeasured: trial.isMeasured,
    isTooMany: (signs) => piecesOf(signs.map(holds)) > MOST_STRETCHES
  });
  return alongTheLine(claim, trial, course, exact);
}

function solved(name: string, places: readonly Place[], isAll: boolean): Verdict {
  if (!places.length) return { is: 'never', by: 'proof', say: `never true for real ${named(name).text}` };
  return {
    is: 'sometimes',
    by: isAll ? 'proof' : 'test',
    say: `true for ${listed(places, name, isAll)}`,
    solutions: asSolutions(places, name)
  };
}

/** Fewer values than this say nothing about all the others. */
const FEW = 40;

/** More pieces than this are no longer an answer. */
const MOST_STRETCHES = 3;

function alongTheLine(claim: Claim, trial: Trial, course: Course, exact: Place[] | null): Verdict {
  const { op, names } = claim;
  const [name] = names;
  const holds = trial.holds.bind(trial);
  const signs = [...course.between, ...course.stops.map(({ sign }) => sign)];
  const defined = signs.filter((sign) => sign !== undefined);
  if (defined.every(holds)) return tested(trial);

  const stretches = stretchesOf(course, holds);
  const points = stretches.filter(({ from, to }) => from === to).map(({ from }) => from);
  if (op === '=' && points.length && points.length === stretches.length) {
    return solved(name, usual(points).map((x) => exactly(x, claim)), false);
  }
  const wrong = firstWrong(trial, course);
  if (!stretches.length) {
    // it takes many places to find a solution, and some to say that there may be none
    const isUnsure = course.isShort && (op === '=' || trial.defined < FEW);
    if (isUnsure) return { is: 'unknown', say: 'no solution found yet, this takes long' };
    if (op === '=') return { is: 'never', by: 'test', say: 'no solution found' };
    if (wrong) return notOnce(claim, trial, wrong);
    return { is: 'never', by: 'test', say: 'never true where it was tried' };
  }

  const write = (x: number): string => {
    const known = exact?.find(({ at }) => Math.abs(at - x) <= 1e-9 * Math.max(1, Math.abs(x)));
    return textOf(known ?? exactly(x, claim)).text;
  };
  const by = exact ? 'proof' : 'test';
  const counter = wrong && counterOf(claim, wrong);
  const shown = named(name).text;
  // everything but a few single places
  if (course.between.every(holds)) {
    const not = course.stops.filter(({ sign }) => !holds(sign)).map(({ x }) => `${shown} = ${write(x)}`);
    if (not.length <= MOST_STRETCHES) {
      return { is: 'sometimes', by, say: `true except for ${not.join(', ')}`, counter };
    }
  }
  if (wrong && (course.isVague || stretches.length > MOST_STRETCHES)) return notAlways(claim, wrong);
  const about = course.isVague || course.isRough ? 'about ' : '';
  return { is: 'sometimes', by, say: `true for ${about}${inWords(stretches, shown, write)}`, counter };
}

/**
 * The solutions worth listing. Far out it is only looked at here and there, so a wave gives a few
 * of its many zeros there, and those say nothing. Next to 0 it is the same.
 */
function usual(xs: readonly number[]): readonly number[] {
  const close = xs.filter((x) => Math.abs(x) <= DENSE && (x === 0 || Math.abs(x) >= 1 / DENSE));
  return close.length && xs.length - close.length > 3 ? close : xs;
}

/** How many times a yes comes after a no, or first of all. */
const piecesOf = (answers: readonly boolean[]): number =>
  answers.filter((is, i) => is && !answers[i - 1]).length;

/** A place where it is not true, if possible one that can be checked in one's head. */
function firstWrong(trial: Trial, { tried }: Course): Outcome | undefined {
  const wrong = tried.filter(({ sign }) => sign !== undefined && !trial.holds(sign)).map(({ x }) => x);
  const x = FRIENDLY.find((x) => wrong.includes(x)) ?? wrong[0];
  return x === undefined ? undefined : trial.run([x]);
}

// -------------------------------------------------------------------- one open whole number

/** Tried one by one up to here, and then only a few. */
const COUNTED = 100;
const WHOLES = [
  ...Array.from({ length: COUNTED }, (_, i) => i + 1),
  ...[0, 150, 200, 300, 500, 1000]
];

function forWhole(claim: Claim, trial: Trial): Verdict {
  const { op, names } = claim;
  const [name] = names;
  if (op === '=') {
    const exact = solutionsOf(claim, trial);
    const whole = exact?.filter(({ at }) => Number.isInteger(at) && at >= 0) ?? [];
    // k may be the stiffness of a spring after all
    if (exact) return solved(name, whole.length ? whole : exact, true);
  }
  const tries: { n: number; holds: boolean }[] = [];
  let wrong: Outcome | undefined;
  for (const n of WHOLES) {
    if (trial.isPast(0.6)) break;
    const now = trial.run([n]);
    // 200! is too large for a computer, and larger than anything it is compared with
    const sign = signOf(now, CLOSE) ?? (n > COUNTED ? now.beyond : undefined);
    if (sign === undefined || now.isLost) continue;
    const holds = trial.holds(sign);
    if (!holds) wrong ??= now;
    tries.push({ n, holds });
  }
  if (!wrong) return tested(trial);
  tries.sort((a, b) => a.n - b.n);
  const right = tries.filter(({ holds }) => holds).map(({ n }) => n);
  if (!right.length) {
    const between = op === '=' && trial.run([1.5]);
    if (between && !Number.isNaN(between.gap)) return forOne(claim, trial);
    return notOnce(claim, trial, wrong);
  }
  const shown = named(name).text;
  const runs = runsOf(tries, shown);
  if (runs.length > MOST_STRETCHES + 1) return notAlways(claim, wrong);
  const upTo = ` (tried up to ${formatNumber(tries[tries.length - 1].n).text})`;
  const verdict: Verdict = {
    is: 'sometimes',
    by: 'test',
    say: `true for ${op === '=' ? runs.join(', ') : either(runs)}${upTo}`,
    counter: counterOf(claim, wrong)
  };
  return op === '=' ? { ...verdict, solutions: { name, at: right } } : verdict;
}

/** `n = 0`, `n = 1`, `n ≥ 5` */
function runsOf(tries: readonly { n: number; holds: boolean }[], name: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < tries.length; i++) {
    if (!tries[i].holds) continue;
    let j = i;
    while (tries[j + 1]?.holds) j++;
    const [from, to] = [tries[i].n, tries[j].n];
    if (j === tries.length - 1 && j > i) out.push(`${name} ≥ ${from}`);
    else if (j - i > 1) out.push(i === 0 ? `${name} ≤ ${to}` : `${from} ≤ ${name} ≤ ${to}`);
    else for (const { n } of tries.slice(i, j + 1)) out.push(`${name} = ${n}`);
    i = j;
  }
  return out;
}
