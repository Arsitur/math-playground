import { live } from '../board/current.svelte';
import { see, type Sight } from '../ui/math/see.svelte';

/** A way to look at a line of math that some kind of object offers: on a plane, as a table … */
export interface Way extends Sight {
  /**
   * How well it suits a line: 0 when there is nothing to see, 1 when it can be done, 2 when it is
   * what most people would mean. Must be quick, it is asked whenever a pointer passes by.
   */
  rank(line: string): 0 | 1 | 2;
}

const ways = new Map<string, Way>();

/** Offers another way to look at lines. Called once by each kind of object that can show them. */
export const registerWay = (way: Way): void =>
  // what it will be like depends on the line, so it has to be known
  void ways.set(way.id, { ...way, show: (line) => live.patiently(() => way.show(line)) });

/** The ways that make sense for a line, the best one first. */
export const waysFor = (line: string): Way[] =>
  [...ways.values()]
    .map((way) => ({ way, rank: way.rank(line) }))
    .filter(({ rank }) => rank > 0)
    .sort((a, b) => b.rank - a.rank)
    .map(({ way }) => way);

see.ways = waysFor;
