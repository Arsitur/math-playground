import { describe, expect, test } from 'vitest';
import { formatNumber, nameOf, superscript, valueLatex, valueText } from '../../src/lib/math/format';
import { complex, list, matrix, vector, type Shape, type Value } from '../../src/lib/math/value';

const THIN = '\u2009';
/** Underscores stand for thin spaces, which cannot be seen in a test. */
const text = (x: number, digits?: number): string =>
  formatNumber(x, digits === undefined ? {} : { digits }).text.replaceAll(THIN, '_');

describe('numbers', () => {
  test.each([
    [0, '0', '0'],
    [-0, '0', '0'],
    [0.1 + 0.2, '0.3', '0.3'],
    [85.25, '85.25', '85.25'],
    [1 / 3, '0.3333333', '0.3333333'],
    [Math.PI, '3.141593', '3.141593'],
    [-Math.PI, '−3.141593', '-3.141593'],
    [0.99999999, '1', '1'],
    [0.001, '0.001', '0.001'],
    [0.0001234567, '0.0001234567', '0.0001234567'],
    [0.000012, '1.2 × 10⁻⁵', '1.2 \\times 10^{-5}'],
    [1.2e-7, '1.2 × 10⁻⁷', '1.2 \\times 10^{-7}'],
    [1e-7, '10⁻⁷', '10^{-7}'],
    [9999, '9999', '9999'],
    [10000, '10_000', '10\\,000'],
    [12345.678, '12_345.68', '12\\,345.68'],
    [1234567, '1_234_567', '1\\,234\\,567'],
    // a whole number is known to the last digit
    [123456789, '123_456_789', '123\\,456\\,789'],
    [1307674368000, '1_307_674_368_000', '1\\,307\\,674\\,368\\,000'],
    [12345678.9, '1.234568 × 10⁷', '1.234568 \\times 10^{7}'],
    [2.5e9, '2.5 × 10⁹', '2.5 \\times 10^{9}'],
    [6.022e23, '6.022 × 10²³', '6.022 \\times 10^{23}'],
    [5e-324, '4.940656 × 10⁻³²⁴', '4.940656 \\times 10^{-324}'],
    [Number.MAX_VALUE, '1.797693 × 10³⁰⁸', '1.797693 \\times 10^{308}'],
    [Infinity, '∞', '\\infty'],
    [-Infinity, '−∞', '-\\infty'],
    [NaN, 'undefined', '\\text{undefined}']
  ])('%d is written %s', (x, plain, latex) => {
    expect(text(x)).toBe(plain);
    expect(formatNumber(x).latex).toBe(latex);
  });

  test('rounding can add a digit in front', () => {
    expect(text(999999.99999)).toBe('1_000_000');
    expect(text(9.99999999)).toBe('10');
    expect(text(99.96, 3)).toBe('100');
  });

  test('digits can be asked for', () => {
    expect(text(Math.PI, 3)).toBe('3.14');
    expect(text(123456, 3)).toBe('123_000');
    expect(text(0.00123456, 2)).toBe('0.0012');
    expect(text(2 / 3, 40)).toBe('0.666666666666667');
    expect(text(5, 0)).toBe('5');
  });

  test('what is written is the number, to seven digits', () => {
    for (let i = 0; i < 2000; i++) {
      const x = Math.sin(i) * 10 ** ((i % 30) - 15);
      if (x === 0) continue;
      const { text: plain, latex } = formatNumber(x);
      const [m, e] = latex.replace('\\,', '').split(' \\times 10^{');
      const read = Number(m.replaceAll('\\,', '')) * (e ? 10 ** parseInt(e) : 1);
      expect(Math.abs(read - x) / Math.abs(x), `${x} as ${plain}`).toBeLessThan(5.1e-7);
    }
  });

  test('superscript', () => {
    expect(superscript(12)).toBe('¹²');
    expect(superscript(-30)).toBe('⁻³⁰');
  });
});

describe('names', () => {
  test.each([
    ['x', 'x', 'x'],
    ['theta', 'θ', '\\theta'],
    ['dtheta', 'dθ', 'd\\theta'],
    ['dx', 'dx', 'dx'],
    ['x_1', 'x₁', 'x_{1}'],
    ['v_max', 'v_max', 'v_{\\text{max}}']
  ])('%s is written %s', (name, plain, latex) => {
    expect(nameOf(name)).toEqual({ text: plain, latex });
  });
});

describe('values', () => {
  test.each<[Value, string, string]>([
    [true, 'true', '\\text{true}'],
    ['hi {x}_1 50%', 'hi {x}_1 50%', '\\text{hi \\{x\\}\\_1 50\\%}'],
    [complex(2, 3), '2 + 3i', '2 + 3i'],
    [complex(2, -3), '2 − 3i', '2 - 3i'],
    [complex(0, 1), 'i', 'i'],
    [complex(0, -1), '−i', '-i'],
    [complex(1.5, 1), '1.5 + i', '1.5 + i'],
    // e^(i pi) leaves 1.2e-16 i behind
    [complex(-1, 1.2e-16), '−1', '-1'],
    [vector([1, 2]), '(1, 2)', '(1, 2)'],
    [vector([1, 2], true), '(1, 2)', '\\begin{pmatrix}1 \\\\ 2\\end{pmatrix}'],
    [vector([Math.cos(Math.PI / 2), 1]), '(0, 1)', '(0, 1)'],
    [matrix(2, 2, [1, 2, 3, 4]), '[1, 2; 3, 4]', '\\begin{bmatrix}1 & 2 \\\\ 3 & 4\\end{bmatrix}'],
    [list([1, 4, 9]), '[1, 4, 9]', '[1, 4, 9]'],
    [list([]), '[]', '[]'],
    [
      list(Array.from({ length: 100 }, (_, i) => i * i)),
      '[0, 1, 4, 9, 16, …, 9801]',
      '[0, 1, 4, 9, 16, \\ldots, 9801]'
    ],
    [
      { t: 'fn', name: 'f', arity: 1, call: () => 0 },
      'the function f',
      '\\text{the function }f'
    ],
    [{ t: 'fn', arity: 1, call: () => 0 }, 'a function', '\\text{a function}']
  ])('%j', (value, plain, latex) => {
    expect(valueText(value)).toBe(plain);
    expect(valueLatex(value)).toBe(latex);
  });

  test.each<[Shape, string]>([
    [{ t: 'shape', k: 'circle', c: [0, 0], r: 3 }, 'a circle with centre (0, 0) and radius 3'],
    [{ t: 'shape', k: 'rect', x: 1, y: 2, w: -3, h: 4 }, 'a rectangle, 3 wide and 4 high, at (−2, 2)'],
    [{ t: 'shape', k: 'point', p: [1, 2] }, 'a point at (1, 2)'],
    [{ t: 'shape', k: 'polygon', pts: [[0, 0], [1, 0], [0, 1]] }, 'a polygon with 3 corners'],
    [{ t: 'shape', k: 'ring', c: [0, 0], r: 2, dr: 0.1 }, 'a ring around (0, 0) from radius 2 to 2.1']
  ])('%j in words', (shape, plain) => expect(valueText(shape)).toBe(plain));
});
