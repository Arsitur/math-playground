import { describe, expect, it, vi } from 'vitest';
import type { Desk } from '../../../src/lib/board/desk';
import { overlaps } from '../../../src/lib/board/geometry';
import { SpatialGrid } from '../../../src/lib/board/spatial-grid';
import { BoardStore, type Draft } from '../../../src/lib/board/store.svelte';
import { EraserTool } from '../../../src/lib/board/tools/eraser';
import { SelectTool } from '../../../src/lib/board/tools/select';
import { NOTHING, type Press } from '../../../src/lib/board/tools/tool';
import type { Box, InkObject } from '../../../src/lib/board/types';
import { inkFrom } from '../../../src/lib/objects/ink/builder';
import { inkBounds } from '../../../src/lib/objects/ink/stroke';
import { prefs } from '../../../src/lib/theme/prefs.svelte';
import { file, knowKinds, rect, thread } from './make';

knowKinds();

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function makeInk(x: number, y: number, w: number, h: number, size = 3): Draft {
  return inkFrom(
    [x, y, 0.5, x + w, y + h, 0.5],
    { pen: 'pen', color: 'ink', size, unit: 1 }
  ) as Draft;
}

function makeDesk(board: BoardStore): Desk {
  return {
    board,
    ask: vi.fn(),
    now: (fn: () => void) => fn(),
    draw: vi.fn(),
    colors: { ink: '#000', muted: '#666', accent: '#00f' }
  } as unknown as Desk;
}

function pressAt(
  board: BoardStore,
  x: number,
  y: number,
  samples: { x: number; y: number; pressure: number }[] = [{ x, y, pressure: 0.5 }]
): Press {
  return {
    at: { x, y },
    screen: board.camera.toScreen({ x, y }),
    kind: 'mouse',
    samples,
    ahead: [],
    clicks: 1,
    shift: false,
    alt: false,
    mod: false,
    on: NOTHING
  };
}

describe('SpatialGrid', () => {
  it('supports insert, update, remove, clear, and tracks size accurately', () => {
    const grid = new SpatialGrid(256, 64);
    expect(grid.size).toBe(0);

    grid.insert('a', { x: 10, y: 10, w: 40, h: 40 });
    grid.insert('b', { x: 1000, y: -500, w: 20, h: 20 });
    expect(grid.size).toBe(2);
    expect([...grid.query({ x: 0, y: 0, w: 100, h: 100 })]).toEqual(['a']);
    expect([...grid.query({ x: 990, y: -510, w: 40, h: 40 })]).toEqual(['b']);

    // Move 'a' across cell boundaries into a new bucket
    grid.update('a', { x: 995, y: -495, w: 20, h: 20 });
    expect([...grid.query({ x: 0, y: 0, w: 100, h: 100 })]).toEqual([]);
    expect(grid.query({ x: 990, y: -510, w: 40, h: 40 })).toEqual(new Set(['a', 'b']));

    // Move 'a' slightly inside the same cell
    grid.update('a', { x: 998, y: -498, w: 10, h: 10 });
    expect(grid.query({ x: 990, y: -510, w: 40, h: 40 })).toEqual(new Set(['a', 'b']));

    grid.remove('b');
    expect(grid.size).toBe(1);
    expect(grid.query({ x: 990, y: -510, w: 40, h: 40 })).toEqual(new Set(['a']));

    grid.clear();
    expect(grid.size).toBe(0);
    expect(grid.query({ x: -5000, y: -5000, w: 10000, h: 10000 }).size).toBe(0);
  });

  it('places oversized and non-finite items in the overflow bucket and queries them safely', () => {
    const grid = new SpatialGrid(256, 16);
    // Covers 10x10 = 100 cells > maxCellsPerItem (16)
    const huge: Box = { x: -1280, y: -1280, w: 2560, h: 2560 };
    grid.insert('huge', huge);
    grid.insert('nan', { x: NaN, y: 0, w: 10, h: 10 });
    grid.insert('small', { x: 10, y: 10, w: 20, h: 20 });
    expect(grid.size).toBe(3);

    expect(grid.query({ x: 5, y: 5, w: 10, h: 10 })).toEqual(new Set(['huge', 'small']));
    expect(grid.query({ x: 5000, y: 5000, w: 10, h: 10 }).size).toBe(0);
    // Updating overflow item back to small detaches it from overflow
    grid.update('huge', { x: 5000, y: 5000, w: 10, h: 10 });
    expect(grid.query({ x: 5, y: 5, w: 10, h: 10 })).toEqual(new Set(['small']));
    expect(grid.query({ x: 4990, y: 4990, w: 30, h: 30 })).toEqual(new Set(['huge']));
    // Huge zoomed-out query still returns exact overlaps without walking millions of cells
    const farQuery = grid.query({ x: -1e7, y: -1e7, w: 2e7, h: 2e7 });
    expect(farQuery).toEqual(new Set(['huge', 'small']));
  });

  it('matches linear scan exactly across 10,000 random strokes and preserves z-order', () => {
    const rand = seeded(42);
    const board = new BoardStore();
    board.open(file());

    const drafts: Draft[] = [];
    for (let i = 0; i < 10_000; i++) {
      const x = (rand() - 0.5) * 20_000;
      const y = (rand() - 0.5) * 20_000;
      const w = rand() * 300;
      const h = rand() * 300;
      drafts.push(makeInk(x, y, w, h, 2 + rand() * 6));
    }
    board.add(drafts);
    expect(board.spatial.size).toBe(10_000);

    for (let q = 0; q < 25; q++) {
      const region: Box = {
        x: (rand() - 0.5) * 18_000,
        y: (rand() - 0.5) * 18_000,
        w: 200 + rand() * 1600,
        h: 200 + rand() * 1600
      };
      const expected = board.order.filter((id) =>
        overlaps(inkBounds(board.objects.get(id) as InkObject), region)
      );
      const actual = [...board.spatial.query(region)].sort(
        (a, b) => board.orderIndex(a) - board.orderIndex(b)
      );
      expect(actual).toEqual(expected);
    }
  });
});

