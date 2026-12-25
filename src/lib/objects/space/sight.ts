import { best, type Sight } from '../../draw/sight';
import type { View } from '../../math/world-types';
import type { Room } from './lens';
import type { Piece } from './model';
import { boxOf } from './range';
import { touchingIn } from './touching';

/** Whether there is anything in a picture. What is outside of the box has been cut off already. */
const isSeen = ({ skins = [], strokes, dots, blocks }: Piece): boolean =>
  skins.some(({ skin }) => skin.index.length > 0) || !!strokes?.n || !!dots?.n || !!blocks?.n;

/** What can be seen of some views that belong together. Undefined when there are none. */
export const sightOf = (all: readonly { view: View; piece: Piece }[], room: Room): Sight | undefined =>
  best(
    all.map(({ view, piece }) => {
      if (isSeen(piece)) return 'seen';
      if (view.k === 'solid' && touchingIn(view, room).isMore) return 'thin';
      return isAnywhere(view, room) ? 'outside' : 'nowhere';
    })
  );

const PARTS = 24;

/** Whether it is somewhere at all, although not in the box. */
function isAnywhere(view: View, room: Room): boolean {
  if (view.k === 'ticks') return true;
  if (view.k !== 'height' && view.k !== 'curve' && view.k !== 'field') {
    return boxOf(view)?.some((span) => span && Number.isFinite(span[0])) ?? false;
  }
  // it is over all of the floor, or nowhere
  const f = view.f as (...at: number[]) => number | readonly number[];
  const at = (k: number, part: number) => room.out(k, (2 * part) / PARTS - 1);
  for (let j = 0; j <= PARTS; j++) {
    for (let i = 0; i <= PARTS; i++) {
      const value = view.k === 'curve' ? f(at(view.along === 'x' ? 0 : 1, i)) : f(at(0, i), at(1, j), at(2, (i + j) % PARTS));
      if (typeof value === 'number' ? Number.isFinite(value) : value.every(Number.isFinite)) return true;
    }
  }
  return false;
}
