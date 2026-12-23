import * as fc from 'fast-check';
import { describe as suite, expect, test } from 'vitest';
import { matrix, type P, type Shape } from '../../../src/lib/math/value';
import {
  angle,
  arc,
  area,
  ball,
  bounds,
  box,
  brace,
  center,
  circle,
  contains,
  describe,
  disk,
  ends,
  group,
  label,
  mirror,
  move,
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
const rotation = (a: number) =>
  matrix(2, 2, [Math.cos(a), -Math.sin(a), Math.sin(a), Math.cos(a)]);

const triangle = polygon([
  [0, 0],
  [4, 0],
  [0, 3]
]);
const L = polygon([
  [0, 0],
  [2, 0],
  [2, 1],
  [1, 1],
  [1, 3],
  [0, 3]
]);

/** One of every flat kind that has an inside. */
const filled: [string, Shape][] = [
  ['rect', rect(1, 2, 3, 0.5)],
  ['triangle', triangle],
  ['L', L],
  ['disk', disk([1, -2], 1.5)],
  ['circle', circle([1, -2], 1.5)],
  ['ring', ring([2, 1], 1, 0.3)],
  ['sector', sector([-1, 1], 2, 0.4, 2.1)],
  ['group', group([rect(0, 0, 1, 1), disk([3, 0], 0.5)])]
];
const everything: [string, Shape][] = [
  ...filled,
  ['point', point([1, 2])],
  ['segment', ends('segment', [0, 1], [3, 5])],
  ['line', ends('line', [0, 1], [3, 5])],
  ['ray', ends('ray', [0, 1], [3, 5])],
  ['arrow', ends('arrow', [0, 1], [3, 5])],
  [
    'path',
    path([
      [0, 0],
      [3, 4],
      [3, 0]
    ])
  ],
  ['arc', arc([1, 1], 2, 0, PI / 2)],
  ['angle', angle([1, 0], [0, 0], [0, 2])],
  ['label', label('hi', [1, 2])],
  ['brace', brace([0, 0], [2, 0], 'dx')],
  ['box', box([1, 1, 1], 1, 2, 3)],
  ['ball', ball([0, 1, 2], 1.5)]
];

suite('area', () => {
  test('of every kind', () => {
    near(area(rect(0, 0, 3, 2)), 6);
    near(area(triangle), 6);
    near(area(L), 4);
    near(area(disk(O, 2)), 4 * PI);
    near(area(circle(O, 2)), 4 * PI);
    near(area(ring(O, 2, 0.1)), PI * (2.1 ** 2 - 4));
    near(area(sector(O, 2, 0, PI / 2)), PI);
    near(area(box([0, 0, 0], 1, 2, 3)), 6);
    near(area(ball([0, 0, 0], 2)), (32 * PI) / 3);
    near(area(group([rect(0, 0, 1, 1), rect(5, 5, 2, 2)])), 5);
  });

  test('of thin things is 0', () => {
    for (const s of [
      ends('segment', O, [1, 1]),
      ends('line', O, [1, 1]),
      point([1, 1]),
      arc(O, 1, 0, 1),
      label('x', O),
      polygon([]),
      polygon([[1, 1]]),
      path([])
    ]) {
      expect(area(s)).toBe(0);
    }
  });

  test('counts negatively below the axis, to the left, and for a ring that shrinks', () => {
    near(area(rect(0, 0, 0.1, -5)), -0.5);
    near(area(rect(1, 0, -0.1, 5)), -0.5);
    near(area(rect(1, 0, -0.1, -5)), 0.5);
    near(area(ring(O, 3, -1)), PI * (4 - 9));
    near(area(sector(O, 1, 1, 0)), -0.5);
  });

  test('of a closed path is what it encloses', () => {
    const open: P[] = [
      [0, 0],
      [4, 0],
      [0, 3]
    ];
    expect(area(path(open))).toBe(0);
    near(area(path([...open, [0, 0]])), 6);
  });

  test('of a polygon does not depend on direction or place', () => {
    near(area(polygon([...triangle.k === 'polygon' ? triangle.pts : []].reverse())), 6);
    near(area(move(triangle, [1e6, -1e6])), 6, 1e-9);
  });

  test('of a tilted polygon in space', () => {
    const tilted = polygon([
      [0, 0, 0],
      [1, 0, 1],
      [1, 1, 1],
      [0, 1, 0]
    ]);
    near(area(tilted), Math.SQRT2);
  });
});

suite('length', () => {
  test('of every kind', () => {
    near(perimeter(ends('segment', [0, 0], [3, 4])), 5);
    near(perimeter(ends('arrow', [0, 0, 0], [2, 3, 6])), 7);
    near(perimeter(rect(0, 0, 3, -2)), 10);
    near(perimeter(triangle), 12);
    near(perimeter(circle(O, 3)), 6 * PI);
    near(perimeter(disk(O, 3)), 6 * PI);
    near(perimeter(ring(O, 3, 1)), 14 * PI);
    near(perimeter(arc(O, 2, 0, PI)), 2 * PI);
    near(perimeter(sector(O, 2, 0, PI)), 2 * PI + 4);
    near(perimeter(path([[0, 0], [3, 4], [3, 0]])), 9);
    near(perimeter(angle([1, 0], O, [0, 5])), PI / 2);
    expect(perimeter(ends('line', O, [1, 0]))).toBe(Infinity);
    expect(perimeter(point(O))).toBe(0);
    expect(perimeter(polygon([]))).toBe(0);
    near(perimeter(box([0, 0, 0], 1, 1, 1)), 12);
    expect(() => perimeter(ball(O, 1))).toThrow(/area\(S\)/);
  });
});

suite('center and bounds', () => {
  test('centers', () => {
    nearPoint(center(rect(1, 2, 4, -2)), [3, 1]);
    nearPoint(center(triangle), [4 / 3, 1]);
    // two rectangles: 2 × 1 around (1, 0.5) and 1 × 2 around (0.5, 2)
    nearPoint(center(L), [(2 * 1 + 2 * 0.5) / 4, (2 * 0.5 + 2 * 2) / 4]);
    nearPoint(center(sector(O, 3, -0.5, 0.5)), [(2 * 3 * Math.sin(0.5)) / (3 * 0.5), 0]);
    nearPoint(center(arc(O, 1, 0, PI)), [0, 2 / PI]);
    nearPoint(center(ends('segment', [0, 0], [2, 4])), [1, 2]);
    nearPoint(center(path([[0, 0], [2, 0], [2, 2]])), [1.5, 0.5]);
    nearPoint(center(box([1, 1, 1], 2, 4, 6)), [2, 3, 4]);
    nearPoint(center(group([rect(0, 0, 1, 1), rect(3, 0, 1, 1)])), [2, 0.5]);
  });

  test('a polygon without an inside still has a middle', () => {
    nearPoint(center(polygon([[0, 0], [2, 0], [4, 0]])), [2, 0]);
    nearPoint(center(polygon([[1, 1], [1, 1], [1, 1]])), [1, 1]);
    nearPoint(center(polygon([[5, 6]])), [5, 6]);
  });

  test('bounds', () => {
    expect(bounds(rect(1, 2, -3, 4))).toEqual({ min: [-2, 2], max: [1, 6] });
    expect(bounds(ring([1, 1], 2, 1))).toEqual({ min: [-2, -2], max: [4, 4] });
    const quarter = bounds(sector(O, 2, 0, PI / 2));
    nearPoint(quarter?.min ?? [], [0, 0]);
    nearPoint(quarter?.max ?? [], [2, 2]);
    const top = bounds(arc(O, 1, PI / 4, (3 * PI) / 4));
    nearPoint(top?.min ?? [], [-Math.SQRT1_2, Math.SQRT1_2]);
    nearPoint(top?.max ?? [], [Math.SQRT1_2, 1]);
    expect(bounds(polygon([]))).toBeNull();
    expect(bounds(point([NaN, 1]))).toBeNull();
    expect(bounds(ball([0, 0, 0], 1))).toEqual({ min: [-1, -1, -1], max: [1, 1, 1] });
    expect(bounds(arc(O, 1, 0, 1e9))).not.toBeNull();
  });
});

suite('contains', () => {
  test('the inside, the edge and the outside', () => {
    const cases: [Shape, P[], P[]][] = [
      [rect(0, 0, 2, -1), [[1, -0.5], [0, 0], [2, -1]], [[1, 0.5], [3, -0.5]]],
      [triangle, [[1, 1], [2, 1.5], [0, 0]], [[3, 3], [-0.1, 0]]],
      [L, [[0.5, 2.5], [1.5, 0.5], [1, 2]], [[1.5, 2]]],
      [disk(O, 1), [[0.5, 0.5], [1, 0], [Math.SQRT1_2, Math.SQRT1_2]], [[1, 1]]],
      [circle(O, 1), [[1, 0], [0, -1]], [[0.5, 0.5], [0, 0]]],
      [ring(O, 1, 1), [[1.5, 0], [1, 0], [0, 2]], [[0.5, 0], [2.1, 0]]],
      [ring(O, 2, -1), [[1.5, 0]], [[0.5, 0]]],
      [sector(O, 2, 0, PI / 2), [[1, 1], [0, 0], [2, 0], [0, 2]], [[-1, 1], [2, 2]]],
      [sector(O, 2, -PI / 4, PI / 4), [[1, 0], [1, -0.9]], [[0, 1], [-1, 0]]],
      [arc(O, 2, 0, PI), [[0, 2], [2, 0]], [[0, -2], [0, 1]]],
      [ends('segment', O, [2, 2]), [[1, 1], [2, 2]], [[3, 3], [1, 1.1]]],
      [ends('ray', O, [2, 2]), [[3, 3]], [[-1, -1]]],
      [ends('line', O, [2, 2]), [[-7, -7]], [[1, 0]]],
      [box([0, 0, 0], 1, 1, 1), [[0.5, 0.5, 0.5]], [[0.5, 0.5, 2]]],
      [ball([0, 0, 0], 1), [[0.5, 0.5, 0.5]], [[0.9, 0.9, 0]]],
      [point([1, 2]), [[1, 2]], [[1, 2.1]]],
      [polygon([]), [], [[0, 0]]]
    ];
    for (const [s, inside, outside] of cases) {
      for (const p of inside) expect(contains(s, p), `${describe(s)} has ${p}`).toBe(true);
      for (const p of outside) expect(contains(s, p), `${describe(s)} lacks ${p}`).toBe(false);
      expect(contains(s, [NaN, 0])).toBe(false);
    }
  });
});

suite('moving', () => {
  test('keeps every kind when it only shifts', () => {
    for (const [name, s] of everything) {
      const there = move(s, [2, -1]);
      expect(there.k, name).toBe(s.k);
      near(area(there), area(s), 1e-12, name);
      const c = center(s);
      nearPoint(center(there), [c[0] + 2, c[1] - 1, ...c.slice(2)]);
    }
  });

  test('turning and scaling keep what they can', () => {
    for (const [name, s] of everything) {
      if (name === 'box') continue;
      expect(rotate(s, 0.7, [1, 1]).k, name).toBe(s.k === 'rect' ? 'polygon' : s.k);
      expect(scale(s, 2.5).k, name).toBe(s.k);
      const solid = s.k === 'box' || s.k === 'ball';
      near(area(scale(s, 2.5)), area(s) * 2.5 ** (solid ? 3 : 2), 1e-12, name);
    }
  });

  test('a quarter turn keeps a rectangle a rectangle, and the sign of its area', () => {
    const below = rect(1, 0, 2, -3);
    const turned = rotate(below, PI / 2);
    expect(turned.k).toBe('rect');
    near(area(turned), -6);
    nearPoint(center(turned), [1.5, 2]);
    expect(rotate(below, PI).k).toBe('rect');
    near(area(rotate(below, 2 * PI)), -6);
  });

  test('scaling away from a point', () => {
    expect(scale(rect(1, 1, 2, 2), 3, [1, 1])).toEqual(rect(1, 1, 6, 6));
    expect(scale(disk([2, 0], 1), 2, [1, 0])).toEqual(disk([3, 0], 2));
    nearPoint(center(scale(triangle, 0)), [0, 0]);
    expect(area(scale(disk(O, 2), 0))).toBe(0);
    near(area(scale(rect(1, 2, 3, 4), -1)), 12);
  });

  test('stretching the axes differently', () => {
    near(area(scale(disk(O, 1), [2, 3])), 6 * PI, 1e-12);
    expect(scale(rect(0, 0, 1, 1), [2, 3])).toEqual(rect(0, 0, 2, 3));
    near(area(scale(box([0, 0, 0], 1, 1, 1), [1, 2, 3])), 6);
  });

  test('mirror images', () => {
    nearPoint(center(mirror(point([3, 1]), O, [1, 1])), [1, 3]);
    const s = mirror(sector(O, 1, 0.1, 0.4), O, [1, 0]);
    expect(s.k).toBe('sector');
    near(area(s), 0.15);
    nearPoint(center(s), center(sector(O, 1, -0.4, -0.1)));
    near(area(mirror(rect(1, 1, 1, -1), O, [0, 1])), -1);
    near(area(mirror(ring(O, 2, 0.5), [1, 1], [4, 2])), area(ring(O, 2, 0.5)));
    for (const [name, s2] of filled) {
      const back = mirror(mirror(s2, [1, 1], [4, 2]), [1, 1], [4, 2]);
      near(area(back), area(s2), 1e-9, name);
      nearPoint(center(back), center(s2));
    }
  });

  test('up into space', () => {
    const lifted = move(rect(0, 0, 1, 2), [0, 0, 5]);
    near(area(lifted), 2);
    nearPoint(center(lifted), [0.5, 1, 5]);
    nearPoint(center(move(ball([0, 0, 0], 1), [1, 2, 3])), [1, 2, 3]);
    nearPoint(center(move(disk(O, 1), [0, 0, 2])), [0, 0, 2]);
    near(area(move(disk(O, 1), [0, 0, 2])), PI, 1e-9);
  });
});

suite('through a matrix', () => {
  test('area grows by det A, exactly', () => {
    const A = matrix(2, 2, [2, 1, 0.5, 3]);
    for (const [name, s] of filled) near(area(transform(s, A)), area(s) * 5.5, 1e-9, name);
  });

  test('random matrices', async () => {
    const entry = fc.double({ min: -5, max: 5, noNaN: true });
    await fc.assert(
      fc.property(fc.tuple(entry, entry, entry, entry), ([a, b, c, d]) => {
        const det = Math.abs(a * d - b * c);
        const size = Math.max(1e-9, a * a + b * b + c * c + d * d);
        for (const [name, s] of filled) {
          const got = area(transform(s, matrix(2, 2, [a, b, c, d])));
          const gap = Math.abs(got - area(s) * det);
          if (!(gap <= 1e-9 * size * area(s))) {
            throw new Error(`${name}: ${got} instead of ${area(s) * det}`);
          }
        }
      }),
      { numRuns: 60 }
    );
  });

  test('turning keeps area, for any angle', async () => {
    await fc.assert(
      fc.property(fc.double({ min: -100, max: 100, noNaN: true }), (a) => {
        for (const [name, s] of filled) {
          near(area(rotate(s, a, [1, 2])), area(s), 1e-9, name);
          near(area(transform(s, rotation(a))), area(s), 1e-9, name);
        }
      }),
      { numRuns: 40 }
    );
  });

  test('a turned disk stays a disk, a sheared one becomes a polygon', () => {
    expect(transform(disk(O, 1), rotation(1)).k).toBe('disk');
    expect(transform(disk(O, 1), matrix(2, 2, [1, 1, 0, 1])).k).toBe('polygon');
    expect(transform(circle(O, 1), matrix(2, 2, [1, 1, 0, 1])).k).toBe('path');
    expect(transform(rect(0, 0, 1, 1), matrix(2, 2, [1, 1, 0, 1])).k).toBe('polygon');
    expect(transform(rect(0, 0, 1, 1), matrix(2, 2, [2, 0, 0, 3])).k).toBe('rect');
  });

  test('a matrix without an inverse flattens', () => {
    near(area(transform(disk(O, 1), matrix(2, 2, [1, 2, 2, 4]))), 0, 1e-12);
  });

  test('a box keeps its volume as det A, also when it leans', () => {
    const A = matrix(3, 3, [1, 2, 0, 0, 1, 1, 1, 0, 2]);
    const cube = box([0, 0, 0], 1, 1, 1);
    const leaning = transform(cube, A);
    expect(leaning.k).toBe('group');
    near(area(leaning), 4, 1e-12);
    nearPoint(center(leaning), [1.5, 1, 1.5]);
    near(area(transform(leaning, A)), 16, 1e-12);
    near(area(transform(ball([1, 1, 1], 1), A)), (4 * (4 * PI)) / 3, 1e-9);
    expect(transform(cube, matrix(3, 3, [2, 0, 0, 0, 3, 0, 0, 0, 4])).k).toBe('box');
    near(area(rotate(cube, 0.3)), 1, 1e-12);
    expect(rotate(ball([1, 0, 0], 1), PI / 2)).toEqual(ball([0, 1, 0], 1));
  });

  test('sizes that do not fit say so', () => {
    expect(() => transform(rect(0, 0, 1, 1), matrix(4, 4, Array(16).fill(1)))).toThrow(/4 by 4/);
    expect(() => transform(box([0, 0, 0], 1, 1, 1), matrix(1, 2, [1, 1]))).toThrow(/1 by 2/);
  });

  test('3 by 2 puts a flat shape into space, 1 by 2 onto a line', () => {
    const up = transform(rect(0, 0, 1, 1), matrix(3, 2, [1, 0, 0, 1, 1, 0]));
    near(area(up), Math.SQRT2);
    const down = transform(point([3, 4]), matrix(1, 2, [1, 1]));
    nearPoint(center(down), [7, 0]);
  });
});

suite('through a function', () => {
  test('a straight one keeps the kind', () => {
    const f = ([x, y]: P): P => [2 * x + 1, 2 * y - 3];
    const there = transform(disk([1, 1], 2), f);
    expect(there.k).toBe('disk');
    nearPoint(center(there), [3, -1]);
    near(area(there), 16 * PI, 1e-9);
    expect(transform(rect(0, 0, 1, 1), f).k).toBe('rect');
  });

  test('a bent one follows the edges', () => {
    // z² sends the upper half of the unit disk onto the whole disk
    const square = ([x, y]: P): P => [x * x - y * y, 2 * x * y];
    const s = transform(rect(0, 0, 1, 1), square);
    expect(s.k).toBe('polygon');
    // ∫∫ |2z|² over the unit square = 8/3
    near(area(s), 8 / 3, 1e-3);
    const p = transform(point([1, 2]), square);
    expect(p).toEqual(point([-3, 4]));
  });

  test('places where the function is not defined leave a gap', () => {
    const f = ([x]: P): P => [x, 1 / x];
    const s = transform(ends('segment', [-1, 0], [1, 0]), f);
    expect(s.k).toBe('group');
    const all = s.k === 'group' ? s.items : [];
    expect(all).toHaveLength(2);
    expect(all.every((part) => part.k === 'path')).toBe(true);
  });

  test('a wave is not mistaken for a straight line', () => {
    const wave = transform(rect(0, 0, 6, 1), ([x, y]: P): P => [x, y + 0.01 * Math.sin(x)]);
    expect(wave.k).toBe('polygon');
  });

  test('arrows keep two ends, labels move', () => {
    const f = ([x, y]: P): P => [x * x, y * y];
    expect(transform(ends('arrow', [1, 1], [2, 3]), f)).toEqual(ends('arrow', [1, 1], [4, 9]));
    expect(transform(label('a', [2, 3]), f)).toEqual(label('a', [4, 9]));
  });

  test('endless lines are followed far', () => {
    const s = transform(ends('line', [0, 0], [1, 0]), ([x]: P): P => [x, x * x]);
    const b = bounds(s);
    expect(b && b.max[0] >= 100 && b.min[0] <= -100).toBe(true);
  });
});

suite('outline', () => {
  test('is closed without repeating the first point', () => {
    expect(outline(rect(0, 0, 1, 2))).toEqual([
      [0, 0],
      [1, 0],
      [1, 2],
      [0, 2]
    ]);
    expect(outline(disk(O, 1), 12)).toHaveLength(12);
    expect(outline(point([1, 2]))).toEqual([[1, 2]]);
  });

  test('has exactly the area of the round thing', () => {
    for (const n of [8, 32, 128]) {
      for (const s of [disk([1, 2], 3), ring(O, 1, 0.5), sector(O, 2, 0.3, 2)]) {
        near(area(polygon(outline(s, n))), area(s), 1e-12, `${s.k} ${n}`);
      }
    }
  });

  test('or lies exactly on the edge when asked', () => {
    for (const p of outline(circle(O, 2), 16, true)) near(Math.hypot(...p), 2);
  });
});

suite('describe', () => {
  test('says what it is in a few words', () => {
    const cases: [Shape, string][] = [
      [point([1, 2.5]), 'point (1, 2.5)'],
      [ends('segment', O, [3, 4]), 'segment from (0, 0) to (3, 4)'],
      [ends('line', O, [1, 1]), 'line through (0, 0) and (1, 1)'],
      [rect(0, 0, 2, 3), 'rectangle 2 by 3'],
      [rect(0, 0, 2, 2), 'square, side 2'],
      [triangle, 'triangle'],
      [L, 'hexagon'],
      [polygon([[0, 0], [1, 0], [1, 1], [0, 1]]), 'shape with 4 corners'],
      [disk(O, 2), 'disk, radius 2'],
      [ring(O, 1, 0.5), 'ring, radius 1 to 1.5'],
      [angle([1, 0], O, [0, 1]), 'angle 1.571 (90°)'],
      [label('dx', O), 'label “dx”'],
      [box([0, 0, 0], 1, 2, 3), 'box 1 by 2 by 3'],
      [group([point(O), point(O)]), '2 shapes'],
      [path([[0, 0], [1, 1]]), 'path through 2 points']
    ];
    for (const [s, words] of cases) expect(describe(s)).toBe(words);
    for (const [, s] of everything) expect(describe(s).length).toBeGreaterThan(3);
  });
});
