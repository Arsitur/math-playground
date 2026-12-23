import { describe, expect, test } from 'vitest';
import { Frame } from '../../../src/lib/draw/frame';
import { graph, path, type Path, type Traced } from '../../../src/lib/draw/sample';

const frame = new Frame({ x0: -5, x1: 5, y0: -4, y1: 4 }, 500, 400);

/** The points of a path in the units of the plane. */
const points = (p: Path, f = frame): [number, number][] =>
  Array.from({ length: p.length / 2 }, (_, i) => [f.u(p[2 * i]), f.v(p[2 * i + 1])]);
const visible = ({ paths }: Traced) =>
  paths
    .map((p) => points(p).filter(([x, y]) => Math.abs(x) <= 5 && Math.abs(y) <= 4))
    .filter((p) => p.length > 1);

/** The largest distance in pixels between the drawn line and the function. */
function off(f: (x: number) => number, { paths }: Traced, near = frame): number {
  let worst = 0;
  for (const p of paths) {
    for (let i = 2; i < p.length; i += 2) {
      for (const t of [0.2, 0.5, 0.9]) {
        const x = p[i - 2] + (p[i] - p[i - 2]) * t;
        const y = p[i - 1] + (p[i + 1] - p[i - 1]) * t;
        const real = near.y(f(near.u(x)));
        if (y < 0 || y > near.h || !(real > 0 && real < near.h)) continue;
        // across the line, not straight up: on a steep line those are very different
        const slope = (near.y(f(near.u(x + 1e-3))) - near.y(f(near.u(x - 1e-3)))) / 2e-3;
        worst = Math.max(worst, Math.abs(y - real) / Math.hypot(1, slope));
      }
    }
  }
  return worst;
}

describe('graphs', () => {
  test('one unbroken line, close to the function', () => {
    for (const f of [Math.sin, (x: number) => x ** 2, (x: number) => Math.sin(12 * x), Math.atan]) {
      const traced = graph(f, frame);
      expect(traced.paths).toHaveLength(1);
      expect(off(f, traced)).toBeLessThan(0.2);
    }
  });

  test('a straight line needs few points', () => {
    expect(graph((x) => 2 * x, frame).paths[0].length).toBeLessThan(600);
  });

  test('x as a function of y', () => {
    const [line] = graph((y) => y ** 2, frame, 'y').paths;
    const all = points(line);
    expect(all.some(([x, y]) => Math.abs(y - 1) < 0.02 && Math.abs(x - 1) < 0.05)).toBe(true);
    expect(all.some(([x, y]) => Math.abs(y + 1) < 0.02 && Math.abs(x - 1) < 0.05)).toBe(true);
  });

  test('breaks at a jump and nowhere else', () => {
    const steps = graph(Math.floor, frame);
    expect(visible(steps).length).toBeGreaterThanOrEqual(8);
    for (const p of steps.paths) {
      const ys = points(p).map(([, y]) => y);
      expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(1e-9);
    }
    // on both sides of 0, and the one value at 0 itself
    const sign = graph(Math.sign, frame);
    expect(visible(sign)).toHaveLength(2);
    expect(sign.paths.filter((p) => p.length === 2).map((p) => points(p)[0])).toEqual([[0, 0]]);
  });

  test('very steep is not a jump', () => {
    expect(graph((x) => Math.tanh(1e5 * (x - 0.123)), frame).paths).toHaveLength(1);
    expect(graph((x) => 1 / (1 + Math.exp(-900 * x)), frame).paths).toHaveLength(1);
  });

  test('a pole is not crossed, and both sides reach the edge', () => {
    const parts = graph((x) => 1 / x, frame).paths;
    expect(parts).toHaveLength(2);
    expect(points(parts[0]).at(-1)![1]).toBeLessThan(-4);
    expect(points(parts[1])[0][1]).toBeGreaterThan(4);
    // tan has 3 or 4 of them here, none where a sample lands
    expect(graph(Math.tan, frame).paths).toHaveLength(5);
    expect(graph((x) => 1 / (x - 0.123) ** 2, frame).paths.length).toBeLessThanOrEqual(2);
  });

  test('begins exactly where the function begins', () => {
    const root = graph(Math.sqrt, frame).paths;
    expect(root).toHaveLength(1);
    const [x, y] = points(root[0])[0];
    expect(x).toBeCloseTo(0, 5);
    expect(y).toBeCloseTo(0, 2);
    expect(off(Math.sqrt, graph(Math.sqrt, frame))).toBeLessThan(0.2);
    const arc = graph((x) => Math.sqrt(4 - x * x), frame).paths;
    expect(arc).toHaveLength(1);
    expect(points(arc[0])[0][0]).toBeCloseTo(-2, 5);
    expect(points(arc[0]).at(-1)![0]).toBeCloseTo(2, 5);
    const log = points(graph((x) => (x > 0 ? Math.log(x) : NaN), frame).paths[0]);
    expect(log[0][1]).toBeLessThan(-4);
  });

  test('a single missing point is a hole', () => {
    const f = (x: number) => (x === 2 ? NaN : (x * x - 4) / (x - 2));
    const { paths, holes } = graph(f, frame, 'x', [2]);
    expect(paths).toHaveLength(2);
    expect(holes).toHaveLength(2);
    expect(frame.u(holes[0])).toBeCloseTo(2, 4);
    expect(frame.v(holes[1])).toBeCloseTo(4, 4);
    // the slope of x³ at 2, as in the chapter on limits: rounding must not spoil it near the hole
    const ratio = graph((h) => (h === 0 ? NaN : ((2 + h) ** 3 - 8) / h), frame, 'x', [0]);
    expect(ratio.holes).toHaveLength(2);
    expect(frame.v(ratio.holes[1])).toBeCloseTo(12, 3);
    // the ends of a jump are not holes
    expect(graph((x) => (x === 0 ? NaN : Math.sign(x)), frame, 'x', [0]).holes).toHaveLength(0);
  });

  test('nothing to draw', () => {
    expect(graph(() => NaN, frame).paths).toHaveLength(0);
    expect(graph(() => Infinity, frame).paths).toHaveLength(0);
  });

  test('zoomed far in, it stays exact', () => {
    const near = new Frame({ x0: 0.999999, x1: 1.000001, y0: 0.999997, y1: 1.000003 }, 500, 400);
    const traced = graph((x) => x ** 3, near);
    expect(traced.paths).toHaveLength(1);
    expect(off((x) => x ** 3, traced, near)).toBeLessThan(0.3);
  });

  test('is quick', () => {
    let calls = 0;
    const count = (f: (x: number) => number) => (x: number) => (calls++, f(x));
    graph(count(Math.sin), frame);
    expect(calls).toBeLessThan(1500);
    calls = 0;
    graph(count((x) => Math.sin(1e6 * x)), frame);
    expect(calls).toBeLessThan(60_000);
  });
});

