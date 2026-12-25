import Icon from '@lucide/svelte/icons/chart-spline';
import { live } from '../../board/current.svelte';
import type { PlaneObject } from '../../board/types';
import { chosen } from '../../draw/plane';
import { register } from '../registry';
import { linesOf, renamed, withRow, wordsOf } from '../rows/rows';
import { registerWay } from '../see';
import { showIn } from '../show';
import Bar from './Bar.svelte';
import { lookAt } from './explorer';
import { bestForLine, widenedFor } from './fit';
import Many from './Many.svelte';
import Panel from './Panel.svelte';
import Plane from './Plane.svelte';
import { keepScale } from './ties';

const SIZE = { w: 420, h: 300 };

/** A plane with nothing on it. */
const empty = (): Omit<PlaneObject, 'id' | 'idea' | 'born' | 'x' | 'y'> => ({
  type: 'plane',
  ...SIZE,
  view: { x0: -5, x1: 5, y0: -3.6, y1: 3.6 },
  names: ['x', 'y'],
  rows: [],
  grid: 'lines',
  axes: true,
  even: true,
  ticks: ['plain', 'plain']
});

register<'plane'>({
  type: 'plane',
  label: 'Plane',
  icon: Icon,
  view: Plane,
  panel: Panel,
  bar: Bar,
  many: Many,
  resize: 'free',
  min: { w: 60, h: 60 },
  resized: keepScale,
  inside: true,
  create: (at, init) => ({ ...empty(), x: at.x, y: at.y, ...init }),
  lines: ({ rows, names }) => linesOf(rows, names),
  setLine: ({ rows }, line, src) => ({ rows: withRow(rows, line, { src }) }),
  rename(plane, fresh) {
    const { tie, rows } = plane;
    const ties = tie && Object.entries(tie).map(([key, name]) => [key, fresh(name)]);
    return {
      ...plane,
      rows: renamed(rows, fresh),
      ...(ties && { tie: Object.fromEntries(ties) as PlaneObject['tie'] })
    };
  },
  words: ({ rows }) => wordsOf(rows)
});

/** Names for the axes of a plane that shows a line, or null when there is nothing to draw on one. */
function namesFor(line: string): PlaneObject['names'] | null {
  const names = live.axes(line);
  if (names.length === 2) return [names[0], names[1]];
  // what needs a space of its own may still be a map of colours
  const isFlat = names.length === 3 && chosen(live.view(line, names.slice(0, 2))).length > 0;
  return isFlat ? [names[0], names[1]] : null;
}

registerWay({
  id: 'plane',
  label: 'On a plane',
  icon: Icon,
  rank: (line) => (live.axes(line).length === 2 ? 2 : namesFor(line) ? 1 : 0),
  show(line) {
    const names = namesFor(line);
    if (!names) return;
    showIn<PlaneObject>(line, {
      type: 'plane',
      joins: (plane) => plane.names[0] === names[0] && plane.names[1] === names[1],
      make() {
        const { window, even } = bestForLine(line, names, SIZE.w, SIZE.h);
        return { ...empty(), names, view: window, even };
      },
      adjust(plane, gesture) {
        const window = widenedFor(plane, line);
        if (window) lookAt(plane, window, gesture);
      }
    });
  }
});
