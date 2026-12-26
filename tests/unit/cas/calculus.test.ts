import { describe, expect, test } from 'vitest';
import type { Node } from '../../../src/lib/math/ast';
import { antiderivative, differentiate, explain, taylor } from '../../../src/lib/math/cas';
import { expectSame, expectSlope } from './check';
import { p, show } from './text';
import { valueAt } from './value';

const slope = (src: string, v = 'x'): string => show(differentiate(p(src), v));
const area = (src: string, v = 'x'): string | null => {
  const f = antiderivative(p(src), v);
  return f && show(f);
};

describe('differentiate', () => {
  test.each([
    ['5', '0'],
    ['a', '0'],
    ['x^2', '2x'],
    ['x^3', '3x^2'],
    ['x^3/3', 'x^2'],
    ['2x + 1', '2'],
    ['x(8 - x)', '8 - 2x'],
    ['0.5x', '0.5'],
    ['x^2.5', '2.5x^1.5'],
    ['a x^2 + b x + c', '2a x + b'],
    ['x^n', 'n x^(n - 1)'],
    ['1/x', '-1/x^2'],
    ['1/x^2', '-2/x^3'],
    ['sqrt(x)', '1/(2sqrt(x))'],
    ['x^(1/3)', '1/(3x^(2/3))'],
    ['(x^2 + 1)^3', '6x (x^2 + 1)^2'],
    ['(3x + 1)^5', '15(3x + 1)^4'],
    ['(x - 1)(x - 2)(x - 3)', '3x^2 - 12x + 11'],
    ['x/(x^2 + 1)', '(1 - x^2)/(x^2 + 1)^2'],
    ['(x + 1)/(x - 1)', '-2/(x - 1)^2'],
    ['sqrt(1 - x^2)', '-x/sqrt(1 - x^2)'],
    ['sin(x)', 'cos(x)'],
    ['tan(x)', '1/cos(x)^2'],
    ['sin(x)^2', '2sin(x) cos(x)'],
    ['x^2 cos(x)', '2x cos(x) - x^2 sin(x)'],
    ['sin(x)/x', '(x cos(x) - sin(x))/x^2'],
    ['sin(a x + b)', 'a cos(a x + b)'],
    ['arcsin(x)', '1/sqrt(1 - x^2)'],
    ['arctan(x)', '1/(x^2 + 1)'],
    ['e^(2x)', '2e^(2x)'],
    ['e^(-x^2)', '-2x e^(-x^2)'],
    ['2^x', '2^x ln(2)'],
    ['x^x', 'x^x (1 + ln(x))'],
    ['ln(x)', '1/x'],
    ['x ln(x) - x', 'ln(x)'],
    ['log(x)', '1/(x ln(10))'],
    ['tanh(x)', '1 - tanh(x)^2'],
    ['sigmoid(x)', 'sigmoid(x) (1 - sigmoid(x))'],
    ['relu(x)', 'step(x)'],
    ['|x|', 'x/|x|'],
    ['x |x|', '2 |x|'],
    ['sqrt(|x|)', 'sqrt(|x|)/(2x)'],
    ['x sqrt(|x|)', '3sqrt(|x|)/2'],
    ['floor(x)', '0'],
    ['cases(x < 0, -x, x)', '{x < 0: -1, 1}'],
    ['when(x^2, x > 0)', '2x {x > 0}'],
    ['sum(k, 1, n, x^k)', 'sum(k, 1, n, k x^(k - 1))'],
    ['int(t, 0, x, t^2)', 'x^2'],
    ['e^(i x)', 'i e^(i x)'],
    ['(x, x^2)', '(1, 2x)'],
    ['f(x)', "f'(x)"],
    ['f(g(x))', "f'(g(x)) g'(x)"],
    ['f(x) g(x)', "f'(x) g(x) + f(x) g'(x)"],
    // what has no slope by a formula stays a question
    ['x!', 'd(x, x!)'],
    ['gcd(x, 2)', 'd(x, gcd(x, 2))']
  ])('the slope of %s is %s', (src, out) => expect(slope(src)).toBe(out));

  test.each([
    ['4t^2 - t^3/3', '8t - t^2'],
    ['g t^2/2', 'g t'],
    ['sin(omega t + phi)', 'omega cos(omega t + phi)']
  ])('in t, the slope of %s is %s', (src, out) => expect(slope(src, 't')).toBe(out));

  test.each([
    'sqrt(x)', 'cbrt(x)', 'root(x, 5)', 'exp(x)', 'ln(x)', 'log(x)', 'log(x, 2)', 'log(3, x)', 'abs(x)',
    'sin(x)', 'cos(x)', 'tan(x)', 'cot(x)', 'sec(x)', 'csc(x)', 'arcsin(x)', 'arccos(x)', 'arctan(x)',
    'arctan(x, y)', 'arctan(y, x)', 'sinh(x)', 'cosh(x)', 'tanh(x)', 'coth(x)', 'sech(x)', 'csch(x)',
    'arcsinh(x)', 'arccosh(x)',
    'arctanh(x)', 'erf(x)', 'gauss(x)', 'gauss(x, y, 2)', 'gauss(1, x, 2)', 'gausscdf(x)', 'relu(x)',
    'sigmoid(x)', 'softplus(x)', 'gelu(x)', 'step(x)', 'sign(x)', 'clamp(x, -1, 1)', 'min(x, 1)',
    'max(x, y, 0.5)',
    'x^x', 'x^(sin(x))', '(x^2 + 1)^(x/2)', 'e^(e^(x/3))', 'ln(ln(x + 3))', 'sqrt(x + sqrt(x))',
    '|x^2 - 2|', '|x|^(3/2)', '1/sqrt(|x|)', '1/(x + sqrt(|x|))', '1/(1 + e^(-3x))',
    'sin(cos(sin(x)))', '(x^3 - y)/(x^2 + y^2)', 'x y e^(x y)',
    'sum(k, 1, 6, sin(k x)/k)', 'prod(k, 1, 4, x + k)', 'int(t, 0, x, sin(t) t)',
    'int(t, x, x^2, e^(-t))', 'int(t, 0, 2, sin(x t))', 'cases(x < 0, x^2, x < 1, sin(x), 2x)'
  ])('the slope of %s holds up against nudging x', (src) => {
    expectSlope(p(src), differentiate(p(src), 'x'), 'x');
  });
});

