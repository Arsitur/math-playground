import { describe, expect, it } from 'vitest';
import { backToFront, pack, Pen, veiled } from '../../../src/lib/objects/space/model';

const LOOK = { ink: pack('#ffffff'), width: 2 };

describe('colours for a graphics card', () => {
  it('are four bytes: red, green, blue and how much of it shows', () => {
    const bytes = [...new Uint8Array(Uint32Array.of(pack('#58c4dd', 0.5)).buffer)];
    expect(bytes).toEqual([0x58, 0xc4, 0xdd, 128]);
    const less = [...new Uint8Array(Uint32Array.of(veiled(pack('#58c4dd', 0.5), 0.5)).buffer)];
    expect(less).toEqual([0x58, 0xc4, 0xdd, 64]);
  });
});

describe('lines', () => {
  it('are cut off where the box ends, and lose their tip there', () => {
    const pen = new Pen();
    pen.line([0, 0, 0], [4, 0, 0], { ...LOOK, tip: 9 });
    pen.line([0, 0, 0], [0.5, 0, 0], { ...LOOK, tip: 9 });
    pen.line([0, 2, 0], [0.5, 2, 0], LOOK);
    const { n, ends, form } = pen.piece.strokes!;
    expect(n).toBe(2);
    expect(ends[3]).toBeCloseTo(1);
    expect([...form]).toEqual([2, 0, 2, 9]);
  });

  it('have a gap where there is no place', () => {
    const pen = new Pen();
    pen.path([[0, 0, 0], [0.1, 0, 0], null, [0.2, 0, 0], [0.3, 0, 0]], LOOK);
    expect(pen.piece.strokes!.n).toBe(2);
  });

  it('leave out points that are outside', () => {
    const pen = new Pen();
    pen.dot([0, 0, 1.2], 1, 4);
    expect(pen.piece).toEqual({});
    pen.dot([0, 0, 1], 1, 4);
    expect(pen.piece.dots!.n).toBe(1);
  });
});

describe('what is seen through', () => {
  /** Little triangles at these heights above the floor, given by the middle of each. */
  const stack = (heights: readonly number[]) => ({
    at: Float32Array.from(heights.flatMap((z) => [0, 0, z, 0.1, 0, z, 0, 0.1, z])),
    index: Uint32Array.from({ length: heights.length * 3 }, (_, i) => i)
  });
  const order = (heights: readonly number[], up: number, floor: number) => {
    const { at, index } = stack(heights);
    const to = new Uint32Array(index.length);
    const behind = backToFront(at, index, heights.length, [0, 0, up], floor, to);
    return { behind, first: Array.from({ length: heights.length }, (_, t) => heights[to[3 * t] / 3]) };
  };

  it('is drawn from the furthest to the closest', () => {
    const heights = [0.5, -0.5, 0.1, 0.9, -0.9];
    expect(order(heights, 1, -1).first).toEqual([-0.9, -0.5, 0.1, 0.5, 0.9]);
    expect(order(heights, -1, -1).first).toEqual([0.9, 0.5, 0.1, -0.5, -0.9]);
  });

  it('begins with everything on the far side of the floor', () => {
    const heights = [0.5, -0.5, 0.1, 0.9, -0.9];
    expect(order(heights, 1, 0)).toEqual({ behind: 2, first: [-0.9, -0.5, 0.1, 0.5, 0.9] });
    expect(order(heights, -1, 0)).toEqual({ behind: 3, first: [0.9, 0.5, 0.1, -0.5, -0.9] });
  });
});
