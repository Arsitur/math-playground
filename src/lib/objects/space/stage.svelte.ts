import type { Painter } from './card/painter';

/** Loads what draws in 3D when the first space needs it, and knows whether that works here. */
class Stage {
  painter = $state.raw<Painter | null>(null);
  /** What a space says when it cannot be drawn. */
  problem = $state<string | null>(null);
  /** Goes up when the card has lost its pictures and has to paint them again. */
  turn = $state(0);
  #asked = false;

  async load(): Promise<void> {
    if (this.#asked) return;
    this.#asked = true;
    try {
      const { Painter } = await import('./card/painter');
      this.problem = null;
      try {
        this.painter = new Painter(() => this.turn++);
      } catch {
        this.problem = 'This browser cannot draw in 3D.';
      }
    } catch {
      // without a connection the next space may have more luck
      this.#asked = false;
      this.problem = 'The part that draws in 3D could not be loaded.';
    }
  }
}

export const stage = new Stage();
