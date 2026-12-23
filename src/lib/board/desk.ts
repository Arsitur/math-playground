import type { Colors } from '../theme/theme.svelte';
import type { BoardStore } from './store.svelte';
import type { BoardObject, InkObject } from './types';

/** What the tools have to work with. `Board.svelte` provides it. */
export interface Desk {
  readonly board: BoardStore;
  /** The colours of the paper that is in use. */
  readonly colors: Colors;
  /** Asks for the board to be painted again on the next frame. */
  ask(): void;
  /** Shows a stroke that is still being drawn, or takes it away. */
  draw(ink: InkObject | null): void;
  /** Applies changes to the page right away, so that a new note can take the focus at once. */
  now(work: () => void): void;
}

/** All objects, back to front. */
export function inOrder(board: BoardStore): BoardObject[] {
  const { objects } = board;
  return board.order.map((id) => objects.get(id)!);
}
