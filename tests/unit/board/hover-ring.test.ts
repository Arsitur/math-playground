import { describe, expect, it, vi } from 'vitest';
import type { Desk } from '../../../src/lib/board/desk';
import { paintPencilHoverRing, type PencilHoverOptions } from '../../../src/lib/board/hover-ring';
import { LassoTool } from '../../../src/lib/board/tools/lasso';
import { PenTool } from '../../../src/lib/board/tools/pen';
import { NOTHING, type PointerKind, type Press } from '../../../src/lib/board/tools/tool';
import type { Colors } from '../../../src/lib/theme/theme.svelte';

function makeMockCtx() {
  const ctx = {
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    roundRect: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    setLineDash: vi.fn(),
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 0,
    globalAlpha: 1
  };
  return ctx as unknown as CanvasRenderingContext2D & typeof ctx;
}

const COLORS = {
  ink: '#111111',
  paper: '#ffffff',
  muted: '#666666',
  accent: '#2563eb',
  blue: '#2563eb'
} as unknown as Colors;

function makeDesk(): { desk: Desk; ask: ReturnType<typeof vi.fn> } {
  const ask = vi.fn();
  const desk = {
    board: {
      inks: {
        pen: { color: 'blue', size: 4 },
        marker: { color: 'blue', size: 14 }
      },
      camera: { x: 0, y: 0, z: 1 }
    },
    colors: COLORS,
    ask,
    draw: vi.fn()
  } as unknown as Desk;
  return { desk, ask };
}

function makePress(kind: PointerKind, x = 40, y = 60): Press {
  return {
    at: { x, y },
    screen: { x, y },
    kind,
    samples: [{ x, y, pressure: 0.5 }],
    ahead: [],
    clicks: 1,
    shift: false,
    alt: false,
    mod: false,
    on: NOTHING
  };
}

describe('paintPencilHoverRing', () => {
  const kinds: PencilHoverOptions['kind'][] = ['pen', 'marker', 'eraser', 'lasso', 'shape'];

  for (const kind of kinds) {
    it(`draws and restores context state for ${kind}`, () => {
      const ctx = makeMockCtx();
      paintPencilHoverRing(ctx, { x: 50, y: 80 }, {
        kind,
        color: '#2563eb',
        paper: '#ffffff',
        radius: 8
      });

      expect(ctx.save).toHaveBeenCalledTimes(1);
      expect(ctx.restore).toHaveBeenCalledTimes(1);
      expect(ctx.stroke).toHaveBeenCalled();
    });
  }
});

describe('Apple Pencil hover filtering on tools', () => {
  it('PenTool ignores mouse/touch hover, shows on pen hover, and clears on hover(null) / leave()', () => {
    const { desk, ask } = makeDesk();
    const tool = new PenTool(desk, 'pen');
    const ctx = makeMockCtx();

    tool.hover(makePress('mouse'));
    tool.hover(makePress('touch'));
    tool.paint(ctx, desk.board.camera, COLORS);
    expect(ctx.save).not.toHaveBeenCalled();
    expect(ask).not.toHaveBeenCalled();

    tool.hover(makePress('pen', 24, 36));
    expect(ask).toHaveBeenCalledTimes(1);
    tool.paint(ctx, desk.board.camera, COLORS);
    expect(ctx.save).toHaveBeenCalledTimes(1);
    expect(ctx.restore).toHaveBeenCalledTimes(1);

    ctx.save.mockClear();
    tool.hover(null);
    tool.paint(ctx, desk.board.camera, COLORS);
    expect(ctx.save).not.toHaveBeenCalled();

    tool.hover(makePress('pen', 12, 18));
    tool.leave();
    tool.paint(ctx, desk.board.camera, COLORS);
    expect(ctx.save).not.toHaveBeenCalled();
  });

  it('LassoTool ignores mouse/touch hover, shows on pen hover, and clears on hover(null) / leave()', () => {
    const { desk, ask } = makeDesk();
    const tool = new LassoTool(desk);
    const ctx = makeMockCtx();

    tool.hover(makePress('mouse'));
    tool.hover(makePress('touch'));
    tool.paint(ctx, desk.board.camera, COLORS);
    expect(ctx.save).not.toHaveBeenCalled();
    expect(ask).not.toHaveBeenCalled();

    tool.hover(makePress('pen', 30, 40));
    expect(ask).toHaveBeenCalledTimes(1);
    tool.paint(ctx, desk.board.camera, COLORS);
    expect(ctx.save).toHaveBeenCalledTimes(1);
    expect(ctx.restore).toHaveBeenCalledTimes(1);

    ctx.save.mockClear();
    tool.hover(null);
    tool.paint(ctx, desk.board.camera, COLORS);
    expect(ctx.save).not.toHaveBeenCalled();

    tool.hover(makePress('pen', 15, 25));
    tool.leave();
    tool.paint(ctx, desk.board.camera, COLORS);
    expect(ctx.save).not.toHaveBeenCalled();
  });
});
