/** Arithmetic on positions. A missing third coordinate is 0: the plane lies in space at z = 0. */

import type { P } from '../../value';
import { turn } from '../complex';

export const TAU = 2 * Math.PI;

export const plus = (a: P, b: P): P =>
  a.length < 3 && b.length < 3
    ? [a[0] + b[0], a[1] + b[1]]
    : [a[0] + b[0], a[1] + b[1], (a[2] ?? 0) + (b[2] ?? 0)];
export const minus = (a: P, b: P): P =>
  a.length < 3 && b.length < 3
    ? [a[0] - b[0], a[1] - b[1]]
    : [a[0] - b[0], a[1] - b[1], (a[2] ?? 0) - (b[2] ?? 0)];
export const times = (a: P, k: number): P =>
  a.length < 3 ? [a[0] * k, a[1] * k] : [a[0] * k, a[1] * k, a[2] * k];
export const between = (a: P, b: P, t: number): P => plus(a, times(minus(b, a), t));
export const dotP = (a: P, b: P): number =>
  a[0] * b[0] + a[1] * b[1] + (a[2] ?? 0) * (b[2] ?? 0);

/** Length of a vector. */
export const size = (a: P): number => Math.sqrt(dotP(a, a));

export function distance(a: P, b: P): number {
  const x = b[0] - a[0];
  const y = b[1] - a[1];
  const z = (b[2] ?? 0) - (a[2] ?? 0);
  return Math.sqrt(x * x + y * y + z * z);
}

/** The point at angle `a` on the unit circle. */
export const direction = (a: number): P => turn(a);

export const cross3 = (a: P, b: P): P => {
  const [ax, ay, az = 0] = a;
  const [bx, by, bz = 0] = b;
  return [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
};

export const isFlat = (pts: readonly P[]): boolean => pts.every((p) => p.length < 3);
