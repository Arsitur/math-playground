import type { View, ViewOf } from '../math/world-types';
import { boxOfEdge, cornersOf } from './fit';
import type { Frame, Window } from './frame';
import type { Picture } from './picture';
import { termsIn } from './pieces';
import type { Path } from './sample';

/** What can be seen of something on a drawing, from all of it to nothing. */
export type Sight =
  | 'seen'
  /** Only its shadow: it has one more coordinate than the drawing has axes. */
  | 'shadow'
  /** It is there, but it is nothing that can be drawn. */
  | 'thin'
  /** It is somewhere else. */
  | 'outside'
  /** It is nowhere: the root of a negative number, an equation without solutions. */
  | 'nowhere'
  /** It is still being drawn. */
  | 'soon'
  /** It takes too long: only some of it was drawn, or all of it but not as fine as usual, or nothing. */
  | 'partly'
  | 'roughly'
  | 'never';

const ORDER: readonly Sight[] = ['seen', 'shadow', 'thin', 'outside', 'nowhere'];

/** Of several things that belong together, what can be seen best. */
export const best = (all: readonly (Sight | undefined)[]): Sight | undefined =>
  ORDER.find((sight) => all.includes(sight));

/** No more shapes than this are drawn anyway. */
const MOST = 6000;

/**
 * What can be seen of a view on a plane whose second axis is called `upright`. Undefined for what
 * has no picture on a plane, like a number.
 */
export function sightOf(view: View, picture: Picture, frame: Frame, upright: string): Sight | undefined {
  const { window } = frame;
  switch (view.k) {
    case 'curve':
      return passing(picture.paths ?? [], frame);
    case 'trace': {
      const sight = passing(picture.paths ?? [], frame);
      const hasThird = [0, 0.3, 0.7].some((t) => view.f(view.domain[0] + t * (view.domain[1] - view.domain[0])).length > 2);
      return sight === 'seen' && hasThird ? 'shadow' : sight;
    }
    case 'implicit':
      if (picture.paths?.length || picture.fill) return 'seen';
      return boxOfEdge(view) ? 'outside' : 'nowhere';
    case 'area':
      return picture.fill ? inArea(view, window) : 'outside';
    case 'shapes':
      return ofShapes(view, frame);
    case 'dots': {
      const { x, y } = termsIn(view, frame);
      const step = Math.max(1, Math.floor(x.length / MOST));
      const path: Path = [];
      for (let i = 0; i < x.length; i += step) {
        path.push(...(view.along === 'x' ? [frame.x(x[i]), frame.y(y[i])] : [frame.x(y[i]), frame.y(x[i])]));
      }
      return passing([path], frame);
    }
    case 'strips':
      return inBoxes(view.h.length, window, (i) => {
        const [wide, tall] = [span(view.x[i], view.x[i] + view.axis.step), span(0, view.h[i])];
        return view.along === 'x' ? [wide, tall] : [tall, wide];
      });
    case 'cells': {
      const { x, y, h } = view;
      return inBoxes(h.length, window, (k) => {
        const [i, j] = [Math.floor(k / y.values.length), k % y.values.length];
        const isThere = Number.isFinite(h[k]) ? 0 : NaN;
        return [
          span(x.values[i], x.values[i] + x.step + isThere),
          span(y.values[j], y.values[j] + y.step + isThere)
        ];
      });
    }
    case 'ticks': {
      const { name, from, to } = view.axis;
      const along = span(from, to);
      return inBoxes(1, window, () => (name === upright ? [[0, 0], along] : [along, [0, 0]]));
    }
    case 'height':
    case 'slopes':
      return anywhere(window, (x, y) => view.f(x, y));
    case 'field':
    case 'map':
      return anywhere(window, (x, y) => view.f(x, y).reduce((a, b) => a + b, 0));
    case 'solid':
    case 'sheet':
    case 'number':
    case 'grid':
      return undefined;
  }
}

type Span = readonly [low: number, high: number];
const span = (a: number, b: number): Span => (a < b ? [a, b] : [b, a]);

