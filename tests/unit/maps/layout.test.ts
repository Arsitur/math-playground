import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { Axis, layoutOf, zoomOf, type Look } from '../../../src/lib/objects/maps/layout';

const look = (init: Partial<Look> = {}): Look => ({
  w: 580,
  h: 300,
  n: 3,
  text: 90,
  ratios: true,
  under: 'product',
  lens: 0,
  ...init
});

describe('where number lines are', () => {
  it('puts them at equal distances, inside the object', () => {
    const { ys, gap, foot } = layoutOf(look());
    expect(ys).toHaveLength(3);
    expect(ys[1] - ys[0]).toBeCloseTo(gap);
    expect(ys[2] - ys[1]).toBeCloseTo(gap);
    expect(ys[0]).toBeGreaterThan(0);
    expect(foot).toBeGreaterThan(ys[2]);
    expect(foot).toBeLessThan(300);
  });

  it('makes room for the magnified lines, and none when there is none', () => {
    const { main, lens } = layoutOf(look({ lens: 1 }));
    expect(lens).not.toBeNull();
    expect(main.right).toBeLessThan(lens!.left);
    expect(lens!.right).toBeLessThan(580);
    expect(layoutOf(look({ w: 300, lens: 1 })).lens).toBeNull();
  });

  it('always leaves something of the lines', async () => {
    const size = fc.double({ min: 1, max: 3000, noNaN: true });
    const part = fc.constantFrom(0, 0.4, 1);
    const under = fc.constantFrom('nothing' as const, 'product' as const, 'mover' as const);
    await fc.assert(
      fc.property(size, size, size, fc.nat(9), part, under, (w, h, text, n, lens, under) => {
        const made = layoutOf(look({ w, h, text, n: n + 1, lens, under }));
        expect(made.main.right).toBeGreaterThan(made.main.left);
        expect(made.ys.every((y, i) => i === 0 || y >= made.ys[i - 1])).toBe(true);
      })
    );
  });
});

describe('a number line', () => {
  it('knows where its numbers are, both ways', () => {
    const axis = new Axis([0, 10], 100, 300);
    expect(axis.x(5)).toBe(200);
    expect(axis.u(200)).toBe(5);
    expect(axis.has(axis.x(10.5))).toBe(true);
    expect(axis.has(axis.x(12))).toBe(false);
  });
});

describe('small steps, magnified', () => {
  const strip = { left: 400, right: 600 };

  it('fill the room there is, all on one scale', () => {
    const zoom = zoomOf([0.1, 0.41, -0.2], 0.1, strip)!;
    expect(zoom.k).toBeCloseTo(200 / 0.61);
    expect(zoom.zero - 0.2 * zoom.k).toBeCloseTo(400);
    expect(zoom.zero + 0.41 * zoom.k).toBeCloseTo(600);
  });

  it('look the same however small they are', () => {
    const a = zoomOf([0.1, 0.41], 0.1, strip)!;
    const b = zoomOf([1e-7, 4.1e-7], 1e-7, strip)!;
    expect(b.zero).toBeCloseTo(a.zero);
    expect(b.k * 1e-7).toBeCloseTo(a.k * 0.1);
  });

  it('never let the first one vanish', () => {
    const zoom = zoomOf([0.1, 5000], 0.1, strip)!;
    expect(zoom.k * 0.1).toBeGreaterThan(8);
  });

  it('are nothing without a step', () => {
    expect(zoomOf([0, 0], 0, strip)).toBeNull();
    expect(zoomOf([NaN, NaN], NaN, strip)).toBeNull();
  });
});
