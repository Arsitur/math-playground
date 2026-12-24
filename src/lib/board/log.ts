import { Cell } from './cell';
import { orderDiff, reorder, replay, same, type Change, type Snapshot } from './changes';
import type { BoardObject } from './types';

/** A finished change. Undo and redo are steps too. */
export interface Step {
  /** When it happened (ms). */
  at: number;
  /** "Move note", for the list of what happened. */
  label: string;
  changes: Change[];
}

/**
 * How a step joins the one before it:
 * - `never`
 * - `burst`: when it follows quickly and touches the same objects
 * - `always`: it is a consequence of the one before (text that reflowed), not something done
 */
export type Joins = 'never' | 'burst' | 'always';

/** Pause that ends a burst, and the longest a burst can go on. */
const BURST = 2000;
const LONGEST_BURST = 20000;

/**
 * Everything that ever happened to a board. Only grows; at most the last step is extended while a
 * burst of changes to the same objects goes on.
 *
 * Playing the steps from an empty board gives exactly the board as it is after the last finished
 * change. Changes that are still going on (a drag) are not in here yet.
 */
export class Log {
  readonly #steps = new Cell<readonly Step[]>([]);
  readonly #objects = new Map<string, BoardObject>();
  #order: readonly string[] = [];
  /** When the last step was last extended; -Infinity when it may not be. */
  #lastTouched = -Infinity;
  #cursor: { n: number; objects: Map<string, BoardObject>; order: readonly string[] } | null = null;

  /** Oldest first. Reactive; a new array whenever something is added. */
  get steps(): readonly Step[] {
    return this.#steps.get();
  }

  get length(): number {
    return this.#steps.get().length;
  }

  /** The board after the last finished change. Not reactive. */
  get now(): Snapshot {
    return { objects: this.#objects, order: this.#order };
  }

  /** The board as it was after the first `n` steps. Cheap when `n` moves a little at a time. */
  at(n: number): Snapshot {
    const steps = this.steps;
    const target = Math.max(0, Math.min(steps.length, Math.round(n)));
    let from = this.#cursor;
    if (!from || Math.abs(from.n - target) > Math.min(target, steps.length - target)) {
      from =
        target < steps.length - target
          ? { n: 0, objects: new Map(), order: [] }
          : { n: steps.length, objects: new Map(this.#objects), order: this.#order };
    }
    while (from.n < target) {
      from.order = replay(from.objects, from.order, steps[from.n++].changes, 1);
    }
    while (from.n > target) {
      from.order = replay(from.objects, from.order, steps[--from.n].changes, 0);
    }
    this.#cursor = from;
    return { objects: new Map(from.objects), order: from.order };
  }

  /** What would have to be recorded to go from here to the given objects and order. */
  diff(after: ReadonlyMap<string, BoardObject | null>, order: readonly string[]): Change[] {
    const places = orderDiff(this.#order, order);
    const changes: Change[] = [];
    for (const id of new Set([...after.keys(), ...places.keys()])) {
      const was = this.#objects.get(id) ?? null;
      const is = after.has(id) ? after.get(id)! : was;
      const index = places.get(id);
      if (same(was, is) && !index) continue;
      changes.push(index ? { id, before: was, after: is, index } : { id, before: was, after: is });
    }
    return changes;
  }

  record(label: string, changes: Change[], joins: Joins = 'burst', at = Date.now()): void {
    if (changes.length === 0) return;
    const steps = this.steps;
    const last = steps.length > 0 ? steps[steps.length - 1] : undefined;
    const before = this.#order;
    this.#order = replay(this.#objects, this.#order, changes);

    if (last && this.#extends(last, changes, joins, at)) {
      const start = () => reorder(before, last.changes, 0);
      const joined = changes.some((c) => c.index)
        ? join(last.changes, changes, orderDiff(start(), this.#order), this.#objects)
        : amend(last.changes, changes);
      // "Add note" says more about a note that was made and then written in than "Write"
      const made = last.changes.some((c) => c.before === null);
      const step: Step = {
        at: last.at,
        label: made || joins === 'always' ? last.label : label,
        changes: joined
      };
      const kept = steps.slice(0, -1);
      this.#steps.set(joined.length > 0 ? [...kept, step] : kept);
      // an extended step changes the past the cursor may have walked over
      if (this.#cursor && this.#cursor.n >= steps.length) this.#cursor = null;
      if (joined.length === 0) this.#lastTouched = -Infinity;
      else if (joins !== 'always') this.#lastTouched = at;
      return;
    }

    this.#steps.set([...steps, { at, label, changes }]);
    this.#lastTouched = joins === 'never' ? -Infinity : at;
  }

  #extends(last: Step, changes: readonly Change[], joins: Joins, at: number): boolean {
    if (joins === 'never') return false;
    if (joins === 'always') return true;
    if (at - this.#lastTouched > BURST || at - last.at > LONGEST_BURST) return false;
    if (last.changes.length !== changes.length) return false;
    // deleting is the last thing that is done with something: what brings it back is a new step
    if (last.changes.some((c) => c.after === null)) return false;
    const ids = new Set(last.changes.map((c) => c.id));
    return changes.every((c) => ids.has(c.id));
  }

  /** Starts over with the steps of a board that was just opened. */
  load(steps: readonly Step[]): void {
    this.#objects.clear();
    this.#order = [];
    for (const step of steps) {
      this.#order = replay(this.#objects, this.#order, step.changes);
    }
    this.#cursor = null;
    this.#lastTouched = -Infinity;
    this.#steps.set([...steps]);
  }
}

/**
 * Two sets of changes in a row, as one. `places` is what both together did to the order, which can
 * name objects that neither of them did; `objects` is where those are found.
 */
export function join(
  first: readonly Change[],
  second: readonly Change[],
  places: ReadonlyMap<string, [number | null, number | null]> = new Map(),
  objects: ReadonlyMap<string, BoardObject> = new Map()
): Change[] {
  const all = new Map<string, Change>(first.map((c) => [c.id, c]));
  for (const c of second) {
    const earlier = all.get(c.id);
    all.set(c.id, { id: c.id, before: earlier ? earlier.before : c.before, after: c.after });
  }
  for (const id of places.keys()) {
    const object = objects.get(id);
    if (object && !all.has(id)) all.set(id, { id, before: object, after: object });
  }
  const joined: Change[] = [];
  for (const { id, before, after } of all.values()) {
    const index = places.get(id);
    if (same(before, after) && !index) continue;
    joined.push(index ? { id, before, after, index } : { id, before, after });
  }
  return joined;
}

/**
 * The same when the second ones left the order alone. Text that finds its size is that simple, and
 * it happens to each of the thousand notes that one import brought, while the camera is moving.
 */
export function amend(first: readonly Change[], second: readonly Change[]): Change[] {
  const later = new Map(second.map((c) => [c.id, c.after]));
  const joined: Change[] = [];
  for (const c of first) {
    const after = later.get(c.id);
    if (after === undefined) joined.push(c);
    else if (c.index || !same(c.before, after)) joined.push({ ...c, after });
    later.delete(c.id);
  }
  return [...joined, ...second.filter((c) => later.has(c.id))];
}
