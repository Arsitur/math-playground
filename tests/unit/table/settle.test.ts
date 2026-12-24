import { describe, expect, it } from 'vitest';
import { endOf, isSettling, wayOf } from '../../../src/lib/objects/table/settle';

const tens = [1, 0.1, 0.01, 0.001, 0.0001];
const end = (f: (x: number) => number, xs: number[]) => endOf(f, xs, xs.map(f));

describe('where the first column goes', () => {
  it.each([
    [[1, 0.1, 0.01], { to: 0, from: 1 }],
    [[1, 0.5, 0.25], { to: 0, from: 1 }],
    [[1.9, 1.99, 1.999], { to: 2, from: 1.9 }],
    [[10, 100, 1000], { to: 'far', from: 10 }],
    [[1, 2, 3, 4], { to: 'far', from: 2 }],
    [[3, 2, 1], null],
    [[1, 0], null],
    [[1, 3, 2], null],
    [[-1, 0, 1], null]
  ])('%s', (xs, way) => {
    expect(wayOf(xs)).toEqual(way);
  });
});

describe('where the numbers of a column settle', () => {
  it('is the slope, for smaller and smaller steps', () => {
    expect(end((h) => ((2 + h) ** 3 - 8) / h, tens)?.value).toBe(12);
  });

  it('is found from both sides of a gap', () => {
    const f = (x: number) => (x === 2 ? NaN : (x * x - 4) / (x - 2));
    expect(end(f, [1.9, 1.99, 1.999])?.value).toBe(4);
    expect(end(f, [2.1, 2.01, 2.001])?.value).toBe(4);
  });

  it('is e for (1 + 1/n)^n, and one can see that it looks like it', () => {
    const f = (n: number) => (1 + 1 / n) ** n;
    const found = end(f, [1, 10, 100, 1000]);
    expect(found?.value).toBeCloseTo(Math.E, 6);
    expect(found?.hint?.text).toBe('e');
  });

  it('is not said before one can see it', () => {
    expect(end((n) => (1 + 1 / n) ** n, [1, 2, 3, 4, 5, 6, 7, 8])).toBeNull();
    expect(end((n) => 1 / 2 ** n, [1, 2, 3, 4, 5, 6, 7, 8])?.value).toBe(0);
  });

  it.each<[string, (x: number) => number, number[]]>([
    ['what grows', (x) => x * x, [0, 1, 2, 3, 4, 5]],
    ['what swings', Math.sin, [1, 10, 100, 1000]],
    ['what never changes', () => 3, tens],
    ['what blows up', (h) => 1 / h, tens],
    ['too little', (h) => ((2 + h) ** 2 - 4) / h, [1, 0.1]],
    ['what is not defined', () => NaN, tens]
  ])('is nothing for %s', (_, f, xs) => {
    expect(end(f, xs)).toBeNull();
  });

  it('has to come closer all the time', () => {
    expect(isSettling([2, 1.1, 1.01, 1.001], 1)).toBe(true);
    expect(isSettling([2, 1.001, 1.1, 1.01], 1)).toBe(false);
    expect(isSettling([1, 2, 1.5], 1.5)).toBe(true);
  });
});
