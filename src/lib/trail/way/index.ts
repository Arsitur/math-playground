/** How did I get here? The way back from anything on the board. */
import Way from '@lucide/svelte/icons/waypoints';
import { board } from '../../board/current.svelte';
import { registerLayer } from '../../board/layers';
import { registerCommand } from '../../ui/commands';
import Stage from './Stage.svelte';
import { walk } from './walk.svelte';

registerLayer('screen', Stage);

const chosen = (): string | null => {
  const [id, ...others] = board.selection;
  const isThing = id !== undefined && others.length === 0 && board.get(id)?.type !== 'thread';
  return isThing && board.past === null ? id : null;
};

registerCommand(
  {
    id: 'way',
    label: 'How did I get here?',
    group: 'Trail',
    keys: 'j',
    icon: Way,
    menu: 'selection',
    when: () => walk.on || chosen() !== null,
    run() {
      const id = chosen();
      if (walk.on) walk.stop();
      else if (id !== null) walk.start(id);
    }
  },
  {
    id: 'way.next',
    label: 'Next step of the way',
    group: 'Trail',
    keys: ['right', 'down'],
    quiet: true,
    when: () => walk.on,
    run: () => walk.step(1)
  },
  {
    id: 'way.back',
    label: 'Step before on the way',
    group: 'Trail',
    keys: ['left', 'up'],
    quiet: true,
    when: () => walk.on,
    run: () => walk.step(-1)
  }
);
