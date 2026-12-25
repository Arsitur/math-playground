import type { View } from '../../math/world-types';
import { carved } from './carving';
import { cells } from './columns';
import { field } from './fields';
import { area, curve, dots, strips, ticks, trace } from './lines';
import { moved } from './maps';
import type { Piece } from './model';
import type { Setting } from './setting';
import { shapes } from './shapes';
import { height, sheet } from './surfaces';

/** What a view looks like in space, all at once. The surface of a body is only roughly there. */
export function pieceOf(view: View, setting: Setting): Piece {
  switch (view.k) {
    case 'height':
      return height(view, setting);
    case 'sheet':
      return sheet(view, setting);
    case 'solid':
      return carved(view, setting, setting.quick ? 16 : 24);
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
      return shapes(view, setting);
    case 'implicit':
    case 'slopes':
    case 'number':
    case 'grid':
      return {};
  }
}
