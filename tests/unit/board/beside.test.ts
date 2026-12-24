import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { overlaps } from '../../../src/lib/board/geometry';
import type { Box } from '../../../src/lib/board/types';
import { fitting, freePlace } from '../../../src/lib/objects/beside';

const note: Box = { x: 100, y: 100, w: 200, h: 120 };
const DESK = { w: 1300, h: 700 };
const PHONE = { w: 366, h: 676 };

describe('a place next to something', () => {
  it('is to its right, and below it when both would not be seen there', () => {
    const size = { w: 366, h: 300 };
    expect(freePlace(note, size, [], DESK)).toEqual({ x: 348, y: 100 });
    const { x, y } = freePlace(note, size, [], PHONE);
    expect(x).toBe(100);
    expect(y).toBeGreaterThan(220);
    expect(y).toBeLessThan(270);
  });

  it('never covers anything, whatever is there already', async () => {
    const box = fc.record({
      x: fc.integer({ min: -200, max: 900 }),
      y: fc.integer({ min: -200, max: 900 }),
      w: fc.integer({ min: 10, max: 400 }),
      h: fc.integer({ min: 10, max: 400 })
    });
    await fc.assert(
      fc.property(fc.array(box, { maxLength: 8 }), fc.constantFrom(undefined, DESK, PHONE), (others, seen) => {
        const size = { w: 300, h: 240 };
        const spot = { ...size, ...freePlace(note, size, others, seen) };
        expect(overlaps(spot, note)).toBe(false);
        for (const other of others) expect(overlaps(spot, other)).toBe(false);
      })
    );
  });
});

describe('the size of something new', () => {
  it('is what was wanted, unless that is more than can be seen', () => {
    const least = { w: 80, h: 80 };
    expect(fitting({ w: 420, h: 360 }, DESK, least)).toEqual({ w: 420, h: 360 });
    const { w, h } = fitting({ w: 420, h: 360 }, PHONE, least);
    expect(w).toBeCloseTo(366);
    expect(w / h).toBeCloseTo(420 / 360);
    expect(fitting({ w: 580, h: 296 }, PHONE, { w: 300, h: 90 }, true)).toEqual({ w: 366, h: 296 });
    // seen from very close it is still something one can work with
    expect(fitting({ w: 420, h: 360 }, { w: 20, h: 40 }, least)).toEqual({ w: 80, h: 80 });
  });
});
