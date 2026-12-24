import { COUNTING, flatName, num, sym, type Index, type Node } from '../ast';
import { spelled } from '../names';
import { isMatrix, isVector, type Value } from '../value';

/** Numbers out of a vector or a matrix, as they are written: `v_2`, `A_{12}`, `a_{21}`, `A_{ij}`. */

const isDigit = (node: Node): boolean => node.k === 'num' && /^[1-9]$/.test(node.raw ?? String(node.v));
const isOne = (node: Node): boolean => isDigit(node) || (node.k === 'sym' && COUNTING.has(node.name));

/**
 * The row and the column in `A_{12}`, `A_{ij}` and `A_{i1}`, where nothing stands between them. For
 * a vector or a sequence these say something else: `x_{2n}` is one place, and `x_{12}` the twelfth.
 */
export function pairOf({ sub }: Index): readonly [Node, Node] | undefined {
  const [only] = sub;
  if (sub.length !== 1) return undefined;
  if (only.k === 'num') {
    const [, row, column] = /^([1-9])([1-9])$/.exec(only.raw ?? String(only.v)) ?? [];
    return row ? [num(Number(row)), num(Number(column))] : undefined;
  }
  if (only.k === 'sym') {
    const [, row, column] = /^([i-n])([1-9])$/.exec(only.name) ?? [];
    return row ? [sym(row), num(Number(column))] : undefined;
  }
  const isPair = only.k === 'bin' && only.op === '*' && only.quiet && isOne(only.a) && isOne(only.b);
  return isPair ? [only.a, only.b] : undefined;
}

/** `A_{12}` could be the twelfth row, if there are that many. */
export const isTwelfth = ({ sub: [place] }: Index, rows: number): boolean =>
  place.k === 'num' && place.v <= rows;

/**
 * `a_{12}` and `a_{ij}` with no `a` around are entries of a matrix `A`. The same with its name, or
 * undefined.
 */
export function inCapitals(node: Index, isMatrixName: (name: string) => boolean): Index | undefined {
  const base = flatName(node.of);
  if (base === null || !/^[a-z]$/.test(base)) return undefined;
  const isPlace = node.sub.length === 2 || pairOf(node) !== undefined;
  const capital = base.toUpperCase();
  return isPlace && isMatrixName(capital) ? { ...node, of: sym(capital) } : undefined;
}

/** What stands in a vector or matrix that is written out. Undefined when it is not one of them. */
export function itemOf(whole: Node, node: Index): Node | undefined {
  if (whole.k !== 'vec' && whole.k !== 'mat') return undefined;
  const pair = whole.k === 'mat' && !isTwelfth(node, whole.rows.length) ? pairOf(node) : undefined;
  const at = (pair ?? node.sub).map((place) => (place.k === 'num' ? place.v - 1 : NaN));
  if (whole.k === 'vec') return at.length === 1 ? whole.items[at[0]] : undefined;
  return at.length === 2 ? whole.rows[at[0]]?.[at[1]] : undefined;
}

/** `v_1`, `A_{12}` or `A_{ij}` as a name in one piece: what it belongs to, and the places. */
export function takenApart(name: string): { base: string; at: string[] } | undefined {
  const [, base, label] = /^([a-zA-Z]+)_([1-9i-n]{1,2})$/.exec(name) ?? [];
  return base ? { base, at: [...label] } : undefined;
}

/** For the name of an entry: which of the names it belongs to, and where in there it is. */
interface Place {
  of: number;
  at: readonly ((values: readonly Value[]) => number)[];
}
export type Places = readonly (Place | undefined)[];

/** `v_2` next to a `v` that is a vector is no name of its own, nor is `a_{21}` next to an `A`. */
export function placesIn(
  names: readonly string[],
  isVectorName: (name: string) => boolean,
  isMatrixName: (name: string) => boolean
): Places {
  names = names.map(spelled);
  return names.map((name) => {
    const { base, at } = takenApart(name) ?? {};
    if (!base || !at) return undefined;
    const of = names.findIndex((other) =>
      at.length === 1
        ? other === base && isVectorName(other)
        : other.toLowerCase() === base.toLowerCase() && isMatrixName(other)
    );
    const known = at.every((place) => /\d/.test(place) || names.includes(place));
    if (of < 0 || !known) return undefined;
    const read = (place: string) => {
      const which = names.indexOf(place);
      return which < 0 ? () => Number(place) : (values: readonly Value[]) => Number(values[which]);
    };
    return { of, at: at.map(read) };
  });
}

/** Takes the entries out of what they belong to. Undefined when it has fewer of them. */
export function withEntries(values: readonly Value[], places: Places): Value[] | undefined {
  const all = values.map((value, i) => {
    const place = places[i];
    if (!place) return value;
    const whole = values[place.of];
    const [row, column] = place.at.map((read) => read(values) - 1);
    if (isVector(whole)) return whole.v[row];
    if (!isMatrix(whole) || row >= whole.rows || column >= whole.cols) return undefined;
    return whole.d[row * whole.cols + column];
  });
  return all.every((value) => value !== undefined) ? all : undefined;
}
