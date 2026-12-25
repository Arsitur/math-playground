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

/** How far the worst of some places is from where they should be, in pixels. */
const worst = (paths: Path[], off: (x: number, y: number) => number) =>
  Math.max(...paths.flatMap(points).map(([x, y]) => Math.abs(off(x, y)) * 50));
const longest = (paths: Path[]) =>
  paths.map((p) => pairs(p).slice(1).reduce((sum, [x, y], k) => sum + Math.hypot(x - p[2 * k], y - p[2 * k + 1]), 0));

describe('equations whose sides only touch', () => {
  test('a line where neither side is ever smaller', () => {
    for (const f of [
      (x: number, y: number) => (x - y) ** 2,
      (x: number, y: number) => -((x - y) ** 2),
      (x: number, y: number) => x * x - 2 * x * y + y * y,
      (x: number, y: number) => (x - y) ** 4,
      (x: number, y: number) => Math.abs(x - y),
      (x: number, y: number) => Math.sqrt(Math.abs(x - y)),
      (x: number, y: number) => 1 - Math.cos(x - y)
    ]) {
      const { edge, points: alone, inside } = region(f, '=', frame);
      expect(edge.length, `${f}`).toBeGreaterThan(0);
      expect(worst(edge, (x, y) => (f(1, 0) === 1 - Math.cos(1) ? Math.sin((x - y) / 2) : x - y)), `${f}`).toBeLessThan(0.05);
      // from one side of the picture to the other
      expect(Math.max(...longest(edge)), `${f}`).toBeGreaterThan(560);
      expect(alone, `${f}`).toHaveLength(0);
      expect(inside, `${f}`).toHaveLength(0);
    }
  });

  test('a circle, closed, and two lines through each other', () => {
    const { edge } = region((x, y) => (x * x + y * y - 4) ** 2, '=', frame);
    expect(edge).toHaveLength(1);
    expect(isClosed(edge[0])).toBe(true);
    expect(worst(edge, (x, y) => Math.hypot(x, y) - 2)).toBeLessThan(0.05);
    expect(longest(edge)[0]).toBeCloseTo(2 * Math.PI * 100, -1);
    const cross = region((x, y) => x * x * y * y, '=', frame).edge;
    expect(cross).toHaveLength(2);
    const [first, second] = longest(cross).sort((a, b) => a - b);
    expect(first).toBeCloseTo(402, -1);
    expect(second).toBeCloseTo(502, -1);
  });

  test('one that touches and one that crosses', () => {
    const { edge } = region((x, y) => (x - y) ** 2 * (x + y), '=', frame);
    expect(worst(edge, (x, y) => Math.min(Math.abs(x - y), Math.abs(x + y)))).toBeLessThan(0.2);
    // both are there from one end to the other
    const [first, second] = longest(edge).sort((a, b) => b - a);
    expect(first).toBeGreaterThan(560);
    expect(second).toBeGreaterThan(560);
  });

  test('a corner', () => {
    const { edge } = region((x, y) => (Math.abs(x) + Math.abs(y) - 2) ** 2, '=', frame);
    expect(worst(edge, (x, y) => Math.abs(x) + Math.abs(y) - 2)).toBeLessThan(0.05);
    expect(longest(edge).reduce((a, b) => a + b, 0)).toBeCloseTo(4 * Math.hypot(100, 100), -1.5);
  });

  test('comes to 0 from one side and jumps away on the other', () => {
    const { edge } = region((x) => ((x % 1) + 1) % 1, '=', frame);
    expect(worst(edge, (x) => x - Math.round(x))).toBeLessThan(0.05);
    expect(edge.length).toBeGreaterThanOrEqual(9);
  });

  test('single points', () => {
    const at = (f: (x: number, y: number) => number) => {
      const { points: alone, edge } = region(f, '=', frame);
      expect(edge, `${f}`).toHaveLength(0);
      return points(alone).map(([x, y]) => [Number(x.toFixed(3)) + 0, Number(y.toFixed(3)) + 0]);
    };
    expect(at((x, y) => x * x + y * y)).toEqual([[0, 0]]);
    expect(at((x, y) => (x - 1.234) ** 2 + 5 * (y + 0.777) ** 2)).toEqual([[1.234, -0.777]]);
    expect(at((x, y) => Math.abs(x - 1) + Math.abs(y - 2))).toEqual([[1, 2]]);
    expect(at((x, y) => Math.hypot(x - 1, y))).toEqual([[1, 0]]);
    const grid = at((x, y) => Math.sin(x) ** 2 + Math.sin(y) ** 2);
    expect(grid).toHaveLength(9);
    for (const [x, y] of grid) expect(Math.hypot(Math.sin(x), Math.sin(y))).toBeLessThan(0.002);
  });

  test('a curve with a point that belongs to it and stands alone', () => {
    const { edge, points: alone } = region((x, y) => y * y - x * x * (x - 1), '=', frame);
    expect(points(alone).map(([x, y]) => Math.hypot(x, y) < 1e-3)).toEqual([true]);
    expect(Math.min(...edge.flatMap(points).map(([x]) => x))).toBeCloseTo(1, 2);
  });

  test('what only comes close is no solution', () => {
    for (const f of [
      (x: number, y: number) => (x - y) ** 2 + 1e-4,
      (x: number, y: number) => x * x + y * y + 1e-4,
      (x: number, y: number) => Math.abs(x - y) + 0.01,
      (x: number, y: number) => Math.cosh(x * y)
    ]) {
      const { edge, points: alone, inside } = region(f, '=', frame);
      expect([edge.length, alone.length, inside.length], `${f}`).toEqual([0, 0, 0]);
    }
  });
});

