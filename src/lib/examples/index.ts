import { algebra } from './algebra';
import { calculus } from './calculus';
import { chance } from './chance';
import { learning } from './learning';
import { Page, type Example } from './page';
import { getExtraShelves, onShelvesChange, registerExampleShelf, type Shelf } from './shelves';
import { start } from './start';
import type { BoardObject } from '../board/types';
import { waves } from './waves';

export type { Example } from './page';
export { onShelvesChange, registerExampleShelf, type Shelf };

/** Boards to take apart, in the order in which they build on one another. */
export const SHELVES: readonly Shelf[] = [
  { title: 'Start here', examples: start },
  { title: 'Calculus', examples: calculus },
  { title: 'Linear algebra', examples: algebra },
  { title: 'Waves', examples: waves },
  { title: 'Chance', examples: chance },
  { title: 'Learning', examples: learning }
];

/** Built-in shelves followed by any plugin-registered community shelves. */
export const allShelves = (): readonly Shelf[] => [...SHELVES, ...getExtraShelves()];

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
