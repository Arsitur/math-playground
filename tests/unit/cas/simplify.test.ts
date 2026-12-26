import { describe, expect, test } from 'vitest';
import { expand, freeNames, same, simplify, substitute } from '../../../src/lib/math/cas';
import { num } from '../../../src/lib/math/ast';
import { expectSame } from './check';
import { p, show } from './text';

const simple = (src: string): string => show(simplify(p(src)));

/** Every line: what is typed, and what a person would write instead. */
const CASES: Readonly<Record<string, readonly (readonly [string, string])[]>> = {
  'numbers stay exact': [
    ['2*3', '6'],
    ['1/2 + 1/3', '5/6'],
    ['3/6', '1/2'],
    ['1/3*3', '1'],
    ['0.1 + 0.2', '0.3'],
    ['0.5*2', '1'],
    ['3.50 + 1', '4.5'],
    ['2^10', '1024'],
    ['2^100', '2^100'],
    ['2^(-3)', '1/8'],
    ['(-8)^(1/3)', '-2'],
    ['27^(2/3)', '9'],
    ['-(-3)', '3'],
    ['5!', '120'],
    ['100/3', '100/3'],
    ['0^0', '1']
  ],
  'roots, π, e and i': [
    ['sqrt(16)', '4'],
    ['sqrt(2)^2', '2'],
    ['sqrt(2)sqrt(3)', 'sqrt(6)'],
    ['sqrt(12) + sqrt(27)', '5sqrt(3)'],
    ['sqrt(12)/2', 'sqrt(3)'],
    ['2/sqrt(2)', 'sqrt(2)'],
    ['1/(1 + sqrt(2))', 'sqrt(2) - 1'],
    ['sqrt(3 - 2sqrt(2))', 'sqrt(2) - 1'],
    ['((1 + sqrt(5))/2)^2', '(3 + sqrt(5))/2'],
    ['ln(8)/ln(2)', '3'],
    ['ln(3) - ln(2)', 'ln(3/2)'],
    ['ln(e)', '1'],
    ['sin(pi/6)', '1/2'],
    ['cos(pi)', '-1'],
    ['arctan(1)', 'pi/4'],
    ['i^2', '-1'],
    ['(1 + i)^2', '2i'],
    ['(1 + i)/(1 - i)', 'i'],
    ['e^(i pi) + 1', '0'],
    ['|3 + 4i|', '5']
  ],
  'like terms and factors': [
    ['x*1', 'x'],
    ['x + 0', 'x'],
    ['0x', '0'],
    ['x^0', '1'],
    ['--x', 'x'],
    ['x - x', '0'],
    ['x/x', '1'],
    ['x x x', 'x^3'],
    ['2x*3y', '6x y'],
    ['a*b*a', 'a^2 b'],
    ['1.5x + x', '2.5x'],
    ['x*0.5', '0.5x'],
    ['x/2 + 1/2', '(x + 1)/2'],
    ['(2x + 4)/2', 'x + 2'],
    ['1/2 m v^2', 'm v^2/2'],
    ['(a/b)/(c/d)', 'a d/(b c)'],
    ['x/(x/y)', 'y'],
    ['x^2/x^3', '1/x'],
    ['x^a x^b', 'x^(a + b)'],
    ['2^x 2^y', '2^(x + y)'],
    ['(x - y)/(y - x)', '-1'],
    ['f(x) - f(x)', '0'],
    ['f(2 + 3)', 'f(5)']
  ],
  'the shorter of the two forms': [
    ['x^2 + 2x + 1', '(x + 1)^2'],
    ['(x + 1)(x - 1)', 'x^2 - 1'],
    ['(x + 1)(x + 2)', 'x^2 + 3x + 2'],
    ['x(8 - x)', '8x - x^2'],
    ['(x^2 - 1)/(x - 1)', 'x + 1'],
    ['(x^2 - 5x + 6)/(x - 2)', 'x - 3'],
    ['(x^4 - 1)/(x - 1)', 'x^3 + x^2 + x + 1'],
    ['(a + b)^2 - a^2 - b^2', '2a b'],
    ['(x + y)^2 - (x - y)^2', '4x y'],
    ['x^2 - (a + b)x + a b', '(x - a) (x - b)'],
    ['(x + 1)^8 - (x^2 + 2x + 1)^4', '0'],
    ['1/(x - 1) - 1/(x + 1)', '2/(x^2 - 1)'],
    ['x/(x + 1) + 1/(x + 1)', '1'],
    ['(x - 1)/(sqrt(x) - 1)', 'sqrt(x) + 1'],
    ['n!/(n - 1)!', 'n']
  ],
  'terms in the order people write them': [
    ['3x + x^2 - 2', 'x^2 + 3x - 2'],
    ['-x^2 + 3x - 2', '-x^2 + 3x - 2'],
    ['-b + a', 'a - b'],
    ['4 - x^2 - y^2', '4 - x^2 - y^2'],
    ['sqrt(r^2 - x^2 - y^2)', 'sqrt(r^2 - x^2 - y^2)'],
    ['-y^2 + x^2 + 3', 'x^2 - y^2 + 3'],
    ['1 - a - b - x^2', '1 - a - b - x^2'],
    ['1/x + 1/y + 1/z', '1/x + 1/y + 1/z'],
    ['m g h', 'm g h'],
    ['x^2 dx + 2x dx^2', 'x^2 dx + 2x dx^2']
  ],
  'small changes': [
    ['((x + h)^2 - x^2)/h', '2x + h'],
    ['((x + h)^3 - x^3)/h', '3x^2 + 3h x + h^2'],
    ['(1/(x + h) - 1/x)/h', '-1/(x (x + h))'],
    ['pi(r + dr)^2 - pi r^2', '2pi r dr + pi dr^2'],
    ['2pi r dr', '2pi r dr']
  ],
  'functions': [
    ['sin(x)^2 + cos(x)^2', '1'],
    ['1 - cos(x)^2', 'sin(x)^2'],
    ['sin(x)/cos(x)', 'tan(x)'],
    ['tan(x)cos(x)', 'sin(x)'],
    ['sin(2x)/(2 sin(x))', 'cos(x)'],
    ['sin(-x)', '-sin(x)'],
    ['cos(-x)', 'cos(x)'],
    ['cos(arcsin(x))', 'sqrt(1 - x^2)'],
    ['cosh(x)^2 - sinh(x)^2', '1'],
    ['e^x e^(-x)', '1'],
    ['ln(e^x)', 'x'],
    ['e^(2ln(x))', 'x^2'],
    ['max(1, 2)', '2'],
    ['cases(1 < 2, x, 3)', 'x']
  ],
  'the sign of x is not known': [
    ['sqrt(x^2)', '|x|'],
    ['sqrt(x^4)', 'x^2'],
    ['sqrt(x^2 + 2x + 1)', '|x + 1|'],
    ['(x^3)^(1/3)', 'x'],
    ['|x|^2', 'x^2'],
    ['|-x|', '|x|'],
    ['x sqrt(|x|)^3', 'x sqrt(|x|)^3'],
    ['sqrt(|x|)^4', 'x^2'],
    ['x/|x|^(5/2)', '1/(x sqrt(|x|))'],
    ['ln(x^2)', 'ln(x^2)'],
    ['ln(x) - ln(-x)', 'ln(x) - ln(-x)'],
    ['(x^a)^b', '(x^a)^b']
  ],
  'sums, slopes, areas and limits are carried out': [
    ['sum(k, 1, 10, k)', '55'],
    ['sum(k, 1, 1000, k)', '500500'],
    ['sum(n, 1, 5, 1/n^2)', '5269/3600'],
    ['sum(n, 1, oo, 1/2^n)', '1'],
    ['sum(n, 0, oo, x^n/n!)', 'e^x'],
    ['prod(k, 1, 5, k)', '120'],
    ['d(x, x^2 sin(x))', 'x^2 cos(x) + 2x sin(x)'],
    ['d(x, f(x))', "f'(x)"],
    ['int(x, 0, 8, x(8 - x))', '256/3'],
    ['int(t, 0, T, 8t - t^2)', '4T^2 - T^3/3'],
    ['int(x, -oo, oo, e^(-x^2))', 'sqrt(pi)'],
    ['int(x, 1, oo, 1/x)', 'oo'],
    ['int(x, 1, oo, 1/x^2)', '1'],
    ['int(x, 0, 2, |x - 1|)', '1'],
    ['lim(x, 0, sin(x)/x)', '1'],
    ['lim(h, 0, (sin(x + h) - sin(x))/h)', 'cos(x)'],
    ['lim(h, 0, (f(x + h) - f(x))/h)', "f'(x)"]
  ],
  'what has no value or no short form is left alone': [
    ['1/0', '1/0'],
    ['0/0', '0/0'],
    ['ln(0)', 'ln(0)'],
    ['infinity - infinity', 'oo - oo'],
    ['lim(x, 0, 1/x)', 'lim(x, 0, 1/x)'],
    ['int(x, -1, 1, 1/x^2)', 'int(x, -1, 1, 1/x^2)'],
    ['int(x, 0, 1, sin(x)/x)', 'int(x, 0, 1, sin(x)/x)'],
    ['sum(k, 1, n, k)', 'sum(k, 1, n, k)']
  ],
  'vectors': [
    ['(1, 2) + (3, 4)', '(4, 6)'],
    ['2(1, 2)', '(2, 4)'],
    ['|(3, 4)|', '5'],
    ['dot((1, 2), (3, 4))', '11']
  ]
};

