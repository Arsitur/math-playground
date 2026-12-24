import { latexToText, nameLatex } from '../../math/parse';
import { numberLatex } from '../../ui/math/numbers';
import type { Grid } from './grids';
import { termsAt, type Product } from './products';

/** What there is to say about one cell, in LaTeX: `A_{2,3}` and `=5`. */
export type Says = readonly (readonly [what: string, is: string])[];

interface About {
  grid: Grid;
  /** What its entries are called, if they are called anything. */
  name: string | null;
  /** The formula they come from. */
  caption: string;
  product: Product | null;
}

/** Longer sums than this only show how they begin and how they end. */
const MOST = 4;
const DIGITS = 5;

export function sayAt({ grid, name, caption, product }: About, r: number, c: number): Says {
  const { cols, d, down, across, yes } = grid;
  const x = d[r * cols + c];
  const is = Number.isNaN(x) ? '\\text{ is not defined}' : yes ? `\\text{ is ${x !== 0}}` : equals(x);
  if (down || across) {
    const at: [string, string][] = [];
    if (across) at.push([nameLatex(across.name), equals(across.values[c])]);
    if (down) at.push([nameLatex(down.name), equals(down.values[r])]);
    // the row comes first where the row is what is counted first
    if (down && across && isTable(down.values)) at.reverse();
    const what = name && !yes ? nameLatex(name) : latexToText(caption).length <= 24 ? caption : '\\text{it}';
    // a family of vectors has an entry for every row as well
    return [...at, [!down && grid.rows > 1 ? indexed(what, [r + 1]) : what, is]];
  }
  return [[entryName(grid, name, caption, r, c), product ? `=${sumOf(product, r, c)}${is}` : is]];
}

const equals = (x: number): string => `=${numberLatex(x, DIGITS)}`;

/** Rows that are counted from the top, and not a quantity that gets larger upwards. */
const isTable = (values: ArrayLike<number>): boolean => values.length < 2 || values[1] > values[0];

function entryName({ rows, cols }: Grid, name: string | null, caption: string, r: number, c: number): string {
  if (rows === 1 && cols === 1) return name ? nameLatex(name) : caption;
  const at = cols === 1 ? [r + 1] : rows === 1 ? [c + 1] : [r + 1, c + 1];
  if (name) return indexed(nameLatex(name), at);
  if (latexToText(caption).length <= 10) return indexed(`(${caption})`, at);
  const where = [rows > 1 ? `row ${r + 1}` : '', cols > 1 ? `column ${c + 1}` : ''].filter(Boolean);
  return `\\text{${where.join(', ')}}`;
}

/** `A_{2,3}`, and `(W_1)_{2,3}` when the name has an index already. */
const indexed = (name: string, at: readonly number[]): string =>
  `${name.includes('_') && !name.startsWith('(') ? `(${name})` : name}_{${at.join(',')}}`;

/** `1·5 + 2·7`, as one would write it down to work it out. */
function sumOf(product: Product, r: number, c: number): string {
  const terms = termsAt(product, r, c).map((pair) => pair.map(factor).join('\\cdot '));
  const shown = terms.length > MOST ? [terms[0], terms[1], '\\cdots', terms[terms.length - 1]] : terms;
  return shown.join('+');
}

const factor = (x: number): string => (x < 0 ? `(${numberLatex(x, 3)})` : numberLatex(x, 3));
