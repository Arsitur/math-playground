/** Threads on the board: seen, tied with the arrow tool, written on. */
import Write from '@lucide/svelte/icons/pen-line';
import { board } from '../../board/current.svelte';
import { registerLayer } from '../../board/layers';
import { surface } from '../../board/surface';
import { registerCommand } from '../../ui/commands';
import './kind';
import './tie';
import ThreadBar from './ThreadBar.svelte';
import Threads from './Threads.svelte';

registerLayer('under', Threads);
registerLayer('screen', ThreadBar);

const link = (): string | null => {
  const only = board.selection.length === 1 ? board.get(board.selection[0]) : undefined;
  return only?.type === 'thread' && only.kind === 'link' ? only.id : null;
};

registerCommand({
  id: 'thread.write',
  label: 'Write on it',
  group: 'Trail',
  icon: Write,
  menu: 'selection',
  when: () => board.past === null && link() !== null,
  run: () => {
    const id = link();
    // at once, so that the keyboard of a tablet comes up
    if (id) surface()?.now(() => board.enter(id));
  }
});
