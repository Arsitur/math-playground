import { gridOf, isAsked, rowsOf, type Grid } from '../../../src/lib/objects/cells/grids';
import { mainPart } from '../../../src/lib/objects/inputs';
import type { Sheet } from '../eval/sheet';

/** What a line has to show in rows and columns, or why it has nothing. Null when it says nothing. */
export function gridIn(sheet: Sheet, id: string): Grid | string | null {
  const part = mainPart(sheet.read(id));
  if (!part) return null;
  const f = isAsked(part) ? sheet.asked(id, part.axes.map(({ name }) => name)) : null;
  return gridOf(part, f && rowsOf(part, f));
}

/** The same without the reasons. */
export function gridsIn(sheet: Sheet, count: number): (Grid | null)[] {
  const grids = Array.from({ length: count }, (_, i) => gridIn(sheet, `line${i}`));
  return grids.map((grid) => (typeof grid === 'string' ? null : grid));
}
