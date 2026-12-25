/** Something that is done bit by bit, most of the time a drawing: see `Draft`. */
export interface Errand {
  readonly state: 'open' | 'done' | 'stopped';
  /** It goes on when nobody does anything: before that it would hold up the page. */
  readonly waits: boolean;
  /** How long the smallest step takes (ms). */
  readonly pace: number;
  /** Those with the least go first. */
  readonly passes: number;
  /** Goes on for so many milliseconds. True when there is something new to see or to say. */
  work(ms: number, inHurry?: boolean): boolean;
}

/** Goes up every time the page has gone on. */
let round = 0;
let isCounting = false;

/** What some things together may take in one go before the page has to go on. */
export class Share {
  #left = 0;
  #round = -1;

  /**
   * Runs something that may take what is left of `most` milliseconds: less when others were here
   * first.
   */
  run<T>(most: number, run: (ms: number) => T): T {
    if (!isCounting) {
      isCounting = true;
      setTimeout(() => {
        isCounting = false;
        round++;
      });
    }
    if (this.#round !== round) [this.#round, this.#left] = [round, most];
    const start = performance.now();
    try {
      return run(this.#left);
    } finally {
      this.#left -= performance.now() - start;
    }
  }
}

/** For all objects together (ms). */
const AT_ONCE = 150;
const share = new Share();

/** Runs something that may take so many milliseconds, or less when others were here first. */
export const atOnce = <T>(most: number, run: (ms: number) => T): T =>
  share.run(AT_ONCE, (left) => run(Math.min(most, left)));

/** How long drawing goes on in every frame (ms), while somebody does something, and else. */
const SLICE = 8;
const LONG_SLICE = 28;
/** Nobody does anything any more (ms). */
const CALM = 300;
/** Longer than this between two frames can be felt (ms). */
const A_FRAME = 16;

/** Then, what holds up the page for longer than a frame leaves it alone for so many times as long. */
const REST = 3;
/** And what takes this long for a single value has to wait (ms). */
export const SLOW = 24;

let touched = -Infinity;
const touch = (): void => {
  touched = performance.now();
};
if (typeof window !== 'undefined') {
  for (const type of ['pointermove', 'pointerdown', 'touchmove', 'wheel', 'keydown']) {
    window.addEventListener(type, touch, { passive: true, capture: true });
  }
}

/** Draws what takes long: a little of it in every frame, while the board goes on. */
class Easel {
  readonly #drafts = new Map<Errand, () => void>();
  #frame = 0;
  /** The page is left alone until then. */
  #rest = 0;

  /**
   * Goes on with a draft until nothing is left to do. `tell` is called when there is something
   * new. When something `moves` the page has to keep up with it.
   */
  begin(draft: Errand, tell: () => void, moves: boolean): void {
    if (moves) touch();
    this.#drafts.set(draft, tell);
    this.#frame ||= requestAnimationFrame(this.#go);
  }

  drop(draft: Errand): void {
    this.#drafts.delete(draft);
  }

  /** The one that has got the least so far: something to see of everything comes first. */
  #next(isCalm: boolean): Errand | undefined {
    let first: Errand | undefined;
    for (const draft of this.#drafts.keys()) {
      if (!isCalm && (draft.waits || draft.pace > SLOW)) continue;
      if (!first || draft.passes < first.passes) first = draft;
    }
    return first;
  }

  readonly #go = (): void => {
    const start = performance.now();
    const isCalm = start - touched > CALM;
    const news = new Set<() => void>();
    if (isCalm || start >= this.#rest) {
      const end = start + (isCalm ? LONG_SLICE : SLICE);
      for (let now = start; now < end; now = performance.now()) {
        const draft = this.#next(isCalm);
        if (!draft) break;
        const tell = this.#drafts.get(draft)!;
        // the others have their turn too
        this.#drafts.delete(draft);
        try {
          if (draft.work(end - now, !isCalm)) news.add(tell);
        } catch (e) {
          // it has stopped: that is no reason for the others to wait
          console.error(e);
          news.add(tell);
        }
        if (draft.state === 'open') this.#drafts.set(draft, tell);
      }
      const now = performance.now();
      this.#rest = now - start > 2 * A_FRAME ? now + REST * (now - start) : 0;
    }
    this.#frame = this.#drafts.size ? requestAnimationFrame(this.#go) : 0;
    for (const tell of news) tell();
  };
}

export const easel = new Easel();
