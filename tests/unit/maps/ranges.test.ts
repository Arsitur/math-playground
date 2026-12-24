import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  canStay,
  isUsable,
  kept,
  rounded,
  scaled,
  shifted,
  spanOf,
  type Range
} from '../../../src/lib/objects/maps/ranges';

const over = (f: (x: number) => number, from: number, to: number) =>
  Array.from({ length: 241 }, (_, k) => f(from + ((to - from) * k) / 240));

describe('the numbers of a line', () => {
  it('go from the lowest to the highest value', () => {
    expect(spanOf(over((x) => x * x, 0, 5))).toEqual([0, 25]);
  });

  it('leave out what a pole does', () => {
    const [low, high] = spanOf(over((x) => 1 / x, -3, 3.01))!;
    expect(low).toBeGreaterThan(-12);
    expect(high).toBeLessThan(12);
    expect(low).toBeLessThan(-1);
    expect(high).toBeGreaterThan(1);
  });

  it('are nothing when there are no values', () => {
    expect(spanOf([NaN, Infinity, -Infinity])).toBeNull();
    expect(spanOf([])).toBeNull();
  });

  it.each<[Range, Range]>([
    [[0.3, 24.6], [0, 25]],
    [[-0.98, 0.97], [-1, 1]],
    [[0, 9], [0, 10]],
    [[1.25, 3], [1, 3]],
    [[0, 25], [0, 25]],
    [[3, 3], [1.5, 4.5]],
    [[0, 0], [-1, 1]]
  ])('end at round numbers: %s', (range, round) => {
    expect(rounded(range)).toEqual(round);
  });

  it('always contain what they were made for', async () => {
    const number = fc.double({ min: -1e6, max: 1e6, noNaN: true });
    await fc.assert(
      fc.property(number, number, (a, b) => {
        const range: Range = [Math.min(a, b), Math.max(a, b)];
        const [from, to] = rounded(range);
        const room = 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));
        expect(from).toBeLessThanOrEqual(range[0] + room);
        expect(to).toBeGreaterThanOrEqual(range[1] - room);
        expect(isUsable([from, to])).toBe(true);
      })
    );
  });

  it('stay while everything still fits, but not when they are far too large', () => {
    expect(canStay([0, 25], [0, 20])).toBe(true);
    expect(canStay([0, 25], [0, 26])).toBe(false);
    expect(canStay([0, 25], [0, 3])).toBe(false);
  });

  it('can be moved and zoomed', () => {
    expect(shifted([0, 10], 0.5)).toEqual([5, 15]);
    expect(scaled([0, 10], 2, 0.5)).toEqual([1, 6]);
  });

  it('are kept with no more digits than one can see', () => {
    expect(kept([1.23456789, 5.98765432])).toEqual([1.2346, 5.9877]);
    expect(kept([1.23456789, 1.24456789])).toEqual([1.234568, 1.244568]);
  });
});
