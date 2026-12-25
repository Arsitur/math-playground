import { live } from '../../board/current.svelte';
import type { MathRow } from '../../board/types';
import type { View } from '../../math/world-types';

/** What there is to draw of a row. */
export interface Seen {
  row: MathRow;
  views: readonly View[];
  /**
   * They are from before something has changed, because what they are now takes longer to work out.
   * Nobody may ask them for anything: what they are made of is not there.
   */
  isOld: boolean;
}

/** What there is to see of all rows that are not hidden, on axes with these names. */
export function seenIn(
  rows: readonly MathRow[],
  names: readonly string[],
  choose: (views: readonly View[], as: MathRow['as']) => readonly View[]
): Seen[] {
  return rows.flatMap((row) => {
    if (row.hidden) return [];
    const views = choose(live.view(row.id, names), row.as);
    const isOld = live.isOld(row.id, names);
    return views.length || isOld ? [{ row, views, isOld }] : [];
  });
}
