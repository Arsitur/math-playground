import { findKind } from '../objects/registry';
import { withContents } from './ideas';
import { newId } from './ids';
import type { Draft } from './store.svelte';
import type { BoardObject, Point } from './types';
import { readObjects } from './validate';

/**
 * What is copied when `ids` are: the objects, what the ideas among them hold, and the threads
 * between any of those. In the order of the board.
 */
export function gathered(
  ids: readonly string[],
  order: readonly string[],
  objects: ReadonlyMap<string, BoardObject>
): BoardObject[] {
  const all = withContents(ids, objects.values());
  return order
    .map((id) => objects.get(id)!)
    .filter((o) => (o.type === 'thread' ? all.has(o.a) && all.has(o.b) : all.has(o.id)));
}

/**
 * Independent copies of some objects, moved by `by`. Everything has a new id, and whatever
 * pointed from one of them to another points to the copy; pointers to things that were not copied
 * stay as they are.
 */
export function copiesOf(objects: readonly BoardObject[], by: Point = { x: 0, y: 0 }): Draft[] {
  const fresh = new Map<string, string>();
  for (const o of objects) {
    fresh.set(o.id, newId());
    for (const line of findKind(o.type)?.lines?.(o) ?? []) fresh.set(line.id, newId());
  }
  const name = (id: string) => fresh.get(id) ?? id;
  const now = Date.now();
  return objects.map((o) => {
    const copy = findKind(o.type)?.rename?.(o, name) ?? o;
    const ends = copy.type === 'thread' ? { a: name(copy.a), b: name(copy.b) } : {};
    return {
      ...copy,
      ...ends,
      id: name(o.id),
      idea: o.idea === null ? null : (fresh.get(o.idea) ?? null),
      x: copy.x + by.x,
      y: copy.y + by.y,
      born: now
    } as Draft;
  });
}

const MARK = 'math-playground/objects';

/** Objects as text, for the clipboard. */
export const pack = (objects: readonly BoardObject[]): string =>
  JSON.stringify({ format: MARK, v: 1, objects });

/** What `pack` made, checked like anything that comes from outside. Null when it is not that. */
export function unpack(text: string): BoardObject[] | null {
  try {
    const raw = JSON.parse(text) as { format?: unknown; objects?: unknown } | null;
    if (raw?.format !== MARK) return null;
    const { objects } = readObjects(raw.objects);
    return objects.length > 0 ? objects : null;
  } catch {
    return null;
  }
}

/** The words of some objects, for pasting into other apps. */
export const wordsOf = (objects: readonly BoardObject[]): string =>
  objects
    .map((o) => findKind(o.type)?.words?.(o).trim())
    .filter(Boolean)
    .join('\n');
