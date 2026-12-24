import type { View } from '../../math/world-types';
import type { Piece } from './model';
import type { Setting } from './setting';
import { height, sheet } from './surfaces';

const NOTHING: Piece = {};

/** What a view looks like in space. */
export function pieceOf(view: View, setting: Setting): Piece {
  switch (view.k) {
    case 'height':
      return height(view, setting);
    case 'sheet':
      return sheet(view, setting);
    default:
      return NOTHING;
  }
}
