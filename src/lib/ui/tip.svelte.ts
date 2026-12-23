import type { Attachment } from 'svelte/attachments';

export interface Tip {
  text: string;
  /** A shortcut, as in `commands.ts`. */
  keys?: string;
  anchor: Element;
}

/** Hovering this long shows the first one; moving on to the next button shows it at once. */
const DELAY = 480;
const STILL_WARM = 350;

class Tips {
  now = $state.raw<Tip | null>(null);
  #timer: ReturnType<typeof setTimeout> | undefined;
  #closed = -Infinity;

  show(tip: Tip): void {
    clearTimeout(this.#timer);
    const warm = this.now !== null || performance.now() - this.#closed < STILL_WARM;
    if (warm) this.now = tip;
    else this.#timer = setTimeout(() => (this.now = tip), DELAY);
  }

  hide(anchor?: Element): void {
    clearTimeout(this.#timer);
    if (!this.now || (anchor && this.now.anchor !== anchor)) return;
    this.now = null;
    this.#closed = performance.now();
  }

  /** Hides it for good, until the pointer comes back. */
  drop(): void {
    clearTimeout(this.#timer);
    this.now = null;
    this.#closed = -Infinity;
  }
}

/** What `Tooltip.svelte` is showing. */
export const tips = new Tips();

/**
 * Names a control when the pointer rests on it or the keyboard gets to it:
 * `<button {@attach tip('Duplicate', 'mod+d')}>`. Fingers have no use for it and never see it.
 */
export function tip(text: string, keys?: string): Attachment {
  return (anchor) => {
    const enter = (e: Event) => {
      if ((e as PointerEvent).pointerType !== 'touch') tips.show({ text, keys, anchor });
    };
    const focus = () => {
      if (anchor.matches(':focus-visible')) tips.show({ text, keys, anchor });
    };
    const leave = () => tips.hide(anchor);
    const drop = () => tips.drop();
    anchor.addEventListener('pointerenter', enter);
    anchor.addEventListener('pointerleave', leave);
    anchor.addEventListener('pointerdown', drop);
    anchor.addEventListener('focus', focus);
    anchor.addEventListener('blur', leave);
    return () => {
      anchor.removeEventListener('pointerenter', enter);
      anchor.removeEventListener('pointerleave', leave);
      anchor.removeEventListener('pointerdown', drop);
      anchor.removeEventListener('focus', focus);
      anchor.removeEventListener('blur', leave);
      tips.hide(anchor);
    };
  };
}
