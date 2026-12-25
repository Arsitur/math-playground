import { algebra } from './algebra';
import { calculus } from './calculus';
import { chance } from './chance';
import { learning } from './learning';
import { Page, type Example } from './page';
import type { BoardObject } from '../board/types';
import { waves } from './waves';

export type { Example } from './page';

/** Boards to take apart, in the order in which they build on one another. */
export const SHELVES: readonly { title: string; examples: readonly Example[] }[] = [
  { title: 'Calculus', examples: calculus },
  { title: 'Linear algebra', examples: algebra },
  { title: 'Waves', examples: waves },
  { title: 'Chance', examples: chance },
  { title: 'Learning', examples: learning }
];

export const findExample = (id: string): Example | undefined =>
  SHELVES.flatMap(({ examples }) => examples).find((example) => example.id === id);

/** Everything on it, back to front. */
export function drawn(example: Example): BoardObject[] {
  const page = new Page();
  example.draw(page);
  return page.objects;
}
