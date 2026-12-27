import { afterEach, describe, expect, it, vi } from 'vitest';
import { BoardStore } from '../../../src/lib/board/store.svelte';
import type { InkObject, Point, ShapeObject } from '../../../src/lib/board/types';
import { inkBounds } from '../../../src/lib/objects/ink/stroke';
import * as inkStroke from '../../../src/lib/objects/ink/stroke';
import {
  collectLassoTargets,
  pointInPolygon,
  polygonBounds,
  shapeInsidePolygon,
  strokeInsidePolygon
} from '../../../src/lib/sketch/lasso-geometry';
import {
  computeCropGeometry,
  DEFAULT_CROP_PADDING,
  DEFAULT_CROP_SCALE,
  MAX_CROP_EDGE,
  PAPER_INK_COLORS,
  renderSketchSnapshot
} from '../../../src/lib/sketch/snapshot';
import { file, knowKinds, note, rect } from '../board/make';

function makeInk(
  id: string,
  pts: number[],
  opts: Partial<InkObject> = {}
): InkObject {
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < pts.length; i += 3) {
    xs.push(pts[i]);
    ys.push(pts[i + 1]);
  }
  const w = opts.of?.[0] ?? Math.max(...xs) - Math.min(...xs);
  const h = opts.of?.[1] ?? Math.max(...ys) - Math.min(...ys);
  return {
    id,
    type: 'ink',
    idea: null,
    born: 1,
    x: 0,
    y: 0,
    w,
    h,
    of: [w, h],
    pts,
    color: 'blue',
    size: 4,
    pen: 'pen',
    ...opts
  };
}

function makeShape(id: string, opts: Partial<ShapeObject> = {}): ShapeObject {
  return {
    id,
    type: 'shape',
    idea: null,
    born: 1,
    kind: 'rect',
    color: 'red',
    size: 2,
    fill: false,
    dash: false,
    flip: [false, false],
    x: 0,
    y: 0,
    w: 40,
    h: 30,
    ...opts
  };
}

const square = (x: number, y: number, w: number, h: number): Point[] => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h }
];

