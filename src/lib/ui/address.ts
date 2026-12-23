import { ID_SHAPE } from '../board/ids';

const LAST = 'math-playground:last';
/** The page of all boards has an address of its own. */
export const BOARDS = 'boards';

/** What the address of the page points to: the id of a board, `boards`, or nothing. */
export function pointedAt(): string | null {
  const id = location.hash.slice(1);
  return ID_SHAPE.test(id) ? id : null;
}

/** Puts the open board in the address, so that reloading and going back work. */
export function pointAt(id: string): void {
  if (pointedAt() !== id) {
    // the first one replaces the bare address; afterwards every board is a step to go back to
    if (location.hash) history.pushState(null, '', `#${id}`);
    else history.replaceState(null, '', `#${id}`);
  }
  if (id === BOARDS) return;
  try {
    localStorage.setItem(LAST, id);
  } catch {
    // then it starts with a new board next time
  }
}

/** The board that was open last. */
export function lastBoard(): string | null {
  try {
    const id = localStorage.getItem(LAST);
    return id && ID_SHAPE.test(id) ? id : null;
  } catch {
    return null;
  }
}
