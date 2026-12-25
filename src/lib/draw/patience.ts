import { afresh, Disturbed, TooLong, undisturbed } from '../math/clock';
import { roughly } from '../math/num/calculus';
import { isInputPending } from './input';

/** Nobody waits longer than this for a single value of a picture (ms). */
const SLOWEST = 400;
/** And not even that long while the page has to keep up with somebody, or for who points at it. */
const HURRY = 40;
const POINTING = 100;
/** After so many that took longer, the others may only take so many times as long as those before. */
const PATIENT = 3;
const TIMES = 10;
const LEAST = 20;
/** When there is no value at all after so many, there will not be any. */
const HOPELESS = 12;

/**
 * Thrown when the time is over for now, when it needs more than there is as long as somebody does
 * something, or when there is no hope. Only a draft ever sees them.
 */
export const LATER = Symbol('later');
export const CALM = Symbol('calm');
export const NEVER = Symbol('never');
/** What is known about a place where working it out took too long, always or only in a hurry. */
export const LOST = Symbol('lost');
export const HURRIED = Symbol('hurried');

/** A bit of time for somebody who draws. */
export class Turn {
  /** How many values took too long, and how many of them only because of the hurry. */
  lost = 0;
  hurried = 0;
  /** How many were worked out, and how long that took in all (ms). */
  count = 0;
  time = 0;
  #end = 0;

  constructor(
    /** How long new values may take (ms). */
    readonly ms: number,
    /** The page has to keep up with somebody. */
    readonly inHurry: boolean,
    /** Something moves: this picture is only for now. */
    readonly quick: boolean,
    /** Nothing may stop it in the middle of a value: somebody waits for it, or it cannot begin again. */
    readonly isAwaited = false
  ) {}

  /** Only what is new counts: to go through what is known can take as long as there is time. */
  begin(now: number): void {
    this.#end ||= now + this.ms;
    if (now >= this.#end) throw LATER;
  }
}

let turn: Turn | undefined;

/** Whose turn it is, if somebody draws. Others only want to know something, like who points at it. */
export const turnNow = (): Turn | undefined => turn;

/** Everything in it that asks a function has to be done with it before this turn is over. */
export function during<T>(own: Turn, run: () => T): T {
  const before = turn;
  turn = own;
  try {
    return run();
  } finally {
    turn = before;
  }
}

/** Waits for the values of one function, but not forever. */
export class Patience {
  #count = 0;
  #time = 0;
  #lost = 0;

  constructor(
    /** Nobody waits longer than this for a single one (ms). */
    private readonly slowest = SLOWEST,
    /** How exactly they are worked out. */
    private readonly how: <T>(find: () => T) => T = roughly
  ) {}

  /** How long one value takes (ms). */
  get pace(): number {
    return this.#count ? this.#time / this.#count : 0;
  }

  /** One value, or why there is none. */
  wait<T>(find: () => T): T | typeof LOST | typeof HURRIED {
    const start = performance.now();
    turn?.begin(start);
    const value = this.#find(find);
    if (value === LOST) this.#lost++;
    else if (value !== HURRIED) {
      const time = performance.now() - start;
      this.#time += time;
      this.#count++;
      if (turn) {
        turn.time += time;
        turn.count++;
      }
    }
    return value;
  }

  /** Somebody goes on without a value that took too long. */
  missed(value: typeof LOST | typeof HURRIED): void {
    if (!turn) return;
    turn.lost++;
    if (value === HURRIED && ++turn.hurried >= PATIENT) throw CALM;
    if (!this.#count && this.#lost >= HOPELESS) throw NEVER;
  }

  #find<T>(find: () => T): T | typeof LOST | typeof HURRIED {
    const { slowest, how } = this;
    const usual = this.#lost < PATIENT ? slowest : Math.min(slowest, Math.max(LEAST, TIMES * this.pace));
    const ms = Math.min(usual, !turn ? POINTING : turn.inHurry ? HURRY : slowest);
    const work = () => afresh(ms, () => how(find));
    try {
      return turn && !turn.inHurry && !turn.isAwaited ? undisturbed(isInputPending, work) : work();
    } catch (e) {
      if (e instanceof Disturbed) throw CALM;
      if (!(e instanceof TooLong)) throw e;
      if (ms === usual) return LOST;
      if (turn && !turn.quick) throw CALM;
      return HURRIED;
    }
  }
}

/** Longer than this between two frames can be felt (ms). */
const A_FRAME = 16;

/** Answers somebody who points at something, but not more often than the page can take. */
export class Breath {
  #free = 0;

  ask<T>(run: () => T, otherwise: () => T): T {
    const start = performance.now();
    if (start < this.#free) return otherwise();
    const answer = run();
    const end = performance.now();
    if (end - start > A_FRAME) this.#free = end + (end - start);
    return answer;
  }
}
