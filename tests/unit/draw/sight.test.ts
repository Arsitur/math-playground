import { describe, expect, it } from 'vitest';
import { Frame, type Window } from '../../../src/lib/draw/frame';
import { chosen, pictureOf } from '../../../src/lib/draw/plane';
import { best, sightOf } from '../../../src/lib/draw/sight';
import { PLANE, Sheet } from '../eval/sheet';

const USUAL: Window = { x0: -5, x1: 5, y0: -4, y1: 4 };

/** What can be seen of a line on a plane of 500 by 400. */
function sight(line: string, { window = USUAL, sheet = new Sheet() }: { window?: Window; sheet?: Sheet } = {}) {
  const frame = new Frame(window, 500, 400, 1);
  const views = chosen(sheet.views(line, PLANE, ['x', 'y']));
  return best(views.map((view) => sightOf(view, pictureOf(view, { frame, names: ['x', 'y'] }), frame, 'y')));
}
const FAR: Window = { x0: 100, x1: 110, y0: 200, y1: 208 };

describe('what can be seen of a function on a plane', () => {
  it('is its curve, or that it goes over or under the window', () => {
    expect(sight('x^2')).toBe('seen');
    expect(sight('10 + sin(x)')).toBe('outside');
    expect(sight('x^2', { window: FAR })).toBe('outside');
    // these come in only for a moment
    for (const line of ['1000 x + 400', '10^6 x', '19/x', 'tan(100 x)', '1000 (x - 1.234)^3']) expect(sight(line), line).toBe('seen');
  });

  it('is nothing when it is undefined there', () => {
    expect(sight('sqrt(-1 - x^2)')).toBe('nowhere');
    expect(sight('ln(x)', { window: { ...USUAL, x0: -5, x1: -1 } })).toBe('nowhere');
    expect(sight('ln(x)')).toBe('seen');
  });
});

describe('what can be seen of an equation', () => {
  it('is where it holds', () => {
    for (const line of ['x^2 + y^2 = 4', '(x - y)^2 = 0', 'x^2 + y^2 = 0', '|x + y| = |x| + |y|', 'x > 100', 'x^2 + y^2 > 0']) {
      expect(sight(line), line).toBe(line === 'x > 100' ? 'outside' : 'seen');
    }
  });

  it('is somewhere else, or nowhere', () => {
    expect(sight('x^2 + y^2 = 4', { window: FAR })).toBe('outside');
    expect(sight('(x - 20)^2 + y^2 = 1')).toBe('outside');
    expect(sight('x^2 + y^2 = -1')).toBe('nowhere');
    expect(sight('x^2 + y^2 < 0')).toBe('nowhere');
  });
});

describe('what can be seen of points and shapes', () => {
  it('is where they are', () => {
    expect(sight('(1, 2)')).toBe('seen');
    expect(sight('(20, 3)')).toBe('outside');
    expect(sight('circle((0, 0), 2)')).toBe('seen');
    expect(sight('circle((50, 0), 2)')).toBe('outside');
    // its middle is far away, but it is large
    expect(sight('circle((50, 0), 49)')).toBe('seen');
    expect(sight('line((100, 101), (200, 201))')).toBe('seen');
  });

  it('is the shadow of what has a third coordinate', () => {
    expect(sight('(1, 2, 3)')).toBe('shadow');
    expect(sight('(20, 2, 3)')).toBe('outside');
    expect(sight('arrow((0, 0, 0), (1, 2, 3))')).toBe('shadow');
  });

  it('is a way that passes, although no point of it is inside', () => {
    const sheet = () => new Sheet('n = 0 -> 1');
    expect(sight('(20 n - 10, 0)', { sheet: sheet() })).toBe('seen');
    expect(sight('(20 n - 10, 30)', { sheet: sheet() })).toBe('outside');
  });
});

describe('what can be seen of a running quantity', () => {
  const sheet = () => new Sheet('x = 0 -> 3', 'dx = 0.5');
  it('is where its strips and dots stand', () => {
    expect(sight('x^2 dx', { sheet: sheet() })).toBe('seen');
    expect(sight('x^2 dx', { sheet: sheet(), window: FAR })).toBe('outside');
    expect(sight('x', { sheet: sheet() })).toBe('seen');
  });
});

describe('what has no picture on a plane', () => {
  it('is not called out of sight', () => {
    expect(sight('7')).toBeUndefined();
    expect(sight('[1, 2, 3; 4, 5, 6]')).toBeUndefined();
  });
});

describe('several things that belong together', () => {
  it('are as visible as the best of them', () => {
    expect(best(['nowhere', 'outside', 'seen'])).toBe('seen');
    expect(best(['nowhere', undefined, 'outside'])).toBe('outside');
    expect(best([undefined])).toBeUndefined();
    expect(best([])).toBeUndefined();
  });
});
