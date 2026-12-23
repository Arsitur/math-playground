export interface ToastOptions {
  text: string;
  /** One thing to do about it, usually "Undo". */
  action?: { label: string; run: () => void };
  /** `problem` stays longer and is read out at once. */
  tone?: 'plain' | 'problem';
  /** How long it stays (ms). */
  ms?: number;
}
export interface Shown extends ToastOptions {
  id: number;
}

/** More than this at once is noise: the oldest one goes. */
const MOST = 3;

class Toasts {
  list = $state.raw<readonly Shown[]>([]);
  #next = 1;
  readonly #timers = new Map<number, ReturnType<typeof setTimeout>>();

  add(options: ToastOptions): number {
    const id = this.#next++;
    // the same words twice in a row only start again
    const others = this.list.filter((t) => t.text !== options.text);
    this.list = [...others, { ...options, id }].slice(-MOST);
    this.#start(id);
    return id;
  }

  close(id: number): void {
    this.hold(id);
    this.list = this.list.filter((t) => t.id !== id);
  }

  /** Keeps it while the pointer is on it. */
  hold(id: number): void {
    clearTimeout(this.#timers.get(id));
    this.#timers.delete(id);
  }

  #start(id: number): void {
    const toast = this.list.find((t) => t.id === id);
    if (!toast) return;
    const ms = toast.ms ?? (toast.tone === 'problem' ? 9000 : toast.action ? 7000 : 4000);
    this.#timers.set(id, setTimeout(() => this.close(id), ms));
  }

  release(id: number): void {
    this.hold(id);
    this.#start(id);
  }
}

/** What `Toast.svelte` is showing. */
export const toasts = new Toasts();

/** Shows a short message at the bottom for a few seconds. */
export const toast = (options: ToastOptions | string): number =>
  toasts.add(typeof options === 'string' ? { text: options } : options);
