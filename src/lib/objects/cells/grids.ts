import { isList, isMatrix, isVector, type Value } from '../../math/value';
import type { Axis, Part } from '../../math/world-types';

/** Numbers in rows and columns. */
export interface Grid {
  rows: number;
  cols: number;
  /** Row by row, from the top. NaN where there is none. */
  d: ArrayLike<number>;
  /** What runs along the sides, from the top and from the left, when quantities do. */
  down?: Side;
  across?: Side;
  /** Answers instead of numbers: 1 is yes, 0 is no. */
  yes?: true;
}

export interface Side {
  name: string;
  values: ArrayLike<number>;
  /** What it is worth where the first cell begins and where the last one ends, if it runs smoothly. */
  ends?: readonly [number, number];
}

/** Where an equation holds: for each value of its first quantity, a row with those of the second. */
export type RowOf = (i: number) => ArrayLike<number>;

/** More than this is more than any screen has points to show it with. */
const MOST = 4e6;

/** Whether something has to be asked for every single one of its answers. */
export const isAsked = ({ kind, axes }: Part): boolean => kind === 'claim' && axes.length > 0;

export function rowsOf({ axes: [a, b] }: Part, asked: (...at: number[]) => Value): RowOf {
  if (!b) return (i) => [plain(asked(a.values[i]))];
  return (i) => Float64Array.from(b.values, (y) => plain(asked(a.values[i], y)));
}

/**
 * What a line has to show in rows and columns, or a sentence that says why there is nothing. `row`
 * is for those that have to be asked.
 */
export function gridOf(part: Part, row: RowOf | null = null): Grid | string {
  const { params = [], kind, family, axes, value } = part;
  if (params.length || kind === 'function' || kind === 'sequence') {
    const [name] = params.length ? params : ['n'];
    return `There are no numbers yet. Let ${name} run first: ${name} = 1 → 10.`;
  }
  if (axes.length > 2) {
    const names = axes.map(({ name }) => name);
    return `It runs over ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}, and a picture has only two sides.`;
  }
  if (axes.reduce((n, { values }) => n * values.length, 1) > MOST) {
    return 'These are too many numbers to show. Take larger steps.';
  }
  if (isAsked(part)) return row ? answers(axes, row) : NOTHING;
  if (family) return fromFamily(family.axes, family.data) ?? NOTHING;
  return (value !== undefined && fromValue(value)) || NOTHING;
}

const NOTHING = 'There are no numbers in this to show.';

const plain = (x: Value | undefined): number =>
  typeof x === 'number' ? x : typeof x === 'boolean' ? Number(x) : NaN;

function side({ name, values, counting, step }: Axis): Side {
  const n = values.length;
  if (counting || n < 2) return { name, values };
  // each piece reaches from its value to the next one
  const way = Math.sign(values[1] - values[0]);
  const ends = way > 0 ? ([values[0], values[n - 1] + step] as const) : ([values[0] + step, values[n - 1]] as const);
  return { name, values, ends };
}

/** The same from the other end. */
function turned({ name, values, ends }: Side): Side {
  const back = Float64Array.from(values).reverse();
  return { name, values: back, ...(ends && { ends: [ends[1], ends[0]] as const }) };
}

export function fromValue(value: Value): Grid | null {
  if (typeof value === 'number') return { rows: 1, cols: 1, d: [value] };
  if (typeof value === 'boolean') return { rows: 1, cols: 1, d: [Number(value)], yes: true };
  if (isMatrix(value)) return { rows: value.rows, cols: value.cols, d: value.d };
  if (isVector(value)) return { rows: value.v.length, cols: 1, d: value.v };
  if (!isList(value) || !value.items.length) return null;
  const { items } = value;
  if (items.every((x) => typeof x === 'number' || typeof x === 'boolean')) {
    const yes = items.every((x) => typeof x === 'boolean');
    return { rows: 1, cols: items.length, d: items.map(plain), ...(yes && { yes }) };
  }
  // several lists or vectors: each is a row
  const rows = items.map(entriesOf);
  const cols = rows[0]?.length ?? 0;
  if (!cols || rows.some((row) => row?.length !== cols)) return null;
  return { rows: rows.length, cols, d: rows.flatMap((row) => [...row!]) };
}

/** The numbers of a vector or a list. */
function entriesOf(value: Value): readonly number[] | null {
  if (isVector(value)) return value.v;
  if (isList(value) && value.items.every((x) => typeof x === 'number')) return value.items as number[];
  return null;
}

function fromFamily(axes: readonly Axis[], data: Float64Array | readonly Value[]): Grid | null {
  if (axes.length === 2) {
    const [a, b] = axes;
    return overTwo(a, b, data instanceof Float64Array ? data : Float64Array.from(data, plain));
  }
  if (axes.length !== 1) return null;
  const across = side(axes[0]);
  if (data instanceof Float64Array) return { rows: 1, cols: data.length, d: data, across };
  // one vector for every value: each is a column
  const cols = data.map(entriesOf);
  const rows = cols[0]?.length ?? 0;
  if (!rows || cols.some((col) => col?.length !== rows)) return null;
  const d = new Float64Array(rows * cols.length);
  cols.forEach((col, c) => col!.forEach((x, r) => (d[r * cols.length + c] = x)));
  return { rows, cols: cols.length, d, across };
}

/**
 * Two counted quantities make a table: the first one goes down, like the row in `A_{i,j}`. Two that
 * run smoothly make a map: the first one goes to the right and the second one up.
 */
function overTwo(a: Axis, b: Axis, d: Float64Array): Grid {
  const [m, n] = [a.values.length, b.values.length];
  if (a.counting || b.counting) return { rows: m, cols: n, d, down: side(a), across: side(b) };
  const map = new Float64Array(m * n);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < m; c++) map[r * m + c] = d[c * n + (n - 1 - r)];
  }
  return { rows: n, cols: m, d: map, down: turned(side(b)), across: side(a) };
}

function answers([a, b]: readonly Axis[], row: RowOf): Grid {
  const n = b ? b.values.length : 1;
  const d = new Float64Array(a.values.length * n);
  for (let i = 0; i < a.values.length; i++) d.set(row(i), i * n);
  const grid = b ? overTwo(a, b, d) : { rows: 1, cols: d.length, d, across: side(a) };
  return { ...grid, yes: true };
}

/** Whether two of them hold the same numbers, up to rounding. */
export function isSame(a: Grid, b: Grid): boolean {
  if (a.rows !== b.rows || a.cols !== b.cols) return false;
  for (let k = 0; k < a.d.length; k++) {
    const [x, y] = [a.d[k], b.d[k]];
    if (x !== y && !(Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(x)))) return false;
  }
  return true;
}
