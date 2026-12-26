/** Claims about functions that take their time: sums without an end, areas, and digits that get lost. */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { roundingOf } from '../../../src/lib/math/discover/rounding';
import { p } from '../cas/text';
import { Sheet } from './sheet';

/** What the board says about the last of some lines. */
function said(...lines: string[]): string {
  const sheet = new Sheet();
  let id = '';
  for (const line of lines) id = sheet.write(line);
  const { state, problem, parts } = sheet.read(id);
  return parts.at(-1)?.verdict?.say ?? `${state}: ${problem?.message}`;
}

// other tests are running, and what is found must not depend on how many
beforeEach(() => {
  const start = performance.now();
  const now = performance.now.bind(performance);
  vi.spyOn(performance, 'now').mockImplementation(() => start + (now() - start) / 4);
});
afterEach(() => vi.restoreAllMocks());

describe('where they are true', () => {
  test.each([
    ['g(x) = sum_{n=0}^oo x^n', 'g(x) = 1/(1-x)', 'true for −1 < x < 1'],
    // elsewhere one of the two has no value
    ['g(x) = sum_{n=1}^oo (-1)^(n+1) x^n/n', 'g(x) = ln(1+x)', /^true for all [\d ]+ values tried$/],
    ['g(x) = sum_{n=1}^oo cos(n x)/n^2', 'g(x) = pi^2/6 - pi x/2 + x^2/4', 'true for 0 ≤ x ≤ 2π'],
    ['g(x) = prod_{n=1}^oo (1 - x^2/(n^2 pi^2))', 'g(x) = sin(x)/x', /^true for all [\d ]+ values tried$/],
    ['g(x) = int_0^oo t^x e^(-t) dt', 'g(x) = x int_0^oo t^(x-1) e^(-t) dt', 'true for x > 0'],
    ['g(x) = int_0^oo sin(x t)/t dt', 'g(x) = pi/2', 'true for x > 0']
  ])('%s, %s', (define, claim, says) => expect(said(define, claim)).toMatch(says));

  test('next to an end that nobody can get at', () => {
    // so close to 2π the waves of sin(nx) are so long that the sum takes too many terms
    expect(said('g(x) = sum_{n=1}^oo sin(n x)/n', 'g(x) = (pi - x)/2')).toBe('true for about 0 < x < 2π');
  });

  test('with areas', () => {
    expect(said('g(x) = int_0^x e^(sin(t)) dt', 'g(x) > x')).toBe('true for −4.631846 < x < 0 or x > 0');
    const bessel = said('g(x) = 1/pi int_0^pi cos(x sin(t)) dt', 'g(x) = 0');
    expect(bessel).toBe('true for x ≈ −2.404826, x ≈ 2.404826, x ≈ 5.520078 and more');
  });
});

describe('when rounding makes the difference', () => {
  test.each([
    ['arcsin(sin(x)) = x', 'true for −π/2 ≤ x ≤ π/2'],
    ['arccos(cos(x)) = abs(x)', 'true for −π ≤ x ≤ π'],
    ['arcsin(sin(x)) <= x', 'true for x ≥ −π/2'],
    ['x - sin(x) >= 0', 'true for x ≥ 0'],
    ['x - sin(x) = 0', 'true for x = 0'],
    ['1 + max(0,x)^2 = 1', 'true for x ≤ 0'],
    ['abs(sin(x)) = sqrt((1-cos(2x))/2)', /^(always true|true for all [\d ]+ values tried)$/],
    ['sqrt(1 - cos(x)^2) = sin(x)', /^not always: with x = −1 /]
  ])('%s', (claim, says) => expect(said(claim)).toMatch(says));

  test('solutions that repeat are shown as what they are', () => {
    expect(said('1 - cos(x) = 0')).toMatch(/x = −2π, x = 0, x = 2π/);
    expect(said('sin(1/x) = 0')).toBe('true for x = −1/(2π), x = −1/(3π), x = 1/(3π) and more');
  });

  test('how much of it that can be', () => {
    const of = (left: string, right: string) => roundingOf({ left: p(left), right: p(right) }, ['x']);
    const lost = of('(1 + x) - 1', 'x')!;
    // the digits of a tiny x are gone in 1 + x
    expect(lost([1e-9])).toBeGreaterThan(1e-17);
    expect(lost([1e-9])).toBeLessThan(1e-14);
    expect(of('x^2', 'x x')!([1e-9])).toBeLessThan(1e-30);
    // that is only known for what is worked out step by step
    expect(of('int_0^x sin(t) dt', '1 - cos(x)')).toBeUndefined();
  });
});

describe('names that a function has already', () => {
  const note = (line: string): readonly string[] => {
    const sheet = new Sheet();
    const { parts } = sheet.read(sheet.write(line));
    return parts.flatMap((part) => part.notes ?? []);
  };

  test.each([
    'relu(x) = max(0, x)',
    'sigmoid(x) = 1/(1 + e^(-x))',
    'abs(x) = sqrt(x^2)',
    'arcsinh(x) = ln(x + sqrt(x^2 + 1))'
  ])('%s is nothing new', (line) => {
    expect(note(line).join()).toBe(`the same as the built-in ${line.slice(0, line.indexOf('('))}`);
  });

  test.each(['round(x) = floor(x + 1/2)', 'abs(x) = x', 'sigmoid(x) = 1/(1 + e^(-2x))'])('%s is', (line) => {
    expect(note(line).join()).toBe(`replaces the built-in ${line.slice(0, line.indexOf('('))}`);
  });
});
