import { atPlace, decimalsNeeded, placeOnSlider, rounder, roundTo, type Range } from './numbers';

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
/** So often every piece is cut exactly in two. After that they are too thin to see it happen. */
const HALVINGS = 4;
/** The rest of the way goes over 0.02, 0.01, 0.005 …, so that a number to read is left behind. */
const ROUND = 8;

/**
 * About half as far from where it is going with every step, until it is exactly `near`. Towards
 * infinity it doubles instead.
 */
export function approach(from: number, to: number, near = 0): Motion {
  const far = Number.isFinite(to) ? from - to : 1 / from;
  const sizes = [Math.abs(far)];
  const steps = near > 0 ? 40 : HALVINGS + ROUND;
  for (let i = 0; i < steps && sizes[i] > near; i++) {
    const next = i < HALVINGS ? sizes[i] / 2 : rounder(sizes[i]);
    sizes.push(Math.max(next, near));
  }
  return (elapsed) => {
    const size = sizes[Math.floor(elapsed / STEP)];
    if (!size) return null;
    if (!Number.isFinite(to)) return roundTo(Math.sign(far) / size, 9);
    const value = to + Math.sign(far) * size;
    const places = Math.max(decimalsNeeded(to), decimalsNeeded(size));
    // π/2 has no last digit: enough of them to see how close it is
    const enough = places > 15 ? Math.max(0, Math.ceil(-Math.log10(size))) + 2 : places;
    return enough > 15 ? null : roundTo(value, enough);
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
