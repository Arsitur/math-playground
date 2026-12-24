import Icon from '@lucide/svelte/icons/git-commit-horizontal';
import { register } from '../registry';
import { renamed, withRow, wordsOf } from '../rows/rows';
import { registerWay } from '../see';
import Bar from './Bar.svelte';
import { empty } from './changes';
import Maps from './Maps.svelte';
import Panel from './Panel.svelte';
import { ownLines } from './scene.svelte';
import { inputFor, showLine } from './show';

register<'maps'>({
  type: 'maps',
  label: 'Number lines',
  icon: Icon,
  view: Maps,
  panel: Panel,
  bar: Bar,
  resize: 'free',
  min: { w: 200, h: 90 },
  inside: true,
  create: (at, init) => ({ ...empty(), x: at.x, y: at.y, ...init }),
  lines: ownLines,
  setLine: ({ rows }, line, src) => ({ rows: withRow(rows, line, { src }) }),
  rename: (maps, fresh) => ({
    ...maps,
    rows: renamed(maps.rows, fresh),
    ranges: Object.fromEntries(Object.entries(maps.ranges).map(([id, range]) => [fresh(id), range]))
  }),
  words: ({ rows }) => wordsOf(rows)
});

registerWay({
  id: 'maps',
  label: 'As number lines',
  icon: Icon,
  rank: (line) => (inputFor(line) ? 1 : 0),
  show: showLine
});
