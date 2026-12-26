import { newId } from './ids';
import type { BoardObject } from './types';
import { Live } from './live.svelte';
import { Keeper } from './persist';
import { BoardStore } from './store.svelte';
import { BrowserVault, type Vault } from './vault';

/** The open board. There is only one at a time; opening another replaces what is in it. */
export const board = new BoardStore();
/** The math on it. */
export const live = new Live(board);

const inBrowser = typeof window !== 'undefined';

function storage(): Storage | null {
  try {
    return inBrowser ? localStorage : null;
  } catch {
    return null;
  }
}

export const vault: Vault = new BrowserVault();
/** Saves the open board. */
export const keeper = new Keeper(board, {
  vault,
  notes: storage(),
  channel: typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('math-playground')
});

/** Counts the boards asked for, so that of two in quick succession the last one wins. */
let asked = 0;

/**
 * Opens a board, after saving the one that is open. A board nobody has written on yet is not
 * stored, so an id that is not known opens an empty board with that id.
 *
 * Throws when the open board cannot be saved: leaving it would lose the last changes.
 */
export async function openBoard(id: string): Promise<void> {
  const turn = ++asked;
  await leaveSafely();
  if (turn !== asked) return;
  if (!(await keeper.open(id)) && turn === asked) start(id);
}

/** Starts a board, opens it, and returns its id. Empty, unless there are `objects` to begin with. */
export async function newBoard(
  name?: string,
  { id = newId(), objects, sandbox = false }: { id?: string; objects?: BoardObject[]; sandbox?: boolean } = {}
): Promise<string> {
  const turn = ++asked;
  await leaveSafely();
  if (turn === asked) start(id, name, objects, sandbox);
  return id;
}

async function leaveSafely(): Promise<void> {
  if (!board.loaded) return;
  board.finish();
  if (!(await keeper.flush())) {
    throw new Error('This board could not be saved, so it stays open. Export it first.');
  }
}

/** Nothing of it is stored until something happens on it (or never, in sandbox mode). */
function start(id: string, name = 'Untitled', objects: BoardObject[] = [], sandbox = false): void {
  const now = Date.now();
  const { w, h } = board.camera.screen;
  // the origin starts in the middle of the screen
  const camera = { x: Math.round(-w / 2), y: Math.round(-h / 2), z: 1 };
  keeper.start({ v: 1, id, name, made: now, changed: now, objects, camera }, { sandbox });
}
