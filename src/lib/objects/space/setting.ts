import type { MathRow, SpaceObject } from '../../board/types';
import type { Brush } from '../../draw/picture';
import type { Room, V3 } from './lens';

/** The height above a place of the floor, all in the numbers of the axes. */
export type Ground = (x: number, y: number) => number;

/** Where and how something is going to be drawn. */
export interface Setting {
  room: Room;
  names: SpaceObject['names'];
  brush: Brush;
  as?: MathRow['as'];
  /** How far a map has moved space, from 0 to 1. */
  progress: number;
  /** Something is moving: rather soon than perfect. */
  quick: boolean;
  /** Into how many pieces a surface is cut along each side. */
  detail: number;
  /** The one surface there is. What has only two coordinates lies on it. */
  ground: Ground | null;
}

/**
 * Where a place is. With two coordinates it is on the floor, or right on the surface above it when
 * there is exactly one: a step downhill is seen going downhill.
 */
export function placed({ room, ground, as }: Pick<Setting, 'room' | 'ground' | 'as'>, p: readonly number[]): V3 {
  if (p.length > 2 || !ground || as === 'floor') return room.place(p);
  const z = ground(p[0], p[1]);
  return Number.isFinite(z) ? room.place([p[0], p[1], z]) : room.place(p);
}
