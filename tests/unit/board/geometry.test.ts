import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  boundsOf,
  boxBetween,
  contains,
  distance,
  distanceBetweenSegments,
  distanceToSegment,
  encloses,
  grow,
  overlaps,
  steady
} from '../../../src/lib/board/geometry';
import type { Box, Point } from '../../../src/lib/board/types';

const coordinate = fc.integer({ min: -1000, max: 1000 });
const point = fc.record({ x: coordinate, y: coordinate });
const length = fc.integer({ min: 0, max: 500 });
const box = fc.record({ x: coordinate, y: coordinate, w: length, h: length });

describe('boxes', () => {
  it('goes between two points, whichever way round they are', async () => {
    await fc.assert(
      fc.asyncProperty(point, point, async (a, b) => {
        const made = boxBetween(a, b);
        expect(made).toEqual(boxBetween(b, a));
        expect(contains(made, a) && contains(made, b)).toBe(true);
      })
    );
  });

  it('bounds all of them and nothing more', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(box, { minLength: 1, maxLength: 8 }), async (boxes) => {
        const all = boundsOf(boxes)!;
        for (const b of boxes) expect(encloses(all, b)).toBe(true);
        for (const [edge, of] of [
          [all.x, (b: Box) => b.x],
          [all.y, (b: Box) => b.y],
          [all.x + all.w, (b: Box) => b.x + b.w],
          [all.y + all.h, (b: Box) => b.y + b.h]
        ] as const) {
          expect(boxes.some((b) => of(b) === edge)).toBe(true);
        }
      })
    );
    expect(boundsOf([])).toBeNull();
  });

  it('overlap the same way round, and always with what they enclose', async () => {
    await fc.assert(
      fc.asyncProperty(box, box, async (a, b) => {
        expect(overlaps(a, b)).toBe(overlaps(b, a));
        if (encloses(a, b)) expect(overlaps(a, b)).toBe(true);
        expect(encloses(grow(a, 3), a)).toBe(true);
      })
    );
  });

  it('touch even when they are flat', () => {
    const level: Box = { x: 0, y: 10, w: 100, h: 0 };
    expect(overlaps(level, { x: 50, y: 0, w: 0, h: 20 })).toBe(true);
    expect(overlaps(level, { x: 50, y: 11, w: 10, h: 20 })).toBe(false);
  });
});

describe('segments', () => {
  /** Slow, but plainly right: the nearest of many points along the way. */
  const byWalking = (p: Point, a: Point, b: Point): number => {
    let best = Infinity;
    for (let i = 0; i <= 2000; i++) {
      const t = i / 2000;
      best = Math.min(best, distance(p, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }));
    }
    return best;
  };

  it('are as far from a point as walking along them says', async () => {
    await fc.assert(
      fc.asyncProperty(point, point, point, async (p, a, b) => {
        expect(Math.abs(distanceToSegment(p, a, b) - byWalking(p, a, b))).toBeLessThan(1);
      }),
      { numRuns: 60 }
    );
  });

  it('are at no distance when they cross', () => {
    const at = (x: number, y: number) => ({ x, y });
    expect(distanceBetweenSegments(at(0, 0), at(10, 10), at(0, 10), at(10, 0))).toBe(0);
    expect(distanceBetweenSegments(at(0, 0), at(10, 0), at(0, 5), at(10, 5))).toBe(5);
    expect(distanceBetweenSegments(at(0, 0), at(10, 0), at(13, 4), at(20, 4))).toBe(5);
    // the way of an eraser that was only tapped
    expect(distanceBetweenSegments(at(3, 4), at(3, 4), at(0, 0), at(0, 0))).toBe(5);
  });

  it('are as far from each other as their nearest points', async () => {
    await fc.assert(
      fc.asyncProperty(point, point, point, point, async (a, b, c, d) => {
        const far = distanceBetweenSegments(a, b, c, d);
        expect(far).toBeCloseTo(distanceBetweenSegments(c, d, a, b), 6);
        expect(far).toBeLessThanOrEqual(distanceToSegment(a, c, d) + 1e-9);
        expect(far).toBeLessThanOrEqual(distanceToSegment(d, a, b) + 1e-9);
      })
    );
  });
});

it('holds a line at multiples of 15 degrees, as long as it was', async () => {
  await fc.assert(
    fc.asyncProperty(point, point, async (a, b) => {
      const to = steady(a, b);
      expect(distance(a, to)).toBeCloseTo(distance(a, b), 6);
      const angle = (Math.atan2(to.y - a.y, to.x - a.x) * 180) / Math.PI;
      if (distance(a, b) > 0) expect(Math.abs(angle / 15 - Math.round(angle / 15))).toBeLessThan(1e-6);
    })
  );
  expect(steady({ x: 0, y: 0 }, { x: 100, y: 4 }).y).toBeCloseTo(0, 9);
});
