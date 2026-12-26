/**
 * Every matrix turns, stretches along the axes, and turns once more: A = U S Vᵀ.
 *
 * Two columns of A at a time are turned into each other until all of them are at right angles
 * (one-sided Jacobi). Their lengths are the stretches then, their directions are U, and all the
 * turning together is V.
 */

import { tick } from '../clock';
import { matrix, type Matrix } from '../value';
import { sideOf } from './eigen';
import { columnOf, dotOf, filled, identity, lengthOf, transpose } from './linalg';

export interface Svd {
  u: Matrix;
  /** The largest first, never negative. */
  s: number[];
  v: Matrix;
}

const EPS = Number.EPSILON;
const SWEEPS = 60;

/** With as many stretches as the shorter side of A is long. */
export function svd(a: Matrix): Svd {
  const wide = a.cols > a.rows;
  const tall = wide ? transpose(a) : a;
  const { rows, cols: n } = tall;
  const size = tall.d.reduce((most, x) => Math.max(most, Math.abs(x)), 0);
  if (!Number.isFinite(size)) {
    return { u: filled(a.rows, n, NaN), s: new Array<number>(n).fill(NaN), v: filled(a.cols, n, NaN) };
  }

  const columns = columnsOf(tall).map((c) => c.map((x) => x / (size || 1)));
  const turns = columnsOf(identity(n));
  for (let sweep = 0, isDone = false; !isDone && sweep < SWEEPS; sweep++) {
    isDone = true;
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        tick(rows / 8);
        const [x, y] = [columns[p], columns[q]];
        const [xx, yy, xy] = [dotOf(x, x), dotOf(y, y), dotOf(x, y)];
        if (Math.abs(xy) <= EPS * Math.sqrt(xx * yy)) continue;
        isDone = false;
        const slope = (yy - xx) / (2 * xy);
        const t = (slope < 0 ? -1 : 1) / (Math.abs(slope) + Math.hypot(1, slope));
        const c = 1 / Math.hypot(1, t);
        turn(x, y, c, c * t);
        turn(turns[p], turns[q], c, c * t);
      }
    }
  }

  const found = columns
    .map((c, i) => ({ c, stretch: lengthOf(c), turned: turns[i] }))
    .sort((p, q) => q.stretch - p.stretch);
  // what only rounding has kept from being 0
  const least = 4 * rows * EPS * (found[0]?.stretch ?? 0);
  const firsts: number[][] = [];
  for (const f of found) {
    if (f.stretch <= least) f.stretch = 0;
    firsts.push(f.stretch ? f.c.map((x) => x / f.stretch) : another(firsts, rows));
  }
  const seconds = found.map((f) => f.turned);
  const [us, vs] = wide ? [seconds, firsts] : [firsts, seconds];
  const signs = vs.map(sideOf);
  return {
    u: ofColumns(us, signs),
    s: found.map((f) => f.stretch * size),
    v: ofColumns(vs, signs)
  };
}

const columnsOf = (a: Matrix): number[][] => Array.from({ length: a.cols }, (_, j) => columnOf(a, j));

const ofColumns = (columns: readonly number[][], signs: readonly number[]): Matrix =>
  matrix(columns[0].length, columns.length, columns[0].flatMap((_, i) => columns.map((c, j) => c[i] * signs[j] + 0)));

function turn(x: number[], y: number[], c: number, s: number): void {
  for (let i = 0; i < x.length; i++) {
    const [a, b] = [x[i], y[i]];
    x[i] = c * a - s * b;
    y[i] = s * a + c * b;
  }
}

/** One more direction at right angles to all of these. */
function another(directions: readonly number[][], n: number): number[] {
  let best: number[] = [];
  let most = 0;
  for (let k = 0; k < n; k++) {
    let rest = Array.from({ length: n }, (_, i) => Number(i === k));
    // twice, because rounding leaves a little the first time
    for (const d of [...directions, ...directions]) {
      const along = dotOf(rest, d);
      rest = rest.map((x, i) => x - along * d[i]);
    }
    const length = lengthOf(rest);
    if (length > most * (1 + 1e-9)) [best, most] = [rest.map((x) => x / length), length];
  }
  return best;
}
