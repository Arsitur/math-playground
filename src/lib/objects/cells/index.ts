import Icon from '@lucide/svelte/icons/grid-3x3';
import { newId } from '../../board/ids';
import { register } from '../registry';
import { linesOf, renamed, withRow, wordsOf } from '../rows/rows';
import { registerWay } from '../see';
import { freeName } from '../naming';
import Bar from './Bar.svelte';
import Cells from './Cells.svelte';
import { usual } from './changes';
import Panel from './Panel.svelte';
import { rankOf, showLine } from './show';

/** What a matrix is called when nobody has said. */
const USUAL = ['A', 'B', 'C', 'M', 'W', 'P', 'Q', 'R', 'S'];

register<'cells'>({
  type: 'cells',
  label: 'Matrix',
  icon: Icon,
  view: Cells,
  panel: Panel,
  bar: Bar,
  resize: 'keep',
  min: { w: 40, h: 40 },
  // it is as large as what is in it, so a corner makes everything larger
  resized(object, before, edit) {
    edit.update(object.id, { zoom: (before.zoom * object.w) / before.w });
  },
  reaches: true,
  inside: true,
  create(at, init) {
    // one that changes nothing, to be written over
    const src = `${freeName(at, ...USUAL)}=\\begin{bmatrix}1&0\\\\0&1\\end{bmatrix}`;
    return { ...usual({ rows: [{ id: newId(), src }], ...init }), x: at.x, y: at.y };
  },
  lines: ({ rows }) => linesOf(rows),
  setLine: ({ rows }, line, src) => ({ rows: withRow(rows, line, { src }) }),
  rename: (cells, fresh) => ({ ...cells, rows: renamed(cells.rows, fresh) }),
  words: ({ rows }) => wordsOf(rows)
});

registerWay({
  id: 'cells',
  label: 'As coloured cells',
  icon: Icon,
  rank: rankOf,
  show: showLine
});
