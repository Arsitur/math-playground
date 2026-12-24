/**
 * When a style moves something, Chromium sorts everything on the page into layers again. On a full
 * board that takes longer than all the rest of the frame. For a transform that is being animated it
 * does not, so while it moves, the place of the element is that of an animation that stands still.
 * Only browsers made from Chromium know `userAgentData`, and only they gain anything from this.
 */
const SORTS = 'userAgentData' in navigator;

/** Moves an element about. Its transform belongs to this alone. */
export class Slide {
  readonly #element: HTMLElement;
  #place = '';
  #animation: Animation | null = null;

  constructor(element: HTMLElement) {
    this.#element = element;
  }

  /** Puts the element there. `moving`: it will go on from there in a moment. */
  to(place: string, moving: boolean): void {
    const { style } = this.#element;
    // as a layer of its own it slides without being painted, but it would stay blurred
    const layer = moving ? 'transform' : '';
    if (style.willChange !== layer) style.willChange = layer;

    const isNew = place !== this.#place;
    this.#place = place;
    if (!moving || !SORTS) {
      if (isNew || this.#animation) style.transform = place;
      this.#animation?.cancel();
      this.#animation = null;
      return;
    }
    const frames = { transform: [place, place] };
    if (!this.#animation) {
      this.#animation = this.#element.animate(frames, { duration: 1, fill: 'both' });
      this.#animation.pause();
    } else if (isNew) (this.#animation.effect as KeyframeEffect).setKeyframes(frames);
  }
}
