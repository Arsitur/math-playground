import { MathError } from './value';

/**
 * A short line can ask for more than anybody would wait for: how the slope of an area changes in
 * each of ten directions. So whoever starts some work says how long it may take, and what is done
 * over and over on the way looks at the clock.
 *
 * On the way out some see a problem as "not defined here" and go on without. What they end up with
 * says nothing, so work that ran out of time never has a result, whatever it returns.
 */
export class TooLong extends MathError {
  constructor() {
    super('This takes too long to work out.');
  }
}

interface Deadline {
  readonly end: number;
  /** The one it is a part of, unless it has time of its own. */
  readonly outer: Deadline | undefined;
  isMissed: boolean;
}

let current: Deadline | undefined;

/** Runs with at most `ms` milliseconds, out of what the caller has left. Throws `TooLong`. */
export function within<T>(ms: number, run: () => T): T {
  return until(Math.min(current?.end ?? Infinity, performance.now() + ms), current, run);
}

/**
 * The same with time of its own, however little the caller has left: for what is kept and used by
 * others as well, who should not find it half done.
 */
export function afresh<T>(ms: number, run: () => T): T {
  return until(performance.now() + ms, undefined, run);
}

/** Something that is nice to have: `otherwise` when it takes longer than `ms`. */
export function ifQuick<T, U>(ms: number, run: () => T, otherwise: () => U): T | U {
  try {
    return within(ms, run);
  } catch (e) {
    if (e instanceof TooLong) return otherwise();
    throw e;
  }
}

/**
 * Somebody does something, and this can wait. That is no problem of the math: whoever goes on
 * without what is not defined must not go on without this.
 */
export class Disturbed extends Error {}

/** How often anybody looks whether it is disturbed (ms). */
const OFTEN = 8;
let watch: { readonly isDisturbed: () => boolean; next: number } | undefined;

/** Runs something that can wait. As soon as it `isDisturbed` it stops in the middle, with `Disturbed`. */
export function undisturbed<T>(isDisturbed: () => boolean, run: () => T): T {
  const before = watch;
  watch = { isDisturbed, next: performance.now() + OFTEN };
  try {
    return run();
  } finally {
    watch = before;
  }
}

/** Looks at the clock. For everything that goes through many values. */
export function beat(): void {
  if (!current && !watch) return;
  const now = performance.now();
  if (current && now > current.end) {
    // whoever goes on without this may be too late as well, and not look at the clock again
    for (let late: Deadline | undefined = current; late; late = late.outer) late.isMissed ||= now > late.end;
    throw new TooLong();
  }
  if (!watch || now < watch.next) return;
  watch.next = now + OFTEN;
  if (watch.isDisturbed()) throw new Disturbed();
}

/** So many small steps take far less than a millisecond, as a rule. */
const STRETCH = 1024;
let steps = 0;

/** The same for steps so small that looking after each would take longer than the step. */
export function tick(more = 1): void {
  steps += more;
  if (steps < STRETCH) return;
  steps = 0;
  beat();
}

function until<T>(end: number, outer: Deadline | undefined, run: () => T): T {
  const before = current;
  const own: Deadline = { end, outer, isMissed: false };
  current = own;
  try {
    const result = run();
    if (own.isMissed) throw new TooLong();
    return result;
  } finally {
    current = before;
  }
}
