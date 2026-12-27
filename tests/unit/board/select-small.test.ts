import { describe, expect, it, vi } from 'vitest';
import type { Desk } from '../../../src/lib/board/desk';
import { BoardStore } from '../../../src/lib/board/store.svelte';
import { SelectTool } from '../../../src/lib/board/tools/select';
import { NOTHING, type Press } from '../../../src/lib/board/tools/tool';
import { file, knowKinds, rect } from './make';

knowKinds();

function setup(w: number, h: number) {
  const board = new BoardStore();
  board.open(file());
  const [id] = board.add({ ...rect(100, 100), w, h });
  board.select([id]);
  const desk = {
    board,
    ask: vi.fn(),
    now: (fn: () => void) => fn(),
    draw: vi.fn(),
    colors: {}
  } as unknown as Desk;
  const tool = new SelectTool(desk);
  const press = (x: number, y: number, kind: Press['kind'] = 'mouse'): Press => ({
    at: board.camera.toBoard({ x, y }),
    screen: { x, y },
    kind,
    samples: [],
    ahead: [],
    clicks: 1,
    shift: false,
    alt: false,
    mod: false,
    on: NOTHING
  });
  return { board, id, tool, press };
}

describe('SelectTool on small selected objects', () => {
  it('prioritizes move everywhere inside objects smaller than 48px', () => {
    const { tool, press, board, id } = setup(30, 30);

    // Near the inner corner of a 30x30 object — should show move, not resize.
    tool.hover(press(102, 102));
    expect(tool.cursor).toBe('move');

    // Dragging from inside near edge moves the object without changing size.
    tool.down(press(102, 102));
    tool.move(press(142, 132));
    tool.up(press(142, 132));
    const moved = board.get(id)!;
    expect(moved.x).toBe(140);
    expect(moved.y).toBe(130);
    expect(moved.w).toBe(30);
    expect(moved.h).toBe(30);
  });

  it('skips side handles on axes shorter than 44px while keeping outer corner handles grabbable', () => {
    const { tool, press } = setup(30, 30);

    // On the top side handle midpoint of the outer frame (115, 96) -> skipped because s.w = 38 < 44.
    tool.hover(press(115, 96));
    expect(tool.cursor).not.toMatch(/resize/);

    // On the right side handle midpoint of the outer frame (134, 115) -> skipped because s.h = 38 < 44.
    tool.hover(press(134, 115));
    expect(tool.cursor).not.toMatch(/resize/);

    // Just outside the top-left corner (95, 95) -> still grabbable!
    tool.hover(press(95, 95));
    expect(tool.cursor).toBe('nwse-resize');

    // Just outside the bottom-right corner (135, 135) -> still grabbable!
    tool.hover(press(135, 135));
    expect(tool.cursor).toBe('nwse-resize');
  });

  it('keeps side handles on the long axis of a thin rectangle while skipping short-axis side handles', () => {
    const { tool, press } = setup(120, 30);

    // Inside near top edge -> moves instead of resizing.
    tool.hover(press(160, 102));
    expect(tool.cursor).toBe('move');

    // On top side midpoint of the outer frame (160, 96) -> s.w = 128 >= 44, still grabbable.
    tool.hover(press(160, 96));
    expect(tool.cursor).toBe('ns-resize');

    // On left side midpoint of the outer frame (96, 115) -> s.h = 38 < 44, skipped.
    tool.hover(press(96, 115));
    expect(tool.cursor).not.toMatch(/resize/);
  });
});
