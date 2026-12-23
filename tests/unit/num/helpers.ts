import { expect } from 'vitest';
import type { Complex, P, Shape, Value } from '../../../src/lib/math/value';

/** Relative distance, or absolute when the expected value is 0. */
export const off = (actual: number, expected: number): number =>
  actual === expected ? 0 : Math.abs(actual - expected) / (Math.abs(expected) || 1);

export function near(actual: Value, expected: number, tolerance = 1e-12, what = ''): void {
  if (typeof actual !== 'number') throw new Error(`${what} is not a number: ${show(actual)}`);
  if (expected !== expected || !Number.isFinite(expected)) {
    expect(actual, what).toBe(expected);
    return;
  }
  if (!(off(actual, expected) <= tolerance)) {
    throw new Error(
      `${what || 'value'}: got ${actual}, expected ${expected}, ` +
        `off by ${off(actual, expected).toExponential(2)} (allowed ${tolerance})`
    );
  }
}

export function nearComplex(actual: Value, re: number, im: number, tolerance = 1e-12): void {
  const z: Complex =
    typeof actual === 'number' ? { t: 'complex', re: actual, im: 0 } : (actual as Complex);
  const gap = Math.hypot(z.re - re, z.im - im) / (Math.hypot(re, im) || 1);
  if (!(gap <= tolerance)) {
    throw new Error(`got ${show(actual)}, expected ${re} + ${im}i, off by ${gap.toExponential(2)}`);
  }
}

export function nearPoint(actual: P, expected: P, tolerance = 1e-9): void {
  const size = Math.max(1, ...expected.map(Math.abs));
  const gap = Math.max(...expected.map((e, i) => Math.abs((actual[i] ?? 0) - e)));
  if (!(gap <= tolerance * size)) {
    throw new Error(`got (${actual.join(', ')}), expected (${expected.join(', ')})`);
  }
}

export const show = (v: Value | Shape): string => JSON.stringify(v);

/** A small generator for tests that need many random inputs, the same ones every run. */
export function dice(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
