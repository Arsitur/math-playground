import { chose } from './choices';

/**
 * How far an angle may be off after π has been rounded and multiplied by something. A sine smaller
 * than that is 0: sin(π) is 0 and not 1.2 · 10⁻¹⁶.
 *
 * Whole numbers are what they are. None but 0 is a multiple of π, and the largest numbers, which
 * are all whole, would otherwise lose their sine: waves would seem to end somewhere.
 */
export const turnedBy = (angle: number): number =>
  Number.isInteger(angle) ? 0 : 4.5e-16 * Math.abs(angle);

/** The angle of (x, y), from -π to π. On the way around it jumps from one to the other. */
export function angleOf(y: number, x: number): number {
  const angle = Math.atan2(y, x);
  chose(x < 0 && angle < 0, y);
  return angle;
}
