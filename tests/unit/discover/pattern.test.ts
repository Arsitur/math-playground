import { describe, expect, test } from 'vitest';
import { pattern } from '../../../src/lib/math/discover';
import { randomFrom } from '../../../src/lib/math/cas/sample';

type Rule = (n: number) => number;

const values = (rule: Rule, from: number, count: number): number[] =>
  Array.from({ length: count }, (_, i) => rule(from + i));
const factorial: Rule = (n) => (n <= 1 ? 1 : n * factorial(n - 1));
const added = (rule: Rule): Rule => (n) => values(rule, 1, n).reduce((a, b) => a + b, 0);

describe('pattern', () => {
  test.each<[string, Rule, number, number, string]>([
    ['n', (n) => n, 1, 3, 'n'],
    ['2n − 1', (n) => 2 * n - 1, 1, 6, '2 n - 1'],
    ['10 − 3n', (n) => 10 - 3 * n, 1, 5, '10 - 3 n'],
    ['0.7n − 0.2', (n) => (7 * n - 2) / 10, 1, 4, '0.7 n - 0.2'],
    ['n²', (n) => n * n, 1, 5, 'n^{2}'],
    ['n² + 1', (n) => n * n + 1, 1, 5, 'n^{2} + 1'],
    ['(n+1)²', (n) => (n + 1) ** 2, 0, 5, '\\left(n + 1\\right)^{2}'],
    ['n(n+1)/2', added((k) => k), 1, 5, '\\frac{n \\left(n + 1\\right)}{2}'],
    [
      'n(n+1)(2n+1)/6',
      added((k) => k * k),
      1,
      6,
      '\\frac{n \\left(n + 1\\right) \\left(2 n + 1\\right)}{6}'
    ],
    ['100n²/3', (n) => (100 * n * n) / 3, 1, 6, '\\frac{100 n^{2}}{3}'],
    ['2ⁿ', (n) => 2 ** n, 0, 5, '2^{n}'],
    ['2^(n−1)', (n) => 2 ** (n - 1), 1, 5, '2^{n - 1}'],
    ['3·2ⁿ', (n) => 3 * 2 ** n, 0, 5, '3 \\cdot 2^{n}'],
    ['2ⁿ − 1', (n) => 2 ** n - 1, 1, 5, '2^{n} - 1'],
    ['1 − 1/2ⁿ', (n) => 1 - 2 ** -n, 1, 5, '1 - \\frac{1}{2^{n}}'],
    ['(−2)ⁿ', (n) => (-2) ** n, 0, 6, '\\left(-2\\right)^{n}'],
    ['1000·1.05ⁿ', (n) => 1000 * 1.05 ** n, 0, 7, '1000 \\cdot 1.05^{n}'],
    ['n!', factorial, 1, 6, 'n!'],
    ['1/n!', (n) => 1 / factorial(n), 0, 8, '\\frac{1}{n!}'],
    ['2ⁿ/n!', (n) => 2 ** n / factorial(n), 0, 8, '\\frac{2^{n}}{n!}'],
    ['1/n', (n) => 1 / n, 1, 6, '\\frac{1}{n}'],
    ['n/(n+1)', added((k) => 1 / (k * (k + 1))), 1, 8, '\\frac{n}{n + 1}'],
    ['n·2ⁿ', (n) => n * 2 ** n, 1, 7, 'n \\cdot 2^{n}'],
    ['(−1)ⁿ/(2n+1)', (n) => (-1) ** n / (2 * n + 1), 0, 7, '\\frac{\\left(-1\\right)^{n}}{2 n + 1}'],
    ['π n²', (n) => Math.PI * n * n, 1, 5, '\\pi n^{2}'],
    ['√n', Math.sqrt, 1, 6, '\\sqrt{n}'],
    ['ln n', Math.log, 1, 6, '\\ln n'],
    ['e^(−n)', (n) => Math.exp(-n), 0, 6, 'e^{-n}']
  ])('%s', (text, rule, from, count, latex) => {
    expect(pattern(values(rule, from, count), from, 'n')).toEqual({ text, latex });
  });

  test.each([
    [[1, 1, 2, 3, 5, 8], 'each is the sum of the two before', 'a_{n} = a_{n-1} + a_{n-2}'],
    [
      [0, 1, 2, 5, 12, 29, 70],
      'each is twice the one before plus the one before that',
      'a_{n} = 2 a_{n-1} + a_{n-2}'
    ],
    [
      [0, 0, 1, 1, 2, 4, 7, 13, 24],
      'each is the sum of the three before',
      'a_{n} = a_{n-1} + a_{n-2} + a_{n-3}'
    ],
    [[2, 3, 5, 7, 11, 13, 17], 'the prime numbers', '\\text{the prime numbers}'],
    [[1, 2, 6, 20, 70, 252], '(2n choose n)', '\\binom{2n}{n}']
  ])('%j: %s', (list, text, latex) => {
    expect(pattern(list, 0, 'n')).toEqual({ text, latex });
  });

  test('the harmonic numbers are recognised as a sum', () => {
    const hint = pattern(values(added((k) => 1 / k), 1, 8), 1, 'n');
    expect(hint?.text).toBe('1/k added up for k = 1 to n');
    expect(hint?.latex).toBe('\\sum_{k=1}^{n} \\frac{1}{k}');
  });

  test('it speaks of the index in use, and of where that starts', () => {
    expect(pattern([1, 3, 7, 15, 31], 1, 'k')?.text).toBe('2ᵏ − 1');
    expect(pattern([1, 3, 7, 15, 31], 0, 'n')?.text).toBe('2^(n+1) − 1');
    expect(pattern([1, 4, 9, 16, 25], 0, 'n')?.text).toBe('(n+1)²');
  });

  test('rounding noise and a thousand values are no obstacle', () => {
    const noisy = values((n) => ((n * (n + 1)) / 2) * (1 + 1e-13 * Math.sin(7 * n)), 1, 10);
    expect(pattern(noisy, 1, 'n')?.text).toBe('n(n+1)/2');
    expect(pattern(values((n) => (n * (n + 1)) / 2, 1, 1000), 1, 'n')?.text).toBe('n(n+1)/2');
  });

  test.each([
    ['too few to tell', [1, 2]],
    ['three numbers with a parabola through them', [3, 1, 4]],
    ['all the same', [5, 5, 5, 5]],
    ['the digits of pi', [3, 1, 4, 1, 5, 9, 2, 6]],
    ['squares, except for the last', [1, 4, 9, 16, 25, 36, 49, 64, 81, 101]],
    ['something undefined among them', [1, 2, NaN, 4, 5]]
  ])('%s: nothing is claimed', (_, list) => expect(pattern(list, 1, 'n')).toBeNull());

  test('random numbers hardly ever have a rule', () => {
    const next = randomFrom('pattern');
    const seen: string[] = [];
    for (let i = 0; i < 1500; i++) {
      const shift = i % 2 ? 10 : 0;
      const list = Array.from({ length: 5 + (i % 4) }, () => Math.floor(20 * next()) - shift);
      const hint = pattern(list, 1, 'n');
      if (hint) seen.push(`${list.join(' ')}: ${hint.text}`);
    }
    expect(seen.length, seen.join('; ')).toBeLessThanOrEqual(3);
    for (let i = 0; i < 200; i++) {
      expect(pattern(Array.from({ length: 5 }, () => 10 * next()), 1, 'n')).toBeNull();
    }
  });
});
