import { describe, expect, it } from 'vitest';
import type { Relation } from '../../../src/lib/math/world-types';
import { Room } from '../../../src/lib/objects/space/lens';
import { touchingIn } from '../../../src/lib/objects/space/touching';

type F = (x: number, y: number, z: number) => number;
const room = new Room({ x: [-3, 3], y: [-3, 3], z: [-3, 3] }, true);
const places = (f: F, op: Relation = '=', where = room) => {
  const { points, isMore } = touchingIn({ f, op }, where);
  return { isMore, points: points.map((p) => where.numbers(p).map((x) => Math.round(x * 1e4) / 1e4 + 0)) };
};
const dist = (...at: readonly [number, number, number]): F => (x, y, z) =>
  (x - at[0]) ** 2 + (y - at[1]) ** 2 + (z - at[2]) ** 2;

describe('equations in space whose sides only touch', () => {
  it('are true in one place', () => {
    expect(places(dist(0, 0, 0))).toEqual({ isMore: false, points: [[0, 0, 0]] });
    expect(places(dist(1.234, -0.5, 2.1))).toEqual({ isMore: false, points: [[1.234, -0.5, 2.1]] });
    expect(places((x, y, z) => Math.abs(x - 1) + Math.abs(y) + Math.abs(z + 1)).points).toEqual([[1, 0, -1]]);
    expect(places((x, y, z) => -dist(1, 1, 1)(x, y, z)).points).toEqual([[1, 1, 1]]);
  });

  it('are true in several places', () => {
    const two = places((x, y, z) => dist(1, 1, 1)(x, y, z) * dist(-1.5, 0, 0.3)(x, y, z));
    expect(two.isMore).toBe(false);
    expect(two.points.sort((a, b) => a[0] - b[0])).toEqual([
      [-1.5, 0, 0.3],
      [1, 1, 1]
    ]);
  });

  it('say when it is a whole line or a surface', () => {
    for (const f of [
      (x, y) => x * x + y * y,
      (x, y, z) => (x + y + z) ** 2,
      (x, y, z) => (x * x + y * y + z * z - 4) ** 2,
      (x, y, z) => Math.abs(x - 0.4 * y + z)
    ] satisfies F[]) {
      expect(places(f), f.toString()).toEqual({ isMore: true, points: [] });
    }
  });

  it('are nowhere when the sides do not meet, or go through each other', () => {
    for (const f of [
      (x, y, z) => x * x + y * y + z * z + 0.001,
      (x, y, z) => x * x + y * y + z * z - 4,
      (x, y, z) => x + y + z,
      (x, y, z) => Math.sin(x * y) + Math.cos(z),
      () => NaN,
      (x, y, z) => Math.sqrt(-1 - x * x - y * y - z * z),
      (x, y, z) => 1 / (x * x + y * y + z * z)
    ] satisfies F[]) {
      expect(places(f), f.toString()).toEqual({ isMore: false, points: [] });
    }
  });

  it('count for an inequality only when it is true there and not around', () => {
    // F ≤ 0 holds only where F touches 0 from above; F < 0 holds nowhere
    expect(places(dist(1, 0, 0), '<=').points).toEqual([[1, 0, 0]]);
    expect(places(dist(1, 0, 0), '<').points).toEqual([]);
    expect(places((x, y, z) => -dist(1, 0, 0)(x, y, z), '>=').points).toEqual([[1, 0, 0]]);
    // here it holds everywhere
    expect(places((x, y, z) => -dist(1, 0, 0)(x, y, z), '<=').points).toEqual([]);
    expect(places(dist(1, 0, 0), '>=').points).toEqual([]);
  });

  it('does not ask much', () => {
    let calls = 0;
    touchingIn({ op: '=', f: (x, y, z) => (calls++, Math.sin(3 * x) * Math.cos(2 * y) + z / 5) }, room);
    expect(calls).toBeLessThan(20_000);
  });
});
