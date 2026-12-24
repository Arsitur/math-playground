import Icon from '@lucide/svelte/icons/box';
import type { SpaceObject } from '../../board/types';
import { register } from '../registry';
import { linesOf, renamed, withRow, wordsOf } from '../rows/rows';
import Space from './Space.svelte';

const SIZE = { w: 420, h: 360 };

/** A space with nothing in it. */
const empty = (): Omit<SpaceObject, 'id' | 'idea' | 'born' | 'x' | 'y'> => ({
  type: 'space',
  ...SIZE,
  range: { x: [-3, 3], y: [-3, 3], z: [-3, 3] },
  names: ['x', 'y', 'z'],
  rows: [],
  eye: { theta: -1.05, phi: 1.15, zoom: 1 },
  even: true,
  grid: true
});

register<'space'>({
  type: 'space',
  label: 'Space',
  icon: Icon,
  view: Space,
  resize: 'free',
  min: { w: 80, h: 80 },
  inside: true,
  create: (at, init) => ({ ...empty(), x: at.x, y: at.y, ...init }),
  lines: ({ rows, names }) => linesOf(rows, names),
  setLine: ({ rows }, line, src) => ({ rows: withRow(rows, line, { src }) }),
  rename: (space, fresh) => ({ ...space, rows: renamed(space.rows, fresh) }),
  words: ({ rows }) => wordsOf(rows)
});
