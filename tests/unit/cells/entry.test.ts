import { describe, expect, test } from 'vitest';
import { blockFrom, entryFrom } from '../../../src/lib/objects/cells/entry';

describe('one entry', () => {
  test('numbers stay as they are typed', () => {
    expect(entryFrom('5')).toBe('5');
    expect(entryFrom(' -0.50 ')).toBe('-0.50');
    expect(entryFrom('−3')).toBe('-3');
    expect(entryFrom('0,5')).toBe('0.5');
    expect(entryFrom('.5')).toBe('0.5');
    expect(entryFrom('+2')).toBe('2');
    expect(entryFrom('1.5e-7')).toBe('1.5\\cdot10^{-7}');
  });

  test('anything that means something can stand there', () => {
    expect(entryFrom('1/2')).toMatch(/frac/);
    expect(entryFrom('cos(t)')).toMatch(/\\cos/);
    expect(entryFrom('-a')).toBe('-a');
    expect(entryFrom('\\sqrt{2}')).toBe('\\sqrt{2}');
  });

  test('what does not is refused', () => {
    for (const text of ['', ' ', '1+', 'a = 3', '(2']) expect(entryFrom(text)).toBeNull();
  });
});

describe('several at once', () => {
  const four = [['1', '2'], ['3', '4']];

  test('typed in a row', () => {
    expect(blockFrom('1 2 3')).toEqual([['1', '2', '3']]);
    expect(blockFrom('1, 2, 3')).toEqual([['1', '2', '3']]);
    expect(blockFrom('1, 2; 3, 4')).toEqual(four);
    expect(blockFrom('0,5')).toEqual([['0.5']]);
    expect(blockFrom('2 a')).toHaveLength(1);
    expect(blockFrom('max(1, 2)')).toHaveLength(1);
    expect(blockFrom('max(1, 2)')![0]).toHaveLength(1);
  });

  test('from a spreadsheet, a program and a book', () => {
    expect(blockFrom('1\t2\r\n3\t4\r\n')).toEqual(four);
    expect(blockFrom('[[1, 2], [3, 4]]')).toEqual(four);
    expect(blockFrom('np.array([[1., 2.],\n       [3., 4.]])')).toEqual(four);
    expect(blockFrom('[[1 2]\n [3 4]]')).toEqual(four);
    expect(blockFrom('tensor([[1, 2],\n        [3, 4]], dtype=torch.int32)')).toEqual(four);
    expect(blockFrom('{{1, 2}, {3, 4}}')).toEqual(four);
    expect(blockFrom('[1 2; 3 4]')).toEqual(four);
    expect(blockFrom('\\begin{bmatrix}1&2\\\\3&4\\end{bmatrix}')).toEqual(four);
    expect(blockFrom('1\n2\n3')).toEqual([['1'], ['2'], ['3']]);
  });

  test('empty cells change nothing, and words are not taken', () => {
    expect(blockFrom('1\t\t3')).toEqual([['1', '', '3']]);
    expect(blockFrom('1\t2+\n3\t4')).toBeNull();
  });
});
