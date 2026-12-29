import { describe, expect, it } from 'vitest';
import { board } from '../../../src/lib/board/current.svelte';
import type { BoardFile, InkObject, NoteObject } from '../../../src/lib/board/types';
import { freePlace, neighbours } from '../../../src/lib/objects/beside';
import { paintInk } from '../../../src/lib/objects/ink/stroke';
import { emptyDoc } from '../../../src/lib/objects/note/doc';

const makeNote = (id: string, x: number, y: number): NoteObject => ({
  id,
  type: 'note',
  idea: null,
  born: 1,
  doc: emptyDoc('text'),
  size: 22,
  font: 'serif',
  color: 'ink',
  fixed: false,
  x,
  y,
  w: 180,
  h: 40
});

const makeInk = (id: string, x: number, y: number): InkObject => ({
  id,
  type: 'ink',
  idea: null,
  born: 1,
  pen: 'pen',
  color: 'ink',
  size: 2.5,
  x,
  y,
  w: 24,
  h: 14,
  of: [24, 14],
  pts: [0, 0, 0.5, 12, 14, 0.5, 24, 2, 0.5]
});

describe('large-board performance & indexing', () => {
  it('places a plane beside a note on a 20,000-stroke board cleanly and fast', () => {
    const objects: BoardFile['objects'] = [];
    const anchor = makeNote('anchor', 100, 100);
    objects.push(anchor);
    for (let i = 0; i < 20_000; i++) {
      const col = i % 200;
      const row = Math.floor(i / 200);
      objects.push(makeInk(`ink-${i}`, 600 + col * 40, row * 30));
    }
    board.open({
      v: 1,
      id: 'perf-board',
      name: 'Perf',
      made: 1,
      changed: 1,
      camera: { x: 0, y: 0, z: 1 },
      objects
    });

    const start = performance.now();
    const near = neighbours(anchor);
    const spot = freePlace(anchor, { w: 420, h: 300 }, near, { w: 1200, h: 800 });
    const elapsed = performance.now() - start;

    expect(elapsed).toBeLessThan(150);
    expect(Number.isFinite(spot.x)).toBe(true);
    expect(Number.isFinite(spot.y)).toBe(true);
    expect(near.length).toBeLessThan(20_000);
  });

  it('tracks mountableIds excluding ink/thread and updates orderIndex incrementally on append', () => {
    const n1 = makeNote('n1', 0, 0);
    const i1 = makeInk('i1', 10, 10);
    board.open({
      v: 1,
      id: 'idx-board',
      name: 'Idx',
      made: 1,
      changed: 1,
      camera: { x: 0, y: 0, z: 1 },
      objects: [n1, i1]
    });

    expect(board.mountableIds.has('n1')).toBe(true);
    expect(board.mountableIds.has('i1')).toBe(false);
    expect(board.orderIndex('n1')).toBe(0);
    expect(board.orderIndex('i1')).toBe(1);

    const [addedId] = board.add(makeNote('n2', 200, 0));
    expect(board.mountableIds.has(addedId)).toBe(true);
    expect(board.orderIndex(addedId)).toBe(2);
    expect(board.orderIndex('n1')).toBe(0);
    expect(board.orderIndex('i1')).toBe(1);

    board.remove([addedId]);
    expect(board.mountableIds.has(addedId)).toBe(false);
    expect(board.orderIndex(addedId)).toBe(-1);
  });

  it('uses fillRect fast path for sub-pixel overview strokes at extreme zoom-out', () => {
    let rectCalls = 0;
    const fakeCtx = {
      setTransform: () => {},
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 0,
      lineCap: 'round',
      lineJoin: 'round',
      fillRect: () => {
        rectCalls++;
      },
      stroke: () => {},
      fill: () => {}
    } as unknown as CanvasRenderingContext2D;

    const stroke = makeInk('tiny', 0, 0);
    paintInk(fakeCtx, stroke, '#000000', 0.04, { x: 0, y: 0 });
    expect(rectCalls).toBe(1);
  });
});
