import { board, live } from '../../board/current.svelte';
import type { MathRow, PlaneObject } from '../../board/types';
import { evened, fit, type Fitted, type Span } from '../../draw/fit';
import type { Window } from '../../draw/frame';
import { chosen } from '../../draw/plane';
import type { View } from '../../math/world-types';
import { lookAt } from './explorer';
import { windowOf } from './window';

/** Everything that a plane shows. */
const viewsOf = ({ rows, names }: Pick<PlaneObject, 'rows' | 'names'>): View[] =>
  rows.flatMap((row) => (row.hidden ? [] : [...chosen(live.view(row.id, names), row.as)]));

/** Where the first axis runs on the board, seen from these rows. */
function known(rows: readonly Pick<MathRow, 'id'>[], [name]: PlaneObject['names']): Span | undefined {
  for (const { id } of rows) {
    const range = live.runs(id, name);
    if (range) return range;
  }
  return undefined;
}

/** A window that shows all of a plane well. */
export const bestFor = (plane: PlaneObject): Fitted =>
  fit(viewsOf(plane), { w: plane.w, h: plane.h, known: known(plane.rows, plane.names) });

/** Shows all there is on a plane. */
export function fitPlane(plane: PlaneObject): void {
  const { window, even } = live.patiently(() => bestFor(plane));
  const gesture = board.gesture('Fit');
  lookAt(plane, window, gesture, even || plane.even ? even : false);
  gesture.commit();
}

/** The same window with equal units, or as it is. */
export const fitted = (window: Window, { w, h }: PlaneObject, even: boolean): Window =>
  even ? evened(window, w, h) : window;

/** A window for one line on a new plane. */
export function bestForLine(line: string, names: PlaneObject['names'], w: number, h: number): Fitted {
  const views = chosen(live.view(line, names));
  return fit(views, { w, h, known: known([{ id: line }], names) });
}

/** What a plane has to show when a line joins it: more than now, if the line would not be seen. */
export function widenedFor(plane: PlaneObject, line: string): Window | null {
  const now = windowOf(plane);
  const { window } = live.patiently(() => bestForLine(line, plane.names, plane.w, plane.h));
  const covers = (a: Window, b: Window) => {
    const share = (from: number, to: number, low: number, high: number) =>
      Math.max(0, Math.min(to, high) - Math.max(from, low)) / (high - low);
    return Math.min(share(a.x0, a.x1, b.x0, b.x1), share(a.y0, a.y1, b.y0, b.y1));
  };
  if (covers(now, window) > 0.6) return null;
  const both = {
    x0: Math.min(now.x0, window.x0),
    x1: Math.max(now.x1, window.x1),
    y0: Math.min(now.y0, window.y0),
    y1: Math.max(now.y1, window.y1)
  };
  // with equal units it has to become wider as well, or the plane would cut off what is new
  return fitted(both, plane, plane.even);
}
