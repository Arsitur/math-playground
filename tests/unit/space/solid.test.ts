import { describe, expect, it } from 'vitest';
import type { Relation } from '../../../src/lib/math/world-types';
import { Room } from '../../../src/lib/objects/space/lens';
import type { Skin } from '../../../src/lib/objects/space/model';
import { finish, solid } from '../../../src/lib/objects/space/solid';

const room = new Room({ x: [-2, 2], y: [-2, 2], z: [-2, 2] }, true);
type F = (x: number, y: number, z: number) => number;
const made = (f: F, op: Relation = '=', parts = 24, quick = false) =>
  finish(solid({ f, op }, room, parts, { quick }));

const corners = ({ at }: Skin) =>
  Array.from({ length: at.length / 3 }, (_, i) => [...at.subarray(3 * i, 3 * i + 3)].map((u) => 2 * u));

/** How large it is, in the numbers of the axes. */
function area(skin: Skin): number {
  const at = corners(skin);
  let sum = 0;
  for (let t = 0; t < skin.index.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => at[skin.index[t + k]]);
    const [p, q] = [b, c].map((d) => d.map((x, k) => x - a[k]));
    sum += Math.hypot(p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]) / 2;
  }
  return sum;
}

/** Places where only one triangle ends: a hole, unless it is at the edge of the box. */
function openEdges(skin: Skin): number[][] {
  // caps have corners of their own at the same places
  const at = corners(skin).map((p) => p.map((x) => Math.round(x * 1e4)).join());
  const place = new Map<string, number>();
  const id = at.map((key) => place.get(key) ?? (place.set(key, place.size), place.size - 1));
  const count = new Map<string, number>();
  for (let t = 0; t < skin.index.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const [a, b] = [id[skin.index[t + k]], id[skin.index[t + ((k + 1) % 3)]]].sort((p, q) => p - q);
      if (a !== b) count.set(`${a} ${b}`, (count.get(`${a} ${b}`) ?? 0) + 1);
    }
  }
  const where = [...place.keys()].map((key) => key.split(',').map((x) => Number(x) / 1e4));
  return [...count].filter(([, n]) => n % 2).map(([key]) => where[Number(key.split(' ')[0])]);
}

const ball: F = (x, y, z) => x * x + y * y + z * z - 2.25;

describe('a surface that an equation describes', () => {
  it('is a ball', () => {
    const skin = made(ball);
    for (const p of corners(skin)) expect(Math.hypot(...p)).toBeCloseTo(1.5, 3);
    expect(area(skin)).toBeCloseTo(4 * Math.PI * 2.25, 0);
    expect(openEdges(skin)).toHaveLength(0);
  });

  it('knows which way is up on it', () => {
    for (const quick of [true, false]) {
      const skin = made(ball, '=', 24, quick);
      corners(skin).forEach((p, i) => {
        const normal = skin.normal.subarray(3 * i, 3 * i + 3);
        const along = p.reduce((sum, x, k) => sum + x * normal[k], 0);
        expect(along / Math.hypot(...p) / Math.hypot(...normal)).toBeGreaterThan(quick ? 0.99 : 0.9999);
      });
    }
  });

  it('ends at the sides of the box, and nowhere else', () => {
    const skin = made((x, y) => y - x * x);
    for (const p of openEdges(skin)) expect(Math.max(...p.map(Math.abs))).toBeCloseTo(2, 3);
  });

  it('can touch itself in every way there is', () => {
    // a net of tunnels, with all kinds of little cubes in it
    const net: F = (x, y, z) => Math.sin(3 * x) * Math.cos(3 * y) + Math.sin(3 * y) * Math.cos(3 * z) + Math.sin(3 * z) * Math.cos(3 * x);
    const skin = made(net, '=', 17);
    expect(skin.index.length).toBeGreaterThan(1000);
    for (const p of openEdges(skin)) expect(Math.max(...p.map(Math.abs))).toBeCloseTo(2, 3);
  });

  it('is not where a function only jumps over 0', () => {
    expect(made((x, y) => y - 1 / (x - 0.03)).index.length).toBeGreaterThan(0);
    for (const quick of [true, false]) {
      expect(made((x) => 1 / (x - 0.03), '=', 24, quick).index).toHaveLength(0);
      const waves = corners(made((x, y) => y - Math.tan(2 * x), '=', 24, quick));
      for (const [x, y] of waves) {
        const off = (x - Math.atan(y) / 2) / (Math.PI / 2);
        expect(Math.abs(off - Math.round(off))).toBeLessThan(quick ? 0.05 : 0.001);
      }
    }
  });

  it('is steep without being taken for a jump', () => {
    const skin = made((x) => Math.tanh(80 * (x - 0.03)));
    expect(area(skin)).toBeCloseTo(16, 3);
  });
});

describe('a body that an inequality describes', () => {
  it('is closed where the box cuts it', () => {
    // a cylinder from the floor to the ceiling
    const skin = made((x, y) => x * x + y * y - 1, '<', 32);
    expect(openEdges(skin)).toHaveLength(0);
    expect(area(skin)).toBeCloseTo(2 * Math.PI * 4 + 2 * Math.PI, 1);
  });

  it('is the other side when it is turned around', () => {
    const skin = made((x, y, z) => z - 1, '>=', 20);
    expect(openEdges(skin)).toHaveLength(0);
    // a slab: 4 × 4 × 1
    expect(area(skin)).toBeCloseTo(2 * 16 + 4 * 4, 3);
    expect(Math.min(...corners(skin).map((p) => p[2]))).toBeCloseTo(1, 5);
  });

  it('fills the whole box when it holds everywhere', () => {
    const skin = made(() => -1, '<', 8);
    expect(area(skin)).toBeCloseTo(6 * 16, 5);
    expect(openEdges(skin)).toHaveLength(0);
  });

  it('ends where the function ends', () => {
    const skin = made((x, y, z) => z - Math.sqrt(1 - x * x - y * y), '<', 32);
    for (const [x, y] of corners(skin)) expect(Math.hypot(x, y)).toBeLessThan(1.001);
    expect(openEdges(skin)).toHaveLength(0);
  });

  it('is nothing when it holds nowhere', () => {
    expect(made(() => 1, '<').index).toHaveLength(0);
    expect(made(() => NaN, '<').index).toHaveLength(0);
  });
});

describe('working in slices', () => {
  it('stops often enough to let everything else go on', () => {
    let calls = 0;
    let most = 0;
    let last = 0;
    let slices = 0;
    // somebody whose time is always over
    const isOver = () => true;
    const work = solid({ f: (x, y, z) => (calls++, ball(x, y, z)), op: '<' }, room, 48, { isOver });
    let step = work.next();
    for (; !step.done; step = work.next()) {
      most = Math.max(most, calls - last);
      last = calls;
      slices++;
    }
    expect(slices).toBeGreaterThan(49 ** 3);
    expect(most).toBeLessThan(300);
    // and in the end it is the same
    expect(step.value).toEqual(made(ball, '<', 48));
  });
});
