import { markup } from './render';

interface Size {
  w: number;
  h: number;
}

/** How large formulas are when they are typeset, for things that have to be placed around them. */
class Ruler {
  readonly #known = new Map<string, Size>();
  /** Goes up when letters may have changed their shape, because a font has arrived. */
  #fonts = $state(0);

  constructor() {
    globalThis.document?.fonts?.addEventListener('loadingdone', () => {
      this.#known.clear();
      this.#fonts++;
    });
  }

  /** The size of a formula in letters of this size. Follows the fonts. */
  sizeOf(latex: string, size: number): Size {
    void this.#fonts;
    const key = `${size} ${latex}`;
    let found = this.#known.get(key);
    if (!found) this.#known.set(key, (found = measured(latex, size)));
    return found;
  }
}

export const ruler = new Ruler();

function measured(latex: string, size: number): Size {
  const probe = document.createElement('span');
  probe.style.cssText = `position: absolute; visibility: hidden; white-space: nowrap; font: ${size}px/1.2 var(--font-board)`;
  probe.innerHTML = markup(latex, true);
  document.body.append(probe);
  const { width: w, height: h } = probe.getBoundingClientRect();
  probe.remove();
  return { w, h };
}