describe('lasso geometry', () => {
  it('handles pointInPolygon for convex, concave, and degenerate polygons', () => {
    expect(pointInPolygon({ x: 5, y: 5 }, [])).toBe(false);
    expect(pointInPolygon({ x: 5, y: 5 }, [{ x: 0, y: 0 }, { x: 10, y: 10 }])).toBe(false);

    const box = square(0, 0, 100, 100);
    expect(pointInPolygon({ x: 50, y: 50 }, box)).toBe(true);
    expect(pointInPolygon({ x: 120, y: 50 }, box)).toBe(false);

    // U-shape concave polygon: middle gap (40..60, 0..60) is outside.
    const uShape: Point[] = [
      { x: 0, y: 0 },
      { x: 30, y: 0 },
      { x: 30, y: 60 },
      { x: 70, y: 60 },
      { x: 70, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 100 }
    ];
    expect(pointInPolygon({ x: 15, y: 20 }, uShape)).toBe(true);
    expect(pointInPolygon({ x: 50, y: 20 }, uShape)).toBe(false);
    expect(pointInPolygon({ x: 50, y: 80 }, uShape)).toBe(true);
  });

  it('computes polygonBounds and returns null for empty polygons', () => {
    expect(polygonBounds([])).toBeNull();
    expect(
      polygonBounds([
        { x: -10, y: 20 },
        { x: 40, y: -5 },
        { x: 12, y: 60 }
      ])
    ).toEqual({ x: -10, y: -5, w: 50, h: 65 });
  });

  it('detects strokes inside polygon, crossing edges, and stretched via ink.of', () => {
    const poly = square(100, 100, 100, 100);

    // Fully inside
    const inside = makeInk('in', [10, 10, 0.5, 40, 30, 0.5], { x: 110, y: 110 });
    expect(strokeInsidePolygon(inside, poly)).toBe(true);

    // Crosses polygon edge even though both endpoints are outside
    const crossing = makeInk('cross', [0, 50, 0.5, 300, 50, 0.5], { x: 0, y: 100 });
    expect(strokeInsidePolygon(crossing, poly)).toBe(true);

    // Disjoint stroke rejected
    const outside = makeInk('out', [0, 0, 0.5, 30, 20, 0.5], { x: 0, y: 0 });
    expect(strokeInsidePolygon(outside, poly)).toBe(false);

    // Original pts are in 0..50, stretched 2x so board x runs 60..160 (enters polygon at x>=100).
    const stretched = makeInk('scaled', [0, 0, 0.5, 50, 10, 0.5], {
      x: 60,
      y: 120,
      w: 100,
      h: 20,
      of: [50, 10]
    });
    expect(strokeInsidePolygon(stretched, poly)).toBe(true);

    // One-dimensional horizontal stroke (of[1] === 0) uses sx for sy without NaN.
    const flat = makeInk('flat', [0, 0, 0.5, 20, 0, 0.5], {
      x: 110,
      y: 140,
      w: 40,
      h: 0,
      of: [20, 0]
    });
    expect(strokeInsidePolygon(flat, poly)).toBe(true);
  });

  it('detects shapes including lines/arrows with flip and large boxes containing loop', () => {
    const poly = square(100, 100, 100, 100);

    expect(shapeInsidePolygon(makeShape('r-in', { x: 120, y: 120, w: 30, h: 30 }), poly)).toBe(true);
    expect(shapeInsidePolygon(makeShape('r-out', { x: 300, y: 300, w: 30, h: 30 }), poly)).toBe(false);

    // Large rect fully enclosing the lasso loop -> polygon vertices are inside shape box.
    expect(shapeInsidePolygon(makeShape('r-big', { x: 50, y: 50, w: 300, h: 300 }), poly)).toBe(true);

    // Flipped arrow crossing the polygon
    const arrow = makeShape('arr-cross', {
      kind: 'arrow',
      x: 50,
      y: 120,
      w: 200,
      h: 40,
      flip: [true, false]
    });
    expect(shapeInsidePolygon(arrow, poly)).toBe(true);

    // Flipped line whose endpoints are outside and misses polygon completely
    const missedLine = makeShape('line-miss', {
      kind: 'line',
      x: 0,
      y: 0,
      w: 150,
      h: 150,
      flip: [true, false]
    });
    // From (150, 0) to (0, 150): passes at (50, 100) and (100, 50), missing square(100,100,100,100)
    expect(shapeInsidePolygon(missedLine, poly)).toBe(false);
  });

  it('collects z-ordered ink and shape targets ignoring other object types', () => {
    knowKinds();
    const board = new BoardStore();
    const inkBack = makeInk('ink-back', [0, 0, 0.5, 20, 20, 0.5], { x: 110, y: 110 });
    const shapeMid = makeShape('shape-mid', { x: 130, y: 130, w: 40, h: 30 });
    const inkFront = makeInk('ink-front', [0, 0, 0.5, 25, 10, 0.5], { x: 150, y: 150 });
    const noteObj = { ...note(120, 120), id: 'note-ignore', idea: null, born: 1 };
    const farShape = makeShape('shape-far', { x: 600, y: 600, w: 20, h: 20 });

    board.open(file([inkBack, noteObj, shapeMid, farShape, inkFront] as never));
    const poly = square(100, 100, 100, 100);
    const result = collectLassoTargets(board, poly);

    expect(result.ids).toEqual(['ink-back', 'shape-mid', 'ink-front']);
    expect(result.objects.map((o) => o.id)).toEqual(['ink-back', 'shape-mid', 'ink-front']);

    const b1 = inkBounds(inkBack);
    const b2 = { x: shapeMid.x, y: shapeMid.y, w: shapeMid.w, h: shapeMid.h };
    const b3 = inkBounds(inkFront);
    expect(result.bounds).toEqual({
      x: Math.min(b1.x, b2.x, b3.x),
      y: Math.min(b1.y, b2.y, b3.y),
      w: Math.max(b1.x + b1.w, b2.x + b2.w, b3.x + b3.w) - Math.min(b1.x, b2.x, b3.x),
      h: Math.max(b1.y + b1.h, b2.y + b2.h, b3.y + b3.h) - Math.min(b1.y, b2.y, b3.y)
    });

    // Empty hit returns null bounds
    expect(collectLassoTargets(board, square(900, 900, 50, 50))).toEqual({
      ids: [],
      objects: [],
      bounds: null
    });
  });

  it('supports optional keep flag on Gesture.add', () => {
    knowKinds();
    const board = new BoardStore();
    board.open(file([]));
    const ideaId = board.add({
      type: 'idea',
      title: 'Frame',
      mood: 'none',
      color: 'gray',
      x: 0,
      y: 0,
      w: 500,
      h: 400
    })[0];

    const g = board.gesture('Keep test');
    const keptId = g.add(rect(50, 50, 60, 40, { idea: 'missing-external' }), true);
    const normalId = g.add(rect(150, 50, 60, 40));
    g.commit();

    expect(board.objects.get(keptId)?.idea).toBe('missing-external');
    expect(board.objects.get(normalId)?.idea).toBe(ideaId);
  });
});

