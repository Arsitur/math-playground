import Icon from '@lucide/svelte/icons/table-2';
import { register } from '../registry';
import { renamed, withRow, wordsOf } from '../rows/rows';
import { registerWay } from '../see';
import Bar from './Bar.svelte';
import { usual } from './changes';
import { ownLines } from './scene.svelte';
import { inputFor, showLine } from './show';
import Table from './Table.svelte';

register<'table'>({
  type: 'table',
  label: 'Table',
  icon: Icon,
  view: Table,
  bar: Bar,
  // it is as large as what is in it
  resize: 'none',
  reaches: true,
  inside: true,
  create: (at, init) => ({ ...usual(init), x: at.x, y: at.y }),
  lines: ownLines,
  setLine: ({ rows }, line, src) => ({ rows: withRow(rows, line, { src }) }),
  rename: (table, fresh) => ({ ...table, rows: renamed(table.rows, fresh) }),
  words: ({ rows }) => wordsOf(rows)
});

registerWay({
  id: 'table',
  label: 'As a table',
  icon: Icon,
  rank: (line) => (inputFor(line) ? 1 : 0),
  show: showLine
});
