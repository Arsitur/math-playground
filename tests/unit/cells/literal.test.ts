import { describe, expect, test } from 'vitest';
import { canBe, literalIn, resized, rewrite, withBlock } from '../../../src/lib/objects/cells/literal';

const cells = (src: string) => literalIn(src)?.cells;

describe('what is written out in a line', () => {
  test('matrices, with whatever brackets', () => {
    expect(cells('A=\\begin{bmatrix}1&2\\\\3&4\\end{bmatrix}')).toEqual([['1', '2'], ['3', '4']]);
    expect(cells('\\begin{pmatrix} 1 & -2.5 \\\\ \\frac{1}{2} & \\sin(x) \\end{pmatrix}')).toEqual([
      ['1', '-2.5'],
      ['\\frac{1}{2}', '\\sin(x)']
    ]);
    expect(cells('A=\\begin{array}{cc}1&2\\\\3&4\\end{array}')).toEqual([['1', '2'], ['3', '4']]);
    expect(cells('A=\\begin{bmatrix}1&2\\\\3&4\\\\\\end{bmatrix}')).toEqual([['1', '2'], ['3', '4']]);
    expect(cells('A=\\begin{bmatrix}1&2\\\\[4pt]3&4\\end{bmatrix}')).toEqual([['1', '2'], ['3', '4']]);
    expect(cells('A=[1,2;3,4]')).toEqual([['1', '2'], ['3', '4']]);
    expect(cells('A=\\left\\lbrack1,2;3,4\\right\\rbrack')).toEqual([['1', '2'], ['3', '4']]);
  });

  test('vectors are columns, and lists are rows', () => {
    expect(literalIn('v=(1,2,3)')).toMatchObject({ cells: [['1'], ['2'], ['3']], as: 'column' });
    expect(literalIn('v=\\left(1,f(2,3)\\right)')).toMatchObject({ cells: [['1'], ['f(2,3)']], as: 'column' });
    expect(literalIn('v=\\begin{bmatrix}1\\\\2\\end{bmatrix}')).toMatchObject({ cells: [['1'], ['2']], as: 'column' });
    expect(literalIn('L=[1,4,9]')).toMatchObject({ cells: [['1', '4', '9']], as: 'row' });
    expect(literalIn('\\begin{bmatrix}1&2&3\\end{bmatrix}')).toMatchObject({ cells: [['1', '2', '3']], as: 'matrix' });
  });

  test('entries can be anything, brackets of their own included', () => {
    expect(cells('A=\\begin{bmatrix}\\cos\\theta&-\\sin\\theta\\\\(1+2)&\\{x\\}\\end{bmatrix}')?.[1][0]).toBe('(1+2)');
    expect(cells('v=(\\frac{a}{b},\\left(1+x\\right)^2)')).toEqual([['\\frac{a}{b}'], ['\\left(1+x\\right)^2']]);
  });

  test('nothing is written out in what is worked out', () => {
    for (const src of ['A B', 'A^T', 'f(x)=(x,x^2)', '[0...10]', 'x=3', 'a=(1+2)', '2\\begin{bmatrix}1&2\\\\3&4\\end{bmatrix}', '', 'A=\\begin{bmatrix}1&2\\\\3&']) {
      expect(literalIn(src), src).toBeNull();
    }
  });
});

describe('writing it again', () => {
  const again = (src: string, change: (cells: string[][]) => string[][]) => {
    const literal = literalIn(src)!;
    return rewrite(src, literal, change(literal.cells));
  };

  test('the brackets stay as long as they can hold it', () => {
    const more = (rows: number, cols: number) => (all: string[][]) => resized(all, rows, cols);
    expect(again('A=\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}', more(3, 2))).toBe('A=\\begin{pmatrix}1&2\\\\3&4\\\\0&0\\end{pmatrix}');
    expect(again('A=[1,2;3,4]', more(2, 1))).toBe('A=[1;3]');
    expect(again('v=\\left(1,2\\right)', more(3, 1))).toBe('v=\\left(1,2,0\\right)');
    expect(again('v=(1,2)', more(2, 2))).toBe('v=\\begin{bmatrix}1&0\\\\2&0\\end{bmatrix}');
    expect(again('L=[1,2]', more(1, 3))).toBe('L=[1,2,0]');
    expect(again('L=[1,2]', more(2, 2))).toBe('L=\\begin{bmatrix}1&2\\\\0&0\\end{bmatrix}');
    expect(again('A=\\begin{array}{cc}1&2\\\\3&4\\end{array}', more(2, 3))).toBe('A=\\begin{bmatrix}1&2&0\\\\3&4&0\\end{bmatrix}');
  });

  test('what comes out can be read again, as the same', () => {
    for (const src of ['A=[1,2;3,4]', 'v=(1,2)', 'L=[1,2]', 'A=\\begin{bmatrix}a&b\\\\c&d\\end{bmatrix}']) {
      for (const [rows, cols] of [[2, 2], [3, 1], [1, 3], [4, 5]]) {
        const next = again(src, (all) => resized(all, rows, cols));
        const { cells } = literalIn(next) ?? {};
        expect(cells, `${src} as ${rows} by ${cols}: ${next}`).toEqual(resized(literalIn(src)!.cells, rows, cols));
      }
    }
  });

  test('a block of numbers makes room for itself', () => {
    const matrix = literalIn('A=[1,2;3,4]')!;
    expect(withBlock(matrix, [1, 1], [['5', '6'], ['7', '8']])).toEqual([
      ['1', '2', '0'],
      ['3', '5', '6'],
      ['0', '7', '8']
    ]);
    // a gap in it leaves what is there
    expect(withBlock(matrix, [0, 0], [['9', '']])).toEqual([['9', '2'], ['3', '4']]);
    const vector = literalIn('v=(1,2)')!;
    expect(withBlock(vector, [1, 0], [['5'], ['6']])).toEqual([['1'], ['5'], ['6']]);
    expect(withBlock(vector, [0, 0], [['5', '6']])).toEqual([['5'], ['2']]);
    expect(withBlock(matrix, [0, 0], [Array.from({ length: 50 }, () => '1')])[0]).toHaveLength(32);
  });

  test('a matrix is never so small that it is only a number', () => {
    expect(canBe(1, 1)).toBe(false);
    expect(canBe(1, 2)).toBe(true);
    expect(canBe(33, 2)).toBe(false);
  });
});
