/**
 * "See it" on a line of math. What happens then is not up to the line: whoever knows how to show
 * things (a plane, a space, a table) puts a function here. Without one, nothing is offered.
 */
class See {
  /** Shows a line. `from` is the element it was asked from, to put the picture next to it. */
  it = $state.raw<((line: string, from: Element) => void) | null>(null);
}

export const see = new See();