describe('equations that hold all over some area', () => {
  test('|x + y| = |x| + |y|, where both have the same sign', () => {
    const { edge, inside } = region((x, y) => Math.abs(x + y) - (Math.abs(x) + Math.abs(y)), '=', frame);
    expect(area(inside)).toBeCloseTo(40, 0);
    expect(worst(edge, (x, y) => Math.min(Math.abs(x), Math.abs(y)))).toBeLessThan(0.1);
  });

  test('between two jumps', () => {
    const { inside } = region((x) => Math.floor(x), '=', frame);
    expect(area(inside)).toBeCloseTo(8, 1);
    expect(area(region((x, y) => Math.floor(x) - Math.floor(y), '=', frame).inside)).toBeCloseTo(8, 0);
    expect(area(region((x, y) => Math.max(x, y) - x, '=', frame).inside)).toBeCloseTo(40, 0);
  });

  test('everywhere, whatever is lost in rounding', () => {
    const [left, right] = [(x: number, y: number) => (x + y) ** 2, (x: number, y: number) => x * x + 2 * x * y + y * y];
    const { edge, points: alone, inside } = region((x, y) => left(x, y) - right(x, y), '=', frame, (x, y) =>
      Math.max(Math.abs(left(x, y)), Math.abs(right(x, y)))
    );
    expect(area(inside)).toBeCloseTo(80, 6);
    expect([edge.length, alone.length]).toEqual([0, 0]);
    // and an inequality between the same two
    for (const [op, all] of [['<=', 80], ['>=', 80], ['<', 0], ['>', 0]] as const) {
      const { inside } = region((x, y) => left(x, y) - right(x, y), op, frame, () => 30);
      expect(area(inside), op).toBeCloseTo(all, 6);
    }
  });

  test('on one side of a line, whatever is lost in rounding', () => {
    // the root of a square is only the same where x + y is not negative
    const { inside } = region((x, y) => Math.sqrt(x * x + 2 * x * y + y * y) - (x + y), '=', frame);
    expect(area(inside)).toBeCloseTo(40, 0);
  });

  test('a power that is tiny in a wide area is 0 only in the middle', () => {
    const { edge, inside } = region((x) => x ** 20, '=', frame);
    expect(inside).toHaveLength(0);
    expect(worst(edge, (x) => x)).toBeLessThan(0.05);
    expect(longest(edge)).toHaveLength(1);
    expect(longest(edge)[0]).toBeCloseTo(402, -1);
  });
});

describe('inequalities', () => {
  test('where both sides touch', () => {
    // true only along the line, everywhere but there, everywhere, nowhere
    const f = (x: number, y: number) => (x - y) ** 2;
    const [only, but, all, none] = (['<=', '>', '>=', '<'] as const).map((op) => region(f, op, frame));
    expect([area(only.inside), only.edge.length]).toEqual([0, 1]);
    expect(area(but.inside)).toBeCloseTo(80, 6);
    expect(but.edge).toHaveLength(1);
    expect(area(all.inside)).toBeCloseTo(80, 6);
    expect(all.edge).toHaveLength(0);
    expect([area(none.inside), none.edge.length]).toEqual([0, 0]);
    expect(region((x, y) => x * x + y * y, '<=', frame).points).toHaveLength(2);
    expect(region((x, y) => x * x + y * y, '>', frame).points).toHaveLength(2);
    expect(region((x, y) => x * x + y * y, '>=', frame).points).toHaveLength(0);
  });

  test('0 belongs to the side that it belongs to', () => {
    const bigger = (x: number, y: number) => Math.max(x, y) - x;
    expect(area(region(bigger, '<=', frame).inside)).toBeCloseTo(40, 0);
    expect(area(region(bigger, '>', frame).inside)).toBeCloseTo(40, 0);
    expect(area(region(bigger, '>=', frame).inside)).toBeCloseTo(80, 6);
    // |x + y| is never larger than |x| + |y|, and nothing ends where it is the same
    const { edge, inside } = region((x, y) => Math.abs(x + y) - (Math.abs(x) + Math.abs(y)), '<=', frame);
    expect(area(inside)).toBeCloseTo(80, 6);
    expect(edge).toHaveLength(0);
  });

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
