import { board } from '../board/current.svelte';
import type { Point } from '../board/types';
import { canPaste, paste } from './clipboard';
import { allCommands, findCommand, keysOf, possible, run, type Command } from './commands';
import type { MenuItem } from './Menu.svelte';

const item = (command: Command): MenuItem => ({
  label: command.label,
  icon: command.icon,
  keys: keysOf(command.id),
  hint: command.hint,
  danger: command.danger,
  run: () => run(command.id)
});

const named = (...ids: string[]): MenuItem[] =>
  ids
    .map(findCommand)
    .filter((c): c is Command => c !== undefined && possible(c))
    .map(item);

/** Commands that asked to be in a right-click menu. */
const extra = (menu: Command['menu']): MenuItem[] =>
  allCommands()
    .filter((c) => c.menu === menu && possible(c))
    .map(item);

/** What can be done with the selection. */
export function selectionItems(): (MenuItem | 'line')[] {
  return [
    ...named('cut', 'copy', 'duplicate'),
    'line',
    ...extra('selection'),
    'line',
    ...named('fit-selection', 'front', 'back'),
    'line',
    ...named('delete')
  ];
}

/** What can be done at an empty place of the board. */
export function boardItems(at: Point): (MenuItem | 'line')[] {
  const here = findCommand('paste');
  return [
    ...(here && canPaste() ? [{ ...item(here), run: () => void paste(at) }] : []),
    'line',
    ...extra('board'),
    ...named('select-all'),
    'line',
    ...(board.past === null ? named('undo', 'redo') : [])
  ];
}
