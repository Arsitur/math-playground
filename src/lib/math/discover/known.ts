/** Claims without open names: both sides are known, and either they agree or they do not. */

import type { CmpOp } from '../ast';
import { certain } from '../cas';
import { formatNumber, valueText } from '../format';
import { compare, same, truthy } from '../num/ops';
import { isComplex, isList, isMatrix, isShape, isVector, type Value } from '../value';
import type { Verdict } from '../world-types';
import { ABOUT, alike, distance, entriesOf, isUndefined, type Claim } from './claim';

/** Closer than this, relative to their size, two numbers differ only by rounding. */
const SAME = 1e-13;
/** Up to here it may be rounding as well: sums and integrals are not known any better. */
const UNSURE = 1e-9;
/** What rounding leaves of something that ought to be zero, like the sine of π. */
const NOTHING = 1e-12;

export function compareKnown(claim: Claim): Verdict {
  const { op } = claim;
  const [a, b] = [claim.left([]), claim.right([])];
  const large = claim.large?.(a, b);
  if (large) return large;
  if (isUndefined(a) || isUndefined(b)) {
    const which = !isUndefined(a) ? 'the right side' : !isUndefined(b) ? 'the left side' : 'this';
    return { is: 'unknown', say: `${which} is not defined` };
  }
  if (typeof a === 'number' && typeof b === 'number' && op !== 'in') return ofNumbers(claim, a, b);
  if (isMet(op, a, b)) return yes('true');
  if (isList(a) || isList(b)) return no(firstOf(op, a, b));
  return no(apart(op, ...alike(a, b)));
}

/** Whether it holds for these two, as far as rounding lets anybody tell. */
export function isMet(op: CmpOp, left: Value, right: Value, digits?: number): boolean {
  const [a, b] = alike(left, right);
  if (typeof a === 'number' && typeof b === 'number' && op !== 'in') {
    if (Number.isNaN(a) || Number.isNaN(b)) return false;
    const isEqual = !!areEqual(a, b);
    if (op === '=') return isEqual || isRounded(a, b, digits);
    if (op === '!=') return !isEqual;
    if (op === '~') return isEqual || Math.abs(a - b) <= ABOUT * Math.max(Math.abs(a), Math.abs(b));
    return isEqual ? op === '<=' || op === '>=' : a < b === op.startsWith('<');
  }
  const [p, q] = op === '=' || op === '!=' ? [entriesOf(a), entriesOf(b)] : [];
  // what rounding leaves of a vector or a matrix of zeros
  if (p && q && p.length === q.length && [p, q].some((xs) => xs.every((x) => x === 0))) {
    if ([p, q].every((xs) => xs.every((x) => Math.abs(x) <= NOTHING))) return op === '=';
  }
  const answer = compare(op, a, b);
  return isList(answer) ? answer.items.every(truthy) : truthy(answer);
}

const yes = (say: string): Verdict => ({ is: 'true', by: 'value', say });
const no = (why: string): Verdict => ({ is: 'false', by: 'value', say: `false: ${why}` });

function ofNumbers(claim: Claim, a: number, b: number): Verdict {
  const { op, digits } = claim;
  const isLess = a < b;
  const isEqual = areEqual(a, b, claim);
  const off = `off by ${amount(Math.abs(a - b))}`;
  const both = `both are ${formatNumber(b).text}`;
  switch (op) {
    case '=':
      if (isEqual) return yes(isEqual === 'nearly' ? `true to ${agreeing(a, b)} digits` : 'true');
      if (isRounded(a, b, digits)) {
        const places = `${digits} decimal${digits === 1 ? '' : 's'}`;
        return { is: 'true', by: 'rounding', say: `true, rounded to ${places}` };
      }
      break;
    case '~':
      if (a === b) return yes('true');
      if (isEqual || Math.abs(a - b) <= ABOUT * Math.max(Math.abs(a), Math.abs(b))) {
        return yes(`true, ${off}`);
      }
      break;
    case '!=':
      return isEqual ? no(both) : yes('true');
    default: {
      const holds = isEqual ? op === '<=' || op === '>=' : isLess === op.startsWith('<');
      if (holds) return yes('true');
      if (isEqual) return no(both);
      const [x, y] = pair(a, b);
      return no(`${x} is ${isLess ? 'smaller' : 'larger'} than ${y}`);
    }
  }
  const [x, y] = pair(a, b);
  return no(Number.isFinite(a - b) ? `${x} and ${y}, ${off}` : `${x} and ${y}`);
}

