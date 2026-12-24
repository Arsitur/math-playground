import type { Live } from '../../board/live.svelte';
import type { BoardObject, ObjectType } from '../../board/types';
import { findKind } from '../../objects/registry';
import type { Graph, Row, Thing, Tie } from './graph';

/** These only say something together with others. */
const MUTE: ReadonlySet<ObjectType> = new Set<ObjectType>(['ink', 'shape', 'idea', 'thread']);

const NONE: readonly Row[] = [];
/** Objects never change, so what was found out about one stays true. */
const rows = new WeakMap<BoardObject, readonly Row[]>();
const telling = new WeakMap<BoardObject, boolean>();

function rowsOf(object: BoardObject): readonly Row[] {
  let known = rows.get(object);
  if (!known) {
    const lines = findKind(object.type)?.lines?.(object) ?? [];
    known = lines.map(({ id, ref }) => (ref === undefined ? { id } : { id, ref }));
    rows.set(object, known);
  }
  return known;
}

/** Whether it can stand for a thought. A note without words cannot. */
export function tells(object: BoardObject): boolean {
  let known = telling.get(object);
  if (known === undefined) {
    known = !MUTE.has(object.type);
    if (known && object.type === 'note') known = !!findKind('note')?.words?.(object).trim();
    telling.set(object, known);
  }
  return known;
}

/** What is on a board, seen as things that came from one another. */
export function graphFrom(
  objects: ReadonlyMap<string, BoardObject>,
  live: Pick<Live, 'sources' | 'whereIs'>
): Graph {
  const things = new Map<string, Thing>();
  const ties: Tie[] = [];
  for (const o of objects.values()) {
    if (o.type === 'thread') {
      const { a, b, kind, label, lines } = o;
      ties.push({ a, b, kind, label, lines });
      continue;
    }
    const { id, born, idea, x, y, w, h } = o;
    things.set(id, {
      id,
      born,
      idea,
      isIdea: o.type === 'idea',
      // reading all the words on a board takes a while, and hardly any of them are asked for
      get tells() {
        return tells(o);
      },
      x,
      y,
      w,
      h
    });
  }
  return {
    things,
    ties,
    linesOf: (id) => {
      const object = objects.get(id);
      return object ? rowsOf(object) : NONE;
    },
    sources: (line) => live.sources(line),
    ownerOf: (line) => live.whereIs(line)
  };
}
