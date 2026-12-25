import * as fc from 'fast-check';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { speed } from '../../../src/lib/math/eval/code';
import { Sheet } from './sheet';

/**
 * Plain arithmetic is compiled to JavaScript, everything else is walked through. Both have to say
 * the same, to the last bits.
 */

afterEach(() => {
  speed.on = true;
});

/** The answer of a line, worked out both ways. */
function both(lines: readonly string[]): [fast: unknown, slow: unknown] {
  return [true, false].map((on) => {
    speed.on = on;
    const sheet = new Sheet(...lines.slice(0, -1));
    const { state, parts, problem } = sheet.ask(lines.at(-1)!);
    if (state !== 'ok') return `${state}: ${problem?.message}`;
    const { value, family } = parts.at(-1)!;
    return family ? Array.from(family.data as ArrayLike<unknown>) : value;
  }) as [unknown, unknown];
}

function expectSame(fast: unknown, slow: unknown): void {
  if (typeof fast === 'number' && typeof slow === 'number') {
    if (Object.is(fast, slow) || (Number.isNaN(fast) && Number.isNaN(slow))) return;
    expect(Math.abs(fast - slow)).toBeLessThanOrEqual(1e-13 * Math.max(1, Math.abs(slow)));
  } else if (Array.isArray(fast) && Array.isArray(slow)) {
    expect(fast).toHaveLength(slow.length);
    fast.forEach((x, k) => expectSame(x, slow[k]));
  } else expect(fast).toEqual(slow);
}

const RUNS = ['x = 0 -> 3', 'dx = 0.25'];

describe('compiled and walked through give the same', () => {
  test.each([
    [[...RUNS, 'x^2 dx']],
    [[...RUNS, 'sum x^2 dx']],
    [[...RUNS, 'f(x) = x(8 - x)', 'sum f(x) dx']],
    [[...RUNS, 'f(x) = x (8 - x)^2', 'sum f(x) dx']],
    [[...RUNS, 'f(t) = t^2 (3 - t)! + f_1(t)^2', 'f_1(t) = t (t)^3', 'f(x) dx']],
    [[...RUNS, 'f(x) = x(8 - x)', 'df']],
    [[...RUNS, 'f(x) = x(8 - x)', 'df/dx']],
    [[...RUNS, 'f(x) = x(8 - x)', 'ddf']],
    [[...RUNS, 'f(x) = x(8 - x)', "f'(x) dx"]],
    [[...RUNS, 'y = 0 -> 1', 'dy = 0.5', 'sum x y dx dy']],
    [[...RUNS, 'y = 0 -> 1', 'dy = 0.5', 'sum_x x y dx']],
    [[...RUNS, 'y = 0 -> 1', 'dy = 0.5', 'sum_{x < y} dx dy']],
    [[...RUNS, 'sum_{1 <= x < 2} x dx']],
    [[...RUNS, 's(T) = sum_{x < T} x^2 dx', 's(2)']],
    [[...RUNS, 's(T) = sum_{x < T} x^2 dx', 's(x)']],
    [[...RUNS, 's(T) = sum_{x < T} x^2 dx', 's(x) dx']],
    [[...RUNS, 'cumsum(x dx)']],
    [[...RUNS, 'diff(x^2)']],
    [[...RUNS, 'mean(sin x)']],
    [[...RUNS, 'max(x (2 - x))']],
    [[...RUNS, 'f(x) = {x < 1: x^2, x < 2: 1, 3 - x}', 'sum f(x) dx']],
    [[...RUNS, 'g(x) = x^2 {x > 1}', 'g(x)']],
    [[...RUNS, 'sum_{n=0}^{8} (-1)^n x^(2n+1)/(2n+1)!']],
    [['a = 3', 'sum_{n=1}^{10} n^a']],
    [['A(T) = sum_{n=1}^{T} 1/n', 'A(10) - A(5)']],
    [['n = 1 -> 20', 'sum_{k=1}^{n} k']],
    [['x_0 = 1', 'x_{n+1} = 1 + 1/x_n', 'n = 0 -> 12', 'x_n']],
    [['a_n = 1/n^2', 'sum_{n=1}^{40} a_n']],
    [['f(n) = {n < 2: 1, n f(n - 1)}', 'f(6)']],
    [['s = x^2 + y^2', 'x = 3', 'y = 4', 'dx = -0.02', 'dy = -0.01', 'ds']],
    [['f(x, y) = x^2 y', 'x = 2', 'y = 3', 'dx = 0.1', 'df']],
    [['T = 0 -> 2', 'dT = 0.5', 't = 0 -> 2', 'dt = 0.125', 's(T) = sum_{t<T} t dt', 'ds/dT']]
  ])('%j', (lines) => {
    const [fast, slow] = both(lines);
    expect(typeof fast).not.toBe('string');
    expectSame(fast, slow);
  });

  const number = fc.constantFrom('0', '1', '2', '3', '0.5', '7', 'a', 'pi');
  const { expr } = fc.letrec<{ expr: string }>((tie) => ({
    expr: fc.oneof(
      { maxDepth: 4, withCrossShrink: true },
      number,
      fc.constantFrom('x', 'x', 'dx', 'y'),
      fc
        .tuple(tie('expr'), fc.constantFrom('+', '-', '*', '/', '^'), tie('expr'))
        .map(([l, op, r]) => `((${l}) ${op} (${r}))`),
      tie('expr').map((e) => `(-(${e}))`),
      fc.tuple(fc.constantFrom('sin', 'cos', 'exp', 'abs', 'sqrt', 'f', 'g', 'floor'), tie('expr')).map(([f, e]) => `${f}(${e})`),
      fc
        .tuple(fc.constantFrom('x', 'a', 'y', 'x^2', 'f', 'f^2', 'g'), tie('expr'), fc.constantFrom('', '^2', '^3'))
        .map(([before, e, power]) => `(${before} (${e})${power})`),
      tie('expr').map((e) => `{x < 1: ${e}, 2}`),
      tie('expr').map((e) => `(sum_x (${e}) dx)`),
      tie('expr').map((e) => `(sum_{k=1}^{3} k (${e}))`),
      fc.tuple(tie('expr'), tie('expr')).map(([l, r]) => `max(${l}, ${r})`)
    )
  }));

  test('for whatever somebody could write', async () => {
    const quiet = vi.spyOn(console, 'error');
    await fc.assert(
      fc.property(expr, (e) => {
        const lines = ['x = 0 -> 1.5', 'dx = 0.5', 'a = 2', 'y = 0.75', 'f(x) = a x + 1', 'g(u) = u (u - 1)^2', e];
        const [fast, slow] = both(lines);
        expectSame(fast, slow);
        // a mistake in the compiled text is caught and worked around, and must not happen
        expect(quiet).not.toHaveBeenCalled();
      }),
      { numRuns: 400 }
    );
  });
});

describe('fast enough to follow a finger', () => {
  test('300 000 pieces', () => {
    const sheet = new Sheet('x = 0 -> 3', 'dx = 0.00001', 'f(x) = x^2 sin(x) + 1', 'sum f(x) dx');
    sheet.read('line3');
    const times: number[] = [];
    for (let k = 2; k <= 12; k++) {
      const start = performance.now();
      sheet.rewrite('line2', `f(x) = x^2 sin(x) + ${k}`);
      sheet.read('line3');
      times.push(performance.now() - start);
    }
    // about 30 on its own; the slow ones are about what else the computer is doing
    expect(Math.min(...times)).toBeLessThan(120);
  });
});
