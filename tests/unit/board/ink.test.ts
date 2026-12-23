import { describe, expect, it } from 'vitest';
import type { InkObject } from '../../../src/lib/board/types';
import { InkBuilder, inkFrom, type FreshInk } from '../../../src/lib/objects/ink/builder';
import {
  inkBounds,
  inkNear,
  inkTouched,
  inkWithin,
  penOutline
} from '../../../src/lib/objects/ink/stroke';
import { readObject } from '../../../src/lib/board/validate';

const HOW = { pen: 'pen', color: 'ink', size: 4, unit: 1 } as const;
const real = (fresh: FreshInk): InkObject => ({ ...fresh, id: 'a', idea: null, born: 0 });
const through = (...xy: number[]): InkObject => {
  const pts: number[] = [];
  for (let i = 0; i < xy.length; i += 2) pts.push(xy[i], xy[i + 1], 0.5);
  return real(inkFrom(pts, HOW));
};

describe('building a stroke', () => {
  it('starts and ends exactly where the pointer did', () => {
    const b = new InkBuilder('pen', 'ink', 4, false, 1);
    for (let i = 0; i <= 40; i++) b.add(100 + i * 5, 50 + Math.sin(i / 5) * 20, 0.5);
    const ink = b.finish();
    const { pts } = ink;
    expect([ink.x + pts[0], ink.y + pts[1]]).toEqual([100, expect.closeTo(50, 1)]);
    expect(ink.x + pts[pts.length - 3]).toBeCloseTo(300, 1);
    expect(ink.y + pts[pts.length - 2]).toBeCloseTo(50 + Math.sin(8) * 20, 1);
  });

  it('keeps every point within its box, and is fit to be saved', () => {
    const b = new InkBuilder('pen', 'blue', 3, true, 0.25);
    for (let i = 0; i < 200; i++) b.add(-500 + Math.cos(i / 9) * i, 900 + Math.sin(i / 7) * i, i / 200);
    const ink = real(b.finish());
    for (let i = 0; i < ink.pts.length; i += 3) {
      expect(ink.pts[i]).toBeGreaterThanOrEqual(0);
      expect(ink.pts[i]).toBeLessThanOrEqual(ink.of[0]);
      expect(ink.pts[i + 1]).toBeLessThanOrEqual(ink.of[1]);
      expect(ink.pts[i + 2]).toBeGreaterThan(0);
      expect(ink.pts[i + 2]).toBeLessThanOrEqual(1);
    }
    expect(readObject(JSON.parse(JSON.stringify(ink)))).toEqual(ink);
  });

  it('leaves out points too close together to see', () => {
    const b = new InkBuilder('pen', 'ink', 4, false, 1);
    for (let i = 0; i < 500; i++) b.add(10 + i / 500, 10, 0.5);
    expect(b.length).toBeLessThan(4);
    // but far in, the same movement is a drawing
    const near = new InkBuilder('pen', 'ink', 4, false, 1 / 16);
    for (let i = 0; i < 500; i++) near.add(10 + i / 50, 10, 0.5);
    expect(near.length).toBeGreaterThan(40);
  });

  it('makes a dot out of a touch', () => {
    for (const pressed of [true, false]) {
      const b = new InkBuilder('pen', 'ink', 4, pressed, 1);
      b.add(20, 30, 0.1);
      const ink = b.finish();
      expect(ink.pts).toHaveLength(3);
      expect(ink.pts[2]).toBeGreaterThanOrEqual(0.4);
      expect([ink.x, ink.y, ink.w, ink.h]).toEqual([20, 30, 0, 0]);
      expect(penOutline(ink.pts, ink.size).length).toBeGreaterThan(5);
    }
  });

  it('makes a mark out of a touch with the marker', () => {
    const b = new InkBuilder('marker', 'yellow', 20, false, 1);
    b.add(20, 30, 0.5);
    b.add(20.4, 30.2, 0.5);
    const ink = b.finish();
    expect(ink.w).toBeCloseTo(6, 1);
    expect(ink.h).toBe(0);
  });

  it('cuts the trembling off both ends of a marker stroke', () => {
    const b = new InkBuilder('marker', 'yellow', 20, true, 1);
    for (const [x, y] of [[0, 0], [-2, 3], [1, 4]]) b.add(x, y, 0.5);
    for (let x = 5; x <= 200; x += 5) b.add(x, 0, 0.5);
    for (const [x, y] of [[202, 3], [199, 5]]) b.add(x, y, 0.5);
    const { pts, y } = b.finish();
    // both ends run level now
    const slope = (i: number, j: number) =>
      Math.atan2(pts[j * 3 + 1] - pts[i * 3 + 1], pts[j * 3] - pts[i * 3]);
    expect(Math.abs(slope(0, 1))).toBeLessThan(0.4);
    const n = pts.length / 3;
    expect(Math.abs(slope(n - 2, n - 1))).toBeLessThan(0.6);
    expect(y).toBeGreaterThan(-3);
  });

  it('writes thinner when it is quick, and never suddenly', () => {
    const at = (speed: number) => {
      const b = new InkBuilder('pen', 'ink', 4, false, 1);
      for (let i = 0; i < 60; i++) b.add(i * speed, 0, 0.5);
      return b;
    };
    expect(at(12).pressure).toBeLessThan(at(2).pressure);
    const { pts } = at(12).finish();
    for (let i = 5; i < pts.length; i += 3) expect(Math.abs(pts[i] - pts[i - 3])).toBeLessThan(0.2);
  });
});

describe('finding a stroke', () => {
  const corner = through(0, 0, 100, 0, 100, 100);

  it('knows how far its line reaches', () => {
    expect(inkNear(corner, { x: 50, y: 1.9 }, 0)).toBe(true);
    expect(inkNear(corner, { x: 50, y: 8 }, 0)).toBe(false);
    expect(inkNear(corner, { x: 50, y: 8 }, 7)).toBe(true);
    expect(inkBounds(corner).x).toBeLessThan(-1.9);
  });

  it('is touched by an eraser that jumps right across it', () => {
    expect(inkTouched(corner, { x: 50, y: -300 }, { x: 50, y: 300 }, 5)).toBe(true);
    expect(inkTouched(corner, { x: 20, y: 300 }, { x: 60, y: 60 }, 5)).toBe(false);
  });

  it('is within a box when any part of it is', () => {
    expect(inkWithin(corner, { x: 90, y: 40, w: 20, h: 20 })).toBe(true);
    expect(inkWithin(corner, { x: 20, y: 40, w: 20, h: 20 })).toBe(false);
    expect(inkWithin(corner, { x: -10, y: -10, w: 500, h: 500 })).toBe(true);
  });

  it('can be a dot, or perfectly level', () => {
    const dot = through(5, 5);
    expect(inkNear(dot, { x: 5, y: 6 }, 0)).toBe(true);
    expect(inkTouched(dot, { x: 0, y: 5 }, { x: 9, y: 5 }, 1)).toBe(true);
    const level = through(0, 10, 50, 10);
    // made twice as long: it has no height that could say so
    expect(inkNear({ ...level, w: 100 }, { x: 90, y: 11 }, 0)).toBe(true);
  });
});