describe('BoardStore spatial and orderIndex synchronization', () => {
  it('stays in sync across open, add, update, remove, arrange, undo/redo, and travel', () => {
    const board = new BoardStore();
    board.open(file());
    const [a, b, c] = board.add([
      rect(0, 0, 100, 100),
      rect(20, 20, 100, 100),
      rect(1000, 1000, 50, 50)
    ]);
    board.add(thread(a, b));
    // Threads are excluded from spatial indexing.
    expect(board.spatial.size).toBe(3);
    expect([board.orderIndex(a), board.orderIndex(b), board.orderIndex(c)]).toEqual([0, 1, 2]);
    expect(board.orderIndex('missing')).toBe(-1);

    // Move c into the region around a & b
    board.update(c, { x: 10, y: 10 });
    expect(board.spatial.query({ x: 0, y: 0, w: 150, h: 150 })).toEqual(new Set([a, b, c]));
    expect(board.spatial.query({ x: 990, y: 990, w: 80, h: 80 }).size).toBe(0);

    // Reorder: send b to back
    board.arrange([b], 'back');
    expect(board.orderIndex(b)).toBeLessThan(board.orderIndex(a));
    expect(board.orderIndex(a)).toBeLessThan(board.orderIndex(c));

    // Undo reorder
    board.undo();
    expect([board.orderIndex(a), board.orderIndex(b), board.orderIndex(c)]).toEqual([0, 1, 2]);

    // Undo move of c
    board.undo();
    expect(board.spatial.query({ x: 990, y: 990, w: 80, h: 80 })).toEqual(new Set([c]));
    expect(board.spatial.query({ x: 0, y: 0, w: 150, h: 150 })).toEqual(new Set([a, b]));

    // Redo move of c
    board.redo();
    expect(board.spatial.query({ x: 0, y: 0, w: 150, h: 150 })).toEqual(new Set([a, b, c]));

    // Remove a (and its connected thread)
    board.remove([a]);
    expect(board.spatial.size).toBe(2);
    expect(board.spatial.query({ x: 0, y: 0, w: 150, h: 150 })).toEqual(new Set([b, c]));
    expect(board.orderIndex(a)).toBe(-1);

    // Time travel back before deletion brings a back into spatial and orderIndex
    board.travel(board.log.length - 1);
    expect(board.spatial.size).toBe(3);
    expect(board.orderIndex(a)).toBe(0);
    board.travel(null);
    expect(board.spatial.size).toBe(2);

    // Re-open clears and rebuilds spatial index from file objects
    board.open(file([board.get(c)!]));
    expect(board.spatial.size).toBe(1);
    expect(board.orderIndex(c)).toBe(0);
    expect(board.orderIndex(b)).toBe(-1);
  });

  it('wires SelectTool and EraserTool accurately through the spatial grid', () => {
    const board = new BoardStore();
    board.open(file());
    const [below, above] = board.add([
      rect(0, 0, 100, 100, { fill: true }),
      rect(30, 30, 100, 100, { fill: true })
    ]);
    const [ink1, ink2] = board.add([makeInk(50, 50, 100, 0, 4), makeInk(300, 300, 50, 0, 4)]);
    const desk = makeDesk(board);

    const select = new SelectTool(desk);
    // Ink sits on top of shapes at (60, 50); shapes return topmost at (40, 40)
    expect(select.under({ x: 60, y: 50 }, NOTHING)?.id).toBe(ink1);
    expect(select.under({ x: 40, y: 40 }, NOTHING)?.id).toBe(above);
    expect(select.under({ x: 5, y: 5 }, NOTHING)?.id).toBe(below);

    // Region drag selects intersecting items in z-order
    select.down(pressAt(board, -10, -10));
    select.move(pressAt(board, 120, 120));
    select.up(pressAt(board, 120, 120));
    expect(board.selection).toEqual([below, above, ink1]);

    // Eraser in whole-stroke mode removes only touched ink
    const prevMode = prefs.eraserMode;
    prefs.update({ eraserMode: 'stroke' });
    try {
      const eraser = new EraserTool(desk);
      eraser.down(pressAt(board, 55, 50, [{ x: 55, y: 50, pressure: 0.5 }, { x: 80, y: 50, pressure: 0.5 }]));
      eraser.up(pressAt(board, 80, 50, [{ x: 80, y: 50, pressure: 0.5 }]));
      expect(board.get(ink1)).toBeUndefined();
      expect(board.get(ink2)).toBeDefined();
      expect(board.get(below)).toBeDefined();
      expect(board.get(above)).toBeDefined();
    } finally {
      prefs.update({ eraserMode: prevMode });
    }
  });
});
