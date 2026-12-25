import type { MathRow } from '../board/types';
import type { Colors } from '../theme/theme.svelte';
import type { Ramp } from './colors';
import type { Frame } from './frame';
import type { Spot } from './labels';
import type { Path } from './sample';

export type Ctx = CanvasRenderingContext2D;

/** What one thing is drawn with. */
export interface Brush {
  colors: Colors;
  color: string;
  /** From the first to the last of a family. */
  ramp: Ramp;
  /** Thickness of lines, in board units. */
  width: number;
  opacity: number;
  /** Somebody chose this colour, so nothing else may be used in its place. */
  isChosen: boolean;
}

/** Where and how a view is going to be drawn. */
export interface Setting {
  frame: Frame;
  /** Names of the two axes. */
  names: readonly [string, string];
  /** What it is called, when it has a name: `f`, `A`. */
  name?: string;
  as?: MathRow['as'];
  /** How far a map has moved the plane, from 0 to 1. */
  progress?: number;
  /** Something is moving: rather soon than perfect. */
  quick?: boolean;
}

/** A place on a picture, close to where somebody points. */
export interface Near {
  /** In board units, from the corner of the plane. */
  x: number;
  y: number;
  /** How far away it is. */
  off: number;
  /** What there is to know about it: `x = 1.2`, `f = 1.44`. */
  says: readonly (readonly [name: string, value: number])[];
}

/** One view worked out for one frame, ready to be painted as often as needed. */
export interface Picture {
  /** Covers the paper: heat maps, cells. */
  ground?(ctx: Ctx, brush: Brush): void;
  /** Under the axes: areas, strips. */
  fill?(ctx: Ctx, brush: Brush): void;
  line?(ctx: Ctx, brush: Brush): void;
  near?(x: number, y: number): Near | null;
  /** The value over a place on the first axis, for planes that share it. */
  over?(u: number): number;
  /** The line that passes through a place, for fields. Undefined when that takes too long. */
  through?(x: number, y: number): Path2D | undefined;
  /** Where its name can stand, the best place first. */
  spots?: readonly Spot[];
  /** Its lines, for names that keep clear of them. */
  paths?: readonly Path[];
  /** Whether it fills a place with so much colour that a name there is hard to read. */
  covers?(x: number, y: number): boolean;
}

/** Works something out the first time it is needed. */
export function once<T>(make: () => T): () => T {
  let made: { it: T } | undefined;
  return () => (made ??= { it: make() }).it;
}
