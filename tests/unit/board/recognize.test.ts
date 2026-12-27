import { describe, expect, it } from 'vitest';
import { recognize } from '../../../src/lib/board/recognize';
import type { Point } from '../../../src/lib/board/types';

/** The same "random" hand every time. */
function hand(seed: number): () => number {
  let s = seed * 7919 + 17;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648 - 0.5;
  };
}

/** Walks along corners like a hand: a slow wobble, a little tremble, and never quite closed. */
function drawn(corners: readonly Point[], seed: number, wobble = 0.03): Point[] {
  const next = hand(seed);
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  const [p1, p2] = [next() * 6, next() * 6];
  const path: Point[] = [];
  let far = 0;
  for (let i = 1; i < corners.length; i++) {
    const [a, b] = [corners[i - 1], corners[i]];
    const long = Math.hypot(b.x - a.x, b.y - a.y);
    for (let d = 0; d < long; d += 4) {
      const t = d / long;
      const w = (far + d) / size;
      path.push({
        x: a.x + (b.x - a.x) * t + (Math.sin(w * 3 + p1) * 0.35 * wobble + next() * 0.008) * size,
        y: a.y + (b.y - a.y) * t + (Math.cos(w * 2.6 + p2) * 0.35 * wobble + next() * 0.008) * size
      });
    }
    far += long;
  }
  return path;
}

const ring = (rx: number, ry: number, turn = 0, round = 1.02): Point[] =>
  Array.from({ length: 61 }, (_, i) => {
    const t = (i / 60) * Math.PI * 2 * round;
    const [x, y] = [rx * Math.cos(t), ry * Math.sin(t)];
    return {
      x: 300 + x * Math.cos(turn) - y * Math.sin(turn),
      y: 300 + x * Math.sin(turn) + y * Math.cos(turn)
    };
  });
const at = (...xy: number[]): Point[] =>
  Array.from({ length: xy.length / 2 }, (_, i) => ({ x: xy[2 * i], y: xy[2 * i + 1] }));

/** How many of forty different hands get this shape recognized as `shape`. */
function rate(corners: readonly Point[], shape: string): number {
  let good = 0;
  for (let seed = 1; seed <= 40; seed++) {
    if (recognize(drawn(corners, seed))?.shape === shape) good++;
  }
  return good / 40;
}

describe('shapes drawn by hand', () => {
  it.each([
    ['line', at(0, 0, 300, 40)],
    ['line', at(0, 0, 40, -200)],
    ['circle', ring(120, 120)],
    ['circle', ring(40, 40)],
    ['ellipse', ring(200, 90)],
    ['ellipse', ring(180, 80, 0.6)],
    ['rectangle', at(0, 0, 300, 0, 300, 200, 0, 200, 0, 0)],
    ['rectangle', at(0, 0, 60, 0, 60, 60, 0, 60, 0, 0)],
    ['triangle', at(0, 200, 150, 0, 300, 200, 0, 200)],
    ['triangle', at(0, 0, 0, 200, 260, 200, 0, 0)]
  ])('are nearly always taken for the right thing: %s', (shape, corners) => {
    expect(rate(corners, shape)).toBeGreaterThanOrEqual(0.95);
  });

  it('do not depend on where or which way round they start', () => {
    const [a, b, c, d] = at(0, 0, 300, 0, 300, 200, 0, 200);
    const middle = { x: 150, y: 0 };
    expect(rate([b, c, d, a, b], 'rectangle')).toBeGreaterThanOrEqual(0.95);
    expect(rate([d, c, b, a, d], 'rectangle')).toBeGreaterThanOrEqual(0.95);
    expect(rate([middle, b, c, d, a, middle], 'rectangle')).toBeGreaterThanOrEqual(0.9);
  });
});

describe('what it makes of them', () => {
  it('levels a line that is nearly level and leaves a slanted one slanted', () => {
    const flat = recognize(at(0, 0, 50, 1, 100, 2, 150, 3, 200, 5, 250, 6, 300, 8))!;
    expect(new Set(flat.points.map((p) => p.y.toFixed(6))).size).toBe(1);
    expect(flat.points[0].x).toBeCloseTo(0, 0);
    const slanted = recognize(drawn(at(0, 0, 200, 120), 3, 0.01))!;
    expect(slanted.points.at(-1)!.y - slanted.points[0].y).toBeGreaterThan(100);
  });

  it('makes circles round and rectangles square to the paper', () => {
    const circle = recognize(drawn(ring(100, 96), 5))!;
    const middle = { x: 0, y: 0 };
    for (const p of circle.points) {
      middle.x += p.x / circle.points.length;
      middle.y += p.y / circle.points.length;
    }
    // the first point comes twice, which pulls the average a little
    const radii = circle.points.map((p) => Math.hypot(p.x - middle.x, p.y - middle.y));
    expect(Math.max(...radii) - Math.min(...radii)).toBeLessThan(4);

    const box = recognize(drawn(at(0, 0, 300, 4, 298, 200, 0, 196, 0, 0), 7))!;
    const sides = new Set(box.points.map((p) => p.x.toFixed(3)));
    const lefts = box.points.filter((p) => p.x.toFixed(3) === [...sides][0]);
    expect(lefts.length).toBeGreaterThan(5);
    const [first, last] = [box.points[0], box.points.at(-1)!];
    expect(Math.hypot(first.x - last.x, first.y - last.y)).toBeLessThan(1e-6);
  });
});

describe('what is not a shape', () => {
  it.each([
    ['nothing', []],
    ['a dot', at(5, 5)],
    ['a dot held still', Array.from({ length: 30 }, () => ({ x: 5, y: 5 }))],
    ['a tick', at(0, 60, 30, 100, 110, 0)],
    ['a spiral', Array.from({ length: 200 }, (_, i) => ({ x: Math.cos(i / 10) * i, y: Math.sin(i / 10) * i }))],
    ['a half circle', ring(100, 100, 0, 0.5)]
  ] as [string, Point[]][])('stays as it was drawn: %s', (_, path) => {
    expect(recognize(path.length > 2 && path.length < 10 ? drawn(path, 2) : path)).toBeNull();
  });

  it('turns a sine wave into a wave when enabled, and leaves it raw when disabled', () => {
    const wave = Array.from({ length: 80 }, (_, i) => ({ x: i * 5, y: Math.sin(i / 6) * 50 }));
    expect(recognize(wave)?.shape).toBe('wave');
    expect(recognize(wave, new Set(['line', 'circle', 'ellipse', 'rectangle', 'triangle']))).toBeNull();

    const verticalWave = Array.from({ length: 90 }, (_, i) => ({ x: Math.sin(i / 14) * 60, y: i * 3 }));
    expect(recognize(verticalWave)?.shape).toBe('wave');
    expect(recognize(verticalWave, new Set(['line', 'circle', 'ellipse', 'rectangle', 'triangle']))).toBeNull();
  });
});
