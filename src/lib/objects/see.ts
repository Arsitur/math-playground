import type { Component } from 'svelte';
import { see } from '../ui/math/see.svelte';

/** A way to look at a line of math: on a plane, in space, as a table … */
export interface Way {
  id: string;
  /** What a click does: "On a plane". */
  label: string;
  icon: Component<{ size?: number | string; strokeWidth?: number | string }>;
  /**
   * How well it suits a line: 0 when there is nothing to see, 1 when it can be done, 2 when it is
   * what most people would mean. Must be quick, it is asked whenever a pointer passes by.
   */
  rank(line: string): 0 | 1 | 2;
  /** Shows the line on the board, next to where it is written. */
  show(line: string): void;
}

const ways = new Map<string, Way>();

/** Offers another way to look at lines. Called once by each kind of object that can show them. */
export const registerWay = (way: Way): void => void ways.set(way.id, way);

/** The ways that make sense for a line, the best one first. */
export const waysFor = (line: string): Way[] =>
  [...ways.values()]
    .map((way) => ({ way, rank: way.rank(line) }))
    .filter(({ rank }) => rank > 0)
    .sort((a, b) => b.rank - a.rank)
    .map(({ way }) => way);

see.it = (line) => waysFor(line)[0]?.show(line);
