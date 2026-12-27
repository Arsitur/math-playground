import type { MathRow } from '../../board/types';
import { looksOf as looksOnPlane, type Look } from '../../draw/plane';
import type { View, ViewOf } from '../../math/world-types';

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
  'ticks',
  'cells'
]);

/** Which of the views of a line are drawn: the obvious ones, or those that somebody asked for. */
export function shownOf(views: readonly View[], as?: MathRow['as']): readonly View[] {
  const seen = views.filter(({ k }) => DRAWN.has(k));
  const wanted = as === 'map' || as === 'field' ? seen.filter(({ k }) => k === as) : [];
  return wanted.length ? wanted : seen.filter(({ other }) => !other);
}

/** The surface over the floor, when there is exactly one: what is flat lies on it. */
export function groundOf(views: readonly View[]): ViewOf<'height'> | null {
  const heights = views.filter((view): view is ViewOf<'height'> => view.k === 'height');
  return heights.length === 1 ? heights[0] : null;
}

/** Something with two coordinates, which can lie on a surface or on the floor. */
export function isFlat(view: View): boolean {
  if (view.k === 'trace') return view.f(view.domain[0]).length < 3;
  if (view.k !== 'shapes' || !view.n) return false;
  const shape = view.at(0);
  return (shape.k === 'point' && shape.p.length < 3) || (shape.k === 'arrow' && shape.b.length < 3);
}

/** The ways in which these views can be drawn, when there is more than one. */
export function looksOf(views: readonly View[], hasGround = false): readonly Look[] {
  const seen = views.filter(({ k }) => DRAWN.has(k));
  const kinds = new Set(seen.map(({ k }) => k));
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
  const looks = looksOnPlane(seen).filter((look) => look.as !== 'domain');
  if (!hasGround || !seen.length || !seen.every(isFlat)) return looks;
  const above = looks.length ? looks : [{ as: undefined, label: 'On the surface' }];
  return [...above, { as: 'floor', label: 'On the floor' }];
}
