import { board, live } from '../../board/current.svelte';
import { newId } from '../../board/ids';
import type { BoardObject, MapsObject } from '../../board/types';
import { definedNames } from '../../math/parse';
import { toast } from '../../ui/toasts.svelte';
import { findKind, kindOf } from '../registry';
import { freshColor, withRow } from '../rows/rows';
import { written } from '../show';
import { again } from './again';
import { withRows } from './changes';
import { mainPart } from '../inputs';
import { builtOn, lineOf } from './scene.svelte';

/** Every name that means something somewhere on the board. */
function takenNames(): Set<string> {
  const taken = new Set<string>();
  for (const object of board.objects.values()) {
    for (const { src } of findKind(object.type)?.lines?.(object) ?? []) {
      definedNames(src).forEach((name) => taken.add(name));
    }
  }
  return taken;
}

/** Whether there is a last line that could be done once more. */
export const canApply = ({ rows }: MapsObject): boolean =>
  rows.some((row) => !row.hidden && (row.ref !== undefined || row.src.trim() !== ''));

/** Adds the last line once more, as something that is done to its own result. */
export function applyAgain(object: MapsObject): void {
  const shown = object.rows.filter((row) => !row.hidden);
  const ids = shown.map(lineOf);
  const last = shown.at(-1);
  const from = builtOn(ids, shown.length - 1);
  const on = from < 0 ? object.name : mainPart(live.read(ids[from]))?.name;
  const home = last?.ref === undefined ? null : written(last.ref);
  const next = last && on && again(home?.line.src ?? last.src, on, takenNames());
  if (!last || !next) {
    toast('Only a line that is made from the one above it can be applied again, like h = 1 + 1/x.');
    return;
  }
  const { src, named, isFirst } = next;
  const gesture = board.gesture('Apply it again');
  let { rows } = object;
  if (named !== undefined) {
    // without a name there would be no way to say what comes next
    if (home) {
      const patch = kindOf(home.owner).setLine?.(home.owner, home.line.id, named);
      if (patch) gesture.update(home.owner.id, patch as Partial<BoardObject>);
    } else rows = withRow(rows, last.id, { src: named });
  }
  rows = [...rows, { id: newId(), src, color: freshColor(rows) }];
  gesture.update(object.id, {
    ...withRows(object, rows),
    // where it all goes can only be seen when the same number is at the same place everywhere
    ...(isFirst && object.same === undefined && { same: true })
  });
  gesture.commit();
}
