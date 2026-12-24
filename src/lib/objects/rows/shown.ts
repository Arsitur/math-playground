import { board, live } from '../../board/current.svelte';
import type { Gesture } from '../../board/store.svelte';
import type { BoardObject, Color, MathRow } from '../../board/types';
import { kindOf } from '../registry';
import { written } from '../show';

/** What a row shows. */
export interface Shown {
  /** The line to ask the board about. */
  id: string;
  src: string;
  color?: Color;
  /** Where the line lives, when that is somewhere else. */
  owner?: BoardObject;
}

/** What a row shows: a line from somewhere else, or its own. */
export function shownBy(row: MathRow): Shown {
  // answers about the row change when the other line does, or comes back
  live.read(row.id);
  const from = row.ref === undefined ? null : written(row.ref);
  if (!from) return { id: row.id, src: row.src, color: row.color };
  const { owner, line } = from;
  const color = row.chosen ? row.color : ((line.color as Color | undefined) ?? row.color);
  return { id: line.id, src: line.src, owner, color };
}

/** Writes in a line where it lives. What `by` does is taken back on its own, and not with the rest. */
export function writeIn({ owner, id }: Shown & { owner: BoardObject }, src: string, by?: Gesture): void {
  const patch = kindOf(owner).setLine?.(owner, id, src);
  if (!patch) return;
  if (by) by.update(owner.id, patch);
  else board.update(owner.id, patch as Partial<BoardObject>, 'Write');
}
