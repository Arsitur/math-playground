import { describe, expect, test } from 'vitest';
import { matrix, type P, type Shape } from '../../../src/lib/math/value';
import {
  angle,
  arc,
  area,
  ball,
  box,
  brace,
  center,
  circle,
  disk,
  ends,
  group,
  label,
  morph,
  outline,
  path,
  perimeter,
  point,
  polygon,
  rect,
  ring,
  rotate,
  scale,
  sector,
  transform
} from '../../../src/lib/math/num/shapes';
import { near, nearPoint } from './helpers';

const { PI } = Math;
const O: P = [0, 0];

const gap = (a: P, b: P) => Math.hypot(...a.map((x, i) => x - (b[i] ?? 0)), ...b.slice(a.length));

const OPEN = new Set([
  'point',
  'segment',
  'arrow',
  'line',
  'ray',
  'path',
  'arc',
  'angle',
  'brace',
  'label'
]);

/**
 * Follows a morph closely and complains about jumps, in three ways:
 * - what is seen: no part of the outline may be far from the outline a moment before. A cut or a
 *   hole that is just opening has no width yet, so round things are left out here;
 * - area, except between a circle, which counts as what it encloses, and an open line;
 * - the centre, unless a line becomes something filled: lines balance by length, areas by area.
 */
function follow(a: Shape, b: Shape, name: string, most = 14, steps = 100): void {
  const far = gap(center(a), center(b));
  const size = Math.max(aroundOf(a), aroundOf(b), far, 1e-9);
  const allowed = (most / steps) * size;
  const thin = [a, b].filter((s) => OPEN.has(s.k)).length;
  const compareAreas = !(thin && [a, b].some((s) => s.k === 'circle'));
  const compareCenters = thin !== 1 && (a.k === 'angle') === (b.k === 'angle');
  const compareEdges = !opensUp(a, b) && !opensUp(b, a);
  let last = a;
  let edge = compareEdges ? seen(a) : [];
  for (let i = 1; i <= steps; i++) {
    const now = morph(a, b, i / steps);
    const at = `${name} at t = ${i / steps}`;
    const jump = Math.abs(Math.abs(area(now)) - Math.abs(area(last)));
    if (compareAreas && !(jump <= allowed * size)) throw new Error(`${at}: area jumps by ${jump}`);
    const moved = gap(center(now), center(last));
    if (compareCenters && !(moved <= allowed)) {
      throw new Error(`${at}: centre jumps by ${moved} of ${size}`);
    }
    if (compareEdges) {
      const next = seen(now);
      const shift = Math.max(farthest(next, edge), farthest(edge, next));
      if (!(shift <= allowed)) throw new Error(`${at}: outline jumps by ${shift} of ${size}`);
      edge = next;
    }
    last = now;
  }
  expect(last, name).toBe(b);
}

const opensUp = (a: Shape, b: Shape): boolean =>
  (a.k === 'disk' || a.k === 'circle') && (b.k === 'ring' || b.k === 'sector' || b.k === 'ball');

const aroundOf = (s: Shape): number => {
  const p = s.k === 'ball' ? 6 * s.r : perimeter(s);
  return Number.isFinite(p) ? p : 1;
};

type Edge = readonly number[];

/** All edges of a shape, part by part. */
function seen(s: Shape): Edge[] {
  if (s.k === 'group') return s.items.flatMap(seen);
  const pts = outline(s, 96, true);
  const edge = (p: P, q: P): Edge => [p[0], p[1], p[2] ?? 0, q[0], q[1], q[2] ?? 0];
  if (pts.length < 2) return pts.map((p) => edge(p, p));
  const closed = !OPEN.has(s.k);
  return pts.slice(closed ? 0 : 1).map((p, i) => edge(p, pts[closed ? (i + 1) % pts.length : i]));
}

