import { describe, expect, test } from 'vitest';
import { Sheet } from './sheet';

/** What a computer leaves behind when numbers cancel is not an answer. */

describe('what cancels is gone', () => {
  test.each<[string, ...string[]]>([
    ['0.1 + 0.2 - 0.3'],
    ['x^2 - 2', 'x = sqrt(2)'],
    ['sum_{k=1}^5 sin(2 pi k/5)'],
    ['sum_{k=1}^5 e^(2 pi i k/5)'],
    ['sum [0.1, 0.2, -0.3]'],
    ['sum sin(x) dx', 'x = 0 -> 2 pi'],
    ['mean(sin x)', 'x = 0 -> 2 pi'],
    ['mean(e^(i x))', 'x = 0 -> 2 pi'],
    ['int_0^(2 pi) e^(i x) dx']
  ])('%s', (line, ...given) => {
    expect(new Sheet(...given).value(line)).toBe(0);
  });

  test('in every entry of a vector or a matrix', () => {
    const sheet = new Sheet('R(t) = [cos t, -sin t; sin t, cos t]', 'x = 0 -> 2 pi');
    expect(sheet.value('mean((cos x, sin x))')).toEqual([0, 0]);
    expect(sheet.value('R(0.7)^3 - R(2.1)')).toEqual([[0, 0], [0, 0]]);
  });

  test('and dividing by it is dividing by 0', () => {
    expect(new Sheet('x = sqrt(2)').number('1/(x^2 - 2)')).toBeNaN();
  });
});

test('what is small stays', () => {
  const sheet = new Sheet();
  expect(sheet.number('1 + 2^(-52) - 1')).toBe(2 ** -52);
  expect(sheet.number('1 + 10^(-20) - 1')).toBe(1e-20);
  expect(sheet.number('10^17 + 16 - 10^17')).toBe(16);
  expect(sheet.number('10^(-20) - 3 * 10^(-20)')).toBeCloseTo(-2e-20, 32);
  expect(sheet.number('sum [10^(-9), 1, -1]')).toBeCloseTo(1e-9, 24);
});

test('the area under something that turns', () => {
  // it is a plain number half way, where the first look is taken
  const sheet = new Sheet('g(t) = 1 + cos(2 pi 3 t)', 'H(w) = 1/4 int_0^4 g(s) e^(-2 pi i w s) ds');
  expect(sheet.value('H(3)')).toBeCloseTo(0.5, 12);
  expect(sheet.value('H(2.5)')).toBe(0);
  expect(sheet.value('int_0^pi e^(i x) dx')).toEqual({ re: 0, im: 2 });
});
