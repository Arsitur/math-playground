/** All ideas in one place. */
import List from '@lucide/svelte/icons/list-tree';
import { board } from '../../board/current.svelte';
import { registerLayer } from '../../board/layers';
import { registerCommand } from '../../ui/commands';
import { shell } from '../../ui/shell.svelte';
import { walk } from '../way/walk.svelte';
import Lights from './Lights.svelte';

registerLayer('screen', Lights);

registerCommand({
  id: 'ideas',
  label: 'All ideas',
  hint: 'on this board and on all others',
  group: 'Trail',
  keys: 'shift+i',
  icon: List,
  menu: 'board',
  when: () => board.past === null,
  run() {
    if (walk.on) walk.stop();
    shell.left = shell.left === 'ideas' ? null : 'ideas';
  }
});
