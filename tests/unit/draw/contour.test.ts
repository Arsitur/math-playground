import { describe, expect, test } from 'vitest';
import { level, region } from '../../../src/lib/draw/contour';
import { Frame } from '../../../src/lib/draw/frame';
import type { Path } from '../../../src/lib/draw/sample';

const frame = new Frame({ x0: -5, x1: 5, y0: -4, y1: 4 }, 500, 400);
const pairs = (p: Path) => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
const points = (p: Path) => pairs(p).map(([x, y]) => [frame.u(x), frame.v(y)]);
const isClosed = (p: Path) => Math.hypot(p[0] - p.at(-2)!, p[1] - p.at(-1)!) < 1e-9;

/** Area of a union of polygons that do not overlap, in square units of the plane. */
function area(polygons: Path[]): number {
  let total = 0;
  for (const polygon of polygons) {
    const all = points(polygon);
    all.forEach(([x, y], i) => {
      const [u, v] = all[(i + 1) % all.length];
      total += (x * v - u * y) / 2;
    });
  }
  return Math.abs(total);
}

describe('equations', () => {
  test('a circle is one closed line, exactly in its place', () => {
    const { edge, inside } = region((x, y) => x * x + y * y - 4, '=', frame);
    expect(inside).toHaveLength(0);
    expect(edge).toHaveLength(1);
    expect(isClosed(edge[0])).toBe(true);
    for (const [x, y] of points(edge[0])) expect(Math.abs(Math.hypot(x, y) - 2) * 50).toBeLessThan(0.02);
  });

  test('two branches, three circles, tiny circles', () => {
    expect(region((x, y) => x * y - 1, '=', frame).edge).toHaveLength(2);
    const circle = (a: number, b: number, r: number) => (x: number, y: number) =>
      Math.hypot(x - a, y - b) - r;
    const all = [circle(-3, 0, 1), circle(0.013, 0.02, 0.4), circle(3, 1, 1.5)];
    const many = region((x, y) => all.reduce((p, f) => p * f(x, y), 1), '=', frame);
    expect(many.edge).toHaveLength(3);
    // five pixels across, somewhere between the places that are looked at
    expect(region(circle(1.07, 1.03, 0.05), '=', frame).edge).toHaveLength(1);
  });

  test('a line through the nodes, and one that leaves the picture', () => {
    const diagonal = region((x, y) => y - x, '=', frame).edge;
    expect(diagonal).toHaveLength(1);
    for (const [x, y] of points(diagonal[0])) expect(y).toBeCloseTo(x, 3);
    const level = region((_, y) => y, '=', frame).edge;
    expect(level).toHaveLength(1);
    const ends = [points(level[0])[0][0], points(level[0]).at(-1)![0]].sort((a, b) => a - b);
    expect(ends[0]).toBeCloseTo(-5);
    expect(ends[1]).toBeCloseTo(5);
  });

  test('a pole or a jump is not a solution', () => {
    // y = 1/x is not true along x = 0
    const pole = region((x, y) => y - 1 / x, '=', frame).edge;
    expect(pole).toHaveLength(2);
    for (const [x, y] of pole.flatMap(points)) expect(Math.abs(x * y - 1)).toBeLessThan(0.01);
    const steps = region((x, y) => y - Math.floor(x), '=', frame).edge;
    for (const [x, y] of steps.flatMap(points)) {
      expect(Math.min(Math.abs(y - Math.floor(x)), Math.abs(y - Math.floor(x - 0.03)))).toBeLessThan(0.05);
    }
  });

  test('begins where the function begins', () => {
    const { edge } = region((x, y) => y - Math.sqrt(x), '=', frame);
    const xs = edge.flatMap(points).map(([x]) => x);
    expect(Math.min(...xs)).toBeLessThan(0.02);
    expect(edge.length).toBeLessThan(12);
  });

  test('nothing there', () => {
    expect(region((x, y) => x * x + y * y + 1, '=', frame).edge).toHaveLength(0);
    expect(region(() => NaN, '=', frame).edge).toHaveLength(0);
  });

  test('is quick', () => {
    let calls = 0;
    region((x, y) => (calls++, x * x + y * y - 4), '=', frame);
    expect(calls).toBeLessThan(16_000);
  });
});

describe('inequalities', () => {
  test('cover exactly the right area', () => {
    const disk = region((x, y) => x * x + y * y - 4, '<', frame);
    expect(disk.edge).toHaveLength(1);
    expect(area(disk.inside)).toBeCloseTo(4 * Math.PI, 2);
    expect(area(region((x, y) => x * x + y * y - 4, '>=', frame).inside)).toBeCloseTo(80 - 4 * Math.PI, 1);
    expect(area(region((x, y) => y - x, '>', frame).inside)).toBeCloseTo(40, 1);
    expect(area(region(() => -1, '<', frame).inside)).toBeCloseTo(80, 6);
    expect(area(region(() => 1, '<', frame).inside)).toBe(0);
  });

  test('stop where the function stops', () => {
    const under = region((x, y) => y - Math.sqrt(4 - x * x), '<', frame);
    expect(area(under.inside)).toBeCloseTo(2 * Math.PI + 16, 1);
  });
});

test('lines of equal height', () => {
  const [cols, rows] = [51, 41];
  const v = new Float64Array(cols * rows);
  for (let k = 0; k < v.length; k++) v[k] = Math.hypot((k % cols) - 25, Math.floor(k / cols) - 20);
  const pieces = level({ cols, rows, dx: 1, dy: 1, v }, 10);
  expect(pieces.length % 4).toBe(0);
  for (const [x, y] of pairs(pieces)) expect(Math.hypot(x - 25, y - 20)).toBeCloseTo(10, 1);
  expect(pieces.length / 4).toBeGreaterThan(60);
});
