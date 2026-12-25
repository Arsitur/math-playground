import { board, live } from '../board/current.svelte';
import { boundsOf } from '../board/geometry';
import { newId } from '../board/ids';
import type { Draft, Gesture } from '../board/store.svelte';
import type { BoardObject, Box, MathRow, ObjectOf, ThreadObject } from '../board/types';
import { fitting, freePlace, makeRoom, neighbours } from './beside';
import { findKind, type OwnLine } from './registry';
import { freshColor } from './rows/rows';

/** Objects that show lines of math as rows. */
export type RowObject = ObjectOf<'plane' | 'space' | 'maps' | 'table' | 'cells'>;

/** A line as it is written, wherever on the board that is. */
export function written(line: string): { owner: BoardObject; line: OwnLine } | null {
  const id = live.whereIs(line);
  const owner = id === undefined ? undefined : board.objects.get(id);
  const own = owner && findKind(owner.type)?.lines?.(owner).find((l) => l.id === line);
  return owner && own ? { owner, line: own } : null;
}

interface How<O extends RowObject> {
  type: O['type'];
  /** Whether the line can join this one, which was made from the same note. */
  joins(object: O): boolean;
  /** What a new one is like. Its place and its rows are taken care of. */
  make(): Omit<O, 'id' | 'idea' | 'born' | 'x' | 'y' | 'rows'>;
  /** Changes what else has to change when an object gets the line as a new row. */
  adjust?(object: O, gesture: Gesture): void;
  /** Nothing of the line is drawn, so it needs no colour to be recognised by. */
  plain?: true;
}

/**
 * Shows a line of math in an object of some kind, as a row that stays tied to the line. It joins
 * the object that was already made from the same note when that suits the line. Otherwise a new one
 * is put next to the note, with a thread that leads back to where it came from. Returns its id.
 */
export function showIn<O extends RowObject>(line: string, how: How<O>): string | null {
  const from = written(line);
  if (!from) return null;
  const { owner } = from;
  const made = madeFrom(owner.id)
    .filter((o) => o.type === how.type)
    .reverse() as O[];

  const already = made.find((o) => o.rows.some((row) => row.ref === line));
  if (already) {
    reveal(already.id);
    board.select([already.id]);
    return already.id;
  }

  const label = `Show ${findKind(how.type)?.label.toLowerCase() ?? 'it'}`;
  const row = (rows: readonly MathRow[]): MathRow => ({
    id: newId(),
    src: from.line.src,
    ref: line,
    ...(!how.plain && { color: freshColor(rows) })
  });

  const home = made.find(how.joins);
  if (home) {
    const gesture = board.gesture(label);
    how.adjust?.(home, gesture);
    gesture.update(home.id, { rows: [...home.rows, row(home.rows)] });
    gesture.commit();
    reveal(home.id);
    return home.id;
  }

  const object = how.make();
  const { span } = board.camera;
  const size = fitting(object, span, findKind(how.type)?.min ?? { w: 80, h: 80 });
  const at = freePlace(owner, size, neighbours(owner), span);
  const gesture = board.gesture(label);
  makeRoom(gesture, owner, { ...at, ...size });
  const id = gesture.add({ ...object, ...size, ...at, rows: [row([])] } as unknown as Draft);
  gesture.add(viewThread(owner.id, id));
  gesture.commit();
  reveal(id, owner);
  return id;
}

/** "b shows something of a". */
export const viewThread = (a: string, b: string): Omit<ThreadObject, 'id' | 'idea' | 'born'> => ({
  type: 'thread',
  a,
  b,
  label: '',
  kind: 'view',
  x: 0,
  y: 0,
  w: 0,
  h: 0
});

/** What was made to show something of this object, in the order in which it was made. */
export function madeFrom(id: string): BoardObject[] {
  const all: BoardObject[] = [];
  for (const thread of board.objects.values()) {
    if (thread.type !== 'thread' || thread.kind !== 'view' || thread.a !== id) continue;
    const object = board.objects.get(thread.b);
    if (object) all.push(object);
  }
  return all.sort((a, b) => a.born - b.born);
}

/**
 * Moves the camera, no more than needed, until all of an object can be seen, and what it was made
 * from as well when there is room for both.
 */
export function reveal(id: string, from?: BoardObject): void {
  const { camera } = board;
  const object = board.objects.get(id);
  if (!object) return;
  const fits = (box: Box) => camera.framing(box, camera.z).z >= camera.z * 0.999;
  const both = from && boundsOf([from, object]);
  if (both && fits(both)) camera.reveal(both);
  else if (fits(object)) camera.reveal(object);
  else camera.show(object, camera.z);
}
