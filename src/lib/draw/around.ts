import type { View } from '../math/world-types';

/** A function of two or three numbers. */
export type Asked<T> = (x: number, y: number, z?: number) => T;

/**
 * What is put around a function of one number, and of two or three. `nothing` is what it says
 * where it has no value.
 */
export interface Wrap {
  one<T>(f: (u: number) => T, nothing: T): (u: number) => T;
  more<T>(f: Asked<T>, nothing: T): Asked<T>;
}

const NOWHERE: readonly number[] = [NaN, NaN];
const NOWHERE_IN_SPACE: readonly number[] = [NaN, NaN, NaN];

/** The same view, with something around its functions. The view itself when there are none. */
export function around(view: View, { one, more }: Wrap): View {
  switch (view.k) {
    case 'curve':
    case 'area':
      return { ...view, f: one(view.f, NaN) };
    case 'trace':
      return { ...view, f: one(view.f, NOWHERE) };
    case 'dots':
      return view.more ? { ...view, more: one(view.more, NaN) } : view;
    case 'implicit':
      return { ...view, f: more(view.f, NaN), size: view.size && more(view.size, NaN) };
    case 'height':
    case 'slopes':
    case 'solid':
      return { ...view, f: more(view.f as Asked<number>, NaN) } as View;
    case 'field':
      return { ...view, f: more(view.f as Asked<readonly number[]>, NOWHERE) } as View;
    case 'map':
      return view.m ? view : ({ ...view, f: more(view.f as Asked<readonly number[]>, NOWHERE) } as View);
    case 'sheet':
      return { ...view, f: more(view.f, NOWHERE_IN_SPACE) };
    default:
      return view;
  }
}

/** Whether a picture of it asks a function, which may take its time. */
export const isAsking = (view: View): boolean => around(view, { one: (f) => f, more: (f) => f }) !== view;
