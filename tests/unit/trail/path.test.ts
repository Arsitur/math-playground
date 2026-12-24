import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { contains, encloses, grow, overlaps } from '../../../src/lib/board/geometry';
import type { Box } from '../../../src/lib/board/types';
import { boxOfCurve, curveBetween, lineOf, pointOn } from '../../../src/lib/trail/threads/path';

const box = (x: number, y: number, w = 100, h = 60): Box => ({ x, y, w, h });
const samples = Array.from({ length: 41 }, (_, i) => i / 40);

describe('a thread between two things', () => {
  it('runs straight between things that stand next to each other', () => {
    const c = curveBetween(box(0, 0), box(300, 10));
    expect(c.sides).toEqual(['right', 'left']);
    expect(c.from.y).toBe(c.to.y);
    const below = curveBetween(box(0, 0), box(20, 300));
    expect(below.sides).toEqual(['bottom', 'top']);
    expect(below.from.x).toBe(below.to.x);
  });

  it('leaves and arrives at right angles', () => {
    for (const other of [box(300, 200), box(-400, 90), box(60, -500), box(-300, -300)]) {
      const { from, near, far, to } = curveBetween(box(0, 0), other);
      expect(from.x === near.x || from.y === near.y).toBe(true);
      expect(to.x === far.x || to.y === far.y).toBe(true);
    }
  });

  it('never runs through one of its own ends', async () => {
    const size = fc.integer({ min: 30, max: 700 });
    const place = fc.integer({ min: -1500, max: 1500 });
    const any = fc.record({ x: place, y: place, w: size, h: size });
    await fc.assert(
      fc.property(any, any, (a, b) => {
        fc.pre(!overlaps(grow(a, 40), b));
        const c = curveBetween(a, b);
        for (const t of samples) {
          expect(contains(a, pointOn(c, t))).toBe(false);
          expect(contains(b, pointOn(c, t))).toBe(false);
        }
      }),
      { numRuns: 400 }
    );
  });

  it('stays inside when one thing holds the other', () => {
    const idea = box(0, 0, 600, 400);
    const inside = box(80, 150, 120, 40);
    for (const c of [curveBetween(inside, idea), curveBetween(idea, inside)]) {
      expect(encloses(idea, boxOfCurve(c))).toBe(true);
      for (const t of samples) expect(contains(inside, pointOn(c, t))).toBe(false);
    }
  });

  it('finds a way also between things that lie on each other', () => {
    const c = curveBetween(box(0, 0, 200, 200), box(150, 100, 200, 200));
    expect(lineOf(c)).toMatch(/^M[-\d. ]+C[-\d. ]+$/);
    const same = curveBetween(box(0, 0), box(0, 0));
    expect(Number.isFinite(same.from.x + same.to.x + same.near.y)).toBe(true);
  });

  it('keeps clear of the title of an idea', () => {
    const idea = { ...box(0, 0, 500, 300), crown: 220 };
    const c = curveBetween(box(100, -400), idea);
    if (c.sides[1] === 'top') expect(c.to.x).toBeGreaterThanOrEqual(220);
    // where there is a choice, another side is better
    expect(curveBetween(box(-300, -120), idea).sides[1]).toBe('left');
  });

  it('does not tremble between two ways', () => {
    let last = curveBetween(box(0, 0), box(200, 200)).sides;
    let changes = 0;
    for (let i = 0; i < 60; i++) {
      const next = curveBetween(box(0, 0), box(200 + (i % 2), 200 - (i % 3)), last).sides;
      if (next.join() !== last.join()) changes++;
      last = next;
    }
    expect(changes).toBe(0);
  });
});
