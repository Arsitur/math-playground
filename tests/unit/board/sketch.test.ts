import { describe, expect, it } from 'vitest';
import { sketchOf } from '../../../src/lib/board/sketch';
import type { BoardObject } from '../../../src/lib/board/types';
import { inkFrom } from '../../../src/lib/objects/ink/builder';
import { knowKinds, note, rect, thread } from './make';

knowKinds();
const real = (draft: object, id: string) => ({ id, idea: null, born: 1, ...draft }) as BoardObject;

describe('the picture of a board in the list', () => {
  it('has the shape of the board and only whole numbers', () => {
    const { w, h, marks } = sketchOf([
      real(rect(-1000, 0, 100, 50, { kind: 'ellipse' }), 'a'),
      real(note(900, 400), 'b'),
      real(rect(0, 0, 100, 80, { kind: 'arrow', flip: [true, false] }), 'c')
    ]);
    expect(w).toBe(480);
    expect(h / w).toBeCloseTo(432 / 2020, 2);
    expect(marks).toHaveLength(3);
    expect(marks[0]).toMatchObject({ t: 'shape', o: 1 });
    expect(marks[1].s).toBeGreaterThan(0);
    // an arrow is drawn from its start to its tip
    expect(marks[2].t).toBe('ink');
    expect(marks[2].p[0]).toBeGreaterThan(marks[2].p[2]);
    for (const m of marks) for (const v of m.p) expect(Number.isInteger(v)).toBe(true);
  });

  it('keeps long strokes short and big boards small', () => {
    const pts = Array.from({ length: 900 }, (_, i) => [i, Math.sin(i / 20) * 40, 0.5]).flat();
    const stroke = inkFrom(pts, { pen: 'pen', color: 'ink', size: 3, unit: 1 });
    const many = Array.from({ length: 1500 }, (_, i) =>
      real({ ...stroke, x: (i % 40) * 1000, y: Math.floor(i / 40) * 100 }, `s${i}`)
    );
    const { marks } = sketchOf(many);
    expect(marks.length).toBeLessThanOrEqual(500);
    for (const m of marks) expect(m.p.length).toBeLessThanOrEqual(28);
    expect(JSON.stringify(marks).length).toBeLessThan(90_000);
  });

  it('shows something small as small', () => {
    const { w, h } = sketchOf([real(note(5000, 5000), 'a')]);
    expect(w).toBeLessThan(120);
    expect(h).toBeLessThan(w);
  });

  it('leaves out threads, and is empty for an empty board', () => {
    expect(sketchOf([])).toEqual({ w: 0, h: 0, marks: [] });
    expect(sketchOf([real(thread('a', 'b'), 't')]).marks).toEqual([]);
  });
});
