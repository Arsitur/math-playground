import type { Draft, Wanted } from '../draw/draft';

/** Something that is drawn bit by bit, whatever it is. */
type AnyDraft = Pick<Draft<Wanted, unknown>, 'state' | 'waits' | 'pace' | 'passes' | 'work'>;

/** What all objects together may take in one go before the page has to go on (ms). */
const AT_ONCE = 150;
let left = AT_ONCE;
let isCounting = false;

/** Runs something that may take so many milliseconds, or less when others were here first. */
export function atOnce<T>(most: number, run: (ms: number) => T): T {
  if (!isCounting) {
    isCounting = true;
    setTimeout(() => {
      left = AT_ONCE;
      isCounting = false;
    });
  }
  const start = performance.now();
  try {
    return run(Math.min(most, left));
  } finally {
    left -= performance.now() - start;
  }
}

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
  readonly #drafts = new Map<AnyDraft, () => void>();
  #frame = 0;
  /** The page is left alone until then. */
  #rest = 0;

  /**
   * Goes on with a draft until nothing is left to do. `tell` is called when there is something
   * new. When something `moves` the page has to keep up with it.
   */
  begin(draft: AnyDraft, tell: () => void, moves: boolean): void {
    if (moves) touch();
    this.#drafts.set(draft, tell);
    this.#frame ||= requestAnimationFrame(this.#go);
  }

  drop(draft: AnyDraft): void {
    this.#drafts.delete(draft);
  }

  /** The one that has got the least so far: something to see of everything comes first. */
  #next(isCalm: boolean): AnyDraft | undefined {
    let first: AnyDraft | undefined;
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