describe('antiderivative', () => {
  test.each([
    ['3', '3x'],
    ['x^2', 'x^3/3'],
    ['x^n', 'x^(n + 1)/(n + 1)'],
    ['x(8 - x)', '4x^2 - x^3/3'],
    ['x^3 - 2x + 1', 'x^4/4 - x^2 + x'],
    ['a x^2 + b x + c', 'a x^3/3 + b x^2/2 + c x'],
    ['0.5x', '0.25x^2'],
    ['(2x + 1)^5', '(2x + 1)^6/12'],
    ['1/x', 'ln(|x|)'],
    ['1/x^2', '-1/x'],
    ['1/(3x + 2)', 'ln(|3x + 2|)/3'],
    ['sqrt(x)', '2x^(3/2)/3'],
    ['e^(a x)', 'e^(a x)/a'],
    ['2^x', '2^x/ln(2)'],
    ['sin(x)', '-cos(x)'],
    ['cos(3x + 1)', 'sin(3x + 1)/3'],
    ['tan(x)', '-ln(|cos(x)|)'],
    ['1/cos(x)^2', 'tan(x)'],
    ['sin(x)^2', 'x/2 - sin(2x)/4'],
    ['tan(x)^2', 'tan(x) - x'],
    ['ln(x)', 'x ln(x) - x'],
    ['|x|', 'x |x|/2'],
    ['x e^x', '(x - 1) e^x'],
    ['x sin(x)', 'sin(x) - x cos(x)'],
    ['x ln(x)', 'x^2 ln(x)/2 - x^2/4'],
    ['e^x sin(x)', 'e^x (sin(x) - cos(x))/2'],
    ['2x cos(x^2)', 'sin(x^2)'],
    ['x/(x^2 + 1)', 'ln(x^2 + 1)/2'],
    ['ln(x)/x', 'ln(x)^2/2'],
    ['sin(x)cos(x)', 'sin(x)^2/2'],
    ['1/(x^2 + 1)', 'arctan(x)'],
    ['1/(x^2 + a^2)', 'arctan(x/a)/a'],
    ['1/(x^2 - 1)', 'ln(|(x - 1)/(x + 1)|)/2'],
    ['1/sqrt(1 - x^2)', 'arcsin(x)'],
    ['sqrt(1 - x^2)', '(x sqrt(1 - x^2) + arcsin(x))/2'],
    ['x^x (1 + ln(x))', 'x^x'],
    ["f'(x)", 'f(x)'],
    ["f'(x^2) x", 'f(x^2)/2'],
    ['(x, x^2)', '(x^2/2, x^3/3)']
  ])('of %s is %s', (src, out) => expect(area(src)).toBe(out));

  test.each([
    'x^3 e^(-2x)', 'x^2 cos(x)', 'x cos(2x)', 'x^2 ln(x)', 'ln(x)^2', 'ln(x)/x^2', 'e^(2x)cos(3x)',
    'x e^x sin(x)', 'x arctan(x)', 'x sinh(x)', 'ln(x^2 + 1)', 'x^2 arctan(x)', 'sqrt(x)ln(x)',
    'x sqrt(x^2 + 1)', 'sin(x)^2 cos(x)', '1/(x ln(x))', 'e^x/(1 + e^x)', '1/(1 + e^x)',
    'x^2 sqrt(x^3 + 1)', 'cos(ln(x))/x', 'e^(sqrt(x))/sqrt(x)', 'x^3/(x^2 + 1)^2', 'e^(e^x)e^x',
    'x^5 e^(x^3)', 'sin(x)^3', 'cos(x)^4', 'sin(x)^2 cos(x)^2', 'tan(x)^3', '1/cos(x)', '1/sin(x)',
    'sin(2x)cos(3x)', '1/(1 + cos(x))', '1/(2 + sin(x))', '1/cos(x)^3', 'x sin(x)^2', 'cos(x)/sin(x)',
    'x/(x^2 + x + 1)', '1/(x(x + 1))', '1/((x - 1)(x - 2)(x - 3))', '1/(x^3 + 1)', '1/(x^2 + 1)^2',
    '(3x + 5)/(x^2 - 4x + 4)', '1/(x^4 + 1)', '1/(x^2 - 2)', '1/((x - a)(x - b))', 'x^4/(1 + x^2)',
    'sqrt(4 - x^2)', '1/sqrt(x^2 + 1)', 'sqrt(x^2 - 1)', 'x^2 sqrt(1 - x^2)', 'x sqrt(x + 1)',
    'sqrt(x)/(x + 1)', '1/(1 + sqrt(x))', 'e^(sqrt(x))', 'sqrt(2x - x^2)', '1/(x sqrt(x^2 - 1))',
    '1/(x^2 + 1)^(3/2)', '1/sqrt(4 - 9x^2)', 'arctan(sqrt(x))', 'sin(ln(x))', 'x^2 e^(-x^2)',
    'e^(-x^2/2)', 'tan(x)^4', '2^x x', '|x - 2|', 'relu(x)', 'sigmoid(x)', 'x^2/(x + 1)',
    'x^2 e^x/(x + 2)^2', 'max(x, 0) + min(x, 1)', '1/(a + b x)^2', 'x e^(a x)'
  ])('of %s is found, and its slope is what was asked for', (src) => {
    const f = antiderivative(p(src), 'x');
    expect(f, `antiderivative of ${src}`).not.toBeNull();
    expectSlope(f!, p(src), 'x', { within: 1e-6 });
  });

  test.each([
    'sin(x)/x', 'e^x/x', 'x^x', 'e^(x^2)', '1/ln(x)', 'sqrt(1 + x^4)', 'f(x)', 'f(x)g(x)', 'x tan(x)',
    '|x^2 - 1|', 'x!'
  ])('of %s has no formula here, and that is said', (src) => expect(area(src)).toBeNull());

  // a slope says nothing about a jump, so here the area itself is measured
  test.each([
    'sign(x - 1)', 'step(x - 1)', 'relu(x - 2)', '|x - 1|', 'x |x|', '|x| + |x - 1|', 'max(x, 1)',
    'min(x, 0)', 'floor(x)', 'ceil(x)', 'round(x)', 'x - floor(x)', '|x - a|', '|a x + b|'
  ])('of %s is right across the corners and jumps', (src) => {
    const [curve, sum] = [p(src), antiderivative(p(src), 'x')];
    expect(sum).not.toBeNull();
    if (!sum) return;
    for (const [from, to] of [[-2.3, 1.9], [-0.4, 2.6], [0.2, 1.7]]) {
      const at = (n: Node, x: number): number => valueAt(n, { a: 0.7, b: 0.4, x });
      const dx = (to - from) / 6000;
      let measured = 0;
      for (let i = 0; i < 6000; i++) measured += at(curve, from + (i + 0.5) * dx) * dx;
      expect(at(sum, to) - at(sum, from), `${from} to ${to}`).toBeCloseTo(measured, 2);
    }
  });

  test.each(['x step(x - 1)', 'e^x sign(x)'])(
    'the formula at hand for %s jumps where the area does not, so none is given',
    (src) => expect(area(src)).toBeNull()
  );

  test('a formula that is all rounding when it is worked out is no answer', () => {
    // 20! cancels against terms as large: by the formula, the area from 1 to 1.5 would be -1024
    expect(area('x^20 e^x')).toBeNull();
    expect(area('x^4 e^x')).not.toBeNull();
  });
});

