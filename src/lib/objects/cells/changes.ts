import { board } from '../../board/current.svelte';
import type { CellsObject } from '../../board/types';
import { withRow } from '../rows/rows';
import { writeIn } from '../rows/shown';
import { rewrite } from './literal';
import type { Item } from './scene.svelte';

/** What a new one is like, before somebody knows what will be in it. */
export function usual(init: Partial<CellsObject> = {}): Omit<CellsObject, 'id' | 'idea' | 'born' | 'x' | 'y'> {
  return {
    type: 'cells',
    rows: [],
    numbers: true,
    scale: 'signed',
    zoom: 1,
    w: 120,
    h: 130,
    ...init
  };
}

/** Words as somebody types them in one line: `the, cat, sat`. Nothing at all for none. */
export function wordsFrom(text: string): string[] | undefined {
  if (!text.trim()) return undefined;
  const cut = /[,;\n\t]/.test(text) ? /[,;\n\t]/ : /\s+/;
  return text.split(cut).map((word) => word.trim()).slice(0, 2000);
}

export const wordsText = (words: readonly string[] = []): string => words.join(', ');

/** The change that puts other words along one side, or takes them away. */
export function withWords(
  { labels }: CellsObject,
  side: 'rows' | 'cols',
  words: string[] | undefined
): Pick<CellsObject, 'labels'> {
  const { [side]: _, ...rest } = labels ?? {};
  const next = words ? { ...rest, [side]: words } : rest;
  return { labels: Object.keys(next).length ? next : undefined };
}

/** Writes other entries into a matrix that is written out, wherever on the board its line lives. */
export function writeCells(object: CellsObject, { row, what, literal }: Item, cells: readonly string[][]): void {
  if (!literal || JSON.stringify(cells) === JSON.stringify(literal.cells)) return;
  const src = rewrite(what.src, literal, cells);
  const { owner } = what;
  // numbers follow one another quickly, and each of them can be taken back
  const change = board.gesture('Write');
  if (owner) writeIn({ ...what, owner }, src, change);
  else change.update(object.id, { rows: withRow(object.rows, row.id, { src }) });
  change.commit();
}
