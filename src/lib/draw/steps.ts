import type { Matrix } from '../math/value';

/** A square matrix, row by row. */
export type Square = readonly number[];

const same = (n: number): Square =>
  Array.from({ length: n * n }, (_, i) => (i % (n + 1) === 0 ? 1 : 0));

/** `a b`: first `b` acts and then `a`. */
export const times = (a: Square, b: Square, n: number): Square =>
  Array.from({ length: n * n }, (_, i) => {
    const [row, col] = [n * Math.floor(i / n), i % n];
    let sum = 0;
    for (let k = 0; k < n; k++) sum += a[row + k] * b[k * n + col];
    return sum;
  });

/** Matrices act one after the other: the first ones are done, and the next is on its way. */
export function partOfTheWay(steps: readonly Matrix[], progress: number, n: number): Square {
  const at = Math.min(Math.max(progress, 0), 1) * steps.length;
  return steps.reduce((all, { d }, k) => {
    const part = Math.min(1, Math.max(0, at - k));
    return times(same(n).map((x, i) => x + (d[i] - x) * part), all, n);
  }, same(n));
}
