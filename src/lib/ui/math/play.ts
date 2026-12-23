import { atPlace, decimalsNeeded, placeOnSlider, type Range } from './numbers';

/** Something that changes a number over time. Null: it has arrived. */
export type Motion = (elapsed: number) => number | null;

/** From one end of a slider to the other and back (ms). */
const THERE = 4000;
const REST = 350;

/** Back and forth between the ends of a slider, starting from where the number is. */
export function bounce(value: number, range: Range, name?: string): Motion {
  const start = placeOnSlider(value, range, name) * THERE;
  const round = 2 * (THERE + REST);
  return (elapsed) => {
    const at = (start + elapsed) % round;
    const place =
      at < THERE ? at / THERE : at < THERE + REST ? 1 : Math.max(0, 1 - (at - THERE - REST) / THERE);
    return atPlace(place, range, name);
  };
}

/** Time to look at one step (ms). */
const STEP = 700;
const HALVINGS = 12;

/**
 * Half as far from where it is going with every step, so that each step cuts every piece in two.
 * Towards infinity it doubles instead. Exact halves: 0.1 over 3 stays a whole number of pieces.
 */
export function approach(from: number, to: number): Motion {
  return (elapsed) => {
    const step = Math.floor(elapsed / STEP);
    if (step > HALVINGS) return null;
    if (!Number.isFinite(to)) return from * 2 ** step;
    const value = to + (from - to) / 2 ** step;
    return decimalsNeeded(value) > 15 ? null : value;
  };
}

/** A step that takes longer than this to show is as far as this computer goes (ms). */
const TOO_SLOW = 600;

/** Runs a motion, one value per frame at most, until it arrives or is stopped. */
export class Player {
  #frame = 0;
  #since = 0;
  #before = 0;
  #last: number | undefined;
  #fresh = false;

  constructor(
    readonly motion: Motion,
    /** Takes a new value. False stops it. */
    readonly show: (value: number) => boolean,
    /** It arrived, or was refused. Not called by `stop`. */
    readonly done: () => void
  ) {
    this.#frame = requestAnimationFrame((now) => {
      this.#since = this.#before = now;
      this.#step(now);
    });
  }

  stop(): void {
    cancelAnimationFrame(this.#frame);
  }

  #step(now: number): void {
    // smaller and smaller pieces are more and more of them
    const slow = this.#fresh && now - this.#before > TOO_SLOW;
    const value = slow ? null : this.motion(now - this.#since);
    this.#before = now;
    this.#fresh = value !== this.#last;
    if (value === null || (this.#fresh && !this.show(value))) {
      this.done();
      return;
    }
    this.#last = value;
    this.#frame = requestAnimationFrame((time) => this.#step(time));
  }
}
