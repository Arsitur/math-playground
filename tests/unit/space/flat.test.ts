import { describe, expect, it } from 'vitest';
import { clipped, Sheets } from '../../../src/lib/objects/space/flat';
import type { V3 } from '../../../src/lib/objects/space/lens';
import type { Skin } from '../../../src/lib/objects/space/model';
import { trail } from '../../../src/lib/objects/space/trail';

function area({ at, index }: Skin): number {
  let sum = 0;
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => at.subarray(3 * index[t + k], 3 * index[t + k] + 3));
    const [p, q] = [b, c].map((d) => [0, 1, 2].map((k) => d[k] - a[k]));
    sum += Math.hypot(p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]) / 2;
  }
  return sum;
}

describe('flat things', () => {
  it('have the size they should, in small pieces', () => {
    const sheets = new Sheets();
    sheets.quad([0, 0, 0], [1, 0, 0], [1, 0.5, 0], [0, 0.5, 0]);
    expect(area(sheets.skin)).toBeCloseTo(0.5, 6);
    expect(sheets.skin.index.length / 3).toBeGreaterThan(8);
  });

  it('can have bays', () => {
    const sheets = new Sheets();
    // an L, standing upright
    const ring: V3[] = [[0, 0, 0], [0.8, 0, 0], [0.8, 0, 0.2], [0.2, 0, 0.2], [0.2, 0, 0.8], [0, 0, 0.8]];
    sheets.polygon(ring);
    expect(area(sheets.skin)).toBeCloseTo(0.8 * 0.2 + 0.2 * 0.6, 6);
    expect(Math.abs(sheets.skin.normal[1])).toBeCloseTo(1);
    const other = new Sheets();
    other.polygon([...ring].reverse());
    expect(area(other.skin)).toBeCloseTo(0.28, 6);
  });

  it('are cut off where the box ends', () => {
    const sheets = new Sheets();
    sheets.polygon(clipped([[-3, -3, 0], [3, -3, 0], [3, 3, 0], [-3, 3, 0]]));
    expect(area(sheets.skin)).toBeCloseTo(4, 6);
    expect(clipped([[2, 2, 0], [3, 2, 0], [3, 3, 0]])).toHaveLength(0);
  });
});

describe('a curve', () => {
  it('is followed closely where it bends', () => {
    const places = trail((t) => [Math.cos(t), Math.sin(t), t / 7], 0, 6, { parts: 12 });
    for (let k = 1; k < places.length; k++) {
      const [a, b] = [places[k - 1]!, places[k]!];
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      expect(Math.hypot(...m)).toBeGreaterThan(0.997);
    }
  });

  it('has a gap where it jumps and where it does not exist', () => {
    const steps = trail((t) => [t, Math.floor(t * 2) / 4, 0], -0.9, 0.9);
    expect(steps.filter((p) => !p)).toHaveLength(3);
    const parts = trail((t) => (Math.abs(t) < 0.3 ? null : [t, 0, 0]), -1, 1);
    expect(parts.filter((p) => !p)).toHaveLength(1);
    // it goes on right up to where it ends
    const ends = parts.flatMap((p) => (p ? [Math.abs(p[0])] : []));
    expect(Math.min(...ends)).toBeLessThan(0.301);
  });

  it('goes up along a pole without crossing over', () => {
    const pole = trail((t) => [t, 0, 0.1 / t], -1, 1);
    for (let k = 1; k < pole.length; k++) {
      const [a, b] = [pole[k - 1], pole[k]];
      if (a && b && Math.abs(a[2]) < 1 && Math.abs(b[2]) < 1) expect(Math.sign(a[0])).toBe(Math.sign(b[0]));
    }
  });
});
