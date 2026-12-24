import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CameraState, ZOOM_MAX, ZOOM_MIN } from '../../../src/lib/board/camera.svelte';
import { dotsAt, GRID } from '../../../src/lib/board/paper';

let camera: CameraState;
beforeEach(() => {
  vi.useFakeTimers();
  camera = new CameraState();
  camera.screen = { w: 1000, h: 800 };
});
afterEach(() => void vi.useRealTimers());

describe('the camera', () => {
  it('goes back and forth between screen and board', async () => {
    const number = fc.integer({ min: -5000, max: 5000 });
    const zoom = fc.double({ min: ZOOM_MIN, max: ZOOM_MAX, noNaN: true });
    await fc.assert(
      fc.asyncProperty(number, number, zoom, number, number, async (x, y, z, px, py) => {
        camera.set({ x, y, z });
        const there = camera.toScreen(camera.toBoard({ x: px, y: py }));
        expect(there.x).toBeCloseTo(px, 4);
        expect(there.y).toBeCloseTo(py, 4);
      })
    );
  });

  it('keeps the point under the pointer in place while it zooms', async () => {
    const part = fc.integer({ min: 0, max: 1000 });
    const zoom = fc.double({ min: 0.001, max: 100, noNaN: true });
    await fc.assert(
      fc.asyncProperty(part, part, zoom, zoom, async (px, py, from, to) => {
        camera.set({ x: 12, y: -7, z: from });
        const at = { x: px, y: py };
        const before = camera.toBoard(at);
        camera.zoomTo(to, at);
        const after = camera.toBoard(at);
        expect(after.x).toBeCloseTo(before.x, 6);
        expect(after.y).toBeCloseTo(before.y, 6);
        expect(camera.z).toBeGreaterThanOrEqual(ZOOM_MIN);
        expect(camera.z).toBeLessThanOrEqual(ZOOM_MAX);
      })
    );
  });

  it('frames a box between the bars, and does not blow up small ones', () => {
    const box = { x: 100, y: 100, w: 2000, h: 300 };
    camera.show(box);
    const s = camera.boxToScreen(box);
    expect(s.x).toBeCloseTo(camera.room.left, 6);
    expect(s.w).toBeCloseTo(1000 - camera.room.left - camera.room.right, 6);
    const middle = camera.room.top + (800 - camera.room.top - camera.room.bottom) / 2;
    expect(s.y + s.h / 2).toBeCloseTo(middle, 6);
    camera.show({ x: 0, y: 0, w: 10, h: 10 });
    expect(camera.z).toBe(1);
  });

  it('gives everything it has to what is shown on a narrow screen', () => {
    const { left } = camera.room;
    camera.screen = { w: 390, h: 844 };
    expect(camera.room.left).toBeLessThan(left / 2);
    camera.zoomTo(2);
    expect(camera.span.w).toBeCloseTo((390 - 2 * camera.room.left) / 2, 6);
    const box = { x: 7, y: 9, ...camera.span };
    camera.show(box, 2);
    expect(camera.z).toBeCloseTo(2, 6);
    expect(camera.boxToScreen(box).x).toBeCloseTo(camera.room.left, 6);
  });

  it('still frames something on a very small screen', () => {
    camera.screen = { w: 90, h: 60 };
    camera.show({ x: 0, y: 0, w: 500, h: 500 });
    expect(camera.z).toBeGreaterThanOrEqual(ZOOM_MIN);
    const s = camera.boxToScreen({ x: 0, y: 0, w: 500, h: 500 });
    expect(s.x + s.w / 2).toBeCloseTo(45, 6);
  });

  it('only moves to reveal what is not in sight', () => {
    camera.reveal({ x: 300, y: 300, w: 100, h: 100 });
    expect(camera.now).toEqual({ x: 0, y: 0, z: 1 });
    camera.reveal({ x: 1200, y: 300, w: 100, h: 100 });
    expect(camera.y).toBe(0);
    expect(camera.toScreen({ x: 1300, y: 0 }).x).toBeCloseTo(1000 - camera.room.right, 6);
  });

  it('says when it moves and when it has come to rest', () => {
    const rested = vi.fn();
    const stop = camera.onRest(rested);
    camera.zoomTo(2);
    expect(camera.moving).toBe(true);
    expect(camera.rest).toBe(1);
    vi.advanceTimersByTime(100);
    camera.panBy(10, 0);
    vi.advanceTimersByTime(100);
    expect(rested).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(camera.moving).toBe(false);
    expect(camera.rest).toBe(2);
    expect(rested).toHaveBeenCalledTimes(1);
    stop();
    camera.panBy(10, 0);
    vi.advanceTimersByTime(500);
    expect(rested).toHaveBeenCalledTimes(1);
  });

  it('is at rest at once on a board that was just opened', () => {
    camera.panBy(5, 5);
    camera.place({ x: 1, y: 2, z: 3 });
    expect(camera.moving).toBe(false);
    expect(camera.rest).toBe(3);
  });

  it('ignores places that do not exist', () => {
    camera.set({ x: NaN });
    camera.set({ z: Infinity });
    camera.zoomTo(1, { x: Infinity, y: 0 });
    expect(camera.now).toEqual({ x: 0, y: 0, z: 1 });
  });
});

describe('the dots of the paper', () => {
  it('stay apart at every zoom, and close enough to be a grid', () => {
    for (let z = ZOOM_MIN; z <= ZOOM_MAX; z *= 1.01) {
      const { gap, fine } = dotsAt(z);
      expect(gap).toBeGreaterThanOrEqual(14);
      expect(gap).toBeLessThan(28);
      expect(fine).toBeGreaterThanOrEqual(0);
      expect(fine).toBeLessThanOrEqual(1);
      // always on places where a dot is at 100% or halfway between two
      const steps = Math.log2(gap / (GRID * z));
      expect(Math.abs(steps - Math.round(steps))).toBeLessThan(1e-9);
    }
  });

  it('never all change at once', () => {
    let before = dotsAt(ZOOM_MIN);
    for (let z = ZOOM_MIN; z <= ZOOM_MAX; z *= 1.002) {
      const now = dotsAt(z);
      // the moment the grid doubles, the fine dots of one side are not visible
      if (now.gap < before.gap * 0.75) expect(now.fine).toBeLessThan(0.05);
      if (now.gap > before.gap * 1.5) expect(before.fine).toBeLessThan(0.05);
      before = now;
    }
  });
});
