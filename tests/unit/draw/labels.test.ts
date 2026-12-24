import { describe, expect, it } from 'vitest';
import { place, spotsAt, spotsFor } from '../../../src/lib/draw/labels';

const frame = { w: 400, h: 300 };
const line = (f: (x: number) => number, from = 0, to = 400, step = 4) => {
  const path: number[] = [];
  for (let x = from; x <= to; x += step) path.push(x, f(x));
  return path;
};
const circle = (cx: number, cy: number, r: number) =>
  Array.from({ length: 121 }, (_, k) => (k * Math.PI) / 60).flatMap((a) => [
    cx + r * Math.cos(a),
    cy + r * Math.sin(a)
  ]);

describe('where a name can stand', () => {
  it('is above the end of a line that rises, and on its left', () => {
    const [last] = spotsFor([line((x) => 280 - x / 2)], frame);
    expect(last).toMatchObject({ x: 400, y: 80, side: 'left', below: false });
  });

  it('is below the end of a line that falls', () => {
    const [last] = spotsFor([line((x) => 20 + x / 2)], frame);
    expect(last).toMatchObject({ x: 400, y: 220, side: 'left', below: true });
  });

  it('is low enough for the text where a line leaves at the top', () => {
    const [last] = spotsFor([line((x) => 300 - 2 * x)], frame);
    expect(last.y).toBeGreaterThanOrEqual(27);
    expect(last.y).toBeLessThan(40);
  });

  it('is outside of something round', () => {
    const [best] = spotsFor([circle(200, 150, 80)], frame);
    expect(best).toMatchObject({ side: 'right', below: false });
    expect(best.x).toBeCloseTo(200 + 80 * Math.SQRT1_2, 0);
    expect(best.y).toBeCloseTo(150 - 80 * Math.SQRT1_2, 0);
  });

  it('follows the direction of an arrow', () => {
    expect(spotsAt(100, 100, -1, 1)[0]).toMatchObject({ side: 'left', below: true });
    expect(spotsAt(100, 100, 1, -1)[0]).toMatchObject({ side: 'right', below: false });
  });

  it('is nowhere when there is nothing to see', () => {
    expect(spotsFor([], frame)).toEqual([]);
    expect(spotsFor([line((x) => 1000 + x)], frame)).toEqual([]);
  });
});

describe('names next to each other', () => {
  const size = { w: 60, h: 27 };

  it('take the first place that is free', () => {
    const spots = spotsAt(200, 150);
    const [a, b] = place([{ spots, ...size }, { spots, ...size }], frame);
    expect(a.x).toBeGreaterThan(200);
    expect([a.x, a.y]).not.toEqual([b.x, b.y]);
  });

  it('keep clear of the lines when they can', () => {
    const spots = spotsAt(200, 150);
    // passes through the place above on the right
    const [name] = place([{ spots, ...size }], frame, { paths: [[200, 150, 400, 0]] });
    expect(name.x < 200 || name.y > 150).toBe(true);
  });

  it('keep off what is filled when they can', () => {
    const spots = spotsAt(200, 150);
    // everything above the point is filled
    const [name] = place([{ spots, ...size }], frame, { covers: (_, y) => y < 150 });
    expect(name.y).toBeGreaterThanOrEqual(150);
  });

  it('take a place that is partly filled before one that is filled', () => {
    const spots = spotsAt(200, 150);
    const [name] = place([{ spots, ...size }], frame, { covers: (x, y) => x > 170 || y > 160 });
    expect(name.x).toBeLessThan(170);
    expect(name.y).toBeLessThan(150);
  });

  it('always end up inside', () => {
    const spots = spotsAt(396, 4);
    const [name] = place([{ spots: spots.slice(0, 1), w: 90, h: 27 }], frame);
    expect(name.x + 90).toBeLessThanOrEqual(400);
    expect(name.y).toBeGreaterThanOrEqual(0);
  });
});
