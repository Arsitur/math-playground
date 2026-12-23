/** One small constructor per kind of shape. */

import type { P, Shape, ShapeKind } from '../../value';

export type Of<K extends ShapeKind> = Extract<Shape, { k: K }>;
type Ends = 'segment' | 'line' | 'ray' | 'arrow';

export const point = (p: P): Of<'point'> => ({ t: 'shape', k: 'point', p });
export const ends = (k: Ends, a: P, b: P): Shape => ({ t: 'shape', k, a, b });
export const rect = (x: number, y: number, w: number, h: number): Of<'rect'> => ({
  t: 'shape',
  k: 'rect',
  x,
  y,
  w,
  h
});
export const polygon = (pts: readonly P[]): Shape => ({ t: 'shape', k: 'polygon', pts });
export const path = (pts: readonly P[]): Shape => ({ t: 'shape', k: 'path', pts });
export const circle = (c: P, r: number): Shape => ({ t: 'shape', k: 'circle', c, r });
export const disk = (c: P, r: number): Shape => ({ t: 'shape', k: 'disk', c, r });
export const ring = (c: P, r: number, dr: number): Shape => ({ t: 'shape', k: 'ring', c, r, dr });
export const arc = (c: P, r: number, from: number, to: number): Shape => ({
  t: 'shape',
  k: 'arc',
  c,
  r,
  from,
  to
});
export const sector = (c: P, r: number, from: number, to: number): Shape => ({
  t: 'shape',
  k: 'sector',
  c,
  r,
  from,
  to
});
export const angle = (a: P, o: P, b: P): Shape => ({ t: 'shape', k: 'angle', a, o, b });
export const label = (text: string, at: P): Shape => ({ t: 'shape', k: 'label', at, text });
export const brace = (a: P, b: P, text: string): Shape => ({ t: 'shape', k: 'brace', a, b, text });
/** `p` is the corner with the smallest coordinates; `w`, `h`, `d` go along x, y, z. */
export const box = (p: P, w: number, h: number, d: number): Of<'box'> => ({
  t: 'shape',
  k: 'box',
  p: [p[0], p[1], p[2] ?? 0],
  w,
  h,
  d
});
export const ball = (c: P, r: number): Shape => ({
  t: 'shape',
  k: 'ball',
  c: [c[0], c[1], c[2] ?? 0],
  r
});
/** Several shapes as one. Its area is the sum of theirs. */
export const group = (items: readonly Shape[]): Shape => ({
  t: 'shape',
  k: 'group',
  items: items.flatMap((s) => (s.k === 'group' ? s.items : [s]))
});
