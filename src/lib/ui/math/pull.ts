import { decimalsNeeded, stepped } from './numbers';
import type { Tuner } from './tuning';

/** How far the pointer goes for one step, in CSS pixels. */
const PER_STEP = 6;
/** Less than this is a click. */
const SLOP = 3;

/**
 * A number that follows the pointer: it grows to the right, by steps of its last digit. With shift
 * the steps are ten times smaller, and with control ten times larger.
 */
export class Pull {
  /** It has moved, so this is not a click. */
  far = false;
  /** Where the pointer was last. */
  #x: number;
  /** What is left of the way after the last whole step, in steps. */
  #rest = 0;

  constructor(
    readonly tuner: Tuner,
    x: number,
    /** Digits after the point that the number had, which is how finely it moves. */
    readonly decimals: number,
    readonly nudge = false
  ) {
    this.#x = x;
  }

  /** False when somebody else has changed the line, and nothing is left to hold on to. */
  move(e: Pick<PointerEvent, 'clientX' | 'ctrlKey' | 'metaKey' | 'shiftKey'>): boolean {
    const by = e.clientX - this.#x;
    if (!this.far && Math.abs(by) < SLOP) return true;
    this.far = true;
    this.#x = e.clientX;
    this.#rest += (by / PER_STEP) * (e.ctrlKey || e.metaKey ? 10 : 1);
    const steps = Math.trunc(this.#rest);
    if (steps === 0) return true;
    this.#rest -= steps;
    const decimals = this.decimals + (e.shiftKey ? 1 : 0);
    const value = stepped(this.tuner.value, steps, decimals, this.nudge);
    return this.tuner.set(value, Math.max(decimals, decimalsNeeded(value)));
  }
}
