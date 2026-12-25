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
  isMissed: boolean;
}

let current: Deadline | undefined;

/** Runs with at most `ms` milliseconds, out of what the caller has left. Throws `TooLong`. */
export function within<T>(ms: number, run: () => T): T {
  return until(Math.min(current?.end ?? Infinity, performance.now() + ms), run);
}

/**
 * The same with time of its own, however little the caller has left: for what is kept and used by
 * others as well, who should not find it half done.
 */
export function afresh<T>(ms: number, run: () => T): T {
  return until(performance.now() + ms, run);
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

/** Looks at the clock. For everything that goes through many values. */
export function beat(): void {
  if (!current || performance.now() <= current.end) return;
  current.isMissed = true;
  throw new TooLong();
}

function until<T>(end: number, run: () => T): T {
  const before = current;
  const own: Deadline = { end, isMissed: false };
  current = own;
  try {
    const result = run();
    if (own.isMissed) throw new TooLong();
    return result;
  } finally {
    current = before;
  }
}
