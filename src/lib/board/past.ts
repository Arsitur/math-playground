import { patched, replay, type Change } from './changes';
import type { Step } from './log';
import type { BoardObject } from './types';
import { ID_SHAPE } from './ids';
import { readObject, readTime } from './validate';

/** Longer logs than this are not a history but an accident. */
const MOST = 500_000;

type Bag = Record<string, unknown>;
const isBag = (value: unknown): value is Bag =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Reads the history of a board from outside: steps as `codec.ts` writes them, the first one on an
 * empty board. Nothing is taken on trust, because going back to a state that cannot be would break
 * the board. Null when anything does not fit: a board without its past is still a board.
 */
export function readPast(value: unknown): Step[] | null {
  if (!Array.isArray(value) || value.length > MOST) return null;
  const objects = new Map<string, BoardObject>();
  let order: readonly string[] = [];
  const steps: Step[] = [];
  for (const raw of value) {
    const step = readStep(raw, objects);
    if (!step) return null;
    order = replay(objects, order, step.changes);
    if (step.changes.some(({ after }) => after && isInsideItself(after, objects))) return null;
    steps.push(step);
  }
  return steps;
}

function readStep(raw: unknown, objects: ReadonlyMap<string, BoardObject>): Step | null {
  if (!isBag(raw) || typeof raw.l !== 'string' || !Array.isArray(raw.c)) return null;
  const at = readTime(raw.t);
  if (at === null || raw.c.length === 0) return null;
  const changes: Change[] = [];
  const seen = new Set<string>();
  for (const item of raw.c) {
    const change = readChange(item, objects);
    if (!change || seen.has(change.id)) return null;
    seen.add(change.id);
    changes.push(change);
  }
  return { at, label: raw.l.slice(0, 200), changes };
}

function readChange(raw: unknown, objects: ReadonlyMap<string, BoardObject>): Change | null {
  if (!isBag(raw)) return null;
  const { id, o, x, p, u, i } = raw;
  if (typeof id !== 'string' || !ID_SHAPE.test(id)) return null;
  const before = objects.get(id) ?? null;
  let after: BoardObject | null = null;
  if (o !== undefined) after = readObject(o);
  else if (x === undefined && before && isBag(p)) {
    const gone = Array.isArray(u) ? u.map((key) => [String(key), undefined]) : [];
    after = readObject(patched(before, { ...p, ...Object.fromEntries(gone) }));
  }
  if (x === undefined && after?.id !== id) return null;
  if (!before && !after) return null;
  const index = isPlaces(i) ? i : null;
  // what is made gets a place among the others, what is deleted loses it, the rest may keep theirs
  const fits = index
    ? (index[0] === null) === (before === null) && (index[1] === null) === (after === null)
    : i === undefined && before !== null && after !== null;
  if (!fits) return null;
  return index ? { id, before, after, index } : { id, before, after };
}

const isPlace = (value: unknown) =>
  value === null || (Number.isInteger(value) && (value as number) >= 0);
const isPlaces = (value: unknown): value is [number | null, number | null] =>
  Array.isArray(value) && value.length === 2 && value.every(isPlace);

function isInsideItself(object: BoardObject, objects: ReadonlyMap<string, BoardObject>): boolean {
  let up = object.idea;
  for (let steps = 0; up !== null; up = objects.get(up)?.idea ?? null) {
    if (up === object.id || steps++ > 1000) return true;
  }
  return false;
}