describe('sketch snapshot cropper', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('uses 2x scale with default padding when under MAX_CROP_EDGE', () => {
    const geom = computeCropGeometry({ x: 10, y: 20, w: 100, h: 50 });
    expect(geom.origin).toEqual({ x: 10 - DEFAULT_CROP_PADDING, y: 20 - DEFAULT_CROP_PADDING });
    expect(geom.worldW).toBe(100 + DEFAULT_CROP_PADDING * 2);
    expect(geom.worldH).toBe(50 + DEFAULT_CROP_PADDING * 2);
    expect(geom.scale).toBe(DEFAULT_CROP_SCALE);
    expect(geom.width).toBe(geom.worldW * 2);
    expect(geom.height).toBe(geom.worldH * 2);
  });

  it('clamps oversized wide and tall crops to MAX_CROP_EDGE preserving aspect ratio', () => {
    const wide = computeCropGeometry({ x: 0, y: 0, w: 4000, h: 1000 }, { padding: 0 });
    expect(wide.width).toBe(MAX_CROP_EDGE);
    expect(wide.height).toBe(512);
    expect(wide.scale).toBeCloseTo(MAX_CROP_EDGE / 4000, 8);

    const tall = computeCropGeometry({ x: 0, y: 0, w: 800, h: 3200 }, { padding: 0 });
    expect(tall.height).toBe(MAX_CROP_EDGE);
    expect(tall.width).toBe(512);
    expect(tall.scale).toBeCloseTo(MAX_CROP_EDGE / 3200, 8);

    const tiny = computeCropGeometry({ x: 0, y: 0, w: 0, h: 0 }, { padding: 0 });
    expect(tiny.width).toBeGreaterThanOrEqual(1);
    expect(tiny.height).toBeGreaterThanOrEqual(1);
  });

  it('fills #ffffff and calls paintInk with PAPER_INK_COLORS', async () => {
    const calls: { op: string; args: unknown[] }[] = [];
    const ctx = {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 0,
      lineCap: '',
      lineJoin: '',
      globalAlpha: 1,
      setTransform: vi.fn((...args: unknown[]) => calls.push({ op: 'setTransform', args })),
      setLineDash: vi.fn((...args: unknown[]) => calls.push({ op: 'setLineDash', args })),
      fillRect: vi.fn((x: number, y: number, w: number, h: number) =>
        calls.push({ op: 'fillRect', args: [ctx.fillStyle, x, y, w, h] })
      ),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      rect: vi.fn(),
      ellipse: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn()
    } as unknown as CanvasRenderingContext2D;

    const fakeBlob = new Blob(['png'], { type: 'image/png' });
    const fakeCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => ctx),
      toDataURL: vi.fn(() => 'data:image/png;base64,AAAA'),
      toBlob: vi.fn((cb: (b: Blob | null) => void) => cb(fakeBlob))
    };

    vi.stubGlobal('document', {
      createElement: vi.fn((tag: string) => {
        if (tag === 'canvas') return fakeCanvas;
        throw new Error(`Unexpected tag ${tag}`);
      })
    });

    const paintInkSpy = vi.spyOn(inkStroke, 'paintInk').mockImplementation(() => {});

    const ink = makeInk('k1', [0, 0, 0.5, 40, 20, 0.5], { x: 10, y: 10, color: 'blue' });
    const arrow = makeShape('s1', {
      kind: 'arrow',
      x: 10,
      y: 40,
      w: 50,
      h: 20,
      color: 'red',
      size: 3
    });
    const rectShape = makeShape('s2', {
      kind: 'rect',
      x: 20,
      y: 20,
      w: 30,
      h: 15,
      color: 'teal',
      fill: true,
      dash: true
    });
    const ellipseShape = makeShape('s3', {
      kind: 'ellipse',
      x: 30,
      y: 25,
      w: 20,
      h: 12,
      color: 'purple'
    });

    const bounds = { x: 0, y: 0, w: 80, h: 60 };
    const snap = renderSketchSnapshot([ink, arrow, rectShape, ellipseShape], bounds);

    expect(calls.find((c) => c.op === 'fillRect')?.args).toEqual([
      '#ffffff',
      0,
      0,
      snap.width,
      snap.height
    ]);
    expect(paintInkSpy).toHaveBeenCalledTimes(1);
    const [, passedInk, passedColor, passedScale, passedOrigin] = paintInkSpy.mock.calls[0];
    expect(passedInk).toBe(ink);
    expect(passedColor).toBe(PAPER_INK_COLORS.blue);
    expect(passedScale).toBe(DEFAULT_CROP_SCALE);
    expect(passedOrigin).toEqual({ x: -DEFAULT_CROP_PADDING, y: -DEFAULT_CROP_PADDING });

    expect(ctx.rect).toHaveBeenCalledWith(20, 20, 30, 15);
    expect(ctx.ellipse).toHaveBeenCalledWith(40, 31, 10, 6, 0, 0, Math.PI * 2);
    expect(snap.dataUrl).toBe('data:image/png;base64,AAAA');
    expect(snap.bounds).toEqual(bounds);
    expect(await snap.toBlob()).toBe(fakeBlob);
    expect(fakeCanvas.toDataURL).toHaveBeenCalledWith('image/png');
  });
});
