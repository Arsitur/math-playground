import type { BoardObject } from './types';

/** What happened to one object. */
export interface Change {
  id: string;
  /** Null when it was made in this change. */
  before: BoardObject | null;
  /** Null when it was deleted. */
  after: BoardObject | null;
  /** Place in the order, back to front, before and after. Only when its place changed. */
  index?: [before: number | null, after: number | null];
}

/** The objects of a board at one moment. */
export interface Snapshot {
  objects: ReadonlyMap<string, BoardObject>;
  /** Back to front. */
  order: readonly string[];
}

type Bag = Record<string, unknown>;

/** Same keys with the very same values. Objects are immutable, so that is enough to compare them. */
export function same(a: BoardObject | null, b: BoardObject | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const x = a as unknown as Bag;
  const y = b as unknown as Bag;
  const keys = Object.keys(x);
  if (keys.length !== Object.keys(y).length) return false;
  return keys.every((k) => k in y && Object.is(x[k], y[k]));
}

/** Equal all the way down, for objects that were read from a file or from the database. */
export function sameDeep(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((k) => Object.hasOwn(b, k) && sameDeep((a as Bag)[k], (b as Bag)[k]));
}

/** A copy with some keys replaced. A key set to `undefined` is taken out, as it would be in JSON. */
export function patched<T extends BoardObject>(object: T, patch: object): T {
  const next = { ...object } as unknown as Bag;
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) delete next[key];
    else next[key] = value;
  }
  return next as unknown as T;
}

/**
 * Takes `object` from what it was `from` to what it was `to`, touching only the keys in which
 * these two differ, so that anything else that happened to it in the meantime stays.
 */
export function shifted(object: BoardObject, from: BoardObject, to: BoardObject): BoardObject {
  const a = from as unknown as Bag;
  const b = to as unknown as Bag;
  const patch: Bag = {};
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (!Object.is(a[key], b[key])) patch[key] = b[key];
  }
  const next = patched(object, patch);
  return same(next, to) ? to : next;
}

/**
 * Which objects changed place between two orders, as `[index before, index after]`. The ones left
 * out keep their places relative to each other, which is what makes `reorder` exact.
 */
export function orderDiff(
  before: readonly string[],
  after: readonly string[]
): Map<string, [number | null, number | null]> {
  const moved = new Map<string, [number | null, number | null]>();
  if (before === after) return moved;

  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let endA = before.length;
  let endB = after.length;
  while (endA > start && endB > start && before[endA - 1] === after[endB - 1]) {
    endA--;
    endB--;
  }

  const placeAfter = new Map<string, number>();
  for (let i = start; i < endB; i++) placeAfter.set(after[i], i);
  const stayed: { id: string; from: number; to: number }[] = [];
  for (let i = start; i < endA; i++) {
    const to = placeAfter.get(before[i]);
    if (to === undefined) moved.set(before[i], [i, null]);
    else stayed.push({ id: before[i], from: i, to });
    placeAfter.delete(before[i]);
  }
  for (const [id, to] of placeAfter) moved.set(id, [null, to]);

  // of the ones in both, the longest run that is still in the same relative order has not moved
  const still = longestRise(stayed.map((s) => s.to));
  stayed.forEach((s, i) => {
    if (!still.has(i)) moved.set(s.id, [s.from, s.to]);
  });
  return moved;
}

/** Indices of a longest increasing subsequence. */
function longestRise(values: readonly number[]): Set<number> {
  const tails: number[] = [];
  const previous = new Array<number>(values.length);
  values.forEach((v, i) => {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (values[tails[mid]] < v) low = mid + 1;
      else high = mid;
    }
    previous[i] = low > 0 ? tails[low - 1] : -1;
    tails[low] = i;
  });
  const rise = new Set<number>();
  for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = previous[i]) rise.add(i);
  return rise;
}

/** Applies the places of `changes` to an order; `side` 1 goes forward, 0 goes back. */
export function reorder(
  order: readonly string[],
  changes: readonly Change[],
  side: 0 | 1
): readonly string[] {
  const placed = changes.filter((c) => c.index);
  if (placed.length === 0) return order;
  const gone = new Set(placed.map((c) => c.id));
  const rest = order.filter((id) => !gone.has(id));
  const coming = placed
    .filter((c) => c.index![side] !== null)
    .sort((a, b) => a.index![side]! - b.index![side]!);

  const next: string[] = [];
  let r = 0;
  for (const c of coming) {
    while (next.length < c.index![side]! && r < rest.length) next.push(rest[r++]);
    next.push(c.id);
  }
  while (r < rest.length) next.push(rest[r++]);
  return next;
}

/** Applies whole changes to a plain map of objects and returns the new order. */
export function replay(
  objects: Map<string, BoardObject>,
  order: readonly string[],
  changes: readonly Change[],
  side: 0 | 1 = 1
): readonly string[] {
  for (const c of changes) {
    const object = side ? c.after : c.before;
    if (object) objects.set(c.id, object);
    else objects.delete(c.id);
  }
  return reorder(order, changes, side);
}