for (const [what, cases] of Object.entries(CASES)) {
  describe(`simplify: ${what}`, () => {
    test.each(cases)('%s is %s', (src, out) => {
      expect(simple(src)).toBe(out);
      // nothing is left to do the second time
      expect(show(simplify(p(out)))).toBe(out);
    });
  });
}

describe('simplify never changes the value', () => {
  test.each([
    '(x^2 - 3x + 2)/(x - 1) + 1/x',
    'x/(x^2 + 1) - 1/(x + 2)',
    '(a + b)^3 - (a - b)^3',
    'sqrt(x^2 + 4x + 4) + |x - 2|',
    '(x^2)^(1/3) x^(1/3)',
    'ln(x^2) - ln(|x|)',
    'sin(x)^4 - cos(x)^4',
    'tan(x)^2 - 1/cos(x)^2',
    'sin(a + b) - sin(a - b)',
    'e^(x + ln(2)) - e^x',
    '(e^(2x) - 1)/(e^x - 1)',
    '2^(x + 1) - 2*2^x + 3^x/9',
    '|x y|/|y|',
    'sqrt(x) sqrt(x + 1)',
    '(x^3 - y^3)/(x - y)',
    '1/(1 + 1/(1 + 1/x))',
    'cases(x < 0, x^2 - x, x < 1, x + x, 3)',
    'sum(k, 0, 6, x^k) (x - 1)',
    '(0.25x + 0.75x^2)/x'
  ])('%s', (src) => expectSame(p(src), simplify(p(src))));

  test('factorials, which only whole numbers have', () => {
    const at = [2, 3, 4, 5, 6, 7].map((n) => ({ n }));
    for (const src of ['n!/(n - 2)!', '(n + 1)!/n! - n', 'n (n - 1)!', '1/n! + 1/(n - 1)!']) {
      expectSame(p(src), simplify(p(src)), { at, least: 6 });
    }
  });
});