/** The largest distance from some of the corners of one shape to the edges of another. */
function farthest(from: Edge[], to: Edge[], looks = 10): number {
  const stride = Math.max(1, Math.floor(from.length / looks));
  let most = 0;
  for (let i = 0; i < from.length; i += stride) {
    let least = Infinity;
    for (const e of to) least = Math.min(least, squaredToEdge(from[i], e));
    most = Math.max(most, least);
  }
  return Math.sqrt(most);
}

function squaredToEdge(p: Edge, e: Edge): number {
  const [dx, dy, dz] = [e[3] - e[0], e[4] - e[1], e[5] - e[2]];
  const [x, y, z] = [p[0] - e[0], p[1] - e[1], p[2] - e[2]];
  const size = dx * dx + dy * dy + dz * dz;
  const t = size > 0 ? Math.min(1, Math.max(0, (dx * x + dy * y + dz * z) / size)) : 0;
  return (x - t * dx) ** 2 + (y - t * dy) ** 2 + (z - t * dz) ** 2;
}

const square = polygon([
  [0, 0],
  [2, 0],
  [2, 2],
  [0, 2]
]);
const triangle = polygon([
  [5, 0],
  [8, 0],
  [5, 2]
]);
const star = polygon(
  Array.from({ length: 10 }, (_, i): P => {
    const r = i % 2 ? 0.5 : 1.3;
    return [r * Math.cos((PI * i) / 5) - 4, r * Math.sin((PI * i) / 5) + 1];
  })
);

const shapes: Record<string, Shape> = {
  point: point([1, 1]),
  segment: ends('segment', [0, 0], [3, 1]),
  arrow: ends('arrow', [4, 0], [3, 5]),
  rect: rect(1, 2, 5, 0.4),
  standing: rect(4, 0, 0.3, 7),
  square,
  triangle,
  star,
  path: path([
    [0, 0],
    [1, 3],
    [2, 0],
    [4, 1]
  ]),
  circle: circle([1, 1], 1.5),
  disk: disk([-1, 2], 1),
  ring: ring([0, 0], 2, 0.4),
  arc: arc([1, 0], 2, 0.3, 2.5),
  sector: sector([0, 1], 2, -0.2, 1.1),
  angle: angle([1, 0], [0, 0], [1, 2]),
  brace: brace([0, 0], [4, 0], 'a')
};

describe('from one kind to any other', () => {
  const names = Object.keys(shapes);
  test.each(names)('%s goes everywhere without a jump', (from) => {
    for (const to of names) follow(shapes[from], shapes[to], `${from} to ${to}`);
  });

  test('is exactly the given shapes at both ends, and beyond', () => {
    for (const a of Object.values(shapes)) {
      for (const b of Object.values(shapes)) {
        expect(morph(a, b, 0)).toBe(a);
        expect(morph(a, b, -1)).toBe(a);
        expect(morph(a, b, 1)).toBe(b);
        expect(morph(a, b, 7)).toBe(b);
      }
    }
  });

  test('starts and ends where the shapes are, seen point by point', () => {
    const apart = (a: Shape, b: Shape) =>
      Math.max(farthest(seen(a), seen(b), 200), farthest(seen(b), seen(a), 200));
    for (const [from, a] of Object.entries(shapes)) {
      for (const [to, b] of Object.entries(shapes)) {
        if (opensUp(a, b) || opensUp(b, a)) continue;
        const start = apart(morph(a, b, 1e-7), a);
        const end = apart(morph(a, b, 1 - 1e-7), b);
        if (!(start < 0.01)) throw new Error(`${from} to ${to} starts ${start} away`);
        if (!(end < 0.01)) throw new Error(`${from} to ${to} ends ${end} away`);
      }
    }
  });
});

