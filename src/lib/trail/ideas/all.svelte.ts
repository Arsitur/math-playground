import { board, vault } from '../../board/current.svelte';
import { listBoards } from '../../board/library';
import { readObjects, type Card } from '../../board/persist';
import { indexOf, type Index } from './index-of';

export interface Stored {
  id: string;
  name: string;
  changed: number;
  index: Index;
}

/** The ideas on all the other boards. Each board is read once, and again when it has changed. */
class Elsewhere {
  /** The last changed first. Grows while they are being read. */
  boards = $state.raw<readonly Stored[]>([]);
  reading = $state(false);
  #known = new Map<string, { mark: string; index: Index }>();
  #turn = 0;

  async read(): Promise<void> {
    const turn = ++this.#turn;
    this.reading = true;
    try {
      const cards = await listBoards();
      const found: Stored[] = [];
      for (const card of cards) {
        // the open one is on the screen
        if (card.id === board.id) continue;
        const index = await this.#indexOf(card);
        if (turn !== this.#turn) return;
        found.push({ id: card.id, name: card.name, changed: card.changed, index });
        // while they are read again, the ones from before stay
        if (found.length >= this.boards.length) this.boards = [...found];
      }
      this.boards = found;
    } finally {
      if (turn === this.#turn) this.reading = false;
    }
  }

  async #indexOf({ id, mark }: Card): Promise<Index> {
    const known = this.#known.get(id);
    if (known?.mark === mark) return known.index;
    const index = indexOf(await readObjects(vault, id));
    this.#known.set(id, { mark, index });
    // the page goes on in between, however many there are
    await new Promise((go) => setTimeout(go));
    return index;
  }
}

export const elsewhere = new Elsewhere();