describe('expand', () => {
  test.each([
    ['(a + b)^2', 'a^2 + 2a b + b^2'],
    ['(a + b)^3', 'a^3 + 3a^2 b + 3a b^2 + b^3'],
    ['(x + 1)(x + 2)(x + 3)', 'x^3 + 6x^2 + 11x + 6'],
    ['(x - 1)^5', 'x^5 - 5x^4 + 10x^3 - 10x^2 + 5x - 1'],
    ['x(8 - x)', '8x - x^2'],
    ['sin(x)(x + 1)', 'x sin(x) + sin(x)'],
    ['(x + 1)/x', '1 + 1/x'],
    ['(1 + i)^2', '2i'],
    ['sum(k, 0, 4, x^k)', 'x^4 + x^3 + x^2 + x + 1']
  ])('%s is %s', (src, out) => expect(show(expand(p(src)))).toBe(out));

  test('a power with a thousand terms does not hang', () => {
    const before = performance.now();
    expect(expand(p('(a + b + c + d)^60'))).toBeDefined();
    expect(performance.now() - before).toBeLessThan(3000);
  });
});

describe('same', () => {
  test.each([
    ['(a + b)^2', 'a^2 + 2a b + b^2'],
    ['sin(x)^2 + cos(x)^2', '1'],
    ['sin(2x)', '2sin(x)cos(x)'],
    ['cos(3x)', '4cos(x)^3 - 3cos(x)'],
    ['sin(a + b)', 'sin(a)cos(b) + cos(a)sin(b)'],
    ['tan(x/2)', 'sin(x)/(1 + cos(x))'],
    ['ln(x y)', 'ln(x) + ln(y)'],
    ['ln(x^2)', '2ln(x)'],
    ['sqrt(x^2)', '|x|'],
    ['4^x', '2^(2x)'],
    ['e^(i x)', 'cos(x) + i sin(x)'],
    ['sum(k, 1, n, k)', 'n(n + 1)/2'],
    ['sum(k, 1, n, k^3)', 'sum(k, 1, n, k)^2'],
    ['sum(k, 0, n, r^k)', '(1 - r^(n + 1))/(1 - r)'],
    ['prod(k, 1, n, k)', 'n!'],
    ['choose(n + 1, k + 1)', 'choose(n, k) + choose(n, k + 1)'],
    ['max(a, b)', '(a + b + |a - b|)/2'],
    ['sigmoid(x)', '1/(1 + e^(-x))'],
    ['cosh(x)^2 - sinh(x)^2', '1'],
    ['1/(sqrt(3) - sqrt(2))', 'sqrt(3) + sqrt(2)'],
    ['f(x) + f(x)', '2f(x)'],
    ['(1, 2) + (3, 4)', '(4, 6)'],
    ['0.5', '1/2'],
    // a minus sign may hide inside a bracket, above or below a line
    ['e^(-(t - s)/c)', 'e^((s - t)/c)'],
    ['e^((a + b)c)', 'e^(a c) e^(b c)'],
    ['sin((x - y)/(-a))', 'sin((y - x)/a)'],
    ['cos((b + 0.5 - x)^3)', 'cos((x - b - 0.5)^3)'],
    ['arctan((x - y)/a)', '-arctan((y - x)/a)']
  ])('%s and %s', (a, b) => {
    expect(same(p(a), p(b))).toBe(true);
    expect(same(p(b), p(a))).toBe(true);
  });

  test.each([
    ['(a + b)^2', 'a^2 + b^2'],
    ['sqrt(x^2)', 'x'],
    ['f(x)', 'f(y)'],
    ['x', 'y'],
    ['ln(x + y)', 'ln(x) + ln(y)'],
    ['1/(a + b)', '1/a + 1/b'],
    // true only for x > 0
    ['arctan(x) + arctan(1/x)', 'pi/2'],
    ['1', '1.0000000001'],
    ['(1, 2)', '(2, 1)']
  ])('not %s and %s', (a, b) => expect(same(p(a), p(b))).toBe(false));
});

