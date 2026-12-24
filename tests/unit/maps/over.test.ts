import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { wordsOver, type Word } from '../../../src/lib/objects/maps/over';
import { along, between, type Span } from '../../../src/lib/objects/maps/way';

const line: Span = [0, 300];

describe('the way from one line to the next', () => {
  it('goes straight down, and straight into the other', () => {
    const at = (part: number) => along([10, 0], [200, 100], part);
    expect(at(0)).toEqual([10, 0]);
    expect(at(1)).toEqual([200, 100]);
    expect(at(0.5)[0]).toBeCloseTo(105);
    expect(at(0.5)[1]).toBeCloseTo(50);
    expect(at(0.1)[0]).toBeLessThan(18);
  });

  it('is known between two heights', () => {
    const [from, to] = between([10, 0], [200, 100], 76, 92)!;
    expect(to).toBeLessThan(200);
    expect(to).toBeGreaterThan(from);
    expect(from).toBeGreaterThan(130);
    // the other way round it is the same, seen in a mirror
    const [a, b] = between([200, 0], [10, 100], 76, 92)!;
    expect(a).toBeCloseTo(210 - to);
    expect(b).toBeCloseTo(210 - from);
    expect(between([10, 0], [200, 100], 110, 120)).toBeNull();
    expect(between([NaN, 0], [200, 100], 10, 20)).toBeNull();
  });
});

describe('words over a line', () => {
  const value = (x: number, w = 40): Word => ({ of: [x, x], w, side: -1 });
  const step = (x: number, w = 60): Word => ({ of: [x, x], w, side: 1 });

  it('stand before and after their places', () => {
    expect(wordsOver([value(100), step(110)], [], line)).toEqual([50, 120]);
    expect(wordsOver([value(100)], [], line)).toEqual([50]);
    expect(wordsOver([], [], line)).toEqual([]);
  });

  it('change sides where there is no room', () => {
    const [first, second] = wordsOver([value(10), step(14)], [], line);
    expect(first).toBeGreaterThanOrEqual(10);
    expect(second).toBeGreaterThanOrEqual(first + 40);
  });

  it('go to where no line goes through them', () => {
    // it comes from the left, so the words are to the right, and close
    expect(wordsOver([value(150)], [[110, 148]], line)).toEqual([160]);
    // a step comes down from the right, and there is no room to the left of it
    const [first, second] = wordsOver([value(20), step(60)], [[21, 60], [62, 110]], line);
    expect(first).toBe(120);
    expect(second).toBeGreaterThanOrEqual(first + 40);
  });

  it('stand in the middle of a step that is wide enough, and beside a short one', () => {
    const inside = (from: number, to: number, w = 80): Word => ({ of: [from, to], w, side: 0 });
    expect(wordsOver([inside(20, 180)], [[20, 20], [170, 180]], line)).toEqual([60]);
    const [left] = wordsOver([inside(20, 24)], [[20, 20], [24, 60]], line);
    expect(left).toBe(70);
    expect(wordsOver([inside(276, 280)], [[276, 280], [280, 280]], line)[0]).toBe(186);
  });

  it('never cover each other, and stay on the line when there is room for all', async () => {
    const word = fc.record({
      of: fc.integer({ min: 0, max: 400 }).map((x) => [x, x] as const),
      w: fc.integer({ min: 10, max: 120 }),
      side: fc.constantFrom<Word['side']>(-1, 0, 1)
    });
    const passing = fc
      .tuple(fc.integer({ min: -50, max: 450 }), fc.integer({ min: 0, max: 90 }))
      .map(([x, w]): Span => [x, x + w]);
    await fc.assert(
      fc.property(word, word, fc.array(passing, { maxLength: 6 }), (a, b, lines) => {
        const [first, second] = wordsOver([a, b], lines, [0, 400]);
        expect(second).toBeGreaterThanOrEqual(first + a.w);
        expect(first).toBeGreaterThanOrEqual(-1e-9);
        expect(second + b.w).toBeLessThanOrEqual(400 + 1e-9);
      })
    );
  });
});
