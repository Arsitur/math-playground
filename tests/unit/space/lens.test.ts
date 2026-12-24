import * as fc from 'fast-check';
import { Matrix4, PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  between,
  dot,
  inBox,
  Lens,
  Room,
  turned,
  zoomed,
  type Eye,
  type V3
} from '../../../src/lib/objects/space/lens';

const ranges = { x: [-5, 5], y: [-5, 5], z: [-1, 3] } as const;
const room = (even = true) =>
  new Room({ x: [...ranges.x], y: [...ranges.y], z: [...ranges.z] }, even);
const USUAL: Eye = { theta: -1.05, phi: 1.1, zoom: 1 };

const one = fc.double({ min: -1, max: 1, noNaN: true });
const place = fc.tuple(one, one, one) as fc.Arbitrary<V3>;
const eye = fc.record({
  theta: fc.double({ min: -3.1, max: 3.1, noNaN: true }),
  phi: fc.double({ min: 0, max: Math.PI, noNaN: true }),
  zoom: fc.double({ min: 0.4, max: 8, noNaN: true })
});

describe('the box that the ranges form', () => {
  it('has units of the same length, or is a cube', () => {
    const [x, y, z] = room().size;
    expect(x / z).toBeCloseTo(2.5);
    expect(x).toBe(y);
    const cube = room(false).size;
    expect(cube[0]).toBe(cube[2]);
    // whatever it looks like, its corners are just as far away
    expect(Math.hypot(x, y, z)).toBeCloseTo(1);
    expect(Math.hypot(...cube)).toBeCloseTo(1);
  });

  it('has its floor at 0, or at the lower end when 0 is not in it', () => {
    expect(room().out(2, room().base[2])).toBeCloseTo(0);
    const high = new Room({ x: [-1, 1], y: [2, 3], z: [5, 9] }, false);
    expect(high.base).toEqual([0, -1, -1]);
    // what has two coordinates lies on it
    expect(high.place([0.5, 2.5])).toEqual([0.5, 0, -1]);
    expect(high.place([0.5, 2.5, 9])).toEqual([0.5, 0, 1]);
  });
});