describe('names', () => {
  test('free names leave out constants, functions and whatever a sum runs over', () => {
    expect([...freeNames(p('a x + sin(b) + pi e + sum(k, 1, n, k c)'))].sort()).toEqual([
      'a', 'b', 'c', 'n', 'x'
    ]);
    expect([...freeNames(p('int(t, 0, x, t^2) + v_max'))].sort()).toEqual(['v_max', 'x']);
  });

  test('a name is replaced only where it is free', () => {
    expect(show(substitute(p('x^2 + x y'), 'x', num(3)))).toBe('3^2 + 3y');
    expect(show(substitute(p('sum(k, 1, n, k x)'), 'k', num(5)))).toBe('sum(k, 1, n, k x)');
    const caught = substitute(p('sum(k, 1, n, k x)'), 'x', p('k'));
    // the k that was put in is not the k of the sum
    expect(freeNames(caught).has('k')).toBe(true);
  });
});

describe('very large numbers are left as they are, and nobody waits for them', () => {
  test.each([
    ['2^(10^9)', '2^10^9'],
    ['3^60000', '3^60000'],
    ['7^7^7', '7^7^7'],
    ['x^1000000 + x', 'x^1000000 + x'],
    ['tanh(((-9)(9 + 9))^3)', '-tanh(4251528)'],
    ['(x + 1)^1000000/(x + 1)', '(x + 1)^999999']
  ])('%s', (src, out) => {
    const before = performance.now();
    expect(simple(src)).toBe(out);
    expect(performance.now() - before).toBeLessThan(1000);
  });
});

test('anything can be asked, however long it is', () => {
  const deep = `${'('.repeat(300)}x${' + 1)'.repeat(300)}`;
  expect(simple(deep)).toBe('x + 300');
  const wide = Array.from({ length: 400 }, (_, k) => `x^${k}`).join(' + ');
  const before = performance.now();
  expect(simplify(p(wide))).toBeDefined();
  expect(performance.now() - before).toBeLessThan(3000);
});
