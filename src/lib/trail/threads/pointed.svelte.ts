/** Crossing something on the way elsewhere does not count (ms). */
const BEFORE = 90;
/** Long enough to get from a thing to the thread that has just appeared next to it (ms). */
const AFTER = 320;

/** What the pointer rests on: an object, or a thread. Its threads show themselves for as long. */
class Pointed {
  id = $state<string | null>(null);
  #next: string | null = null;
  #timer: ReturnType<typeof setTimeout> | undefined;

  /** Follows the pointer over the board that `inside` is a part of. Returns how to stop. */
  follow(inside: Element): () => void {
    const root = inside.closest<HTMLElement>('.board');
    if (!root) return () => {};
    const stop = new AbortController();
    const { signal } = stop;
    root.addEventListener(
      'pointerover',
      (e) => {
        // while something is dragged it lies under everything that it passes
        if (e.buttons === 0 || e.pointerType === 'touch') this.#go(idAt(e.target as Element));
      },
      { signal }
    );
    root.addEventListener('pointerleave', () => this.#go(null), { signal });
    return () => {
      stop.abort();
      clearTimeout(this.#timer);
      this.id = this.#next = null;
    };
  }

  #go(id: string | null): void {
    if (id === this.#next) return;
    this.#next = id;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => (this.id = id), id === null ? AFTER : BEFORE);
  }
}

const idAt = (target: Element): string | null => {
  const found = target.closest<HTMLElement>('[data-idea-title], [data-object]');
  return found?.dataset.ideaTitle ?? found?.dataset.object ?? null;
};

export const pointed = new Pointed();
