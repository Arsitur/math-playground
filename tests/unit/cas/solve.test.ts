import { describe, expect, test } from 'vitest';
import { certain, decimal, solve } from '../../../src/lib/math/cas';
import type { CmpOp, Node } from '../../../src/lib/math/ast';
import { p, show } from './text';
import { valueAt } from './value';

/** The two sides of `x^2 = 4`, or of any other comparison. */
function sides(src: string): { op: CmpOp; left: Node; right: Node } {
  const n = p(src);
  if (n.k !== 'cmp') throw new Error(`"${src}" compares nothing`);
  return { op: n.ops[0], left: n.items[0], right: n.items[1] };
}

const solutions = (src: string, v = 'x'): Node[] | null => {
  const { left, right } = sides(src);
  return solve(left, right, v);
};

describe('solve', () => {
  test.each<[string, string[]]>([
    ['2x + 1 = 7', ['3']],
    ['0.5x = 2', ['4']],
    ['a x + b = 0', ['-b/a']],
    ['x^2 = 4', ['-2', '2']],
    ['x^2 = 2', ['-sqrt(2)', 'sqrt(2)']],
    ['x^2 = x', ['0', '1']],
    ['3x^2 + 2x = 5', ['-5/3', '1']],
    ['x^2 - x - 1 = 0', ['(1 - sqrt(5))/2', '(1 + sqrt(5))/2']],
    ['x^2 + y^2 = 1', ['-sqrt(1 - y^2)', 'sqrt(1 - y^2)']],
    ['x^3 = 8', ['2']],
    ['x^3 - 6x^2 + 11x - 6 = 0', ['1', '2', '3']],
    ['x^4 - 5x^2 + 4 = 0', ['-2', '-1', '1', '2']],
    ['x^6 - 1 = 0', ['-1', '1']],
    ['(x + 1)^2 = x^2', ['-1/2']],
    ['1/x = 2', ['1/2']],
    ['x + 1/x = 5/2', ['1/2', '2']],
    // -1 only: at 1 the left side is not there
    ['(x^2 - 1)/(x - 1) = 0', ['-1']],
    ['sqrt(x) = 3', ['9']],
    // 0 also comes out of squaring, but does not fit
    ['sqrt(x + 1) = x - 1', ['3']],
    ['x - 3sqrt(x) + 2 = 0', ['1', '4']],
    ['x^(1/3) = -2', ['-8']],
    ['|x - 2| = 3', ['-1', '5']],
    ['|x - 1| + |x + 1| = 4', ['-2', '2']],
    ['e^(2x) = 5', ['ln(5)/2']],
    ['e^(2x) - 3e^x + 2 = 0', ['0', 'ln(2)']],
    ['ln(x) = 2', ['e^2']],
    ['x ln(x) = 0', ['1']],
    ['ln(x) + ln(x + 1) = 0', ['(sqrt(5) - 1)/2']],
    ['2^x = 8', ['3']],
    ['2^x = 5', ['ln(5)/ln(2)']],
    ['x^2 e^x = e^x', ['-1', '1']],
    ['arctan(x) = 1', ['tan(1)']]
  ])('%s has %j', (src, out) => {
    const found = solutions(src);
    expect(found?.map(show)).toEqual(out);
    const { left, right } = sides(src);
    for (const x of found!) {
      const env = { a: 3, b: 2, y: 0.6, x: valueAt(x, { a: 3, b: 2, y: 0.6 }) };
      expect(valueAt(left, env)).toBeCloseTo(valueAt(right, env), 9);
    }
  });

  test.each([
    ['4t^2 - t^3/3 = 0', 't', ['0', '12']],
    ['m g h = m v^2/2', 'v', ['-sqrt(2g h)', 'sqrt(2g h)']]
  ])('%s for %s', (src, v, out) => expect(solutions(src, v)?.map(show)).toEqual(out));

  test('high powers are no reason to wait', () => {
    const before = performance.now();
    expect(solutions('x^1000 = 2')?.map(show)).toEqual(['-root(2, 1000)', 'root(2, 1000)']);
    expect(solutions('x^1000000 + x = 2')).toBeNull();
    expect(performance.now() - before).toBeLessThan(1000);
  });

  test.each(['x^2 = -1', 'x = x + 1', 'sin(x) = 2', 'tanh(x) = 2', 'x^4 + 1 = 0', 'e^x = 0'])(
    '%s has none, for certain',
    (src) => expect(solutions(src)).toEqual([])
  );

  test.each([
    // periodic, true for every x, or without a formula
    'sin(x) = 1/2', 'x = x', 'x^5 - x - 1 = 0', 'x^x = 4', '|x| = x', 'f(x) = 0'
  ])('%s: not sure to have them all', (src) => expect(solutions(src)).toBeNull());
});

describe('certain', () => {
  const sure = (src: string): boolean | null => {
    const { op, left, right } = sides(src);
    return certain(op, left, right);
  };

  test.each([
    ['(a + b)^2 = a^2 + 2a b + b^2', true],
    ['1/3 + 1/6 = 1/2', true],
    ['x^2 + 1 = 0', false],
    ['x^2 + 1 > 0', true],
    ['x^2 >= 0', true],
    ['a^2 + b^2 >= 2a b', true],
    ['3 < 2', false],
    ['ln(x - 20) + ln(x - 30) = ln((x - 20)(x - 30))', true]
  ])('%s: %s', (src, out) => expect(sure(src)).toBe(out));

  test.each(['x^2 = 4', 'x > 0', '(a + b)^2 = a^2 + b^2', 'f(x) = 0'])(
    '%s depends, so nothing is certain',
    (src) => expect(sure(src)).toBeNull()
  );

  test.each(['ln(x) = ln(-x)', 'sqrt(x) = sqrt(-x)'])('%s: there is no place for both', (src) =>
    expect(sure(src)).toBeNull()
  );

  test('gives up when every value is an area of areas', () => {
    const ratio = 'int(t, 0, infinity, t^(x - 1)/(e^t - 1)/int(s, 0, infinity, s^(x - 1) e^(-s)))';
    expect(sure(`${ratio} = x`)).toBeNull();
    expect(sure('sum(j, 1, 9999, sum(k, 1, 9999, x/(j + k)^3)) = 2x')).toBeNull();
  });
});

test('decimal reads an exact answer as a number', () => {
  expect(decimal(p('(1 + sqrt(5))/2'))).toBeCloseTo((1 + Math.sqrt(5)) / 2, 14);
  expect(decimal(p('ln(5)/2'))).toBeCloseTo(Math.log(5) / 2, 14);
  expect(decimal(p('x + 1'))).toBeNaN();
});
