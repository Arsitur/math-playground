import { board, live } from '../../board/current.svelte';
import type { ThreadObject } from '../../board/types';
import { findKind } from '../../objects/registry';
import { changedLines, difference } from './difference';

/**
 * What a branch says differently from what it was copied from, as a short text with formulas
 * between dollars. Empty when that is nothing. Reactive.
 */
export function toldBy(thread: ThreadObject): string {
  if (thread.kind !== 'branch' || !thread.lines) return '';
  const read = new Map<string, Map<string, string>>();
  const srcOf = (line: string): string | undefined => {
    const id = live.whereIs(line);
    const owner = id === undefined ? undefined : board.get(id);
    if (!owner) return undefined;
    let lines = read.get(owner.id);
    if (!lines) {
      // a row that shows a line from elsewhere only has an old copy of it
      const own = (findKind(owner.type)?.lines?.(owner) ?? []).filter((l) => l.ref === undefined);
      lines = new Map(own.map((l) => [l.id, l.src]));
      read.set(owner.id, lines);
    }
    return lines.get(line);
  };
  return difference(changedLines(thread.lines, srcOf));
}
