import type { Point } from '../board/types';

/** What the wheel does to something that somebody is inside of. */
export interface Wheeled {
  /** Shows more or less of it around a place. `by` is a logarithm: positive shows more. */
  zoom(by: number, at: Point): void;
  /** Two fingers went over a trackpad, in CSS pixels. */
  slide(dx: number, dy: number, at: Point): void;
  /** It has come to rest: everything since it began is one step. */
  rest(): void;
}

/** The wheel has come to rest when nothing was heard of it for this long (ms). */
const REST = 260;
/** Of the zoom that is still owed, how much is paid out in one frame. */
const SHARE = 0.32;

/** A mouse wheel turns in steps and zooms smoothly; two fingers on a trackpad move what is seen. */
export class Wheel {
  readonly #on: Wheeled;
  #rest: ReturnType<typeof setTimeout> | undefined;
  #owed = { zoom: 0, at: { x: 0, y: 0 } };
  #frame = 0;

  constructor(on: Wheeled) {
    this.#on = on;
  }

  turn(e: WheelEvent, at: Point): void {
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    const [dx, dy] = [e.deltaX * unit, e.deltaY * unit];
    const isCoarse = e.deltaMode !== 0 || (Math.abs(dy) >= 60 && dx === 0);
    if (isCoarse) {
      this.#owed.zoom += Math.min(Math.max(dy, -140), 140) * 0.0021;
      this.#owed.at = at;
      if (!this.#frame) this.#frame = requestAnimationFrame(this.#glide);
    } else if (e.ctrlKey || e.metaKey) this.#on.zoom(dy * 0.01, at);
    else this.#on.slide(dx, dy, at);
    this.#wait();
  }

  /** What is still owed is forgotten: something else has begun, or nobody is there any more. */
  stop(): void {
    cancelAnimationFrame(this.#frame);
    clearTimeout(this.#rest);
    this.#frame = 0;
    this.#owed.zoom = 0;
  }

  readonly #glide = (): void => {
    const part = this.#owed.zoom * SHARE;
    this.#owed.zoom -= part;
    const isDone = Math.abs(this.#owed.zoom) < 0.002;
    if (isDone) this.#owed.zoom = 0;
    this.#frame = isDone ? 0 : requestAnimationFrame(this.#glide);
    this.#on.zoom(part, this.#owed.at);
  };

  #wait(): void {
    clearTimeout(this.#rest);
    // on a slow computer it still glides when this time is over
    this.#rest = setTimeout(() => (this.#frame ? this.#wait() : this.#on.rest()), REST);
  }
}
