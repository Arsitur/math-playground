import { describe, expect, it } from 'vitest';
import { board } from '../../../src/lib/board/current.svelte';
import type { BoardFile, InkObject, ShapeObject } from '../../../src/lib/board/types';
import { readObject } from '../../../src/lib/board/validate';
import { eraseInkSegment, eraseLineSegment, segmentTouchesSegment } from '../../../src/lib/objects/ink/erase';
import { prefs } from '../../../src/lib/theme/prefs.svelte';
import {
  ERASER_THICKNESS_STEPS,
  MARKER_THICKNESS_STEPS,
  PEN_THICKNESS_STEPS,
  stepInkSize
} from '../../../src/lib/ui/actions';

const makeLine = (
  x0 = 0,
  y0 = 0,
  x1 = 100,
  y1 = 0,
  opts: Partial<InkObject> = {}
): InkObject => ({
  id: 'ink-1',
  type: 'ink',
  idea: null,
  born: 1,
  pen: 'pen',
  color: 'blue',
  size: 3,
  x: Math.min(x0, x1),
  y: Math.min(y0, y1),
  w: Math.abs(x1 - x0),
  h: Math.abs(y1 - y0),
  of: [Math.abs(x1 - x0), Math.abs(y1 - y0)],
  pts: [
    x0 - Math.min(x0, x1),
    y0 - Math.min(y0, y1),
    0.5,
    x1 - Math.min(x0, x1),
    y1 - Math.min(y0, y1),
    0.5
  ],
  ...opts
});

describe('partial ink eraser', () => {
  it('splits a stroke into two valid pieces when sweeping through the middle', () => {
    const stroke = makeLine(0, 0, 100, 0);
    const res = eraseInkSegment(stroke, { x: 50, y: -15 }, { x: 50, y: 15 }, 8, 1);

    expect(res.changed).toBe(true);
    expect(res.pieces).toHaveLength(2);

    const [left, right] = res.pieces;
    expect(left.x + left.w).toBeLessThan(45);
    expect(right.x).toBeGreaterThan(55);
    expect(left.color).toBe('blue');
    expect(right.size).toBe(3);

    for (const [i, piece] of res.pieces.entries()) {
      expect(readObject({ ...piece, id: `p${i}`, idea: null, born: 1 })).not.toBeNull();
    }
  });

  it('trims one end when sweeping past the start or finish', () => {
    const stroke = makeLine(0, 0, 100, 0);
    const res = eraseInkSegment(stroke, { x: 90, y: -10 }, { x: 110, y: 10 }, 8, 1);

    expect(res.changed).toBe(true);
    expect(res.pieces).toHaveLength(1);
    expect(res.pieces[0].x).toBeCloseTo(0, 2);
    // Diagonal sweep crosses y=0 at x=100; reach=8 + 0.25*size=8.75 → cuts at 100 - 8.75*sqrt(2) ≈ 87.626
    expect(res.pieces[0].w).toBeCloseTo(100 - 8.75 * Math.SQRT2, 2);
  });

  it('removes a single-point dot or fully swept stroke completely', () => {
    const dot = makeLine(10, 10, 10, 10, { pts: [0, 0, 0.5] });
    expect(eraseInkSegment(dot, { x: 12, y: 12 }, { x: 12, y: 12 }, 8, 1)).toEqual({
      changed: true,
      pieces: []
    });

    const short = makeLine(0, 0, 10, 0);
    expect(eraseInkSegment(short, { x: -5, y: 0 }, { x: 15, y: 0 }, 8, 1)).toEqual({
      changed: true,
      pieces: []
    });
  });

  it('returns changed: false when missing the stroke', () => {
    const stroke = makeLine(0, 0, 100, 0);
    const res = eraseInkSegment(stroke, { x: 50, y: 40 }, { x: 50, y: 60 }, 8, 1);
    expect(res.changed).toBe(false);
    expect(res.pieces).toEqual([]);
  });

  it('erases stretched strokes in accurate world coordinates', () => {
    // Stored as 50px wide in `of`, displayed as 100px wide in `w` (2x stretch).
    const stretched = makeLine(0, 0, 50, 0, { w: 100, of: [50, 0] });
    const res = eraseInkSegment(stretched, { x: 75, y: -10 }, { x: 75, y: 10 }, 6, 1);
    expect(res.changed).toBe(true);
    expect(res.pieces).toHaveLength(2);
    expect(res.pieces[0].x + res.pieces[0].w).toBeLessThan(70);
    expect(res.pieces[1].x).toBeGreaterThan(80);
  });
});

