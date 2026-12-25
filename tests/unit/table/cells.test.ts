import { describe, expect, it } from 'vitest';
import { cellsOf, changesOf, noiseOf, noisesOf, numberCell, settled, tabbed, type Cell } from '../../../src/lib/objects/table/cells';
import type { Value } from '../../../src/lib/math/value';

const text = (cell: Cell) => (cell.k === 'number' ? cell.whole + cell.rest : cell.k === 'text' ? cell.text : '—');
const written = (values: Value[], goal?: number, noise = 0) =>
  cellsOf(values.map((value) => ({ value, noise })), goal).map(text);

describe('the numbers of a column', () => {
  it('show how they settle down', () => {
    const slope = (h: number) => ((2 + h) ** 3 - 8) / h;
    const all = [0.1, 0.01, 0.001, 0.0001].map(slope);
    expect(written(all, 12, 2e-11)).toEqual(['12.61', '12.0601', '12.006001', '12.00060001']);
    expect(written([Math.SQRT2, 1.5, 1 / 3])).toEqual(['1.41421', '1.5', '0.333333']);
  });

  it('go on until one can see that they are not there yet', () => {
    const slope = (h: number) => (Math.exp(h) - 1) / h;
    expect(written([0.01, 0.001, 0.0001].map(slope), 1)).toEqual(['1.00502', '1.0005', '1.00005']);
    expect(written([1.0000050000166, 1.00000050004], 1)).toEqual(['1.000005', '1.0000005']);
  });

  it('never show digits that are only rounding', () => {
    expect(written([12.000000992884452], 12, 1e-7)).toEqual(['12.000001']);
    expect(written([12.0934], 12, 0.02)).toEqual(['12.1']);
    expect(written([1.2246e-16], undefined, 4e-16)).toEqual(['0']);
    expect(written([1234567.8], undefined, 400)).toEqual(['1235000']);
  });

  it('are split where they are lined up', () => {
    expect(numberCell(-12.5)).toEqual({ k: 'number', whole: '−12', rest: '.5' });
    expect(numberCell(3)).toEqual({ k: 'number', whole: '3', rest: '' });
    expect(numberCell(1.5e-9)).toEqual({ k: 'number', whole: '1', rest: '.5 × 10⁻⁹' });
    expect(numberCell(1e-7)).toEqual({ k: 'number', whole: '10', rest: '⁻⁷' });
    expect(numberCell(Infinity)).toEqual({ k: 'number', whole: '∞', rest: '' });
  });

  it('may be something else than numbers', () => {
    expect(written([NaN])).toEqual(['—']);
    expect(written([{ t: 'vector', v: [1, 0.5], col: false }])).toEqual(['(1, 0.5)']);
    expect(written([true])).toEqual(['true']);
  });
});

describe('changes', () => {
  it('stand between the numbers', () => {
    const squares = [0, 1, 4, 9, 16].map((value) => ({ value, noise: 0 }));
    expect(changesOf(squares).map(text)).toEqual(['1', '3', '5', '7']);
  });
  it('are free of rounding', () => {
    const all = [0.1, 0.2, 0.3, 0.3].map((value) => ({ value, noise: 0 }));
    expect(changesOf(all).map(text)).toEqual(['0.1', '0.1', '0']);
  });
  it('are not known next to something that is not defined', () => {
    const all = [NaN, 1, 3].map((value) => ({ value, noise: 0 }));
    expect(changesOf(all).map(text)).toEqual(['—', '2']);
  });
});

describe('what is only rounding', () => {
  it('is found where numbers that are nearly the same are taken from each other', () => {
    const slope = (h: number) => ((2 + h) ** 3 - 8) / h;
    for (const h of [1e-3, 1e-6, 1e-9]) {
      const noise = noiseOf(slope, h);
      const off = Math.abs(slope(h) - (12 + 6 * h + h * h));
      expect(off).toBeLessThan(6 * noise + 1e-15);
      expect(noise).toBeLessThan(40 * (8 * 2.2e-16) / h);
    }
  });
  it('is next to nothing for what is worked out directly', () => {
    expect(noiseOf(Math.sqrt, 2)).toBeLessThan(2e-15);
    expect(noiseOf((x) => x ** 5, 3)).toBeLessThan(1e-12);
    expect(noiseOf(Math.sin, Math.PI)).toBeGreaterThan(1.2e-16 / 2);
    expect(noiseOf((x) => x * x, 0)).toBeLessThan(1e-15);
  });
  it('is not a jump, and nothing is known where there is nothing', () => {
    expect(noiseOf((x) => (x > 2.003 ? 5 : 1), 2)).toBe(0);
    expect(noiseOf(() => NaN, 2)).toBe(0);
  });

  /** A function that takes so long (ms). */
  const slowly = (ms: number, f: (x: number) => number) => (x: number): number => {
    const end = performance.now() + ms;
    while (performance.now() < end);
    return f(x);
  };

  it('is found out although the computer was busy for a moment, and not for what is slow', () => {
    const steps = [1, 0.1, 0.01, 0.001];
    let calls = 0;
    const square = (x: number): number => x * x;
    const interrupted = (x: number): number => slowly(calls++ === 20 ? 60 : 0, square)(x);
    expect(noisesOf(interrupted, steps)).toEqual(steps.map((x) => noiseOf(square, x)));

    const started = performance.now();
    expect(noisesOf(slowly(4, square), steps)).toEqual([0, 0, 0, 0]);
    expect(performance.now() - started).toBeLessThan(100);
  });
});

it('knows what changes between vectors as well, but not between words', () => {
  const of = (...values: Value[]) =>
    changesOf(values.map((value) => ({ value, noise: 0 }))).map((c) => (c.k === 'text' ? c.text : c.k));
  expect(of({ t: 'vector', v: [1, 1] }, { t: 'vector', v: [2, 4] })).toEqual(['(1, 3)']);
  expect(of({ t: 'vector', v: [1, 1] }, { t: 'vector', v: [2, 4, 5] })).toEqual(['none']);
  expect(of(true, false)).toEqual(['none']);
});

it('knows how much of a number has settled', () => {
  expect(settled('12.61', '12.0601')).toBe(3);
  expect(settled('2.70481', '2.71692')).toBe(3);
  expect(settled('1.5', undefined)).toBe(3);
  expect(settled('10⁻⁶', '10⁻⁸')).toBe(0);
});

it('can be copied into a spreadsheet', () => {
  expect(tabbed([['x', 'x^2'], [1, 1], [0.1, 0.010000000000000002], [2, NaN]])).toBe(
    'x\tx^2\n1\t1\n0.1\t0.01\n2\t'
  );
});
