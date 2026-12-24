import { describe, expect, it } from 'vitest';
import { cellsOf, changesOf, numberCell, tabbed, type Cell } from '../../../src/lib/objects/table/cells';
import type { Value } from '../../../src/lib/math/value';

const text = (cell: Cell) => (cell.k === 'number' ? cell.whole + cell.rest : cell.k === 'text' ? cell.text : '—');
const written = (values: Value[], goal?: number, noise = 0) =>
  cellsOf(values.map((value) => ({ value, noise })), goal).map(text);

describe('the numbers of a column', () => {
  it('show how they settle down', () => {
    const slope = (h: number) => ((2 + h) ** 3 - 8) / h;
    const all = [0.1, 0.01, 0.001, 0.0001].map(slope);
    expect(written(all)).toEqual(['12.61', '12.0601', '12.006001', '12.0006']);
  });

  it('go on until one can see that they are not there yet', () => {
    expect(written([12.00006, 12.000006], 12)).toEqual(['12.00006', '12.000006']);
  });

  it('never show digits that are only rounding', () => {
    expect(written([12.000000992884452], 12, 1e-7)).toEqual(['12.000001']);
    expect(written([12.0934], 12, 0.02)).toEqual(['12.1']);
    expect(written([1.2246e-16], undefined, 4e-16)).toEqual(['0']);
    expect(written([1234567.8], undefined, 400)).toEqual(['1234600']);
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
    expect(written([{ t: 'vector', v: new Float64Array([1, 0.5]) } as unknown as Value])).toEqual(['(1, 0.5)']);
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

it('can be copied into a spreadsheet', () => {
  expect(tabbed([['x', 'x^2'], [1, 1], [0.1, 0.010000000000000002], [2, NaN]])).toBe(
    'x\tx^2\n1\t1\n0.1\t0.01\n2\t'
  );
});
