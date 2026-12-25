import { shrink } from '../discover';
import { list, MathError, type Value } from '../value';
import type { Sweep } from '../world-types';
import type { Entry, Locals } from './entry';
import { spread } from './code';
import { everyMember, sizeOf } from './axis';
import { holdsWith } from './claims';
import { fitting, nudgesOf, piecesAt } from './nudges';
import { hasFactor } from './place';
import { asNumber, plotted } from './plot';
import type { Info, World } from './world';

/** "What if": the same line, with other values for some of the names in it. */

/** More than this does not fit into the cell of a table. */
const MOST_SHOWN = 200;

/** A line as a function of some names, in the order in which they were asked for. */
export type Asked = (...at: number[]) => Value;

/** There is no function yet: something it is made of takes longer than there was time for. */
export type Later = 'later';

/** What a line is worth when these names have these values. Null when that says nothing. */
export const probe = (
  world: World,
  info: Info,
  given: Readonly<Record<string, number>>
): Value | null => ask(world, info, Object.keys(given))?.(...Object.values(given)) ?? null;

/**
 * A line as a function of these names. Null when others are missing. What an equation says is
 * whether it holds.
 */
export function ask(world: World, { entries }: Info, asked: readonly string[]): Asked | null {
  const entry = entries.find((e) => e.role !== 'drive');
  if (!entry) return null;
  world.settle(entry);
  if (entry.error || !entry.bound) return null;
  const { name, params } = entry;
  const itself = params.length || name === undefined ? -1 : asked.indexOf(name);
  if (itself >= 0) return (...at) => at[itself];
  if (entry.role === 'sequence' || entry.role === 'relation') return null;

  const { bound: usual } = entry;
  const names = asked.filter((n) => !params.includes(n) && (usual.on.has(n) || usual.needs.has(n)));
  const bound = names.length ? world.asking(entry, names) : usual;
  if (!bound) return null;

  const inputs = [...params.map((p, slot) => [p, slot] as const), ...bound.needs];
  const slots = inputs.map(([, slot]) => slot);
  /** Where each input comes from: what was asked, or the board. */
  const from = inputs.map(([n]) => {
    const k = asked.indexOf(n);
    if (k >= 0) return (at: readonly number[]): Value | undefined => at[k];
    const value = valueOf(world, entry, n);
    return () => value;
  });
  if (from.some((read, k) => !asked.includes(inputs[k][0]) && read([]) === undefined)) return null;
  if (entry.role !== 'claim' && !bound.axes.length) {
    const f = plotted(world, entry, bound, slots);
    return (...at) => f(...from.map((read) => read(at)!));
  }

  // still a whole family: show its members, when there are not too many
  if (entry.role !== 'claim' && sizeOf(bound.axes) > MOST_SHOWN) return null;
  return (...at) => {
    const frame: Locals = new Array(bound.size);
    slots.forEach((slot, k) => (frame[slot] = from[k](at)!));
    try {
      if (entry.role === 'claim') return holdsWith(bound, frame);
      return list(Array.from(spread(bound.axes, bound.run, frame, undefined, everyMember)));
    } catch (e) {
      if (e instanceof MathError) return NaN;
      throw e;
    }
  };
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

