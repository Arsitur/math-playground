import Icon from '@lucide/svelte/icons/box';
import { live } from '../../board/current.svelte';
import type { SpaceObject } from '../../board/types';
import { register } from '../registry';
import { linesOf, renamed, withRow, wordsOf } from '../rows/rows';
import { registerWay } from '../see';
import { madeFrom, showIn, written } from '../show';
import Bar from './Bar.svelte';
import { bestForLine, widenedFor } from './fit';
import { shownOf } from './looks';
import Panel from './Panel.svelte';
import { USUAL_EYE } from './range';
import Space from './Space.svelte';

const SIZE = { w: 420, h: 360 };

/** A space with nothing in it. */
const empty = (): Omit<SpaceObject, 'id' | 'idea' | 'born' | 'x' | 'y'> => ({
  type: 'space',
  ...SIZE,
  range: { x: [-3, 3], y: [-3, 3], z: [-3, 3] },
  names: ['x', 'y', 'z'],
  rows: [],
  eye: USUAL_EYE,
  even: true,
  grid: true
});

register<'space'>({
  type: 'space',
  label: 'Space',
  icon: Icon,
  view: Space,
  panel: Panel,
  bar: Bar,
  resize: 'free',
  min: { w: 80, h: 80 },
  inside: true,
  create: (at, init) => ({ ...empty(), x: at.x, y: at.y, ...init }),
  lines: ({ rows, names }) => linesOf(rows, names),
  setLine: ({ rows }, line, src) => ({ rows: withRow(rows, line, { src }) }),
  rename: (space, fresh) => ({ ...space, rows: renamed(space.rows, fresh) }),
  words: ({ rows }) => wordsOf(rows)
});

/** Something that stands up from the floor when it has a third axis. */
const STANDS = new Set(['height', 'cells', 'sheet', 'solid']);

/** Names for the axes of a space that shows a line, or null when there is nothing to see in one. */
function namesFor(line: string): SpaceObject['names'] | null {
  const names = live.axes(line);
  if (names.length === 3) return [names[0], names[1], names[2]];
  if (names.length !== 2) return null;
  // the third axis is about the value: it has its name, if that is not taken
  const own = live.read(line).parts.find((part) => part.name)?.name;
  const all: SpaceObject['names'] = [names[0], names[1], own && !names.includes(own) ? own : 'z'];
  const views = shownOf(live.view(line, all));
  if (views.some(({ k }) => STANDS.has(k))) return all;
  // what is flat can lie on the surface that was made from the same note
  const home = views.length ? besideSurface(line, names) : undefined;
  return home ? home.names : null;
}

/** A space that shows something over the same floor, made from the note in which the line is. */
function besideSurface(line: string, [x, y]: readonly string[]): SpaceObject | undefined {
  const from = written(line);
  const spaces = from ? madeFrom(from.owner.id).filter((o): o is SpaceObject => o.type === 'space') : [];
  return spaces.reverse().find(({ names }) => names[0] === x && names[1] === y);
}

registerWay({
  id: 'space',
  label: 'In space',
  icon: Icon,
  rank: (line) => (live.axes(line).length === 3 ? 2 : namesFor(line) ? 1 : 0),
  show(line) {
    const names = namesFor(line);
    if (!names) return;
    const isSameFloor = ({ names: [x, y] }: SpaceObject) => x === names[0] && y === names[1];
    // another surface over the same floor: then the third axis belongs to both, and to neither
    const canShare = ({ rows, names: [, , z] }: SpaceObject) =>
      z === names[2] || z === 'z' || rows.every(({ ref }) => ref !== undefined);
    showIn<SpaceObject>(line, {
      type: 'space',
      joins: (space) => isSameFloor(space) && canShare(space),
      make: () => ({ ...empty(), names, ...bestForLine(line, names) }),
      adjust(space, gesture) {
        const shared: SpaceObject['names'] = space.names[2] === names[2] ? names : [names[0], names[1], 'z'];
        const range = widenedFor(space, line, shared);
        gesture.update(space.id, { names: shared, ...(range && { range }) });
      }
    });
  }
});
