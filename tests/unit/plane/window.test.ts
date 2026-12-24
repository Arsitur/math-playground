import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  isUsable,
  scaled,
  shifted,
  together,
  windowOf,
  type Seen
} from '../../../src/lib/objects/plane/window';

const plane = (init: Partial<Seen> & { id: string }): Seen => ({
  view: { x0: -5, x1: 5, y0: -5, y1: 5 },
  w: 400,
  h: 400,
  even: false,
  ...init
});
const number = fc.double({ min: -1e4, max: 1e4, noNaN: true });
const size = fc.double({ min: 1e-3, max: 1e4, noNaN: true });
const window = fc
  .tuple(number, size, number, size)
  .map(([x, w, y, h]) => ({ x0: x, x1: x + w, y0: y, y1: y + h }));

describe('the part of a plane that is visible', () => {
  it('is as high as equal units ask for', () => {
    const { y0, y1 } = windowOf(plane({ id: 'a', even: true, w: 400, h: 200 }));
    expect([y0, y1]).toEqual([-2.5, 2.5]);
  });

  it('follows the paper when it is dragged', () => {
    const w = { x0: 0, x1: 10, y0: 0, y1: 4 };
    expect(shifted(w, 0.1, 0.25)).toEqual({ x0: -1, x1: 9, y0: 1, y1: 5 });
  });

  it('keeps the place under the pointer when it is zoomed', async () => {
    await fc.assert(
      fc.property(window, fc.double({ min: 0.1, max: 10, noNaN: true }), (w, k) => {
        const [u, v] = [w.x0 + 0.3 * (w.x1 - w.x0), w.y0 + 0.8 * (w.y1 - w.y0)];
        const next = scaled(w, { u, v }, [k, k]);
        expect((u - next.x0) / (next.x1 - next.x0)).toBeCloseTo(0.3, 4);
        expect((v - next.y0) / (next.y1 - next.y0)).toBeCloseTo(0.8, 4);
      })
    );
  });

  it('ends where numbers cannot be told apart any more', () => {
    expect(isUsable({ x0: 1, x1: 1 + 1e-9, y0: 0, y1: 1 })).toBe(true);
    expect(isUsable({ x0: 1, x1: 1 + 1e-14, y0: 0, y1: 1 })).toBe(false);
    expect(isUsable({ x0: -1e14, x1: 1e14, y0: 0, y1: 1 })).toBe(false);
  });
});

describe('planes that are tied to one another', () => {
  const now = { x0: 0, x1: 20, y0: 0, y1: 4 };

  it('leave the others alone', () => {
    const a = plane({ id: 'a' });
    const moved = together([a, plane({ id: 'b' })], a, now);
    expect([...moved.keys()]).toEqual(['a']);
  });

  it('share the range of an axis', () => {
    const a = plane({ id: 'a', tie: { x: 't' } });
    const b = plane({ id: 'b', tie: { x: 't' }, view: { x0: -1, x1: 1, y0: -9, y1: 9 } });
    expect(together([a, b], a, now).get('b')).toEqual({ x0: 0, x1: 20, y0: -9, y1: 9 });
  });

  it('share how long a unit is, whatever their size', () => {
    const a = plane({ id: 'a', tie: { scale: 't' }, w: 400, h: 200 });
    const b = plane({ id: 'b', tie: { scale: 't' }, w: 200, h: 100 });
    const next = together([a, b], a, now).get('b')!;
    // half as large, so it shows half as much, around the middle it had
    expect(next).toEqual({ x0: -5, x1: 5, y0: -1, y1: 1 });
  });

  it('pass a change on to those they are tied to', () => {
    const a = plane({ id: 'a', tie: { x: 's' } });
    const b = plane({ id: 'b', tie: { x: 's', y: 't' } });
    const c = plane({ id: 'c', tie: { y: 't' }, view: { x0: 0, x1: 1, y0: 7, y1: 8 } });
    const moved = together([a, b, c], a, now);
    expect(moved.get('b')).toEqual({ x0: 0, x1: 20, y0: -5, y1: 5 });
    expect(moved.get('c')).toEqual({ x0: 0, x1: 1, y0: -5, y1: 5 });
  });

  it('keep equal units when the height is shared', () => {
    const a = plane({ id: 'a', tie: { y: 't' }, h: 200 });
    const b = plane({ id: 'b', tie: { y: 't' }, even: true, w: 400, h: 200 });
    const next = together([a, b], a, now).get('b')!;
    expect(next.x1 - next.x0).toBeCloseTo(8);
    const { y0, y1 } = windowOf({ ...b, view: next });
    expect([y0, y1]).toEqual([0, 4]);
  });

  it('never go around in circles', () => {
    const all = ['a', 'b', 'c'].map((id) => plane({ id, tie: { x: 't', y: 't', scale: 't' } }));
    const moved = together(all, all[0], now);
    expect(moved.get('c')).toEqual(moved.get('b'));
    expect(moved.size).toBe(3);
  });
});
