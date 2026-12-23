import { SvelteMap } from 'svelte/reactivity';

/**
 * One reactive value for classes written without runes.
 *
 * The store and the camera are tested as plain TypeScript, where the Svelte compiler does not
 * run and runes do not exist. A map with a single key gives the same thing through Svelte's
 * public API: effects that read it run again when it changes, and outside the browser it is just
 * a value.
 */
export class Cell<T> {
  readonly #slot: SvelteMap<0, T>;

  constructor(value: T) {
    this.#slot = new SvelteMap<0, T>([[0, value]]);
  }

  get(): T {
    return this.#slot.get(0) as T;
  }

  set(value: T): void {
    this.#slot.set(0, value);
  }
}
