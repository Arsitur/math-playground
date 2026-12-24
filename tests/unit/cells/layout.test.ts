import { describe, expect, test } from 'vitest';
import { headsFrom, headsOf } from '../../../src/lib/objects/cells/heads';
import { arrange, cellAt, cellsFor, sideFor, type Piece } from '../../../src/lib/objects/cells/layout';

const none = { left: 0, top: 0, right: 0, bottom: 0 };
const piece = (rows: number, cols: number, more: Partial<Piece> = {}): Piece => ({
  rows,
  cols,
  caption: { w: 20, h: 20 },
  room: none,
  ...more
});

describe('where the grids stand', () => {
  test('small ones have room for their numbers, and large ones do not get endless', () => {
    expect(sideFor(3)).toBe(40);
    for (const n of [9, 20, 64, 512]) {
      expect(n * sideFor(n)).toBeGreaterThan(320);
      expect(n * sideFor(n)).toBeLessThanOrEqual(520);
    }
  });

  test('cells are equally large in all of them, and a thin one can still be seen', () => {
    expect(cellsFor([piece(3, 4), piece(4, 2)])).toEqual([{ w: 40, h: 40 }, { w: 40, h: 40 }]);
    const [large, thin] = cellsFor([piece(200, 200), piece(200, 1)]);
    expect(thin.h).toBe(large.h);
    expect(thin.w).toBe(28);
  });

  test('they stand in a row with their middles on one line, and nothing overlaps', () => {
    const pieces = [piece(3, 2), piece(2, 4, { caption: { w: 300, h: 40 } }), piece(3, 4, { room: { left: 30, top: 20, right: 0, bottom: 24 } })];
    const { spots, w, h } = arrange(pieces);
    const middles = spots.map((s) => s.y + s.h / 2);
    expect(new Set(middles).size).toBe(1);
    spots.forEach((s, i) => {
      expect(s.caption.y).toBeGreaterThanOrEqual(9);
      expect(s.caption.y + pieces[i].caption.h + pieces[i].room.top).toBeLessThan(s.y);
      expect(s.x + s.w).toBeLessThan(w);
      expect(s.y + s.h + pieces[i].room.bottom).toBeLessThan(h);
      const next = spots[i + 1];
      if (next) expect(s.caption.x + pieces[i].caption.w / 2).toBeLessThan(next.caption.x - pieces[i + 1].caption.w / 2);
    });
  });

  test('a long line goes on below', () => {
    const { spots, w } = arrange(Array.from({ length: 5 }, () => piece(8, 8)));
    expect(w).toBeLessThan(1130);
    expect(new Set(spots.map((s) => s.y)).size).toBe(2);
    expect(arrange([])).toEqual({ spots: [], w: 0, h: 0 });
  });

  test('a place is found in the cell it is in', () => {
    const pieces = [piece(2, 2), piece(2, 3)];
    const { spots } = arrange(pieces);
    const [, b] = spots;
    expect(cellAt(spots, pieces, { x: b.x + 90, y: b.y + 45 })).toEqual({ at: 1, r: 1, c: 2 });
    expect(cellAt(spots, pieces, { x: b.x - 5, y: b.y + 45 })).toBeNull();
  });
});

describe('what stands along the sides', () => {
  const wide = (text: string) => 7 * text.length;

  test('short words stand, long ones lean', () => {
    expect(headsFrom(['the', 'cat'], 40, true, wide)).toMatchObject({ tilted: false, past: 0 });
    const long = headsFrom(['the', 'butterfly'], 40, true, wide);
    expect(long.tilted).toBe(true);
    expect(long.past).toBeGreaterThan(0);
    expect(headsFrom(['the', 'butterfly'], 40, false, wide)).toMatchObject({ tilted: false, deep: 71 });
  });

  test('as many numbers as there is room for, and round ones', () => {
    const side = { name: 'n', values: Float64Array.from({ length: 40 }, (_, k) => k + 1) };
    const at = (cell: number) => headsOf(side, cell, true, String, wide).marks.map(({ text }) => text);
    expect(at(40)).toHaveLength(40);
    expect(at(8)).toEqual(['5', '10', '15', '20', '25', '30', '35', '40']);
    const half = { name: 'x', values: Float64Array.from({ length: 5 }, (_, k) => 0.3 + k) };
    expect(headsOf(half, 10, true, String, wide).marks.length).toBeGreaterThan(0);
  });

  test('what runs smoothly has round numbers where they are, not where a piece begins', () => {
    const values = Float64Array.from({ length: 100 }, (_, k) => -3 + 0.06 * k);
    const { marks } = headsOf({ name: 'x', values, ends: [-3, 3] }, 4, true, (x) => x.toFixed(2), wide);
    expect(marks.map(({ text }) => text)).toEqual(['−3', '−2', '−1', '0', '1', '2', '3']);
    expect(marks[0].at).toBeCloseTo(0);
    expect(marks[3].at).toBeCloseTo(50);
    expect(marks[6].at).toBeCloseTo(100);
    // upwards it starts at the bottom
    const up = headsOf({ name: 'y', values, ends: [3, -3] }, 4, false, String, wide).marks;
    expect(up.find(({ text }) => text === '−3')?.at).toBeCloseTo(100);
    const turn = headsOf({ name: 'x', values, ends: [0, 2 * Math.PI] }, 4, true, (x) => x.toFixed(2), wide).marks;
    expect(turn.map(({ text }) => text)).toContain('π');
  });
});
