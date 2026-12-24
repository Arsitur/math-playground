import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { drape, NO_THREAD } from '../../../src/lib/objects/space/drape';
import { inBox, Lens, Room, type Eye, type V3 } from '../../../src/lib/objects/space/lens';
import { Crates } from '../../../src/lib/objects/space/model';
import {
  alongRay,
  heightUnder,
  meetsBlock,
  meetsLevel,
  meetsSkin,
  onCurve,
  onShapes
} from '../../../src/lib/objects/space/near';
import type { ViewOf } from '../../../src/lib/math/world-types';

const room = new Room({ x: [-2, 2], y: [-3, 3], z: [-1, 5] }, true);
const lensFrom = (eye: Eye) => new Lens(room, eye, 420, 360);
const USUAL: Eye = { theta: -1.05, phi: 1.15, zoom: 1 };

const inside = fc.double({ min: -0.95, max: 0.95, noNaN: true });
const eyes = fc.record({
  theta: fc.double({ min: -3, max: 3, noNaN: true }),
  phi: fc.double({ min: 0.35, max: 1.5, noNaN: true }),
  zoom: fc.double({ min: 0.6, max: 4, noNaN: true })
});

describe('pointing at a surface', () => {
  const skin = drape(
    (s, t, to) => {
      const [u, v] = [2 * s - 1, 2 * t - 1];
      to.set([u, v, 0.4 * u * v]);
    },
    { cols: 32, rows: 32, net: [NO_THREAD, NO_THREAD, NO_THREAD] }
  );

  it('finds the place that is under the pointer, on the side that is seen', async () => {
    await fc.assert(
      fc.property(eyes, inside, inside, (eye, u, v) => {
        const lens = lensFrom(eye);
        const [x, y] = lens.project([u, v, 0.4 * u * v]);
        const ray = lens.ray(x, y);
        const t = meetsSkin(skin, ray);
        expect(t).toBeLessThan(Infinity);
        const at = alongRay(ray, t);
        // it is on the surface, and nothing of the surface is in front of it
        expect(at[2]).toBeCloseTo(0.4 * at[0] * at[1], 2);
        const [px, py, near] = lens.project(at);
        expect(Math.hypot(px - x, py - y)).toBeLessThan(1e-6);
        expect(near).toBeGreaterThanOrEqual(lens.project([u, v, 0.4 * u * v])[2] - 0.01);
      })
    );
  });

  it('finds nothing next to it', () => {
    const lens = lensFrom(USUAL);
    expect(meetsSkin(skin, lens.ray(3, 3))).toBe(Infinity);
  });
});

describe('pointing at columns', () => {
  it('finds the one in front', async () => {
    const crates = new Crates();
    for (let n = 0; n < 16; n++) {
      const [i, j] = [n >> 2, n & 3];
      const [x, y] = [-0.8 + 0.4 * i, -0.8 + 0.4 * j];
      crates.add([x, y, -0.5], [x + 0.4, y + 0.4, -0.5 + 0.1 * (i + j + 1)], 0);
    }
    const blocks = crates.piece.blocks!;
    await fc.assert(
      fc.property(eyes, fc.nat(3), fc.nat(3), (eye, i, j) => {
        const lens = lensFrom(eye);
        const top: V3 = [-0.6 + 0.4 * i, -0.6 + 0.4 * j, -0.5 + 0.1 * (i + j + 1)];
        const ray = lens.ray(...(lens.project(top).slice(0, 2) as [number, number]));
        const found = meetsBlock(blocks, ray)!;
        expect(found).not.toBeNull();
        const at = alongRay(ray, found.t);
        expect(lens.project(at)[2]).toBeGreaterThanOrEqual(lens.project(top)[2] - 1e-6);
        const k = 3 * found.i;
        for (let axis = 0; axis < 3; axis++) {
          expect(at[axis]).toBeGreaterThanOrEqual(blocks.from[k + axis] - 1e-6);
          expect(at[axis]).toBeLessThanOrEqual(blocks.from[k + axis] + blocks.size[k + axis] + 1e-6);
        }
      })
    );
  });
});

describe('pointing at a level place', () => {
  it('is where the line of sight goes through it, and only in the box', () => {
    const lens = lensFrom(USUAL);
    const ray = lens.ray(...(lens.project([0.3, -0.4, 0.2]).slice(0, 2) as [number, number]));
    const at = meetsLevel(ray, 0.2)!;
    expect(at[0]).toBeCloseTo(0.3);
    expect(at[1]).toBeCloseTo(-0.4);
    expect(inBox(lens.ray(1, 1))).toBeNull();
    expect(meetsLevel(lens.ray(1, 1), 0)).toBeNull();
  });
});

describe('pointing at a curve', () => {
  const helix = (t: number): V3 => [0.8 * Math.cos(t), 0.8 * Math.sin(t), t / 10];

  it('finds the closest place on the picture', async () => {
    await fc.assert(
      fc.property(eyes, fc.double({ min: -6, max: 6, noNaN: true }), (eye, t) => {
        const lens = lensFrom(eye);
        const [x, y] = lens.project(helix(t));
        const found = onCurve(helix, [-6.3, 6.3], lens, x + 1, y - 1)!;
        expect(found.off).toBeLessThanOrEqual(Math.SQRT2 + 1e-9);
        const [px, py] = lens.project(found.at);
        expect(Math.hypot(px - x - 1, py - y + 1)).toBeCloseTo(found.off, 6);
        expect(found.at).toEqual(helix(found.what));
      })
    );
  });

  it('has nothing to find outside of the box', () => {
    expect(onCurve((t) => [t, 4, 0], [-1, 1], lensFrom(USUAL), 100, 100)).toBeNull();
    expect(onCurve(() => [NaN, NaN, NaN], [-1, 1], lensFrom(USUAL), 100, 100)).toBeNull();
  });
});

describe('pointing at points', () => {
  it('says which one it is', () => {
    const lens = lensFrom(USUAL);
    const all = [
      [0, 0, 0],
      [1, 2, 3],
      [-1, 1, 4]
    ];
    const view: ViewOf<'shapes'> = {
      k: 'shapes',
      n: 3,
      at: (i) => ({ t: 'shape', k: 'point', p: all[i] }),
      axes: []
    };
    const place = (p: readonly number[]) => room.place(p);
    const [x, y] = lens.project(room.place([1, 2, 3]));
    const found = onShapes(view, place, lens, x + 3, y)!;
    expect(found.what.i).toBe(1);
    expect(found.off).toBeCloseTo(3);
    expect(found.what.p).toEqual([1, 2, 3]);
  });
});

describe('moving a point up and down', () => {
  it('is as high as the pointer is, seen from anywhere but above', async () => {
    await fc.assert(
      fc.property(eyes, inside, inside, inside, (eye, u, v, w) => {
        const lens = lensFrom(eye);
        const [x, y] = lens.project([u, v, w]);
        expect(heightUnder(lens, lens.ray(x, y), [u, v, -0.7])).toBeCloseTo(w, 6);
      })
    );
  });

  it('stays where it is when nobody can see how high it is', () => {
    const lens = lensFrom({ theta: 0.4, phi: 0, zoom: 1 });
    // right in the middle the line of sight goes straight down
    expect(heightUnder(lens, lens.ray(210, 180), [0, 0, 0.3])).toBe(0.3);
  });
});
