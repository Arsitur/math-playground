import { algebra } from './algebra';
import { calculus } from './calculus';
import { chance } from './chance';
import { learning } from './learning';
import { Page, type Example } from './page';
import { start } from './start';
import type { BoardObject } from '../board/types';
import { waves } from './waves';

export type { Example } from './page';

export type Shelf = { title: string; examples: readonly Example[] };

/** Boards to take apart, in the order in which they build on one another. */
export const SHELVES: readonly Shelf[] = [
  { title: 'Start here', examples: start },
  { title: 'Calculus', examples: calculus },
  { title: 'Linear algebra', examples: algebra },
  { title: 'Waves', examples: waves },
  { title: 'Chance', examples: chance },
  { title: 'Learning', examples: learning }
];

const extraShelves: Shelf[] = [];
const listeners = new Set<() => void>();
const notifyShelves = () => {
  for (const fn of listeners) fn();
};

/** Built-in shelves followed by any plugin-registered community shelves. */
export const allShelves = (): readonly Shelf[] => [...SHELVES, ...extraShelves];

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

/** Subscribes to changes in plugin-registered shelves. Returns an unsubscribe function. */
export function onShelvesChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const findExample = (id: string): Example | undefined =>
  allShelves()
    .flatMap(({ examples }) => examples)
    .find((example) => example.id === id);

/** Everything on it, back to front. */
export function drawn(example: Example): BoardObject[] {
  const page = new Page();
  example.draw(page);
  return page.objects;
}
