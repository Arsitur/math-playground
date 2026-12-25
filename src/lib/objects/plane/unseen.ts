import { board, live } from '../../board/current.svelte';
import type { PlaneObject } from '../../board/types';
import { wordsFor, type Unseen } from '../rows/unseen';
import { lookAt } from './explorer';
import { widenedFor } from './fit';
import { scenes } from './scene.svelte';

/** Why there is nothing to see of a line on a plane, when the line does not say so itself. */
export function unseenOn(plane: PlaneObject, line: string): Unseen | undefined {
  const why = live.unseen(line, plane.names);
  if (why) return { say: why };
  const scene = scenes.get(plane.id);
  return wordsFor(scene?.sight(line), {
    isEquation: live.view(line, plane.names).some(({ k }) => k === 'implicit'),
    show() {
      const window = widenedFor(plane, line);
      if (!window) return;
      const gesture = board.gesture('Show more');
      lookAt(plane, window, gesture);
      gesture.commit();
    }
  });
}
