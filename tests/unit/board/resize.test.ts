import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  dragged,
  endOf,
  frameOf,
  handlePoint,
  handlesOf,
  lineBetween,
  resized,
  type HandleName
} from '../../../src/lib/board/resize';
import type { BoardObject, Box } from '../../../src/lib/board/types';
import { register } from '../../../src/lib/objects/registry';
import type { Draft } from '../../../src/lib/board/store.svelte';
import { knowKinds, note, rect } from './make';

knowKinds();
register({ type: 'ink', label: 'Ink', icon: (() => {}) as never, resize: 'keep' });

const real = (draft: Draft, id = 'a'): BoardObject =>
  ({ id, idea: null, born: 0, ...draft }) as BoardObject;
const box = (r: Partial<Box>): number[] => [r.x!, r.y!, r.w!, r.h!];
const MIN = { w: 8, h: 8 };

describe('handles', () => {
  it('depend on what the object can do', () => {
    expect(handlesOf([])).toEqual([]);
    expect(handlesOf([real(rect(0, 0))])).toHaveLength(8);
    expect(handlesOf([real(note(0, 0))])).toEqual(['e', 'w']);
    expect(handlesOf([real(rect(0, 0, 10, 10, { kind: 'arrow' }))])).toEqual(['a', 'b']);
    expect(handlesOf([real(rect(0, 0)), real(note(0, 0), 'b')])).toEqual(['nw', 'ne', 'se', 'sw']);
  });

  it('sit on the edges of the box', () => {
    const b = { x: 10, y: 20, w: 100, h: 50 };
    expect(handlePoint(b, 'nw')).toEqual({ x: 10, y: 20 });
    expect(handlePoint(b, 'e')).toEqual({ x: 110, y: 45 });
    expect(handlePoint(b, 's')).toEqual({ x: 60, y: 70 });
  });

  it('keep their distance on something tiny', () => {
    const f = frameOf({ x: 50, y: 50, w: 2, h: 0 }, [real(rect(0, 0, 2, 0))]);
    expect(f.w).toBeGreaterThanOrEqual(16);
    expect(f.x + f.w / 2).toBe(51);
  });

  it('do not touch the letters of a note', () => {
    const s = { x: 100, y: 100, w: 300, h: 60 };
    const [text, other] = [frameOf(s, [real(note(0, 0))]), frameOf(s, [real(rect(0, 0))])];
    expect(text.x).toBeLessThan(other.x);
    expect(text.x + text.w).toBeGreaterThan(other.x + other.w);
    expect([text.y, text.h]).toEqual([other.y, other.h]);
  });
});

describe('lines', () => {
  it('know their start and their tip whichever way they run', async () => {
    const at = fc.record({ x: fc.integer({ min: -99, max: 99 }), y: fc.integer({ min: -99, max: 99 }) });
    await fc.assert(
      fc.asyncProperty(at, at, async (a, b) => {
        const line = real(rect(0, 0, 0, 0, { kind: 'arrow', ...lineBetween(a, b) }));
        expect(endOf(line, 'a')).toEqual(a);
        expect(endOf(line, 'b')).toEqual(b);
      })
    );
  });
});

describe('dragging a handle', () => {
  const from = { x: 100, y: 100, w: 200, h: 100 };

  it('moves only its own edges', () => {
    expect(box(dragged(from, 'se', { x: 30, y: 20 }, MIN, false))).toEqual([100, 100, 230, 120]);
    expect(box(dragged(from, 'nw', { x: 30, y: 20 }, MIN, false))).toEqual([130, 120, 170, 80]);
    expect(box(dragged(from, 'e', { x: 30, y: 999 }, MIN, false))).toEqual([100, 100, 230, 100]);
  });

  it('stops at the smallest size without pushing the box along', () => {
    expect(box(dragged(from, 'w', { x: 900, y: 0 }, MIN, false))).toEqual([292, 100, 8, 100]);
    expect(box(dragged(from, 'se', { x: -900, y: -900 }, MIN, false))).toEqual([100, 100, 8, 8]);
  });

  it('keeps the proportions when asked', () => {
    expect(box(dragged(from, 'se', { x: 200, y: 0 }, MIN, true))).toEqual([100, 100, 400, 200]);
    // a side handle grows evenly to both sides across
    expect(box(dragged(from, 'e', { x: 200, y: 0 }, MIN, true))).toEqual([100, 50, 400, 200]);
  });

  it('holds the opposite corner and never goes below the minimum', async () => {
    const d = fc.integer({ min: -500, max: 500 });
    const corner = fc.constantFrom<HandleName>('nw', 'ne', 'se', 'sw');
    await fc.assert(
      fc.asyncProperty(corner, d, d, fc.boolean(), async (handle, x, y, keep) => {
        const to = dragged(from, handle, { x, y }, MIN, keep);
        const opposite = { nw: 'se', ne: 'sw', se: 'nw', sw: 'ne' }[handle as 'nw'] as HandleName;
        const [a, b] = [handlePoint(from, opposite), handlePoint(to, opposite)];
        expect(b.x).toBeCloseTo(a.x, 6);
        expect(b.y).toBeCloseTo(a.y, 6);
        expect(to.w).toBeGreaterThanOrEqual(MIN.w - 1e-9);
        expect(to.h).toBeGreaterThanOrEqual(MIN.h - 1e-9);
        if (keep) expect(to.w / to.h).toBeCloseTo(2, 6);
      })
    );
  });
});

describe('resizing a selection', () => {
  it('gives a note a width of its own and leaves its height alone', () => {
    const patch = resized([real(note(0, 0))], 'e', { x: 40, y: 10 }, false).get('a');
    expect(patch).toEqual({ x: 0, w: 160, fixed: true });
  });

  it('scales several together, text included', () => {
    const things = [real(rect(0, 0, 100, 100)), real(note(100, 100), 'b')];
    const patches = resized(things, 'se', { x: 220, y: 132 }, false);
    expect(patches.get('a')).toEqual({ x: 0, y: 0, w: 200, h: 200 });
    expect(patches.get('b')).toMatchObject({ x: 200, y: 200, w: 240, h: 64, size: 44 });
  });
});
