import type { View } from '../../math/world-types';
import type { Piece } from './model';

/** How long it works before everything else has its turn (ms). */
const SLICE = 6;

interface Job {
  work: Generator<undefined, Piece>;
  done: (piece: Piece) => void;
}

/** Works out what takes long in small slices, one after the other, while the board goes on. */
export class Workshop {
  readonly #jobs = new Map<View, Job>();
  #frame = 0;

  /** Instead of what was being worked out for this view. */
  begin(view: View, work: Job['work'], done: Job['done']): void {
    this.#jobs.set(view, { work, done });
    if (!this.#frame) this.#frame = requestAnimationFrame(this.#go);
  }

  /** Nobody looks at any other views any more. */
  only(views: ReadonlySet<View>): void {
    for (const view of this.#jobs.keys()) if (!views.has(view)) this.#jobs.delete(view);
  }

  stop(): void {
    this.#jobs.clear();
    cancelAnimationFrame(this.#frame);
    this.#frame = 0;
  }

  readonly #go = (): void => {
    const end = performance.now() + SLICE;
    for (const [view, job] of this.#jobs) {
      let step = job.work.next();
      while (!step.done && performance.now() < end) step = job.work.next();
      if (!step.done) break;
      this.#jobs.delete(view);
      job.done(step.value);
      if (performance.now() >= end) break;
    }
    this.#frame = this.#jobs.size ? requestAnimationFrame(this.#go) : 0;
  };
}
