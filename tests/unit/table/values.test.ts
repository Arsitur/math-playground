import { describe, expect, it } from 'vitest';
import {
  nextOf,
  nextTyped,
  readCell,
  readMany,
  readValue,
  smallSteps,
  sourceOf,
  textOf,
  typedFor,
  usualValues
} from '../../../src/lib/objects/table/values';

describe('how a series goes on', () => {
  it.each([
    [[1, 2, 3], 4],
    [[0, 0.5, 1], 1.5],
    [[3, 2, 1], 0],
    [[1, 0.1, 0.01], 0.001],
    [[0.5, 0.05, 0.005], 0.0005],
    [[1, 2, 4, 8], 16],
    [[1, 0.5, 0.25], 0.125],
    [[1.9, 1.99, 1.999], 1.9999],
    [[2.1, 2.01, 2.001], 2.0001],
    [[1, 2, 5, 10, 20, 50], 100],
    [[1, 4, 9, 16], 25],
    [[1, 10], 100],
    [[1, 0.1], 0.01],
    [[1, 2], 3],
    [[5, 5.5], 6],
    [[10, 20, 30, 40], 50],
    [[1, -1, 1, -1], 1],
    [[-1, -0.1, -0.01], -0.001],
    [[0, 1, 2, 3, 10, 20, 30], 40],
    [[7], 8]
  ])('%s → %s', (values, next) => {
    expect(nextOf(values, 'x')).toBeCloseTo(next, 12);
  });

  it('makes nudges smaller', () => {
    expect(nextOf([0.5], 'dx')).toBe(0.05);
    expect(nextOf([1, 0.5], 'dx')).toBe(0.25);
    expect(nextOf([0.3], 'h')).toBeCloseTo(0.03, 14);
  });

  it('has nothing to say without a value, or when nothing changes', () => {
    expect(nextOf([])).toBeNull();
    expect(nextOf([2, 2])).toBeNull();
    expect(nextOf([2, 2, 2])).toBeNull();
  });

  it('goes on in the way it was typed', () => {
    const typed = Object.fromEntries(['pi/4', 'pi/2', '3pi/4'].map((t) => [String(readValue(t)!.value), t]));
    const values = ['pi/4', 'pi/2', '3pi/4'].map((t) => readValue(t)!.value);
    const next = nextOf(values)!;
    expect(next).toBeCloseTo(Math.PI, 10);
    expect(nextTyped(values, next, typed)).toBe('pi');
    expect(nextTyped([1 / 3, 2 / 3], 4 / 3, { [String(2 / 3)]: '2/3' })).toBe('4/3');
    expect(nextTyped([1, 2], 3, {})).toBeUndefined();
  });
});

describe('what is typed into a cell', () => {
  it.each([
    ['2', 2, undefined],
    [' 0,5 ', 0.5, undefined],
    ['1/3', 1 / 3, '1/3'],
    ['pi/2', Math.PI / 2, 'pi/2'],
    ['−2π', -2 * Math.PI, '-2pi'],
    ['1e-7', 1e-7, undefined],
    ['10 000', 1e4, undefined],
    ['2^10', 1024, undefined],
    ['10^-3', 0.001, undefined],
    ['sqrt(2)', Math.SQRT2, 'sqrt(2)'],
    ['e', Math.E, 'e']
  ])('%s', (text, value, typed) => {
    const read = readValue(text);
    expect(read?.value).toBeCloseTo(value, 14);
    expect(read?.typed).toBe(typed);
  });

  it('is nothing when it is not a number', () => {
    expect(readValue('abc')).toBeNull();
    expect(readValue('')).toBeNull();
    expect(readValue('1/0')).toBeNull();
    expect(readValue('2x')).toBeNull();
    expect(readValue('x = 2')).toBeNull();
    expect(readValue('2 +')).toBeNull();
  });

  it('can be several at once', () => {
    const values = (text: string) => readCell(text).map(({ value }) => value);
    expect(values('1, 10, 100')).toEqual([1, 10, 100]);
    expect(values('1,2,3')).toEqual([1, 2, 3]);
    expect(values('0,5; 1,5')).toEqual([0.5, 1.5]);
    expect(values('1 0.1 0.01')).toEqual([1, 0.1, 0.01]);
    expect(values('0 pi/2 pi')).toEqual([0, Math.PI / 2, Math.PI]);
    // each of these is one
    expect(values('0,5')).toEqual([0.5]);
    expect(values('1 000 000')).toEqual([1e6]);
    expect(values('2 pi')).toEqual([2 * Math.PI]);
    expect(values('pi / 4')).toEqual([Math.PI / 4]);
    expect(values('max(2, 5)')).toEqual([5]);
    // and in these there is something that is no number
    expect(values('1, 2, x')).toEqual([]);
    expect(values('')).toEqual([]);
  });

  it('is shown as it was typed', () => {
    const typed = { [String(Math.PI / 2)]: 'pi/2', [String(-1 / 3)]: '-1/3' };
    expect(textOf(Math.PI / 2, typed)).toBe('π/2');
    expect(sourceOf(Math.PI / 2, typed)).toBe('pi/2');
    expect(textOf(-1 / 3, typed)).toBe('−1/3');
    expect(textOf(0.0001)).toBe('0.0001');
    expect(textOf(3, { 3: 'sqrt(2)/2' })).toBe('√2/2');
    expect(sourceOf(-2)).toBe('-2');
  });

  it('is forgotten when the value is gone', () => {
    const typed = { '0.5': '1/2', '0.25': '1/4' };
    expect(typedFor([0.5, 1], typed)).toEqual({ '0.5': '1/2' });
    expect(typedFor([1], typed)).toBeUndefined();
  });
});

describe('a column that was copied', () => {
  const values = (text: string) => readMany(text).map(({ value }) => value);

  it('is read line by line', () => {
    expect(values('1\n2\n3')).toEqual([1, 2, 3]);
    expect(values('x\r\n0,5\r\n1,5\r\n')).toEqual([0.5, 1.5]);
  });
  it('leaves other columns out', () => {
    expect(values('1\t10\n2\t20\n3\t30')).toEqual([1, 2, 3]);
  });
  it('may also be a row', () => {
    expect(values('1\t2\t3')).toEqual([1, 2, 3]);
    expect(values('1, 2, 3')).toEqual([1, 2, 3]);
    expect(values('0.1; 0.2')).toEqual([0.1, 0.2]);
  });
  it('may be nothing', () => {
    expect(values('no numbers')).toEqual([]);
  });
});

describe('what a table begins with', () => {
  it('counts for letters that count', () => {
    expect(usualValues('n')).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(usualValues('x')).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('has steps that divide what they cut into pieces', () => {
    expect(smallSteps().values).toEqual([1, 0.1, 0.01, 0.001, 0.0001]);
    expect(smallSteps(3).values).toEqual([1, 0.1, 0.01, 0.001]);
    expect(smallSteps(1).values).toEqual([0.1, 0.01, 0.001, 0.0001]);
    const { values } = smallSteps(Math.PI);
    expect(values[0]).toBeCloseTo(Math.PI / 10, 9);
    expect(values.at(-1)).toBeCloseTo(Math.PI / 10000, 9);
  });
});
