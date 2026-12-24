import { decimalsNeeded, numberText, widthOf } from '../../ui/math/numbers';
import type { Grid } from './grids';

/** Numbers as they stand in the cells: all of a grid in the same size. */
export interface Texts {
  of: readonly string[];
  size: number;
}

/** More numbers than this, nobody reads. */
const MOST = 1600;
const LARGEST = 17;
/** Smaller than this, a digit less is better … */
const PLEASANT = 11.5;
/** … and smaller than this nothing can be read. */
const SMALLEST = 8.5;
/** From the sides of a cell to its number, on both sides together. */
const AIR = 7;

/** Writes the numbers of a grid so that they fit into cells of this size. Null when they do not. */
export function textsFor({ d }: Pick<Grid, 'd'>, cell: { w: number; h: number }): Texts | null {
  if (d.length > MOST) return null;
  const needed = needs(d);
  // what has to be rounded anyway is easier to compare with two digits than with three
  for (let places = needed > 3 ? 2 : needed; places >= Math.min(needed, 1); places--) {
    const of = Array.from(d as ArrayLike<number>, (x) => write(x, places, places < needed));
    const widest = Math.max(...of.map(widthOf));
    const size = Math.min(LARGEST, cell.h * 0.55, (cell.w - AIR) / widest);
    const isLast = places === Math.min(needed, 1);
    if (size >= PLEASANT || (isLast && size >= SMALLEST)) return { of, size };
  }
  return null;
}

/** Next to one another, all of them are equally large, unless that would make one hard to read. */
export function alike(all: readonly (Texts | null)[]): (Texts | null)[] {
  const least = Math.max(PLEASANT, Math.min(...all.map((texts) => texts?.size ?? Infinity)));
  return all.map((texts) => texts && { ...texts, size: Math.min(texts.size, least) });
}

/** Digits after the point that say these numbers exactly. More than a few, and they are rounded. */
function needs(d: ArrayLike<number>): number {
  let most = 0;
  for (let k = 0; k < d.length && most <= 3; k++) {
    if (Number.isFinite(d[k])) most = Math.max(most, decimalsNeeded(Number(d[k].toPrecision(12))));
  }
  return most;
}

function write(x: number, places: number, rounded: boolean): string {
  if (Number.isNaN(x)) return '';
  if (!Number.isFinite(x) || Math.abs(x) >= 1e6) return numberText(x, 2);
  const digits = Math.abs(x).toFixed(places);
  // exact numbers as they are; rounded ones all with the same digits, to show that they are
  const text = rounded ? digits : digits.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
  return x < 0 && Number(digits) !== 0 ? `−${text}` : text;
}
