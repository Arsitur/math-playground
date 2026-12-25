import { around } from '../../draw/around';
import type { Craft } from '../../draw/sketch';
import type { View } from '../../math/world-types';
import { carried } from './carried';
import { Carving } from './carving';
import type { Piece } from './model';
import { pieceOf } from './pieces';
import type { Setting } from './setting';
import { sightOf } from './sight';

/** How many times coarser than it should be it is drawn at first, and then. */
const PASSES: Partial<Record<View['k'], readonly number[]>> = { field: [2, 1], map: [4, 2, 1] };
const USUAL: readonly number[] = [8, 4, 2, 1];

/** What takes long is drawn in one go when it is done after so many milliseconds. */
const AT_ONCE = { still: 120, quick: 30 };

/** How things are drawn in space. */
export const inSpace: Craft<Setting, Piece> = {
  around(view, setting, wrap) {
    const { ground } = setting;
    return [around(view, wrap), ground ? { ...setting, ground: wrap.more(ground, NaN) } : setting];
  },
  draw: (view, setting, rough) => pieceOf(view, rough > 1 ? { ...setting, rough } : setting),
  passes: ({ k }) => PASSES[k] ?? USUAL,
  fine: 2,
  isSamePlace: (a, b) => a.room === b.room && a.ground === b.ground,
  // a surface has other corners in another box, but another colour changes none of them
  share: (a, b) => (a.room === b.room && a.ground === b.ground ? 1 : 0),
  look: (view, piece, { room }) => sightOf(view, piece, room),
  moved: (piece, from, to) => carried(piece, from.room, to.room),
  silent: (piece) => piece,
  atOnce: (quick) => (quick ? AT_ONCE.quick : AT_ONCE.still),
  begin: (view, before) => (view.k === 'solid' ? new Carving(view, before) : undefined)
};