describe('unrolling a ring', () => {
  const r = 2;
  const dr = 0.1;
  const flat = rect(5, 1, 2 * PI * r, dr);

  test('keeps its area all the way', () => {
    const a = ring(O, r, dr);
    for (let i = 1; i < 50; i++) {
      const t = i / 50;
      near(area(morph(a, flat, t)), area(a) * (1 - t) + area(flat) * t, 2e-3);
    }
  });

  test('keeps the thickness and the length of the middle line', () => {
    const a = ring(O, r, dr);
    const middle = 2 * PI * (r + dr / 2);
    for (const t of [0.01, 0.2, 0.5, 0.8, 0.99]) {
      const s = morph(a, flat, t);
      const pts = s.k === 'polygon' ? s.pts : [];
      const half = pts.length / 2;
      const line = Array.from({ length: half }, (_, i): P => {
        const [p, q] = [pts[i], pts[pts.length - 1 - i]];
        near(gap(p, q), dr, 1e-3);
        return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      });
      near(perimeter(path(line)), middle * (1 - t) + 2 * PI * r * t, 1e-3);
    }
  });

  test('a lying strip opens at the top', () => {
    const s = morph(ring(O, 1, 0.1), rect(-3, -1, 2 * PI, 0.1), 0.1);
    const pts = s.k === 'polygon' ? s.pts : [];
    const [first, last] = [pts[0], pts[pts.length / 2 - 1]];
    expect(first[1]).toBeGreaterThan(0.5);
    expect(last[1]).toBeGreaterThan(0.5);
    near(first[0] + last[0] + 1, 1 + first[0] + last[0]);
    // mirror images of each other
    nearPoint([first[0] - center(s)[0], 0], [center(s)[0] - last[0], 0], 1e-6);
  });

  test('rings of a disk stand up side by side into the triangle under 2πr', () => {
    const n = 20;
    const step = 2 / n;
    for (let i = 0; i < n; i++) {
      const at = i * step;
      const bar = rect(6 + at, 0, step, 2 * PI * at);
      follow(ring(O, at, step), bar, `ring ${i}`);
    }
  });

  test('neighbours stay neighbours: no ring goes a different way', () => {
    const n = 40;
    const step = 2 / n;
    for (const t of [0.1, 0.5, 0.9]) {
      const centers = Array.from({ length: n }, (_, i) => {
        const at = (i + 1) * step;
        return center(morph(ring(O, at, step), rect(4 + at, 0, step, 2 * PI * at), t));
      });
      for (let i = 2; i < n; i++) {
        const now = gap(centers[i], centers[i - 1]);
        const before = gap(centers[i - 1], centers[i - 2]);
        expect(Math.abs(now - before), `ring ${i} at ${t}`).toBeLessThan(0.05);
      }
    }
  });

  test('and rolls up again', () => {
    const [a, b] = [ring([1, 1], r, dr), flat];
    for (const t of [0.1, 0.35, 0.8]) {
      const there = morph(a, b, t);
      const back = morph(b, a, 1 - t);
      near(area(there), area(back), 1e-12);
      nearPoint(center(there), center(back));
    }
  });

  test('with nothing in the middle, and with no height', () => {
    follow(ring(O, 0, 0.1), rect(3, 0, 0.1, 0), 'the first ring');
    follow(ring(O, 0, 0.1), rect(3, 0, 0, 0), 'to nothing');
    follow(ring(O, 1, 0), rect(3, 0, 6, 0), 'a ring without thickness');
  });

  test('onto a rectangle that is turned', () => {
    const slanted = rotate(rect(0, 0, 2 * PI, 0.1), 0.7);
    follow(ring([1, 1], 1, 0.1), slanted, 'slanted');
    near(area(morph(ring([1, 1], 1, 0.1), slanted, 0.5)), PI * 0.21 * 0.5 + PI * 0.1, 1e-3);
  });
});

