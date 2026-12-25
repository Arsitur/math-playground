import { board, live } from '../../board/current.svelte';
import type { SpaceObject } from '../../board/types';
import { wordsFor, type Unseen } from '../rows/unseen';
import { widenedFor } from './fit';
import { scenes } from './scene.svelte';

/** Why there is nothing to see of a line in a space, when the line does not say so itself. */
export function unseenIn(space: SpaceObject, line: string): Unseen | undefined {
  const why = live.unseen(line, space.names);
  if (why) return { say: why };
  const scene = scenes.get(space.id);
  return wordsFor(scene?.sight(line), {
    isEquation: live.view(line, space.names).some(({ k }) => k === 'solid'),
    show() {
      const range = widenedFor(space, line, space.names);
      if (range) board.update<SpaceObject>(space.id, { range }, 'Show more');
    }
  });
}