/** `'nearly'`: as far as it can be calculated, which is not very far. */
function areEqual(a: number, b: number, { trees }: Partial<Claim> = {}): boolean | 'nearly' {
  if (a === b) return true;
  const off = Math.abs(a - b);
  const size = Math.max(Math.abs(a), Math.abs(b));
  if (!(size < Infinity)) return false;
  if (off <= SAME * size) return true;
  const isNothing = (a === 0 || b === 0) && off <= NOTHING;
  if (!isNothing && off > UNSURE * size) return false;
  const shown = trees ? certain('=', trees.left, trees.right) : null;
  return shown ?? (isNothing || 'nearly');
}

const agreeing = (a: number, b: number): number =>
  Math.floor(-Math.log10(Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b))));

/** 85.33 stands for 85.3333…, but 6.01 can be written as it is, so 6.0 is something else. */
function isRounded(a: number, b: number, digits: number | undefined): boolean {
  if (digits === undefined || Math.abs(a - b) > 0.5 * 10 ** -digits * (1 + 1e-9)) return false;
  return Math.abs(Number(a.toPrecision(7)) - a) > NOTHING * Math.abs(a);
}

const amount = (x: number): string => formatNumber(x, { digits: 4 }).text;

/** Two numbers with as many digits as it takes to see that they differ. */
export function pair(a: number, b: number): [string, string] {
  for (let digits = 7; digits < 15; digits++) {
    const texts = [a, b].map((x) => formatNumber(x, digits > 7 ? { digits } : {}).text);
    if (texts[0] !== texts[1]) return [texts[0], texts[1]];
  }
  return [formatNumber(a, { digits: 15 }).text, formatNumber(b, { digits: 15 }).text];
}

/** Both sides in words: "4 and 2", "(1, 2) and (1, 3)". */
export function bothSides(a: Value, b: Value): string {
  if (typeof a === 'number' && typeof b === 'number') return pair(a, b).join(' and ');
  return `${valueText(a)} and ${valueText(b)}`;
}

/** Why something other than two numbers does not agree. */
function apart(op: CmpOp, a: Value, b: Value): string {
  if (op === 'in') return outside(a, b);
  if (op !== '=' && op !== '~') return op === '!=' ? `both are ${valueText(b)}` : bothSides(a, b);
  if (isMatrix(a) && isMatrix(b) && a.rows === b.rows && a.cols === b.cols) {
    const i = a.d.findIndex((x, k) => !same(x, b.d[k], op === '=' ? 1e-12 : ABOUT));
    const place = `row ${Math.floor(i / a.cols) + 1}, column ${(i % a.cols) + 1}`;
    return `in ${place} they are ${bothSides(a.d[i], b.d[i])}`;
  }
  if (isShape(a) && isShape(b)) return a.k === b.k ? 'they are not the same' : bothSides(a, b);
  const hasDistance = isVector(a) ? isVector(b) : isComplex(a) || isComplex(b);
  const far = hasDistance ? distance(a, b) : null;
  return bothSides(a, b) + (far === null ? '' : `, off by ${amount(far)}`);
}

function outside(a: Value, b: Value): string {
  const it = valueText(a);
  if (isList(b)) {
    const [from, to] = b.items;
    const isInterval = b.items.length === 2 && typeof from === 'number' && typeof to === 'number';
    return isInterval ? notBetween(it, from, to) : `${it} is not one of them`;
  }
  if (isVector(b) && b.v.length === 2) return notBetween(it, b.v[0], b.v[1]);
  return `${it} is outside`;
}
const notBetween = (it: string, from: number, to: number): string =>
  `${it} is not between ${formatNumber(from).text} and ${formatNumber(to).text}`;

/** The first member of a list that breaks it. */
function firstOf(op: CmpOp, a: Value, b: Value): string {
  const answer = compare(op, a, b);
  const k = isList(answer) ? answer.items.findIndex((x) => !truthy(x)) : 0;
  const [x, y] = [a, b].map((side) => (isList(side) ? side.items[k] : side));
  return `number ${k + 1} is ${bothSides(x, y)}`;
}