describe('looking at a box', () => {
  it('sees x to the right and y upwards from straight above', () => {
    const lens = new Lens(room(), { theta: -Math.PI / 2, phi: 0, zoom: 1 }, 400, 300);
    const o = lens.project([0, 0, 0]);
    const x = lens.project([1, 0, 0]);
    const y = lens.project([0, 1, 0]);
    expect(o.slice(0, 2)).toEqual([200, 150]);
    expect(x[0]).toBeGreaterThan(200);
    expect(x[1]).toBeCloseTo(150);
    expect(y[1]).toBeLessThan(150);
    expect(y[0]).toBeCloseTo(200);
  });

  it('sees z upwards from the front and from the side', () => {
    for (const theta of [-Math.PI / 2, 0]) {
      const lens = new Lens(room(), { theta, phi: Math.PI / 2, zoom: 1 }, 400, 300);
      const z = lens.project([0, 0, 1]);
      expect(z[0]).toBeCloseTo(200);
      expect(z[1]).toBeLessThan(150);
    }
  });

  it('shows all of it, however it is turned', async () => {
    await fc.assert(
      fc.property(eye, fc.constantFrom(-1, 1), fc.constantFrom(-1, 1), fc.constantFrom(-1, 1), (e, x, y, z) => {
        const [px, py] = new Lens(room(), { ...e, zoom: 1 }, 500, 300).project([x, y, z]);
        expect(Math.hypot(px - 250, py - 150)).toBeLessThanOrEqual(150);
      })
    );
  });

  it('finds the way back from a place of the picture', async () => {
    await fc.assert(
      fc.property(eye, place, (e, p) => {
        const lens = new Lens(room(), e, 420, 360);
        const [x, y] = lens.project(p);
        const { from, way } = lens.ray(x, y);
        // the ray passes through the place it was made for
        const { size } = lens.room;
        const real = (a: V3): V3 => [a[0] * size[0], a[1] * size[1], a[2] * size[2]];
        const [d, w] = [real([p[0] - from[0], p[1] - from[1], p[2] - from[2]]), real(way)];
        const t = dot(d, w) / dot(w, w);
        expect(Math.hypot(d[0] - t * w[0], d[1] - t * w[1], d[2] - t * w[2])).toBeLessThan(1e-9);
        expect(t).toBeGreaterThan(0);
      })
    );
  });

  it('gives a graphics card the same picture, also of a part of it', async () => {
    await fc.assert(
      fc.property(eye, place, (e, p) => {
        const lens = new Lens(room(), e, 420, 360);
        const part = { x: 100, y: 40, w: 200, h: 300 };
        const clip = new Vector3(...p).applyMatrix4(new Matrix4().fromArray(lens.matrix(part)));
        const [x, y] = lens.project(p);
        expect(part.x + ((clip.x + 1) / 2) * part.w).toBeCloseTo(x, 6);
        expect(part.y + ((1 - clip.y) / 2) * part.h).toBeCloseTo(y, 6);
        expect(Math.abs(clip.z)).toBeLessThan(1);
      })
    );
  });

  it('is what a camera with a long lens sees', () => {
    const lens = new Lens(room(), USUAL, 420, 360);
    const far = Math.hypot(...[0, 1, 2].map((k) => lens.ray(210, 180).from[k] * lens.room.size[k]));
    const camera = new PerspectiveCamera(
      (2 * Math.atan(180 / lens.focus) * 180) / Math.PI,
      420 / 360,
      far - 1.7,
      far + 1.7
    );
    camera.up.set(0, 0, 1);
    camera.position.set(lens.back[0] * far, lens.back[1] * far, lens.back[2] * far);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const p: V3 = [0.4, -0.7, 0.9];
    const seen = new Vector3(...p.map((c, k) => c * lens.room.size[k])).project(camera);
    const [x, y] = lens.project(p);
    expect(((seen.x + 1) / 2) * 420).toBeCloseTo(x, 6);
    expect(((1 - seen.y) / 2) * 360).toBeCloseTo(y, 6);
    const mine = new Vector3(...p).applyMatrix4(
      new Matrix4().fromArray(lens.matrix({ x: 0, y: 0, w: 420, h: 360 }))
    );
    expect(mine.z).toBeCloseTo(seen.z, 6);
  });
});

describe('turning it', () => {
  it('stops above and below, and never goes on adding up', () => {
    expect(turned(USUAL, 0, 9).phi).toBe(0);
    expect(turned(USUAL, 0, -9).phi).toBe(Math.PI);
    expect(Math.abs(turned(USUAL, 100, 0).theta)).toBeLessThanOrEqual(Math.PI);
  });

  it('comes closer only as far as it makes sense', () => {
    expect(zoomed(USUAL, 1e6).zoom).toBe(12);
    expect(zoomed(USUAL, 1e-6).zoom).toBe(0.4);
  });

  it('takes the short way around', () => {
    const [a, b] = [
      { theta: 3, phi: 1, zoom: 1 },
      { theta: -3, phi: 0.5, zoom: 4 }
    ];
    const half = between(a, b, 0.5);
    expect(Math.abs(half.theta)).toBeCloseTo(Math.PI);
    expect(half.phi).toBe(0.75);
    expect(half.zoom).toBeCloseTo(2);
    expect(between(a, b, 1).theta).toBeCloseTo(-3);
  });
});

describe('a line through the box', () => {
  it('is only the part inside', () => {
    const got = inBox({ from: [-3, 0, 0], way: [1, 0, 0] });
    expect(got).toEqual([2, 4]);
    expect(inBox({ from: [-3, 2, 0], way: [1, 0, 0] })).toBeNull();
    expect(inBox({ from: [-3, 0, 0], way: [1, 5, 0] })).toBeNull();
  });
});
