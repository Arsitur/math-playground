import { describe, expect, it } from 'vitest';
import { shownOf } from '../../../src/lib/objects/space/looks';
import { boxOf, fit, goodEye, USUAL_EYE } from '../../../src/lib/objects/space/range';
import { Sheet } from '../eval/sheet';

const XYZ = ['x', 'y', 'z'] as const;
/** What the last of some lines shows in space, and what it is fitted to. */
function shown(...lines: string[]) {
  const sheet = new Sheet();
  let id = '';
  for (const line of lines) id = sheet.write(line);
  const views = shownOf(sheet.world.view(id, [...XYZ]));
  const known = XYZ.map((name) => sheet.world.runs(id, name));
  return { views, ...fit(views, known) };
}
const contains = ([a, b]: readonly [number, number], from: number, to: number) => a <= from && b >= to;

describe('the part of space that shows something well', () => {
  it('goes as high as a surface, and to the floor when that is close', () => {
    const { range, even } = shown('f(x,y) = x^2 + y^2');
    expect(range.x).toEqual([-3.5, 3.5]);
    expect(range.y).toEqual([-3.5, 3.5]);
    expect(contains(range.z, 0, 17)).toBe(true);
    expect(range.z[0]).toBeGreaterThan(-4);
    // five times as high as it is wide: units of their own
    expect(even).toBe(false);
  });

  it('has units of the same length when that shows enough', () => {
    expect(shown('f(x,y) = sin(x) cos(y)').even).toBe(true);
    expect(shown('ball((0,0,1), 2)').even).toBe(true);
    expect(shown('f(x,y) = 100 x').even).toBe(false);
  });

  it('is where the numbers run on the board', () => {
    const { range } = shown('x = 0 -> 2', 'dx = 0.25', 'y = 1 -> 4', 'dy = 0.5', 'x y dx dy');
    expect(contains(range.x, 0, 2)).toBe(true);
    expect(range.x[1]).toBeLessThan(2.6);
    expect(contains(range.y, 1, 4)).toBe(true);
    expect(range.z[0]).toBeLessThanOrEqual(0);
  });

  it('is as large as a ball, a box, a curve or points are', () => {
    const ball = shown('ball((4,5,6), 2)').range;
    expect(contains(ball.x, 2, 6) && contains(ball.y, 3, 7) && contains(ball.z, 4, 8)).toBe(true);
    const box = shown('box((1,1,0), 1, 2, 7)').range;
    expect(contains(box.x, 1, 2) && contains(box.y, 1, 3) && contains(box.z, 0, 7)).toBe(true);
    const point = shown('v = (1,2,3)').range;
    // a point says little without the place it is measured from
    expect(contains(point.x, 0, 1) && contains(point.y, 0, 2) && contains(point.z, 0, 3)).toBe(true);
    const curve = shown('c(t) = (cos t, sin t, t/4)').range;
    expect(contains(curve.x, -1, 1) && curve.x[1] < 1.5).toBe(true);
  });

  it('finds where an equation has its solutions', () => {
    const small = shown('x^2 + y^2 + z^2 = 1').range;
    expect(contains(small.x, -1, 1) && small.x[1] < 1.4).toBe(true);
    const large = shown('x^2 + y^2 + z^2 = 400').range;
    expect(contains(large.z, -20, 20) && large.z[1] < 25).toBe(true);
    // a plane goes on forever
    expect(shown('x + y + z = 1').range.x).toEqual([-3.5, 3.5]);
  });

  it('never is empty or without numbers', () => {
    for (const line of ['f(x,y) = 0', 'f(x,y) = 1/0', 'v = (0,0,0)', 'x^2 + y^2 + z^2 = -1', 'f(x,y) = sqrt(-1 - x^2)']) {
      const { range } = shown(line);
      for (const [a, b] of Object.values(range)) {
        expect(Number.isFinite(a) && Number.isFinite(b) && b > a, line).toBe(true);
      }
    }
    const { range } = fit([]);
    expect(range.x[1]).toBeGreaterThan(range.x[0]);
  });

  it('knows what is everywhere and what has a size of its own', () => {
    expect(shown('f(x,y) = x y').views.map(boxOf)).toEqual([undefined]);
    expect(shown('ball((0,0,0), 1)').views.map(boxOf)[0]).toBeDefined();
  });
});

describe('where to look from', () => {
  it('is the usual place, unless there are only edges to be seen from there', () => {
    const ball = shown('x^2 + y^2 + z^2 = 1');
    expect(goodEye(ball.views, ball)).toEqual(USUAL_EYE);
    const plane = shown('x + y + z = 1');
    expect(goodEye(plane.views, plane).theta).not.toBe(USUAL_EYE.theta);
    const surface = shown('f(x,y) = x y');
    expect(goodEye(surface.views, surface)).toEqual(USUAL_EYE);
  });
});
