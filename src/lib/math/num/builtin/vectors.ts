/** Vectors and matrices as a whole. */

import {
  isMatrix,
  isShape,
  isVector,
  list,
  MathError,
  matrix,
  vector,
  type Complex,
  type Matrix,
  type Value
} from '../../value';
import { lower, turn } from '../complex';
import { plural } from '../digits';
import { eigen } from '../eigen';
import { entry } from '../entry';
import {
  det,
  dotOf,
  filled,
  identity,
  inverse,
  kernel,
  rank,
  rref,
  solveMany,
  trace,
  transpose
} from '../linalg';
import { cross, div, dot, length } from '../ops';
import { svd } from '../svd';
import {
  entriesIn,
  inPlaceOf,
  matrixIn,
  memberwise,
  numbersIn,
  numbersStay,
  WIDEST,
  type Args,
  type Table
} from './args';

/** One number is one number, not a matrix with a single entry. */
const collapse = (a: Matrix): Value => (a.rows === 1 && a.cols === 1 ? a.d[0] : a);
const column = (v: readonly number[]): Value => vector(v, true);

/** A list of numbers the way the operations know it. */
function arrow(a: Args, i: number): Value {
  const v = a.all[i];
  const xs = entriesIn(v);
  if (xs) return isVector(v) ? v : vector(xs);
  return typeof v === 'string' || isShape(v) ? a.wrong(i, 'a vector') : v;
}

function unit(a: Args): Value {
  const v = arrow(a, 0);
  return div(v, length(v));
}

/** The shadow of v on the line through w. */
function proj(a: Args): Value {
  const [v, w] = [a.entries(0), a.entries(1)];
  if (v.length !== w.length) {
    throw new MathError(
      `These vectors have ${v.length} and ${w.length} entries, so one has no shadow on the other.`
    );
  }
  const k = dotOf(v, w) / dotOf(w, w);
  return inPlaceOf(a.all[0], w.map((x) => k * x));
}

function outer(a: Args): Value {
  const [v, w] = [a.entries(0), a.entries(1)];
  return collapse(matrix(v.length, w.length, v.flatMap((x) => w.map((y) => x * y))));
}

/**
 * A vector counts as a column wherever it is multiplied, so it turns into a matrix with one row,
 * and such a row turns into a column again.
 */
function transposed(a: Args): Value {
  const [v] = a.all;
  if (typeof v === 'number') return v;
  const m = transpose(a.matrix(0));
  return m.cols === 1 && m.rows > 1 ? column(m.d) : collapse(m);
}

const eigenvalues = (a: Args): Value => list(eigen(a.square(0)).values.map(lower));

/** Vectors hold real numbers, so a complex direction is a list of its entries. */
const direction = (v: readonly Complex[]): Value =>
  v.every((z) => z.im === 0) ? column(v.map((z) => z.re)) : list(v.map(lower));

function diag(a: Args): Value {
  const [v] = a.all;
  if (a.all.length === 1 && isMatrix(v)) {
    const n = Math.min(v.rows, v.cols);
    return vector(Array.from({ length: n }, (_, i) => v.d[i * v.cols + i]));
  }
  const xs = a.all.length === 1 && entriesIn(v) ? a.entries(0) : a.all.map((_, i) => a.number(i));
  const n = xs.length;
  const d = new Array<number>(n * n).fill(0);
  xs.forEach((x, i) => (d[i * n + i] = x));
  return collapse(matrix(n, n, d));
}

/** Counter-clockwise in the plane, by the right-hand rule around an axis in space. */
function rotation(a: Args): Value {
  const [c, s] = turn(a.number(0));
  if (!a.has(1)) return matrix(2, 2, [c, -s, s, c]);
  const axis = a.entries(1);
  if (axis.length !== 3) a.wrong(1, 'a direction in space, like (0, 0, 1)');
  const size = Math.hypot(...axis);
  const [x, y, z] = axis.map((k) => k / size);
  const k = 1 - c;
  return matrix(
    3,
    3,
    [
      [c + x * x * k, x * y * k - z * s, x * z * k + y * s],
      [y * x * k + z * s, c + y * y * k, y * z * k - x * s],
      [z * x * k - y * s, z * y * k + x * s, c + z * z * k]
    ].flat()
  );
}

