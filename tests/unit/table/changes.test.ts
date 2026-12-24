import { describe, expect, it } from 'vitest';
import { next, usual, withName, withoutValue, withValues } from '../../../src/lib/objects/table/changes';

describe('a new table', () => {
  it('has numbers to begin with', () => {
    expect(usual().values).toEqual([0, 1, 2, 3, 4, 5]);
    expect(usual({ name: 'n' }).values).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(usual({ values: [7] }).values).toEqual([7]);
  });
  it('is as high as what is in it', () => {
    expect(usual({ values: [1, 2, 3, 4] }).h).toBeGreaterThan(usual({ values: [1] }).h);
  });
});

describe('the first column', () => {
  const table = usual({ values: [1, 0.5, 2], typed: { '0.5': '1/2' } });

  it('takes a number in the place of another, and forgets how that was typed', () => {
    expect(withValues(table, 1, [{ value: 3 }])).toEqual({ values: [1, 3, 2], typed: undefined });
    expect(withValues(table, 0, [{ value: 4 }])).toEqual({ values: [4, 0.5, 2], typed: { '0.5': '1/2' } });
  });
  it('grows', () => {
    const more = withValues(table, 3, [{ value: 0.25, typed: '1/4' }]);
    expect(more).toEqual({ values: [1, 0.5, 2, 0.25], typed: { '0.5': '1/2', '0.25': '1/4' } });
  });
  it('is replaced by several numbers in its first cell, and written over from the others', () => {
    const list = [{ value: 10 }, { value: 100 }];
    expect(withValues(table, 0, list).values).toEqual([10, 100]);
    expect(withValues(table, 1, list).values).toEqual([1, 10, 100]);
    expect(withValues(table, 2, list).values).toEqual([1, 0.5, 10, 100]);
  });
  it('writes the same number in the way it was written last', () => {
    expect(withValues(table, 1, [{ value: 0.5 }]).typed).toBeUndefined();
    const twice = usual({ values: [0.5, 0.5], typed: { '0.5': '1/2' } });
    expect(withValues(twice, 1, [{ value: 0.5 }]).typed).toEqual({ '0.5': '1/2' });
  });
  it('never becomes endless', () => {
    const many = Array.from({ length: 1000 }, (_, value) => ({ value }));
    const { values = [] } = withValues(table, 0, many);
    expect(values.length).toBe(400);
    expect(next(usual({ values }))).toBeNull();
  });
  it('loses a number', () => {
    expect(withoutValue(table, 1)).toEqual({ values: [1, 2], typed: undefined });
  });
  it('goes on as it does so far, typed in the same way', () => {
    expect(next(usual({ values: [1, 0.1, 0.01] }))).toEqual({ value: 0.001 });
    const thirds = usual({ values: [1 / 3, 2 / 3], typed: { [String(1 / 3)]: '1/3', [String(2 / 3)]: '2/3' } });
    expect(next(thirds)).toEqual({ value: 1 });
    expect(next(usual({ values: [] }))).toBeNull();
  });
});

describe('its name', () => {
  it('brings the usual numbers with it', () => {
    expect(withName(usual(), 'n')).toEqual({ name: 'n', values: [1, 2, 3, 4, 5, 6, 7, 8] });
    expect(withName(usual(), 'h', { values: [1, 0.1] })).toEqual({ name: 'h', values: [1, 0.1] });
  });
  it('leaves those alone that somebody has chosen', () => {
    expect(withName(usual({ values: [2, 4] }), 'n')).toEqual({ name: 'n' });
  });
});