describe('paths', () => {
  test('a circle closes and is round', () => {
    const { paths } = path((t) => [2 * Math.cos(t), 2 * Math.sin(t)], frame, [0, 2 * Math.PI]);
    expect(paths).toHaveLength(1);
    const all = points(paths[0]);
    expect(all[0][0]).toBeCloseTo(all.at(-1)![0], 9);
    for (let i = 1; i < all.length; i++) {
      const middle = Math.hypot((all[i][0] + all[i - 1][0]) / 2, (all[i][1] + all[i - 1][1]) / 2);
      expect(Math.abs(middle - 2) * frame.kx).toBeLessThan(0.15);
    }
  });

  test('a spiral with many turns, and a path that stands still', () => {
    const spiral = path((t) => [(t / 60) * Math.cos(t), (t / 60) * Math.sin(t)], frame, [0, 200]);
    expect(spiral.paths).toHaveLength(1);
    expect(spiral.paths[0].length).toBeGreaterThan(1200);
    expect(spiral.times[0]).toHaveLength(spiral.paths[0].length / 2);
    expect(spiral.times[0].at(-1)).toBe(200);
    const still = path(() => [1, 1], frame, [0, 1]);
    expect(still.paths).toHaveLength(1);
  });

  test('a path that jumps is two paths', () => {
    const { paths } = path((t) => (t < 1 ? [0, t] : [3, t]), frame, [0, 2]);
    expect(paths).toHaveLength(2);
  });

  test('stops where it is not defined', () => {
    const { paths } = path((t) => [t, Math.sqrt(1 - t * t)], frame, [-3, 3]);
    expect(paths).toHaveLength(1);
    expect(points(paths[0])[0][0]).toBeCloseTo(-1, 5);
  });
});
