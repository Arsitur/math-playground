import { isNudge } from '../names';
import type { Bound, Entry } from './entry';
import type { World } from './world';

/** The steps a line depends on, and what happens to it as they shrink. */

/** Every step a line depends on, and how large it is now. */
export function nudgesOf(world: World, entry: Entry, bound: Bound): Map<string, number> {
  const all = new Map<string, number>();
  for (const [name, by] of bound.on) {
    if (!isNudge(name)) continue;
    if (by?.role === 'number') all.set(name, by.num);
    if (by) continue;
    const running = world.lookup(name.slice(1), entry.line);
    if (running?.axis && !running.axis.counting) all.set(name, running.axis.step);
  }
  return all;
}

const runs = (world: World, entry: Entry, nudge: string) =>
  world.lookup(nudge.slice(1), entry.line)?.axis;

/** How many pieces there would be with every step this much smaller. */
export function piecesAt(world: World, entry: Entry, names: Iterable<string>, part: number): number {
  let most = 1;
  for (const name of names) most = Math.max(most, (runs(world, entry, name)?.n ?? 1) / part);
  return most;
}

/**
 * The step closest to this one that cuts the interval into a whole number of pieces. Otherwise what
 * is left over at the end jumps around while the pieces shrink, and hides where the sum is heading.
 */
export function fitting(world: World, entry: Entry, name: string, step: number): number {
  const axis = runs(world, entry, name);
  if (!axis || axis.counting || !step) return step;
  const length = Math.abs(axis.to - axis.from);
  const pieces = Math.max(1, Math.round(length / Math.abs(step)));
  return length ? (Math.sign(step) * length) / pieces : step;
}
