import type { Component } from 'svelte';

/** A way to look at a line of math: an icon next to it, and what a click on that does. */
export interface Sight {
  id: string;
  /** What a click does: "On a plane". */
  label: string;
  icon: Component<{ size?: number | string; strokeWidth?: number | string }>;
  /** Shows the line on the board, next to where it is written. */
  show(line: string): void;
}

/**
 * How lines can be looked at is not up to the line: whoever knows how to show things (a plane, a
 * space, a table) is found here. As long as nobody is, nothing is offered.
 */
class See {
  /** The ways that make sense for a line, the best one first. */
  ways = $state.raw<(line: string) => readonly Sight[]>(() => []);
}

export const see = new See();
