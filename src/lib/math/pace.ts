/** Something that took too long gets another try after so many times as long, and then twice that … */
const REST = 8;

/**
 * How long something takes, for whoever has little time. What was too slow is not tried again and
 * again. But it may have been the computer that was busy, or there is less to do by now, so every
 * once in a while it is.
 */
export class Pace {
  #ms = 0;
  #misses = 0;
  #free = 0;

  /** Whether it is worth a try when it may take so many milliseconds. */
  fits(ms: number): boolean {
    return this.#ms <= ms || performance.now() >= this.#free;
  }

  /** It was worked out, in so many milliseconds. */
  took(ms: number): void {
    this.#ms = ms;
    this.#misses = 0;
    this.#free = performance.now() + REST * ms;
  }

  /** It was not finished after so many milliseconds. */
  missed(ms: number): void {
    this.#ms = Math.max(this.#ms, ms);
    this.#free = performance.now() + REST * ms * 2 ** this.#misses++;
  }
}
