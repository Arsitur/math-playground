/**
 * How exactly areas have to be known. For an answer, all digits count. In a picture nobody sees the
 * ninth one, and doing without makes the difference between a curve that follows the pointer and
 * one that takes seconds: when an area is made of areas, both of them get by with less.
 */

import { TooMany } from '../../value';
import { unwatched } from '../choices';

/** As a part of everything that was added up. About where rounding begins. */
const FINE = 2e-14;
const ROUGH = 1e-10;
/** An area inside another one has to be better than that, or it looks like noise from there. */
const INSIDE = 1 / 64;

/** The one that all the others are inside of. */
export interface Outermost {
  /** Short cuts that do not do for what is inside of it. */
  readonly unfit: Set<unknown>;
  /** Why it could not be found, although there may be one. */
  refusal?: TooMany;
}

interface Work {
  room: number;
  /** How many areas are being worked out inside each other. */
  depth: number;
  /** Whoever asks compares values at places that are nearly the same. */
  isClose?: boolean;
  outermost?: Outermost;
}

let now: Work = { room: FINE, depth: 0 };

function using<T>(next: Work, run: () => T): T {
  const before = now;
  now = next;
  try {
    return run();
  } finally {
    now = before;
  }
}

/** For everything that is only looked at. */
export const roughly = <T>(run: () => T): T => using({ ...now, room: ROUGH }, run);

export const isRough = (): boolean => now.room >= ROUGH;

/** For whoever compares numbers that are nearly the same. */
export const precisely = <T>(run: () => T): T => (now.room === FINE ? run() : using({ ...now, room: FINE }, run));

/** The same for slopes and limits, which ask for hundreds of values in one place. */
export function closely<T>(run: () => T): T {
  approached++;
  return using({ ...now, room: FINE, isClose: true }, run);
}

let approached = 0;
/**
 * Goes up with every limit, slope, area and endless sum. Those come closer and closer to a number,
 * and the last digits of what they say are not to be trusted.
 */
export const timesApproached = (): number => approached;

/** For whoever follows something without an end. */
export function approaching<T>(run: () => T): T {
  approached++;
  return precisely(run);
}

export const isClose = (): boolean => now.isClose === true;

/** For what is kept. It has nothing to do with whoever happens to be the first to ask for it. */
export const alone = <T>(run: () => T): T => using({ room: FINE, depth: 0 }, () => unwatched(run));

/** Works out an area, and says how far off it may be. */
export const measuring = <T>(run: (room: number) => T): T => {
  const { room, depth } = now;
  return using({ ...now, room: Math.max(FINE, room * INSIDE), depth: depth + 1 }, () => run(room));
};

/** Whether the area that is being worked out is a value of another one's function. */
export const isInside = (): boolean => now.depth > 1;

export const outermost = (): Outermost | undefined => now.outermost;

/** A short cut was wrong, and so may be everything that was worked out with it. */
class Unfit extends Error {}

let doubts = 0;
/** Goes up when values that were worked out before may be wrong. */
export const timesDoubted = (): number => doubts;

/** Does without this short cut from now on, and begins again with the outermost area. */
export function doubt(cut: unknown): never {
  now.outermost?.unfit.add(cut);
  doubts++;
  throw new Unfit();
}

/** Works out an area that is not inside of any other. NaN when there is none. */
export function begin(run: () => number): number {
  approached++;
  const outermost: Outermost = { unfit: new Set() };
  for (;;) {
    try {
      const value = using({ ...now, outermost }, run);
      if (Number.isNaN(value) && outermost.refusal) throw outermost.refusal;
      return value;
    } catch (e) {
      if (!(e instanceof Unfit)) throw e;
    }
  }
}

/** There may well be an area, but nobody can find it for this reason. */
export function refuse(why: string): void {
  if (now.outermost) now.outermost.refusal ??= new TooMany(why);
}
