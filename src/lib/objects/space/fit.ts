import { board, live } from '../../board/current.svelte';
import type { MathRow, SpaceObject } from '../../board/types';
import type { Span } from '../../draw/fit';
import { Hurry } from '../../draw/hurry';
import type { View } from '../../math/world-types';
import type { Eye, Ranges } from './lens';
import { shownOf } from './looks';
import { boxOf, fit, goodEye, type Box, type Fitted } from './range';

type Names = SpaceObject['names'];

/** Everything that a space shows. */
const viewsOf = ({ rows, names }: Pick<SpaceObject, 'rows' | 'names'>): View[] =>
  rows.flatMap((row) => (row.hidden ? [] : [...shownOf(live.view(row.id, names), row.as)]));

/** Where each of the axes runs on the board, seen from these rows. */
const known = (rows: readonly Pick<MathRow, 'id'>[], names: Names): (Span | undefined)[] =>
  names.map((name) => {
    for (const { id } of rows) {
      const range = live.runs(id, name);
      if (range) return range;
    }
    return undefined;
  });

/** Shows all there is in a space, as large as it can be. */
export function fitSpace(space: SpaceObject): void {
  const { range, even } = live.patiently(() => fit(hurried(viewsOf(space)), known(space.rows, space.names)));
  const eye = { ...space.eye, zoom: 1 };
  board.update<SpaceObject>(space.id, { range, even: even && space.even, eye }, 'Fit');
}

/** Somebody waits for all of it, so what takes too long has to do without the rest. */
function hurried(views: readonly View[]): View[] {
  const hurry = new Hurry();
  return views.map((view) => hurry.around(view));
}

/** Where to look at a line, and how far each of its views goes. */
function measured(line: string, names: Names): Fitted & { views: readonly View[]; boxes: (Box | undefined)[] } {
  const views = hurried(shownOf(live.view(line, names)));
  const boxes = views.map(boxOf);
  return { ...fit(views, known([{ id: line }], names), boxes), views, boxes };
}

/** What a new space that shows one line is like. */
export function bestForLine(line: string, names: Names): Fitted & { eye: Eye } {
  const { range, even, views } = measured(line, names);
  return { range, even, eye: goodEye(views, { range, even }) };
}

/** Of a surface that joins others, so much of its heights should be seen. */
const SEEN = 0.35;

/** What a space has to show when a line joins it: more than now, if the line would be cut off. */
export function widenedFor(space: SpaceObject, line: string, names: Names): Ranges | null {
  const { range, boxes } = live.patiently(() => measured(line, names));
  const now = space.range;
  const both = (a: Span, b: Span): [number, number] => [Math.min(a[0], b[0]), Math.max(a[1], b[1])];
  if (boxes.every((box) => box === undefined)) {
    // it is over all of the floor already, and maybe far above it
    const [from, to] = range.z;
    const part = (Math.min(now.z[1], to) - Math.max(now.z[0], from)) / (to - from);
    return part < SEEN ? { ...now, z: both(now.z, range.z) } : null;
  }
  const axes = ['x', 'y', 'z'] as const;
  const isCut = axes.some((axis, k) =>
    boxes.some((box) => {
      const span = box?.[k];
      const air = 0.01 * (now[axis][1] - now[axis][0]);
      return span && (span[0] < now[axis][0] - air || span[1] > now[axis][1] + air);
    })
  );
  return isCut ? { x: both(now.x, range.x), y: both(now.y, range.y), z: both(now.z, range.z) } : null;
}
