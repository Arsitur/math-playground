import { newId } from '../../board/ids';
import type { Color, MathRow } from '../../board/types';
import type { OwnLine } from '../registry';

/** Colours for things that are drawn, in the order in which they are given out. */
export const DRAWN: readonly Color[] = [
  'blue',
  'yellow',
  'green',
  'red',
  'purple',
  'teal',
  'orange',
  'pink'
];

/** The first colour that none of these has, or the one that the fewest have. */
export function freshColor(rows: readonly MathRow[]): Color {
  const count = (color: Color) => rows.filter((row) => row.color === color).length;
  return DRAWN.reduce((best, color) => (count(color) < count(best) ? color : best));
}

/** A new row, with a colour of its own among `rows`. */
export const newRow = (rows: readonly MathRow[], init: Partial<MathRow> = {}): MathRow => ({
  id: newId(),
  src: '',
  color: freshColor(rows),
  ...init
});

/** What the board has to know about them. `coords`: the names of the axes they are drawn on. */
export const linesOf = (rows: readonly MathRow[], coords?: readonly string[]): OwnLine[] =>
  rows.map(({ id, src, ref, color }, order) => ({
    id,
    src,
    order,
    ...(coords && { coords }),
    ...(ref !== undefined && { ref }),
    ...(color && { color })
  }));

/** The rows with a change to one of them. A key that is `undefined` is taken away. */
export const withRow = (
  rows: readonly MathRow[],
  id: string,
  patch: Partial<MathRow>
): MathRow[] =>
  rows.map((row) => {
    if (row.id !== id) return row;
    const next = Object.entries({ ...row, ...patch }).filter(([, value]) => value !== undefined);
    return Object.fromEntries(next) as unknown as MathRow;
  });

/** For copies: passes every id through `fresh`. */
export const renamed = (rows: readonly MathRow[], fresh: (id: string) => string): MathRow[] =>
  rows.map((row) => ({
    ...row,
    id: fresh(row.id),
    ...(row.ref !== undefined && { ref: fresh(row.ref) })
  }));

export const wordsOf = (rows: readonly MathRow[]): string =>
  rows
    .filter((row) => row.src.trim())
    .map((row) => `$${row.src.trim()}$`)
    .join('\n');
