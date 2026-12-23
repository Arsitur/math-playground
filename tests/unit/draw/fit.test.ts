import { describe, expect, it } from 'vitest';
import { fit } from '../../../src/lib/draw/fit';
import type { View } from '../../../src/lib/math/world-types';

const size = { w: 420, h: 300 };
const curve = (f: (x: number) => number): View => ({ k: 'curve', along: 'x', f, name: 'x' });

describe('a window that shows things well', () => {
  it('has a usual size when there is nothing on it', () => {
    const { window, even } = fit([], size);
    expect([window.x0, window.x1]).toEqual([-5, 5]);
    expect(even).toBe(true);
  });

  it('runs where the name of the axis runs', () => {
    const { window } = fit([curve((x) => x * x)], { ...size, known: [0, 3] });
    expect(window.x0).toBeLessThan(0);
    expect(window.x0).toBeGreaterThan(-0.5);
    expect(window.x1).toBeGreaterThan(3);
    expect(window.y1).toBeGreaterThan(9);
    expect(window.y1).toBeLessThan(11);
  });

  it('is not carried away by a pole', () => {
    const { window } = fit([curve((x) => 1 / x)], size);
    expect(window.y1).toBeLessThan(30);
    expect(window.y0).toBeGreaterThan(-30);
  });

  it('is about the waves and not about how high they are', () => {
    const { window } = fit([curve((x) => 1000 + Math.sin(x))], size);
    expect(window.y0).toBeGreaterThan(990);
  });

  it('shows all of a circle, and shows it round', () => {
    const { window, even } = fit(
      [{ k: 'implicit', f: (x, y) => x * x + y * y - 100, op: '=' }],
      size
    );
    expect(even).toBe(true);
    expect(window.y0).toBeLessThan(-10);
    expect(window.y1).toBeGreaterThan(10);
    expect((window.x1 - window.x0) / size.w).toBeCloseTo((window.y1 - window.y0) / size.h);
  });

  it('finds a small one too', () => {
    const { window } = fit([{ k: 'implicit', f: (x, y) => x * x + y * y - 0.25, op: '=' }], size);
    expect(window.y1).toBeLessThan(1);
  });

  it('keeps the origin next to a point that is not far away', () => {
    const at = () => ({ t: 'shape', k: 'point', p: [3, 2] }) as const;
    const { window } = fit([{ k: 'shapes', n: 1, at, axes: [] }], size);
    expect(window.x0).toBeLessThanOrEqual(0);
    expect(window.x1).toBeGreaterThan(3);
  });

  it('has room around a single number', () => {
    const { window } = fit([curve(() => 7)], size);
    expect(window.y0).toBeLessThan(7);
    expect(window.y1).toBeGreaterThan(7);
  });
});