function columnAt(a: Args): Value {
  const m = a.matrix(0);
  const every = list(Array.from({ length: m.rows }, (_, i) => i + 1));
  return entry(m, [every, a.all[1]]);
}

/** NaN where there is no single answer, which may change with the next drag of a number. */
function solve(a: Args): Value {
  const [m, b] = [a.matrix(0), a.matrix(1)];
  if (m.rows !== b.rows) {
    a.wrong(1, isMatrix(a.all[1]) ? `a matrix with ${m.rows} rows` : `${m.rows} numbers long`);
  }
  if (m.cols > m.rows) {
    throw new MathError(
      `There are ${m.cols} unknowns but only ${plural(m.rows, 'equation')}, ` +
        'so there is no single answer.'
    );
  }
  const x = solveMany(m, b) ?? filled(m.cols, b.cols, NaN);
  return isMatrix(a.all[1]) || x.d.length === 1 ? collapse(x) : inPlaceOf(a.all[1], x.d);
}

/** Row after row, the way one reads: an image is a long vector that somebody has folded. */
function reshape(a: Args): Value {
  const d = numbersIn(a.all[0]) ?? a.wrong(0, 'a vector, a matrix or a list of numbers');
  const m = a.whole(1, 1, WIDEST);
  const n = a.has(2) ? a.whole(2, 1, WIDEST) : d.length / m;
  if (m * n === d.length && Number.isInteger(n)) return collapse(matrix(m, n, d));
  const wanted = a.has(2) ? `${m} by ${n}, which takes ${plural(m * n, 'number')}` : `${plural(m, 'row')} of the same length`;
  throw new MathError(`${plural(d.length, 'number')} cannot be put into ${wanted}.`);
}

/** Three matrices with A = U S Vᵀ. */
function decomposed(a: Args): Value {
  const { u, s, v } = svd(a.matrix(0));
  const stretch = matrix(s.length, s.length, s.flatMap((x, i) => s.map((_, j) => (i === j ? x : 0))));
  return list([u, stretch, v]);
}

const fill = (x: number) => (a: Args): Value => {
  if (!a.has(1)) return vector(new Array<number>(a.whole(0)).fill(x));
  return filled(a.whole(0, 1, WIDEST), a.whole(1, 1, WIDEST), x);
};

export const vectors: Table = {
  ...memberwise(
    {
      dot: (a) => dot(arrow(a, 0), arrow(a, 1)),
      cross: (a) => cross(arrow(a, 0), arrow(a, 1)),
      norm: (a) => length(arrow(a, 0)),
      unit,
      proj,
      outer,
      diag
    },
    numbersStay
  ),
  ...memberwise({ rotation }, (v, i) => i === 1 && numbersStay(v, i)),
  ...memberwise(
    {
      det: (a) => det(a.square(0)),
      inv: (a) => collapse(inverse(a.square(0))),
      transpose: transposed,
      trace: (a) => trace(a.square(0)),
      rank: (a) => rank(a.matrix(0)),
      rref: (a) => collapse(rref(a.matrix(0))),
      kernel: (a) => list(kernel(a.matrix(0)).map(column)),
      eigenvalues,
      eigenvectors: (a) => list(eigen(a.square(0)).vectors.map(direction)),
      svd: decomposed,
      row: (a) => entry(a.matrix(0), [a.all[1]]),
      column: columnAt,
      solve
    },
    (v, i) => (i === 0 ? matrixIn(v) : entriesIn(v)) !== null
  ),
  ...memberwise(
    {
      // as large as a matrix, or as what a vector needs to stay the same
      identity: (a) => {
        const [like] = a.all;
        if (isVector(like)) return identity(like.v.length);
        return collapse(identity(isMatrix(like) ? a.square(0).rows : a.whole(0, 1, WIDEST)));
      }
    },
    (x) => isMatrix(x) || isVector(x)
  ),
  ...memberwise({
    zeros: fill(0),
    ones: fill(1)
  }),
  reshape
};
