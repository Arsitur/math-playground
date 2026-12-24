import { describe, expect, it } from 'vitest';
import { drape, NO_THREAD, type Cloth } from '../../../src/lib/objects/space/drape';
import type { Skin } from '../../../src/lib/objects/space/model';

const NET = [NO_THREAD, NO_THREAD, NO_THREAD] as const;
/** `z = f(x, y)` in a box that goes from -1 to 1 on every axis. */
const over =
  (f: (x: number, y: number) => number): Cloth =>
  (s, t, to) => {
    const [x, y] = [2 * s - 1, 2 * t - 1];
    to[0] = x;
    to[1] = y;
    to[2] = f(x, y);
  };
const made = (f: (x: number, y: number) => number, n = 40) =>
  drape(over(f), { cols: n, rows: n, net: NET });

const triangles = ({ at, index }: Skin) =>
  Array.from({ length: index.length / 3 }, (_, t) =>
    [0, 1, 2].map((k) => {
      const i = 3 * index[3 * t + k];
      return [at[i], at[i + 1], at[i + 2]] as const;
    })
  );

/** How much of the floor it covers, seen from straight above. */
const shadow = (skin: Skin) =>
  triangles(skin).reduce((sum, [a, b, c]) => {
    const twice = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    return sum + Math.abs(twice) / 2;
  }, 0);
const heights = ({ at }: Skin) => Array.from({ length: at.length / 3 }, (_, i) => at[3 * i + 2]);

/** Edges that only one triangle has: the rim of the surface, or of a hole in it. */
function rim(skin: Skin) {
  const count = new Map<string, { n: number; a: number; b: number }>();
  for (let t = 0; t < skin.index.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const [a, b] = [skin.index[t + k], skin.index[t + ((k + 1) % 3)]].sort((p, q) => p - q);
      const key = `${a} ${b}`;
      count.set(key, { n: (count.get(key)?.n ?? 0) + 1, a, b });
    }
  }
  const place = (i: number) => [...skin.at.subarray(3 * i, 3 * i + 3)];
  return [...count.values()].filter(({ n }) => n === 1).flatMap(({ a, b }) => [place(a), place(b)]);
}

describe('a surface over a square', () => {
  it('covers all of it when nothing is in the way', () => {
    const skin = made((x, y) => 0.4 * x * y);
    expect(shadow(skin)).toBeCloseTo(4, 5);
    expect(skin.at.length / 3).toBe(41 * 41);
    // the only rim is the one of the square
    for (const [x, y] of rim(skin)) expect(Math.max(Math.abs(x), Math.abs(y))).toBeCloseTo(1, 6);
  });

  it('is cut off exactly at the top of the box', () => {
    const skin = made((x, y) => 2 * (x * x + y * y) - 0.5);
    expect(Math.max(...heights(skin))).toBeLessThanOrEqual(1 + 1e-6);
    // 2r² - 0.5 = 1, so r² = 0.75
    expect(shadow(skin)).toBeCloseTo(Math.PI * 0.75, 2);
    for (const [x, y] of rim(skin)) expect(Math.hypot(x, y)).toBeCloseTo(Math.sqrt(0.75), 3);
  });

  it('ends exactly where the function ends', () => {
    const skin = made((x, y) => Math.sqrt(0.64 - x * x - y * y));
    expect(shadow(skin)).toBeCloseTo(Math.PI * 0.64, 1);
    for (const [x, y, z] of rim(skin)) {
      expect(Math.hypot(x, y)).toBeCloseTo(0.8, 3);
      expect(z).toBeLessThan(0.05);
    }
  });

  it('has no holes where it is only steep', () => {
    const skin = made((x) => 0.9 * Math.tanh(60 * x));
    expect(shadow(skin)).toBeCloseTo(4, 4);
    for (const [x, y] of rim(skin)) expect(Math.max(Math.abs(x), Math.abs(y))).toBeCloseTo(1, 6);
  });

  it('passes through the box in one step when it is even steeper than that', () => {
    // from far below to far above within one little square
    const skin = made((x) => 400 * (x - 0.012), 20);
    expect(Math.min(...heights(skin))).toBeCloseTo(-1, 2);
    expect(Math.max(...heights(skin))).toBeCloseTo(1, 2);
    const wall = triangles(skin).reduce((sum, [a, b, c]) => {
      const twice = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
      return sum + Math.abs(twice) / 2;
    }, 0);
    expect(wall).toBeCloseTo(4, 1);
  });

  it('puts no wall into a pole or a jump', () => {
    const wall = (skin: Skin) =>
      triangles(skin).filter(([a, b, c]) => [a, b, c].some((p) => p[0] < 0) && [a, b, c].some((p) => p[0] > 0.02));
    expect(wall(made((x) => 0.2 / (x - 0.01)))).toHaveLength(0);
    const steps = made((x) => 0.25 * Math.floor(3 * (x - 0.011)));
    // every triangle lies on one of the steps
    for (const t of triangles(steps)) expect(new Set(t.map((p) => p[2].toFixed(5))).size).toBe(1);
    expect(shadow(steps)).toBeCloseTo(4, 2);
  });

  it('goes up to the box on both sides of a pole', () => {
    const skin = made((x) => 0.05 / (x - 0.01));
    expect(Math.max(...heights(skin))).toBeCloseTo(1, 2);
    expect(Math.min(...heights(skin))).toBeCloseTo(-1, 2);
  });

  it('knows which way is up', () => {
    const skin = made((x, y) => 0.5 * x * x - 0.3 * y);
    for (let i = 0; i < skin.at.length; i += 3) {
      const [x] = skin.at.subarray(i, i + 3);
      const long = Math.hypot(x, 0.3, 1);
      const [a, b, c] = skin.normal.subarray(i, i + 3);
      const side = Math.sign(c);
      expect(side * a).toBeCloseTo(-x / long, 3);
      expect(side * b).toBeCloseTo(0.3 / long, 3);
    }
  });

  it('draws nothing where there is nothing', () => {
    expect(made(() => NaN).index).toHaveLength(0);
    expect(made(() => 7).index).toHaveLength(0);
  });

  it('can be a ball, with a top that is one point', () => {
    const ball: Cloth = (s, t, to) => {
      const [u, v] = [2 * Math.PI * s, Math.PI * t];
      to[0] = 0.8 * Math.sin(v) * Math.cos(u);
      to[1] = 0.8 * Math.sin(v) * Math.sin(u);
      to[2] = 0.8 * Math.cos(v);
    };
    const skin = drape(ball, { cols: 48, rows: 24, net: NET });
    for (let i = 0; i < skin.at.length; i += 3) {
      const at = skin.at.subarray(i, i + 3);
      const normal = skin.normal.subarray(i, i + 3);
      const along = Math.abs(at[0] * normal[0] + at[1] * normal[1] + at[2] * normal[2]) / 0.8;
      expect(along).toBeGreaterThan(0.995);
    }
  });
});