describe('straightening slices', () => {
  test('a slice of pizza becomes a triangle without losing any', () => {
    const n = 12;
    const w = (2 * PI) / n;
    for (let i = 0; i < n; i++) {
      const slice = sector(O, 1, i * w, (i + 1) * w);
      const up = i % 2 === 0;
      const x = 3 + (i * w) / 2;
      const to = polygon([
        [x, up ? 0 : 1],
        [x + w, up ? 0 : 1],
        [x + w / 2, up ? 1 : 0]
      ]);
      follow(slice, to, `slice ${i}`);
      for (const t of [0.2, 0.5, 0.8]) near(area(morph(slice, to, t)), w / 2, 1e-9);
    }
  });

  test('a whole disk opens into the triangle 2πr by r, and keeps πr² all the way', () => {
    const r = 1.5;
    const to = polygon([
      [0, 0],
      [2 * PI * r, 0],
      [PI * r, r]
    ]);
    follow(disk([1, 5], r), to, 'disk');
    for (const t of [0.1, 0.5, 0.9]) near(area(morph(disk([1, 5], r), to, t)), PI * r * r, 1e-9);
  });

  test('also into the triangle with a right angle', () => {
    const to = polygon([
      [0, 0],
      [2, 0],
      [2, 4 * PI]
    ]);
    follow(disk(O, 2), to, 'disk');
    for (const t of [0.1, 0.5, 0.9]) near(area(morph(disk(O, 2), to, t)), 4 * PI, 1e-9);
  });

  test('a slice becomes a rectangle half its arc wide', () => {
    const slice = sector(O, 2, 0, 0.5);
    const to = rect(4, 0, 0.5, 2);
    follow(slice, to, 'slice');
    for (const t of [0.2, 0.5, 0.8]) near(area(morph(slice, to, t)), 1, 1e-9);
  });

  test('a circle lies down as a segment of its own length', () => {
    const to = ends('segment', [4, 0], [4 + 2 * PI, 0]);
    for (const t of [0.05, 0.3, 0.7, 0.95]) {
      const s = morph(circle(O, 1), to, t);
      expect(s.k).toBe('path');
      near(perimeter(s), 2 * PI, 1e-3);
    }
  });
});

describe('the same kind', () => {
  test('mixes the numbers', () => {
    expect(morph(rect(0, 0, 1, 2), rect(4, 2, 3, 4), 0.5)).toEqual(rect(2, 1, 2, 3));
    expect(morph(disk([0, 0], 1), disk([2, 4], 3), 0.25)).toEqual(disk([0.5, 1], 1.5));
    expect(morph(ring(O, 1, 1), ring(O, 3, 0), 0.5)).toEqual(ring(O, 2, 0.5));
    expect(morph(ends('arrow', O, [1, 0]), ends('arrow', [2, 2], [3, 4]), 0.5)).toEqual(
      ends('arrow', [1, 1], [2, 2])
    );
    expect(morph(point([0, 0, 0]), point([2, 4, 6]), 0.5)).toEqual(point([1, 2, 3]));
    expect(morph(box([0, 0, 0], 1, 1, 1), box([2, 2, 2], 3, 3, 3), 0.5)).toEqual(
      box([1, 1, 1], 2, 2, 2)
    );
  });

  test('labels travel, and change their words halfway', () => {
    const [a, b] = [label('one', [0, 0]), label('two', [2, 2])];
    expect(morph(a, b, 0.25)).toEqual(label('one', [0.5, 0.5]));
    expect(morph(a, b, 0.75)).toEqual(label('two', [1.5, 1.5]));
  });

  test('a turned polygon turns, and keeps its size', () => {
    for (const a of [0.3, 1, 2, PI, -2.5]) {
      const there = transform(triangle, matrix(2, 2, [Math.cos(a), -Math.sin(a), Math.sin(a), Math.cos(a)]));
      for (const t of [0.25, 0.5, 0.75]) near(area(morph(triangle, there, t)), 3, 1e-9);
      follow(triangle, there, `turned by ${a}`);
    }
  });

  test('a square turned by a quarter turn does not twist', () => {
    const there = polygon([
      [6, 0],
      [6, 2],
      [4, 2],
      [4, 0]
    ]);
    for (const t of [0.2, 0.5, 0.9]) near(area(morph(square, there, t)), 4, 1e-9);
  });

  test('a rectangle that is sheared keeps its area', () => {
    const base = rect(0, 0, 3, 2);
    const there = transform(base, matrix(2, 2, [1, 1.5, 0, 1]));
    for (const t of [0.1, 0.5, 0.9]) near(area(morph(base, there, t)), 6, 1e-9);
  });

  test('polygons keep their corners when the numbers differ', () => {
    const almost = morph(square, star, 1e-9);
    const pts = almost.k === 'polygon' ? almost.pts : [];
    for (const corner of square.k === 'polygon' ? square.pts : []) {
      expect(Math.min(...pts.map((p) => gap(p, corner)))).toBeLessThan(1e-6);
    }
  });
});

