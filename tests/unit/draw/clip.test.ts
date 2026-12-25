import * as fc from 'fast-check';
import { expect, test } from 'vitest';
import { clipArea, clipLine } from '../../../src/lib/draw/clip';

const BOX = { w: 100, h: 50 };

test('lines end exactly at the edge', () => {
  expect(clipLine([10, 10, 20, 20], BOX)).toEqual([[10, 10, 20, 20]]);
  expect(clipLine([-10, 25, 110, 25], BOX)).toEqual([[0, 25, 100, 25]]);
  expect(clipLine([50, -10, 50, 60], BOX)).toEqual([[50, 0, 50, 50]]);
  expect(clipLine([-20, 10, -10, 40], BOX)).toEqual([]);
  // out, back in, and past a corner
  expect(clipLine([90, 10, 110, 10, 110, 20, 90, 20], BOX)).toEqual([
    [90, 10, 100, 10],
    [100, 20, 90, 20]
  ]);
  expect(clipLine([-10, 5, 5, -10], BOX)).toEqual([]);
  // the edge itself belongs to it
  expect(clipLine([0, 0, 0, 50], BOX)).toEqual([[0, 0, 0, 50]]);
});

test('areas end exactly at the edge', () => {
  const size = (p: number[]) => {
    let twice = 0;
    for (let k = 0; k < p.length; k += 2) {
      const l = (k + 2) % p.length;
      twice += p[k] * p[l + 1] - p[l] * p[k + 1];
    }
    return Math.abs(twice) / 2;
  };
  expect(clipArea([10, 10, 20, 10, 20, 20], BOX)).toEqual([10, 10, 20, 10, 20, 20]);
  expect(size(clipArea([-10, -10, 110, -10, 110, 60, -10, 60], BOX))).toBe(5000);
  expect(size(clipArea([90, 40, 110, 40, 110, 60, 90, 60], BOX))).toBe(100);
  expect(clipArea([-10, 0, -5, 0, -5, 20], BOX)).toEqual([]);
  // half of a square that stands on its corner
  expect(size(clipArea([0, 15, 10, 25, 0, 35, -10, 25], BOX))).toBeCloseTo(100, 9);
});

test('whatever comes in, nothing is left outside', () => {
  const place = fc.integer({ min: -60, max: 160 });
  const path = fc.array(place, { minLength: 4, maxLength: 16 }).map((p) => p.slice(0, 2 * Math.floor(p.length / 2)));
  const isIn = (p: number[]) => p.every((x, k) => x >= -1e-9 && x <= (k % 2 ? BOX.h : BOX.w) + 1e-9);
  return fc.assert(
    fc.property(path, (p) => {
      expect(clipLine(p, BOX).every(isIn)).toBe(true);
      expect(isIn(clipArea(p, BOX))).toBe(true);
    })
  );
});
