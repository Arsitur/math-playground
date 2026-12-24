import type { MapsObject, MathRow } from '../../board/types';
import { GAP, heightFor } from './layout';

/** What number lines are like, and changes to them that take more than one key. Pure. */

type Maps = Omit<MapsObject, 'id' | 'idea' | 'born' | 'x' | 'y'>;

const WIDTH = 580;

/** Many lines stand closer together, so that all of them can be seen at once. */
const gapFor = (lines: number): number => (lines <= 4 ? GAP : lines <= 6 ? 80 : 66);

const underneath = (mode: MapsObject['mode'], lines: number) =>
  lines < 2 || mode === 'point' ? 'nothing' : mode === 'all' ? 'mover' : lines > 2 ? 'product' : 'nothing';

/** How high number lines are that nobody has made larger or smaller. */
const usualHeight = (rows: readonly MathRow[], mode: MapsObject['mode']): number => {
  const lines = 1 + rows.filter((row) => !row.hidden).length;
  return heightFor(lines, underneath(mode, lines), gapFor(lines));
};

/** Number lines as high as it takes for these rows, and otherwise as usual. */
export const usual = ({ rows = [], mode = 'neighbours', ...more }: Partial<Maps> = {}): Maps => ({
  type: 'maps',
  w: WIDTH,
  h: usualHeight(rows, mode),
  name: 'x',
  range: [0, 5],
  rows,
  ranges: {},
  at: 2,
  mode,
  ...more
});

/** As much larger or smaller as the usual height becomes: what somebody made of it stays. */
const grown = ({ h, rows, mode }: Maps, next: Partial<Maps>): Partial<Maps> => {
  const [before, after] = [usualHeight(rows, mode), usualHeight(next.rows ?? rows, next.mode ?? mode)];
  return before === after ? next : { ...next, h: Math.round((h * after) / before) };
};

/** Other rows. What was set for a row that is gone goes with it. */
export function withRows(object: Maps, rows: MathRow[]): Partial<Maps> {
  const known = new Set(rows.map(({ id }) => id));
  const kept = Object.entries(object.ranges).filter(([id]) => known.has(id));
  const isLess = kept.length < Object.keys(object.ranges).length;
  return grown(object, { rows, ...(isLess && { ranges: Object.fromEntries(kept) }) });
}

export const withMode = (object: Maps, mode: MapsObject['mode']): Partial<Maps> =>
  grown(object, { mode });

export const withSame = (on: boolean): Partial<Maps> => ({ same: on ? true : undefined });

/** Whether every line finds its numbers by itself. */
export const isFitted = ({ same, ranges }: Maps): boolean =>
  same === undefined ? Object.keys(ranges).length === 0 : same === true;

/** All lines but the first find their numbers by themselves again. */
export const fitted = ({ same }: Maps): Partial<Maps> =>
  same === undefined ? { ranges: {} } : { same: true };
