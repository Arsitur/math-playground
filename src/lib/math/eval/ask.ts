import { shrink } from '../discover';
import { list, type Value } from '../value';
import type { Sweep } from '../world-types';
import type { Entry, Locals } from './entry';
import { spread } from './code';
import { everyMember, sizeOf } from './axis';
import { fitting, nudgesOf, piecesAt } from './nudges';
import { hasFactor } from './place';
import { asNumber, plotted } from './plot';
import type { Info, World } from './world';

/** "What if": the same line, with other values for some of the names in it. */

/** More than this does not fit into the cell of a table. */
const MOST_SHOWN = 200;

/** What a line is worth when these names have these values. Null when that says nothing. */
export function probe(
  world: World,
  { entries }: Info,
  given: Readonly<Record<string, number>>
): Value | null {
  const entry = entries.find((e) => e.role !== 'drive');
  if (!entry) return null;
  world.settle(entry);
  if (entry.error || !entry.bound) return null;
  const { name, params } = entry;
  if (name !== undefined && !params.length && name in given) return given[name];

  const { bound: usual } = entry;
  const names = Object.keys(given).filter(
    (n) => !params.includes(n) && (usual.on.has(n) || usual.needs.has(n))
  );
  const bound = names.length ? world.asking(entry, names) : usual;
  if (!bound) return null;

  const inputs = [...params.map((p, slot) => [p, slot] as const), ...bound.needs];
  const values = inputs.map(([n]) => given[n] ?? valueOf(world, entry, n));
  if (values.some((x) => x === undefined)) return null;
  const slots = inputs.map(([, slot]) => slot);
  if (entry.role === 'sequence' || entry.role === 'relation') return null;
  if (!bound.axes.length) return plotted(world, entry, bound, slots)(...(values as Value[]));

  // still a whole family: show its members, when there are not too many
  if (sizeOf(bound.axes) > MOST_SHOWN) return null;
  const frame: Locals = new Array(bound.size);
  slots.forEach((slot, k) => (frame[slot] = values[k]!));
  return list(Array.from(spread(bound.axes, bound.run, frame, undefined, everyMember)));
}

/** The value a name has on the board, for an input nobody gave. */
function valueOf(world: World, entry: Entry, name: string): Value | undefined {
  const other = world.lookup(name, entry.line);
  if (!other || (other.role !== 'number' && other.role !== 'value')) return undefined;
  world.settle(other);
  return other.error || other.missing.length || other.data ? undefined : other.value;
}

/**
 * What a line does as `dx` goes to zero. Without a name, everything that is a step shrinks at the
 * same pace. Null when there is no step to shrink or no number to follow.
 */
export function sweep(world: World, { entries }: Info, nudge?: string): Sweep | null {
  const entry = entries.find((e) => e.role !== 'drive');
  if (!entry) return null;
  world.settle(entry);
  const { bound, body } = entry;
  if (entry.error || !bound || bound.needs.size || bound.arity) return null;

  const nudges = nudgesOf(world, entry, bound);
  const names = nudge === undefined ? [...nudges.keys()] : [nudge];
  if (!names.length || !names.every((n) => nudges.has(n))) return null;

  if (bound.axes.length) {
    // the pieces themselves only get smaller and more; what settles is what they add up to
    const isPieces = body && bound.axes.some((ax) => hasFactor(body, `d${ax.name}`));
    if (!isPieces) return null;
    const total = world.aside(entry, 'total', () => ({ k: 'show', body: { k: 'big', op: 'sum', body } }));
    if (total.error || !total.bound) return null;
    return settling(world, total, names, nudges);
  }
  return settling(world, entry, names, nudges);
}

function settling(
  world: World,
  entry: Entry,
  names: readonly string[],
  nudges: ReadonlyMap<string, number>
): Sweep | null {
  const free = world.asking(entry, names);
  if (!free) return null;
  const f = plotted(world, entry, free, names.map((n) => free.needs.get(n)!));
  const from = nudges.get(names[0])!;
  // the others keep their proportion to the first
  const step = (n: string, x: number) => (nudges.get(n)! * x) / from;
  const now = asNumber(f(...names.map((n) => step(n, from))));
  if (Number.isNaN(now)) return null;
  const fit = (n: string, x: number) => fitting(world, entry, n, step(n, x));
  const found = shrink(
    (x) => asNumber(f(...names.map((n) => fit(n, x)))),
    from,
    names[0],
    (x) => piecesAt(world, entry, names, x / from)
  );
  // the first row is what is on the board, with whatever is left over at the end
  const [, ...smaller] = found.rows;
  const rows = smaller.map(({ nudge, value }) => ({ nudge: fit(names[0], nudge), value }));
  return { ...found, rows: [{ nudge: from, value: now }, ...rows] };
}

