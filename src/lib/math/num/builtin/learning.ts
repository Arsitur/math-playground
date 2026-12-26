/** What machine learning is made of. Information is measured in bits. */

import {
  isMatrix,
  list,
  MathError,
  matrix,
  vector,
  type Matrix,
  type Value
} from '../../value';
import { chose } from '../choices';
import { dotOf, lengthOf, rowOf } from '../linalg';
import { totalOf } from '../total';
import {
  inPlaceOf,
  memberwise,
  numbersIn,
  numbersStay,
  type Args,
  type Table
} from './args';

const rowsOf = (m: Matrix): number[][] => Array.from({ length: m.rows }, (_, i) => rowOf(m, i));

/** Position of the entry furthest to one side, -1 when there is none. */
function furthest(xs: readonly number[], sign: number): number {
  let best = -1;
  xs.forEach((x, i) => {
    if (x === x && (best < 0 || x * sign > xs[best] * sign)) best = i;
  });
  return best;
}

function softmaxOf(xs: readonly number[], T: number): number[] {
  if (T !== T || xs.some((x) => x !== x)) return xs.map(() => NaN);
  const best = xs[furthest(xs, T < 0 ? -1 : 1)];
  // without any temperature, or next to an endless score, the best takes everything
  if (T === 0 || Math.abs(best) === Infinity) {
    const winners = xs.filter((x) => x === best).length;
    return xs.map((x) => (x === best ? 1 / winners : 0));
  }
  // measured from the best one, so that nothing overflows
  const weights = xs.map((x) => Math.exp((x - best) / T));
  const total = totalOf(weights);
  return weights.map((w) => w / total);
}

/** Row by row for a matrix: one row for every example. */
function softmax(a: Args): Value {
  const [v] = a.all;
  const T = a.has(1) ? a.number(1) : 1;
  if (isMatrix(v)) return matrix(v.rows, v.cols, rowsOf(v).flatMap((row) => softmaxOf(row, T)));
  return inPlaceOf(v, softmaxOf(a.entries(0), T));
}

/** The place of the largest entry, or the smallest. In a matrix, of every row. */
const placeOf = (sign: 1 | -1) => (a: Args): Value => {
  const [v] = a.all;
  const at = (xs: readonly number[]) => (xs.length ? chose(furthest(xs, sign) + 1) || NaN : NaN);
  return isMatrix(v) ? list(rowsOf(v).map(at)) : at(a.entries(0));
};

function onehot(a: Args): Value {
  const n = a.whole(1);
  const i = a.whole(0);
  if (i > n) a.wrong(0, `one of the places from 1 to ${n}`, `not ${i}`);
  return vector(Array.from({ length: n }, (_, k) => Number(k === i - 1)));
}

/** p log₂(1/q). What never happens surprises nobody. */
const surprise = (p: number, q: number): number => (p === 0 ? 0 : -p * Math.log2(q));

/** A single number is the chance of heads. */
const outcomes = (a: Args, i: number): readonly number[] => {
  const v = a.all[i];
  return typeof v === 'number'
    ? [v, 1 - v]
    : (numbersIn(v) ?? a.wrong(i, 'a vector of probabilities'));
};

const entropy = (a: Args): Value => {
  const p = outcomes(a, 0);
  return totalOf(p.map((x) => surprise(x, x)));
};

/** The numbers of both inputs, in pairs. */
function paired(a: Args, read: (a: Args, i: number) => readonly number[]): number[][] {
  const [p, q] = [read(a, 0), read(a, 1)];
  if (p.length !== q.length) {
    throw new MathError(
      `${a.info.name} compares entry by entry, but these have ${p.length} and ${q.length} entries.`
    );
  }
  return p.map((x, i) => [x, q[i]]);
}

function similarity(a: Args): Value {
  const pairs = paired(a, (args, i) => args.entries(i));
  const [v, w] = [pairs.map(([x]) => x), pairs.map(([, y]) => y)];
  const cosine = dotOf(v, w) / (lengthOf(v) * lengthOf(w));
  return Math.min(1, Math.max(-1, cosine));
}

function mse(a: Args): Value {
  const pairs = paired(a, (args, i) => numbersIn(args.all[i]) ?? args.wrong(i, 'made of numbers'));
  return pairs.length ? totalOf(pairs.map(([x, y]) => (x - y) ** 2)) / pairs.length : NaN;
}

const crossentropy = (a: Args): Value =>
  totalOf(paired(a, outcomes).map(([p, q]) => surprise(p, q)));

export const learning: Table = {
  // a list of temperatures gives one answer for each of them
  ...memberwise({ softmax }, (v, i) => i === 0 && numbersStay(v, i)),
  ...memberwise({ argmax: placeOf(1), argmin: placeOf(-1), entropy, crossentropy, similarity }, numbersStay),
  ...memberwise({ onehot }),
  mse
};
