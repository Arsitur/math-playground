/**
 * What an expression can turn out to be.
 *
 * Numbers are plain JavaScript numbers because there are thousands of them per frame.
 * "Not defined here" (1/0, sqrt(-1) on a graph, outside a domain) is NaN, never an exception.
 */

export type Value =
  | number
  | boolean
  | string
  | Complex
  | Vector
  | Matrix
  | ListValue
  | FnValue
  | Shape;

export interface Complex {
  readonly t: 'complex';
  readonly re: number;
  readonly im: number;
}

export interface Vector {
  readonly t: 'vector';
  readonly v: readonly number[];
  /** Written as a column: draw it as an arrow from the origin instead of a point. */
  readonly col?: boolean;
}

export interface Matrix {
  readonly t: 'matrix';
  readonly rows: number;
  readonly cols: number;
  /** Row by row. */
  readonly d: readonly number[];
}

export interface ListValue {
  readonly t: 'list';
  readonly items: readonly Value[];
}

export interface FnValue {
  readonly t: 'fn';
  readonly name?: string;
  readonly arity: number;
  readonly call: (...args: Value[]) => Value;
}

/** A position with two or three coordinates. */
export type P = readonly number[];

export type Shape = { readonly t: 'shape' } & (
  | { readonly k: 'point'; readonly p: P }
  | { readonly k: 'segment' | 'line' | 'ray' | 'arrow'; readonly a: P; readonly b: P }
  /** Axis-aligned. `w` and `h` may be negative. */
  | {
      readonly k: 'rect';
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
    }
  | { readonly k: 'polygon' | 'path'; readonly pts: readonly P[] }
  /** `disk` is filled, `circle` is only the outline. */
  | { readonly k: 'circle' | 'disk'; readonly c: P; readonly r: number }
  /** The band between `r` and `r + dr`. */
  | { readonly k: 'ring'; readonly c: P; readonly r: number; readonly dr: number }
  | {
      readonly k: 'arc' | 'sector';
      readonly c: P;
      readonly r: number;
      readonly from: number;
      readonly to: number;
    }
  /** The angle at `o` from `a` to `b`. */
  | { readonly k: 'angle'; readonly a: P; readonly o: P; readonly b: P }
  | { readonly k: 'label'; readonly at: P; readonly text: string }
  | { readonly k: 'brace'; readonly a: P; readonly b: P; readonly text: string }
  | {
      readonly k: 'box';
      readonly p: P;
      readonly w: number;
      readonly h: number;
      readonly d: number;
    }
  | { readonly k: 'ball'; readonly c: P; readonly r: number }
  | { readonly k: 'group'; readonly items: readonly Shape[] }
);

export type ShapeKind = Shape['k'];

export const complex = (re: number, im: number): Complex => ({ t: 'complex', re, im });
export const vector = (v: readonly number[], col = false): Vector =>
  col ? { t: 'vector', v, col } : { t: 'vector', v };
export const matrix = (rows: number, cols: number, d: readonly number[]): Matrix => ({
  t: 'matrix',
  rows,
  cols,
  d
});
export const list = (items: readonly Value[]): ListValue => ({ t: 'list', items });

export const isNumber = (v: Value): v is number => typeof v === 'number';
export const isObject = (v: Value): v is Exclude<Value, number | boolean | string> =>
  typeof v === 'object';
export const isComplex = (v: Value): v is Complex => isObject(v) && v.t === 'complex';
export const isVector = (v: Value): v is Vector => isObject(v) && v.t === 'vector';
export const isMatrix = (v: Value): v is Matrix => isObject(v) && v.t === 'matrix';
export const isList = (v: Value): v is ListValue => isObject(v) && v.t === 'list';
export const isFn = (v: Value): v is FnValue => isObject(v) && v.t === 'fn';
export const isShape = (v: Value): v is Shape => isObject(v) && v.t === 'shape';

/**
 * Something that cannot be worked out, with a message meant for the person who wrote the line.
 * Say what is wrong and what to do: "These lists have different lengths (3 and 4)."
 */
export class MathError extends Error {
  override name = 'MathError';
}

/** There may well be a value, but it cannot be found this way. */
export class NotFound extends MathError {}

/** More pieces than anybody would wait for, one by one. With fewer of them it works. */
export class TooMany extends NotFound {}
