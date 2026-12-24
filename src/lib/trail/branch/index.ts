/** What if…: copies of some things, next to them, for trying something else. */
import Branch from '@lucide/svelte/icons/git-branch';
import { board } from '../../board/current.svelte';
import { boundsOf } from '../../board/geometry';
import type { Box } from '../../board/types';
import { registerCommand } from '../../ui/commands';
import { makeBranch } from './make';

/** Below this the letters in the original cannot be read any more. */
const READABLE = 0.5;
/** The title of an idea stands on its frame, so high. */
const TITLE = 40;

/** Shows a branch, and what it came from as well when both can be read at once. */
function bring({ x, y, w, h }: Box, source: Box): void {
  const { camera } = board;
  const branch = { x, y: y - TITLE, w, h: h + TITLE };
  const both = boundsOf([source, branch])!;
  const { z } = camera.framing(both, camera.z);
  if (z >= camera.z * 0.999) camera.reveal(both);
  else camera.show(z >= Math.min(camera.z, READABLE) ? both : branch, camera.z);
}

registerCommand({
  id: 'branch',
  label: 'Branch',
  hint: 'what if: a copy to try something else',
  group: 'Trail',
  keys: 'b',
  icon: Branch,
  menu: 'selection',
  when: () =>
    board.past === null && board.selection.some((id) => board.get(id)?.type !== 'thread'),
  run() {
    const branch = makeBranch(board, board.selection);
    if (branch) bring(branch.frame, branch.source);
  }
});
