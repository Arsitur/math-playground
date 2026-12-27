import type { Example } from './page';

export type Shelf = { title: string; examples: readonly Example[] };

const extraShelves: Shelf[] = [];
const listeners = new Set<() => void>();

/** Notifies subscribers whenever plugin- or user-registered shelves change. */
export function notifyShelves(): void {
  for (const fn of listeners) fn();
}

/** Returns a snapshot of community- and user-registered shelves. */
export const getExtraShelves = (): readonly Shelf[] => extraShelves;

/** Adds a custom shelf of example boards to the Examples page. Returns an unregister function. */
export function registerExampleShelf(title: string, examples: readonly Example[]): () => void {
  const shelf: Shelf = { title, examples };
  extraShelves.push(shelf);
  notifyShelves();
  return () => {
    const i = extraShelves.indexOf(shelf);
    if (i >= 0) {
      extraShelves.splice(i, 1);
      notifyShelves();
    }
  };
}

/** Subscribes to changes in plugin- or user-registered shelves. Returns an unsubscribe function. */
export function onShelvesChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