describe('pen thickness shortcuts & eraserMode pref', () => {
  it('steps pen and marker sizes along smooth ladders and clamps at ends', () => {
    const empty: BoardFile = {
      v: 1,
      id: 'b-size',
      name: 'Size',
      made: 1,
      changed: 1,
      camera: { x: 0, y: 0, z: 1 },
      objects: []
    };
    board.open(empty);
    board.tool = 'pen';
    board.inks.pen.size = 3;

    expect(stepInkSize(1)).toBe(4);
    expect(stepInkSize(-1)).toBe(3);

    board.inks.pen.size = PEN_THICKNESS_STEPS[PEN_THICKNESS_STEPS.length - 1];
    expect(stepInkSize(1)).toBe(PEN_THICKNESS_STEPS[PEN_THICKNESS_STEPS.length - 1]);

    board.tool = 'marker';
    board.inks.marker.size = MARKER_THICKNESS_STEPS[0];
    expect(stepInkSize(-1)).toBe(MARKER_THICKNESS_STEPS[0]);
    expect(stepInkSize(1)).toBe(MARKER_THICKNESS_STEPS[1]);

    board.tool = 'eraser';
    board.inks.eraser.size = 18;
    expect(stepInkSize(1)).toBe(24);
    expect(stepInkSize(-1)).toBe(18);
    board.inks.eraser.size = ERASER_THICKNESS_STEPS[0];
    expect(stepInkSize(-1)).toBe(ERASER_THICKNESS_STEPS[0]);
    board.inks.eraser.size = ERASER_THICKNESS_STEPS[ERASER_THICKNESS_STEPS.length - 1];
    expect(stepInkSize(1)).toBe(ERASER_THICKNESS_STEPS[ERASER_THICKNESS_STEPS.length - 1]);

    board.tool = 'select';
    expect(stepInkSize(1)).toBeNull();
  });

  it('defaults eraserMode to partial and allows switching to stroke', () => {
    const prev = prefs.eraserMode;
    expect(['partial', 'stroke']).toContain(prev);
    prefs.update({ eraserMode: 'stroke' });
    expect(prefs.eraserMode).toBe('stroke');
    prefs.update({ eraserMode: 'partial' });
    expect(prefs.eraserMode).toBe('partial');
  });
});

describe('line & arrow shape erasing', () => {
  const makeShape = (
    kind: 'line' | 'arrow' | 'rect' | 'ellipse',
    x: number,
    y: number,
    w: number,
    h: number,
    flip: [boolean, boolean] = [false, false]
  ): ShapeObject => ({
    id: `shape-${kind}`,
    type: 'shape',
    idea: null,
    born: 1,
    kind,
    color: 'ink',
    size: 2,
    fill: false,
    dash: false,
    x,
    y,
    w,
    h,
    flip
  });

  it('detects hits across horizontal, vertical, and diagonal L lines and arrows', () => {
    const horiz = makeShape('line', 0, 50, 100, 0);
    const vert = makeShape('line', 50, 0, 0, 100);
    const diag = makeShape('line', 0, 0, 100, 100, [false, true]);
    const arrow = makeShape('arrow', 0, 0, 100, 0);

    expect(segmentTouchesSegment({ x: 50, y: 40 }, { x: 50, y: 60 }, { x: 0, y: 50 }, { x: 100, y: 50 }, 6)).toBe(true);
    expect(eraseLineSegment(horiz, { x: 50, y: 40 }, { x: 50, y: 60 }, 6, 1).changed).toBe(true);
    expect(eraseLineSegment(vert, { x: 40, y: 50 }, { x: 60, y: 50 }, 6, 1).changed).toBe(true);
    expect(eraseLineSegment(diag, { x: 40, y: 40 }, { x: 60, y: 60 }, 6, 1).changed).toBe(true);
    expect(eraseLineSegment(arrow, { x: 50, y: -5 }, { x: 50, y: 5 }, 6, 1)).toEqual({
      changed: true,
      pieces: []
    });
    expect(eraseLineSegment(makeShape('rect', 0, 0, 100, 100), { x: 50, y: -5 }, { x: 50, y: 5 }, 6, 1)).toEqual({
      changed: false,
      pieces: []
    });
  });

  it('splits a line in two when erasing its middle, trims an end, or deletes fully covered lines', () => {
    const horiz = makeShape('line', 0, 0, 100, 0);

    const split = eraseLineSegment(horiz, { x: 50, y: -15 }, { x: 50, y: 15 }, 8, 1);
    expect(split.changed).toBe(true);
    expect(split.pieces).toHaveLength(2);
    expect(split.pieces[0].x).toBeCloseTo(0, 2);
    expect(split.pieces[0].x + split.pieces[0].w).toBeCloseTo(41, 2);
    expect(split.pieces[1].x).toBeCloseTo(59, 2);
    expect(split.pieces[1].x + split.pieces[1].w).toBeCloseTo(100, 2);

    const trimmed = eraseLineSegment(horiz, { x: 95, y: -10 }, { x: 105, y: 10 }, 8, 1);
    expect(trimmed.changed).toBe(true);
    expect(trimmed.pieces).toHaveLength(1);
    expect(trimmed.pieces[0].x).toBeCloseTo(0, 2);
    expect(trimmed.pieces[0].w).toBeLessThan(90);

    const removed = eraseLineSegment(makeShape('line', 0, 0, 10, 0), { x: -5, y: 0 }, { x: 15, y: 0 }, 8, 1);
    expect(removed).toEqual({ changed: true, pieces: [] });
  });
});
