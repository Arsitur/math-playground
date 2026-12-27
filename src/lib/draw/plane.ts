import type { Color, MathRow } from '../board/types';
import type { View } from '../math/world-types';
import type { Colors } from '../theme/theme.svelte';
import { field, slopes } from './arrows';
import { paintAxes, paintGrid, paintNumbers, type AxesLook } from './axes';
import { familyRamp, on } from './colors';
import { courseOf } from './course';
import { domainColoring } from './domain';
import type { Frame } from './frame';
import { height } from './ground';
import { area, curve, implicit, trace } from './lines';
import { moved } from './moved';
import type { Brush, Ctx, Picture, Setting } from './picture';
import { cells, dots, strips, ticks } from './pieces';
import { shapes } from './shapes';

const NOTHING: Picture = {};

/** What a view looks like on a plane. Things that need more room than that are not there at all. */
export function pictureOf(view: View, setting: Setting): Picture {
  switch (view.k) {
    case 'curve':
      return curve(view, setting);
    case 'area':
      return area(view, setting);
    case 'trace':
      return trace(view, setting);
    case 'implicit':
      return implicit(view, setting);
    case 'height':
      return height(view, setting);
    case 'field':
      return setting.as === 'domain' ? domainColoring(view, setting) : field(view, setting);
    case 'slopes':
      return slopes(view, setting);
    case 'map':
      return setting.as === 'domain' ? domainColoring(view, setting) : moved(view, setting);
    case 'shapes':
      return shapes(view, setting);
    case 'dots':
      return dots(view, setting);
    case 'strips':
      return strips(view, setting);
    case 'cells':
      return cells(view, setting);
    case 'ticks':
      return ticks(view, setting);
    case 'solid':
    case 'sheet':
    case 'number':
    case 'grid':
      return NOTHING;
  }
}

/** Which of the views of a line are drawn: the obvious ones, or those that somebody asked for. */
export function chosen(views: readonly View[], as?: MathRow['as']): readonly View[] {
  if (as === 'domain') {
    const one = views.find(({ k }) => k === 'field') ?? views.find(({ k }) => k === 'map');
    return one ? [one] : views.filter(({ other }) => !other);
  }
  const wanted = as === 'map' || as === 'field' ? views.filter(({ k }) => k === as) : [];
  return wanted.length ? wanted : views.filter(({ other }) => !other);
}

/** One of the ways in which a row can be drawn. The first is what it does by itself. */
export interface Look {
  as: MathRow['as'];
  label: string;
}

/** The ways in which these views can be drawn, when there is more than one. */
export function looksOf(views: readonly View[]): readonly Look[] {
  const kinds = new Set(views.map(({ k }) => k));
  if (kinds.has('field') && kinds.has('map')) {
    return [
      { as: undefined, label: 'Arrows' },
      { as: 'map', label: 'Moved grid' },
      { as: 'domain', label: 'Domain' }
    ];
  }
  if (kinds.has('height')) {
    return [
      { as: undefined, label: 'Both' },
      { as: 'heat', label: 'Heat' },
      { as: 'contours', label: 'Lines' }
    ];
  }
  if (kinds.has('dots')) {
    return [
      { as: undefined, label: 'Auto' },
      { as: 'dots', label: 'Dots' },
      { as: 'line', label: 'Line' },
      { as: 'bars', label: 'Bars' }
    ];
  }
  if (kinds.has('curve') && !kinds.has('area')) {
    return [
      { as: undefined, label: 'Line' },
      { as: 'fill', label: 'Filled' }
    ];
  }
  const [only] = views;
  if (views.length === 1 && courseOf(only)) {
    return [
      { as: undefined, label: 'Auto' },
      { as: 'dots', label: 'Dots' },
      { as: 'line', label: 'Line' },
      { as: 'arrow', label: 'Arrows' }
    ];
  }
  if (views.length === 1 && only.k === 'shapes' && only.n > 0) {
    const { k } = only.at(0);
    const at = k === 'point' ? undefined : 'point';
    if (k === 'point' || k === 'arrow') {
      return [
        { as: at, label: 'Point' },
        { as: k === 'arrow' ? undefined : 'arrow', label: 'Arrow' }
      ];
    }
  }
  return [];
}

const WIDTH = 2.5;

/** How a row wants to be drawn, and which of its members this is. */
export function brushFor(
  colors: Colors,
  color: Color,
  { width = WIDTH, opacity = 1, isChosen = false }: { width?: number; opacity?: number; isChosen?: boolean } = {},
  member?: View['member']
): Brush {
  const ramp = familyRamp(colors, color);
  const brush: Brush = { colors, color: colors[color], ramp, width, opacity, isChosen };
  if (!member || member.n < 2) return brush;
  // many curves at once are thin, or they would cover each other
  const slim = Math.max(0.45, 1 - 0.28 * Math.log10(member.n));
  return { ...brush, color: on(ramp, member.i / (member.n - 1)), width: width * slim };
}

/** Something to draw, and what to draw it with. */
export interface Painted {
  picture: Picture;
  brush: Brush;
}

/** Everything on a plane, back to front. */
export function paintPlane(
  ctx: Ctx,
  frame: Frame,
  look: AxesLook,
  colors: Colors,
  things: readonly Painted[]
): void {
  ctx.fillStyle = colors.paper;
  ctx.fillRect(0, 0, frame.w, frame.h);
  for (const { picture, brush } of things) picture.ground?.(ctx, brush);
  paintGrid(ctx, frame, look, colors);
  for (const { picture, brush } of things) picture.fill?.(ctx, brush);
  paintAxes(ctx, frame, look, colors);
  paintNumbers(ctx, frame, look, colors);
  for (const { picture, brush } of things) picture.line?.(ctx, brush);
}

