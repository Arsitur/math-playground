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
  /** What its line is called, when it has a name. */
  name?: string;
  as?: MathRow['as'];
  /** How far a map has moved space, from 0 to 1. */
  progress: number;
  /** Something is moving: rather soon than perfect. */
  quick: boolean;
  /** How many times coarser than it should be it is for now, while a better one is on its way. */
  rough: number;
  /** How many surfaces there are. Together they are made of about as many pieces as one alone. */
  surfaces: number;
  /** The one surface there is. What has only two coordinates lies on it. */
  ground: Ground | null;
}

/** Into how many pieces a surface is cut along each side, at rest and while something moves. */
const FINE = 128;
const QUICK = 60;

export function detailOf({ quick, rough, surfaces }: Pick<Setting, 'quick' | 'rough' | 'surfaces'>): number {
  const share = Math.sqrt(Math.max(1, surfaces));
  if (quick) return Math.max(20, Math.round(QUICK / share));
  // a coarse one has some of the corners of a fine one
  return (8 * Math.max(3, Math.round(FINE / share / 8))) / rough;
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
