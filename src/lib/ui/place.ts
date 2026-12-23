import type { Box, Point } from '../board/types';

export type Side = 'top' | 'bottom' | 'left' | 'right';
export type Align = 'start' | 'center' | 'end';

/** Room to the edge of the window. */
const EDGE = 8;

/**
 * The box to put something next to. Of a button in one of the floating bars it is as high as the
 * whole bar, so that what opens keeps clear of the bar and not only of the button.
 */
export function boxOf(anchor: Element | Point): Box {
  if (!(anchor instanceof Element)) return { x: anchor.x, y: anchor.y, w: 0, h: 0 };
  const rect = anchor.getBoundingClientRect();
  const bar = anchor.closest('.floating.bar')?.getBoundingClientRect() ?? rect;
  return { x: rect.x, y: bar.y, w: rect.width, h: bar.height };
}

/**
 * Where to put something of size `w` × `h` next to `anchor` inside a window: on the wanted side
 * if it fits there, else on the opposite one, and never outside the window.
 */
export function placeBeside(
  anchor: Box,
  size: { w: number; h: number },
  screen: { w: number; h: number },
  side: Side,
  align: Align,
  gap: number
): { x: number; y: number; side: Side } {
  const upright = side === 'top' || side === 'bottom';
  const room = {
    top: anchor.y - gap - EDGE,
    bottom: screen.h - anchor.y - anchor.h - gap - EDGE,
    left: anchor.x - gap - EDGE,
    right: screen.w - anchor.x - anchor.w - gap - EDGE
  };
  const need = upright ? size.h : size.w;
  const across: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };
  if (room[side] < need && room[across[side]] > room[side]) side = across[side];

  const along = (from: number, long: number, mine: number) =>
    align === 'start' ? from : align === 'end' ? from + long - mine : from + (long - mine) / 2;
  const x = upright
    ? along(anchor.x, anchor.w, size.w)
    : side === 'left'
      ? anchor.x - gap - size.w
      : anchor.x + anchor.w + gap;
  const y = upright
    ? side === 'top'
      ? anchor.y - gap - size.h
      : anchor.y + anchor.h + gap
    : along(anchor.y, anchor.h, size.h);
  const within = (v: number, mine: number, whole: number) =>
    Math.round(Math.max(EDGE, Math.min(v, whole - mine - EDGE)));
  return { x: within(x, size.w, screen.w), y: within(y, size.h, screen.h), side };
}
