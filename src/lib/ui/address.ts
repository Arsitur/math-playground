import { ID_SHAPE } from '../board/ids';

const LAST = 'math-playground:last';

/** What the address of the page can point to. */
export type Place =
  /** The page of all boards, or the one with the examples. */
  | { k: 'boards' | 'examples'; id?: undefined }
  /** A board, or an example that nobody has changed yet. */
  | { k: 'board' | 'example'; id: string };

/** The address of a place, for links. */
export function linkTo({ k, id }: Place): string {
  if (k === 'board') return `#${id}`;
  return id === undefined ? `#${k}` : `#${k}/${id}`;
}

export function pointedAt(): Place | null {
  const at = location.hash.slice(1);
  if (at === 'boards' || at === 'examples') return { k: at };
  const [, example] = /^example\/([a-z0-9-]+)$/.exec(at) ?? [];
  if (example) return { k: 'example', id: example };
  return ID_SHAPE.test(at) ? { k: 'board', id: at } : null;
}

/**
 * Puts what is open in the address, so that reloading and going back work. Every place is a step
 * to go back to, unless it comes `instead` of the last one.
 */
export function pointAt(place: Place, instead = false): void {
  const at = linkTo(place);
  if (location.hash !== at) {
    // the first one replaces the bare address
    if (location.hash && !instead) history.pushState(null, '', at);
    else history.replaceState(null, '', at);
  }
  if (place.k !== 'board') return;
  try {
    localStorage.setItem(LAST, place.id);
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