test('numbers too large for the usual ways are no reason to stop', () => {
  // the common part of the two halves has numbers that are too long to look for
  const quotient = p('(7^2 + (x^3)^(-2) exp(0.1^3))/(-(tanh(8) - x^4) - (-b))');
  expectSlope(quotient, differentiate(quotient, 'x'), 'x');
  // the same sum with and without a root over it
  const both = p('(x + 1)^20 + sqrt(x + 1)');
  expectSlope(both, differentiate(both, 'x'), 'x', { within: 1e-5 });
});

describe('taylor', () => {
  test.each([
    ['e^x', '0', 4, '1 + x + x^2/2 + x^3/6 + x^4/24'],
    ['e^x', '0', 0, '1'],
    ['cos(x)', '0', 4, '1 - x^2/2 + x^4/24'],
    ['sin(x)', '0', 5, 'x - x^3/6 + x^5/120'],
    ['1/(1 - x)', '0', 4, '1 + x + x^2 + x^3 + x^4'],
    ['ln(x)', '1', 3, 'x - 1 - (x - 1)^2/2 + (x - 1)^3/3'],
    ['sqrt(x)', '4', 2, '2 + (x - 4)/4 - (x - 4)^2/64'],
    ['sin(x)', 'a', 2, 'sin(a) + (x - a) cos(a) - (x - a)^2 sin(a)/2'],
    ['f(x)', 'a', 2, "f(a) + (x - a) f'(a) + (x - a)^2 f''(a)/2"],
    ['cos(x)', 'pi', 2, '-1 + (x - pi)^2/2'],
    ['5', '0', 3, '5']
  ])('%s around %s to order %d', (src, at, order, out) => {
    expect(show(taylor(p(src), 'x', p(at), order)!)).toBe(out);
  });

  test.each([
    ['tan(x)', '0', 7],
    ['arctan(x)', '0', 7],
    ['e^(sin(x))', '0', 5],
    ['x/(e^x - 1)', '0', 6],
    ['sqrt(1 + x)', '0', 5],
    ['x^x', '1', 4]
  ])('%s around %s to order %d stays close nearby', (src, at, order) => {
    const near = [-0.02, -0.01, 0.01, 0.02].map((h) => ({ x: Number(at) + h }));
    expectSame(p(src), taylor(p(src), 'x', p(at), order)!, { at: near, within: 1e-8, least: 4 });
  });

  test('there is none where the function breaks', () => {
    expect(taylor(p('1/x'), 'x', p('0'), 3)).toBeNull();
    expect(taylor(p('|x|'), 'x', p('0'), 2)).toBeNull();
  });
});