describe('several and solid', () => {
  test('groups go item by item, and what is left over grows or shrinks', () => {
    const a = group([rect(0, 0, 1, 1), rect(2, 0, 1, 1)]);
    const b = group([rect(0, 5, 1, 1), rect(2, 5, 1, 1), rect(4, 5, 1, 1)]);
    follow(a, b, 'two to three');
    follow(b, a, 'three to two');
    follow(a, rect(9, 9, 1, 1), 'two to one');
    follow(rect(9, 9, 1, 1), a, 'one to two');
    near(area(morph(a, b, 0.5)), 2.25);
  });

  test('a box swells into a ball, and leans over', () => {
    const cube = box([0, 0, 0], 1, 1, 1);
    follow(cube, ball([3, 0, 0], 0.62), 'box to ball', 20);
    follow(cube, transform(cube, matrix(3, 3, [1, 0.5, 0, 0, 1, 0, 0.3, 0, 1])), 'leaning');
    follow(rect(0, 0, 1, 1), box([0, 0, 0], 1, 1, 1), 'rising');
    follow(disk(O, 1), ball([0, 0, 0], 1), 'disk to ball', 20);
  });

  test('things with nothing in common still meet', () => {
    const cube = box([0, 0, 0], 1, 1, 1);
    follow(cube, triangle, 'box to triangle', 20);
    follow(label('x', [1, 1]), triangle, 'label to triangle');
    follow(point([1, 1]), cube, 'point to box');
    follow(point([1, 1]), ring(O, 1, 1), 'point to ring');
  });
});

describe('odd input', () => {
  test('nothing breaks', () => {
    const odd: Shape[] = [
      polygon([]),
      polygon([[1, 1]]),
      polygon([[1, 1], [1, 1], [1, 1]]),
      path([]),
      path([[0, 0]]),
      group([]),
      disk(O, 0),
      ring(O, 0, 0),
      rect(1, 1, 0, 0),
      ends('segment', [1, 1], [1, 1]),
      sector(O, 1, 0, 0),
      scale(triangle, 0),
      rect(NaN, 0, 1, 1)
    ];
    for (const a of odd) {
      for (const b of [...odd, ...Object.values(shapes)]) {
        for (const t of [0, 0.3, 0.5, 0.7, 1]) {
          expect(morph(a, b, t).t).toBe('shape');
          expect(morph(b, a, t).t).toBe('shape');
        }
        // only what went in undefined may come out undefined
        if (a === odd[odd.length - 1] || b === odd[odd.length - 1]) continue;
        const m = morph(a, b, 0.4);
        const pts = m.k === 'group' ? [] : outline(m);
        if (!pts.every((p) => p.every(Number.isFinite))) {
          throw new Error(`${JSON.stringify(a)} to ${JSON.stringify(b)} is not defined`);
        }
      }
    }
    expect(morph(square, star, NaN)).toBe(square);
  });

  test('is quick enough for hundreds of pieces a frame', () => {
    const start = performance.now();
    for (let i = 0; i < 200; i++) {
      morph(ring(O, i / 100, 0.01), rect(i / 100, 0, 0.01, (2 * PI * i) / 100), 0.37);
    }
    expect(performance.now() - start).toBeLessThan(150);
  });
});