/** Whether some lines, in board units, come through the frame. */
function passing(paths: readonly Path[], { w, h }: Frame): Sight {
  let isThere = false;
  for (const p of paths) {
    let [x, y] = [NaN, NaN];
    for (let k = 0; k + 1 < p.length; k += 2) {
      const [a, b] = [p[k], p[k + 1]];
      if (!Number.isFinite(a + b)) {
        [x, y] = [NaN, NaN];
        continue;
      }
      isThere = true;
      // from the last place to this one, or only this one when there was none
      const [u, v] = Number.isNaN(x) ? [a, b] : [x, y];
      if (Math.max(a, u) >= 0 && Math.min(a, u) <= w && Math.max(b, v) >= 0 && Math.min(b, v) <= h) return 'seen';
      [x, y] = [a, b];
    }
  }
  return isThere ? 'outside' : 'nowhere';
}

const meets = ([low, high]: Span, from: number, to: number) => high >= from && low <= to;

function inBoxes(n: number, { x0, x1, y0, y1 }: Window, at: (i: number) => readonly [Span, Span]): Sight {
  let isThere = false;
  for (let i = 0; i < n; i++) {
    const [x, y] = at(i);
    if (!Number.isFinite(x[0] + x[1] + y[0] + y[1])) continue;
    if (meets(x, x0, x1) && meets(y, y0, y1)) return 'seen';
    isThere = true;
  }
  return isThere ? 'outside' : 'nowhere';
}

/** Whether something reaches from the axis to the curve within the window. */
function inArea({ along, f, from, to }: ViewOf<'area'>, window: Window): Sight {
  const [low, high] = span(from, to);
  const parts = 120;
  return inBoxes(parts, window, (i) => {
    const u = low + ((high - low) * (i + 0.5)) / parts;
    const half = (high - low) / parts / 2;
    const [wide, tall] = [span(u - half, u + half), span(0, f(u))];
    return along === 'x' ? [wide, tall] : [tall, wide];
  });
}

function ofShapes({ n, at, axes }: ViewOf<'shapes'>, frame: Frame): Sight {
  const step = Math.max(1, Math.ceil(n / MOST));
  // points one after the other may be joined by a line
  const isCourse = n > 1 && axes.length === 1 && at(0).k === 'point';
  const course: Path = [];
  let isThere = false;
  for (let i = 0; i < n; i += step) {
    const shape = at(i);
    const corners = cornersOf(shape);
    if (isCourse) {
      course.push(frame.x(corners[0]?.[0] ?? NaN), frame.y(corners[0]?.[1] ?? NaN));
      if (corners[0]?.length > 2) isThere = true;
      continue;
    }
    const xs = corners.map(([x]) => x).filter(Number.isFinite);
    const ys = corners.map(([, y]) => y).filter(Number.isFinite);
    if (!xs.length || !ys.length) continue;
    isThere = true;
    // a line that never ends may come through from anywhere
    const isEndless = shape.k === 'line' || shape.k === 'ray';
    const { x0, x1, y0, y1 } = frame.window;
    const isHere = meets([Math.min(...xs), Math.max(...xs)], x0, x1) && meets([Math.min(...ys), Math.max(...ys)], y0, y1);
    if (isHere || isEndless) return corners.some((p) => p.length > 2) ? 'shadow' : 'seen';
  }
  if (!isCourse) return isThere ? 'outside' : 'nowhere';
  const sight = passing([course], frame);
  return sight === 'seen' && isThere ? 'shadow' : sight;
}

/** Whether there is a number anywhere in the window. */
function anywhere({ x0, x1, y0, y1 }: Window, f: (x: number, y: number) => number): Sight {
  const parts = 24;
  for (let j = 0; j <= parts; j++) {
    for (let i = 0; i <= parts; i++) {
      // not only round numbers, where something may just happen to be undefined
      const [s, t] = [(i + 0.03 * (j % 5)) / parts, (j + 0.03 * (i % 7)) / parts];
      if (Number.isFinite(f(x0 + (x1 - x0) * Math.min(1, s), y0 + (y1 - y0) * Math.min(1, t)))) return 'seen';
    }
  }
  return 'nowhere';
}
