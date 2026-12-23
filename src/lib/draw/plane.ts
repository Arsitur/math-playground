import type { Color } from '../board/types';
import type { View } from '../math/world-types';
import type { Colors } from '../theme/theme.svelte';
import { field, slopes } from './arrows';
import { paintAxes, paintGrid, paintNumbers, type AxesLook } from './axes';
import { familyRamp, on } from './colors';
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
      return field(view, setting);
    case 'slopes':
      return slopes(view, setting);
    case 'map':
      return moved(view, setting);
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

