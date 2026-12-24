import type { View } from '../../math/world-types';
import { cells } from './columns';
import { field } from './fields';
import { area, curve, dots, strips, ticks, trace } from './lines';
import { moved } from './maps';
import type { Piece } from './model';
import type { Setting } from './setting';
import { shapes } from './shapes';
import { finish } from './solid';
import { body, height, sheet } from './surfaces';

/** Into how many little cubes the box is cut along each side to find a surface in it. */
const PARTS = { quick: 16, rough: 24, fine: 64 };

/** What a view looks like in space. What needs a long time is rough at first, see `better`. */
export function pieceOf(view: View, setting: Setting, name?: string): Piece {
  switch (view.k) {
    case 'height':
      return height(view, setting);
    case 'sheet':
      return sheet(view, setting);
    case 'solid':
      return finish(body(view, setting, PARTS[setting.quick ? 'quick' : 'rough']));
    case 'curve':
      return curve(view, setting);
    case 'area':
      return area(view, setting);
    case 'trace':
      return trace(view, setting);
    case 'strips':
      return strips(view, setting);
    case 'dots':
      return dots(view, setting);
    case 'ticks':
      return ticks(view, setting);
    case 'cells':
      return cells(view, setting);
    case 'field':
      return field(view, setting);
    case 'map':
      return moved(view, setting);
    case 'shapes':
      return shapes(view, setting, name);
    case 'implicit':
    case 'slopes':
    case 'number':
    case 'grid':
      return {};
  }
}

/** The same as well as it can be, a little at a time. Nothing when it is that good already. */
export const better = (view: View, setting: Setting): Generator<undefined, Piece> | null =>
  view.k === 'solid' && !setting.quick
    ? body(view, setting, Math.max(PARTS.rough, Math.round(PARTS.fine / Math.cbrt(view.member?.n ?? 1))))
    : null;
