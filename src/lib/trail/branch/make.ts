import type { BoardStore } from '../../board/store.svelte';
import { branchThread } from '../threads/make';
import { branchOf, type Branch } from './copy';
import { grownFor } from './place';

/** Branches off from these things, in one step, and selects the frame of the branch. */
export function makeBranch(board: BoardStore, ids: readonly string[]): Branch | null {
  if (board.past !== null) return null;
  board.finish();
  const branch = branchOf(ids, board.order, board.objects);
  if (!branch) return null;
  const { from, frame, held, lines } = branch;

  const gesture = board.gesture('Branch');
  // the ideas around it have to hold it too, or it would lose the names that it uses from there
  for (let at = frame.idea ?? null; at !== null; ) {
    const idea = board.objects.get(at);
    if (!idea) break;
    const grown = grownFor(idea, frame);
    if (grown) gesture.update(at, grown);
    at = idea.idea;
  }
  gesture.add(frame);
  for (const draft of held) gesture.add(draft);
  gesture.add(branchThread(from, frame.id, lines));
  board.tool = 'select';
  board.select([frame.id]);
  gesture.commit();
  return branch;
}
