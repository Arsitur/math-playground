import type { Value } from '../../math/value';
import { fromValue, isSame, type Grid } from './grids';

/** One side of a product, and which of the grids that are there shows it. */
export interface Factor {
  grid: Grid;
  /** -1 when it is not there. */
  at: number;
  /** What is there has its rows where this has its columns. */
  flipped: boolean;
}

/** Every entry is a row of the left one times a column of the right one. */
export interface Product {
  left: Factor;
  right: Factor;
}

/**
 * How a grid comes out of two others that are shown next to it. `sides` is what its line
 * multiplies. Null when it is not made of rows times columns, or when neither side is there.
 */
export function productOf(
  sides: readonly [Value, Value] | null,
  grids: readonly (Grid | null)[],
  own: number
): Product | null {
  const result = grids[own];
  if (!sides || !result) return null;
  let [left, right] = sides.map(fromValue);
  if (!left || !right) return null;
  // the dot product of two vectors is the first one, laid on its side, times the second one
  if (left.cols === 1 && right.cols === 1 && left.rows === right.rows && left.rows > 1) left = flip(left);
  const fits = left.cols === right.rows && left.rows === result.rows && right.cols === result.cols;
  if (!fits || left.cols < 2) return null;
  const product = { left: whereIs(left, grids, own), right: whereIs(right, grids, own) };
  return product.left.at < 0 && product.right.at < 0 ? null : product;
}

function whereIs(grid: Grid, grids: readonly (Grid | null)[], own: number): Factor {
  const find = (wanted: Grid) => grids.findIndex((g, i) => i !== own && g !== null && isSame(g, wanted));
  const at = find(grid);
  if (at >= 0) return { grid, at, flipped: false };
  const other = find(flip(grid));
  return { grid, at: other, flipped: other >= 0 };
}

export function flip({ rows, cols, d }: Grid): Grid {
  if (rows === 1 || cols === 1) return { rows: cols, cols: rows, d };
  const turned = new Float64Array(rows * cols);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) turned[c * rows + r] = d[r * cols + c];
  return { rows: cols, cols: rows, d: turned };
}

/** What is multiplied and added up for one entry. */
export function termsAt({ left: { grid: a }, right: { grid: b } }: Product, r: number, c: number): [number, number][] {
  return Array.from({ length: a.cols }, (_, k) => [a.d[r * a.cols + k], b.d[k * b.cols + c]]);
}

/** Part of a grid: a row, a column, or one cell. */
export interface Stripe {
  at: number;
  row?: number;
  col?: number;
}

/** What an entry is made of, in the grids that are there. */
export function sourcesOf({ left, right }: Product, r: number, c: number): Stripe[] {
  const all: Stripe[] = [];
  if (left.at >= 0) all.push({ at: left.at, ...(left.flipped ? { col: r } : { row: r }) });
  if (right.at >= 0) all.push({ at: right.at, ...(right.flipped ? { row: c } : { col: c }) });
  return all;
}

/** What an entry of one side goes into: a whole row of the product, or a whole column. */
export function usesOf({ left, right }: Product, own: number, at: number, r: number, c: number): Stripe[] {
  const all: Stripe[] = [];
  if (left.at === at) all.push({ at: own, row: left.flipped ? c : r });
  if (right.at === at) all.push({ at: own, col: right.flipped ? r : c });
  return all;
}
