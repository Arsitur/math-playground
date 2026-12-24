import { describe, expect, test } from 'vitest';
import { textsFor } from '../../../src/lib/objects/cells/texts';
import { toneOf, usualScale } from '../../../src/lib/objects/cells/tones';

const cell = (w: number) => ({ w, h: w });
const texts = (d: number[], w = 40) => textsFor({ d }, cell(w))?.of;

describe('numbers in cells', () => {
  test('exact ones as they are, rounded ones all alike', () => {
    expect(texts([1, 2, -3, 0])).toEqual(['1', '2', '−3', '0']);
    expect(texts([1, 0.5, -2.25])).toEqual(['1', '0.5', '−2.25']);
    expect(texts([1 / 3, 0.5, 0])).toEqual(['0.33', '0.50', '0.00']);
    expect(texts([0.1 + 0.2, 1])).toEqual(['0.3', '1']);
    expect(texts([-0.0001, 1 / 3])).toEqual(['0.00', '0.33']);
    expect(texts([NaN, 1])).toEqual(['', '1']);
  });

  test('fewer digits in smaller cells, and none where nobody could read them', () => {
    expect(texts([12.3456, 1], 80)).toEqual(['12.35', '1.00']);
    expect(texts([12.345, 1], 80)).toEqual(['12.345', '1']);
    expect(texts([12.3456, 1], 30)).toEqual(['12.3', '1.0']);
    expect(texts([12.3456, 1], 16)).toBeUndefined();
    expect(texts([1, 2], 16)).toEqual(['1', '2']);
    expect(texts(Array.from({ length: 2000 }, () => 1))).toBeUndefined();
  });
});

describe('what the colours stand for', () => {
  const grid = (...d: number[]) => ({ rows: 1, cols: d.length, d });

  test('around zero, both sides are equally long', () => {
    expect(toneOf([grid(-1, 3)], 'signed')).toEqual({ low: -3, high: 3, signed: true, from: -3, to: 3 });
    expect(toneOf([grid(0, 0)], 'signed')).toMatchObject({ low: -1, high: 1, signed: true });
    expect(toneOf([grid(-1, 3), grid(-9)], 'signed')).toMatchObject({ low: -9, high: 9 });
    expect(toneOf([grid(2, 3, NaN)], 'range')).toEqual({ low: 2, high: 3, signed: false, from: 2, to: 3 });
    // half of the colours are not there, and nobody has to be told about them
    expect(toneOf([grid(0, 3)], 'signed')).toEqual({ low: -3, high: 3, signed: true, from: 0, to: 3 });
    expect(toneOf([grid(NaN)], 'range')).toMatchObject({ low: 0, high: 1 });
  });

  test('a few wild numbers do not wash out thousands of others', () => {
    const many = Array.from({ length: 5000 }, (_, k) => Math.sin(k));
    many[17] = 1e9;
    expect(toneOf([grid(...many)], 'signed').high).toBeLessThan(2);
  });

  test('numbers far from zero are told apart from each other', () => {
    expect(usualScale(grid(1000, 1001, 1005))).toBe('range');
    expect(usualScale(grid(0.1, 0.7, 0.2))).toBe('signed');
    expect(usualScale(grid(-1, 1))).toBe('signed');
    expect(usualScale(grid(5, 5, 5))).toBe('signed');
  });
});
