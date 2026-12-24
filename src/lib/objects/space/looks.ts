import type { MathRow } from '../../board/types';
import type { View } from '../../math/world-types';

/** One of the ways in which a row can be drawn. The first is what it does by itself. */
export interface Look {
  as: MathRow['as'];
  label: string;
}

/** Views that have a picture in space. */
const DRAWN: ReadonlySet<View['k']> = new Set([
  'curve',
  'area',
  'trace',
  'solid',
  'height',
  'sheet',
  'field',
  'map',
  'shapes',
  'dots',
  'strips',
  'cells'
]);

/** Which of the views of a line are drawn: the obvious ones, or those that somebody asked for. */
export function shownOf(views: readonly View[], as?: MathRow['as']): readonly View[] {
  const seen = views.filter(({ k }) => DRAWN.has(k));
  const wanted = as === 'map' || as === 'field' ? seen.filter(({ k }) => k === as) : [];
  return wanted.length ? wanted : seen.filter(({ other }) => !other);
}

/** The ways in which these views can be drawn, when there is more than one. */
export function looksOf(views: readonly View[]): readonly Look[] {
  const seen = views.filter(({ k }) => DRAWN.has(k));
  const kinds = new Set(seen.map(({ k }) => k));
  if (kinds.has('field') && kinds.has('map')) {
    return [
      { as: undefined, label: 'Arrows' },
      { as: 'map', label: 'Moved grid' }
    ];
  }
  if (kinds.has('height')) {
    return [
      { as: undefined, label: 'Plain' },
      { as: 'heat', label: 'By height' },
      { as: 'contours', label: 'Level lines' }
    ];
  }
  if (kinds.has('sheet')) {
    return [
      { as: undefined, label: 'Plain' },
      { as: 'heat', label: 'By height' }
    ];
  }
  return [];
}