describe('explain', () => {
  const rules = (src: string): string[] => explain(p(src), 'x').map((s) => s.rule);

  test('the product rule in its own words, then the pieces, then the result', () => {
    const steps = explain(p('x^2 sin(x)'), 'x');
    expect(steps.map((s) => s.rule)).toEqual(['product rule', 'power rule', 'sine', 'put together']);
    expect(steps[0].say).toMatch(/^Left d right plus right d left/);
    expect(show(steps[0].to)).toBe('x^2 d(x, sin(x)) + sin(x) d(x, x^2)');
    expect(show(steps.at(-1)!.to)).toBe('x^2 cos(x) + 2x sin(x)');
  });

  test('the chain rule speaks of the outside and the inside', () => {
    const [chain] = explain(p('sin(x^2)'), 'x');
    expect(chain.rule).toBe('chain rule');
    expect(chain.say).toMatch(/^Derivative of the outside, times the nudge of the inside\./);
  });

  test.each([
    ['x^2', ['power rule']],
    ['3x^2 + 2x + 1', ['sum rule', 'constant factor', 'power rule', 'put together']],
    ['1/x', ['reciprocal rule']],
    ['sqrt(x)', ['square root']],
    ['2^x', ['exponential']],
    ['x^x', ['moving base and exponent', 'product rule', 'logarithm', 'put together']],
    ['sin(x)/x', ['quotient rule', 'sine', 'put together']]
  ])('%s takes %j', (src, out) => expect(rules(src)).toEqual(out));

  test.each([
    '5', 'x', '7x', 'x(8 - x)', 'f(g(x))', '|x|', 'e^(-x)', 'int(t, 0, x, t^2)', 'x e^x sin(x)',
    'cases(x < 0, -x, x)', 'sum(k, 1, 5, x^k)', '(x, x^2)', 'x!'
  ])('the last step for %s ends at the slope, and every step says something', (src) => {
    const steps = explain(p(src), 'x');
    expect(steps.length).toBeGreaterThan(0);
    expect(show(steps.at(-1)!.to)).toBe(slope(src));
    for (const { rule, say } of steps) {
      expect(rule).not.toBe('');
      expect(say).toMatch(/[.!]$/);
    }
  });
});
