import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { ALL, movingLines, snap } from '../../../src/lib/board/snap';
import type { Box } from '../../../src/lib/board/types';

const at = (x: number, y: number, w = 100, h = 50): Box => ({ x, y, w, h });
const REACH = 6;

describe('snapping', () => {
  it('lines up edges and centres that are close', () => {
    const other = at(300, 0);
    // left with left
    expect(snap(at(304, 200), [other], REACH)).toMatchObject({ dx: -4, dy: 0 });
    // left with right
    expect(snap(at(397, 200), [other], REACH).dx).toBe(3);
    // right with left
    expect(snap(at(195, 200), [other], REACH).dx).toBe(5);
    // middle with middle, which nothing else could explain at this width
    expect(snap(at(318, 200, 60), [other], REACH).dx).toBe(2);
    // both ways at once
    expect(snap(at(304, 53), [other], REACH)).toMatchObject({ dx: -4, dy: -3 });
  });

  it('leaves alone what is too far', () => {
    const { dx, dy, guides } = snap(at(330, 200), [at(300, 0)], REACH);
    expect([dx, dy, guides]).toEqual([0, 0, []]);
  });

  it('picks the nearest of several', () => {
    const others = [at(295, 0), at(302, 300)];
    expect(snap(at(300, 150), others, REACH).dx).toBe(2);
  });

  it('shows one guide per line, long enough for everything on it', () => {
    const others = [at(0, 0), at(0, 400)];
    const { guides } = snap(at(3, 200), others, REACH);
    // the left edges, the middles and the right edges all agree
    expect(guides).toEqual([
      { axis: 'x', at: 0, from: 0, to: 450 },
      { axis: 'x', at: 50, from: 0, to: 450 },
      { axis: 'x', at: 100, from: 0, to: 450 }
    ]);
  });

  it('also shows a guide when it was lined up already', () => {
    const { dx, guides } = snap(at(0, 200), [at(0, 0)], REACH);
    expect(dx).toBe(0);
    expect(guides).toHaveLength(3);
  });

  it('only moves the edge that is dragged', () => {
    const other = at(300, 0);
    const lines = movingLines('e');
    // the right edge is far from everything, the left one is not and must not count
    expect(snap(at(302, 100, 40), [other], REACH, lines).dx).toBe(0);
    expect(snap(at(100, 100, 196), [other], REACH, lines).dx).toBe(4);
    expect(movingLines('nw')).toEqual({ x: [true, false, false], y: [true, false, false] });
    expect(movingLines('s').x).toEqual([false, false, false]);
  });

  it('never moves further than its reach, and what it says lines up does', async () => {
    const number = fc.integer({ min: -400, max: 400 });
    const box = fc.record({
      x: number,
      y: number,
      w: fc.integer({ min: 1, max: 300 }),
      h: fc.integer({ min: 1, max: 300 })
    });
    await fc.assert(
      fc.asyncProperty(box, fc.array(box, { maxLength: 6 }), async (mine, others) => {
        const { dx, dy, guides } = snap(mine, others, REACH, { x: ALL, y: ALL });
        expect(Math.abs(dx)).toBeLessThanOrEqual(REACH);
        expect(Math.abs(dy)).toBeLessThanOrEqual(REACH);
        const x = mine.x + dx;
        const y = mine.y + dy;
        for (const g of guides) {
          const [from, size] = g.axis === 'x' ? [x, mine.w] : [y, mine.h];
          expect([from, from + size / 2, from + size].some((l) => Math.abs(l - g.at) < 0.01)).toBe(true);
          expect(g.to).toBeGreaterThan(g.from);
        }
        if (dx !== 0) expect(guides.some((g) => g.axis === 'x')).toBe(true);
        if (dy !== 0) expect(guides.some((g) => g.axis === 'y')).toBe(true);
      })
    );
  });
});
