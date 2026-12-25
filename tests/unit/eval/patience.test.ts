import { describe, expect, test } from 'vitest';
import { TooLong } from '../../../src/lib/math/clock';
import { answerTo } from './answers';
import { Sheet } from './sheet';

/** Nothing that somebody can write takes longer than anybody would wait. */

const LONGEST = 6000;

function quickly<T>(run: () => T): T {
  const start = performance.now();
  const result = run();
  expect(performance.now() - start).toBeLessThan(LONGEST);
  return result;
}

describe('slopes of areas of slopes', () => {
  // found among 80 000 random boards: each of them took from half a minute to forever
  const A = 'a = 2';
  test.each([
    [['q = (3)/((x)^2 + 1)', A, 'f(x) = (((a (x)))|_{t=0}^{(a + (2))})', 'g(t) = (df/dx(x))', '(sin(x))*((dg/dt(x)))']],
    [['q = (x)/((a)^2 + 1)', A, 'f(x) = ((d/dx ((3 + (0))))|_{x=a})*(a)', 'g(t) = (t)*((3)/((q)^2 + 1))', '((d/du (x))|_{u=a})*((int_{0}^{1} ((df/dx(q))) dt))']],
    [['q = cos(3)', A, 'f(x) = (∂/∂t ((x + (3))))|_{t=x}', 'g(t) = (df/dx(q))', '((a (q)^2))*((df/dx((x)*(0))))']],
    [['q = x', A, 'f(x) = ((cos(x))|_{x=0}^{q})', 'g(t) = q', '((int_{0}^{2} ((dg/dt((q)*(3)))) dt) - ((x)*(a)))']],
    [['q = (x + (x))', A, 'f(x) = x', 'g(t) = (df/dx(t))', '((dg/dt((x + (0)))))*((int_{0}^{3} (q) dt))']],
    [['q = sin(a)', A, 'f(x) = (int_{0}^{0} (sin(q)) du)', 'g(t) = (x - (sin(2)))', "((∂/∂x (a))|_{x=q})*((∂/∂u (g'((u - (1)))))|_{u=x})"]],
    [['q = sin(3)', A, 'f(x) = ((d/du ((x - (a))))|_{u=(x + (3))} + ((((x (1)^2))|_{x=0}^{(a - (2))})))', 'g(t) = x', '((df/dx(x)))*((int_{0}^{1} ((x + (2))) dx))']],
    [['q = (x)/((3)^2 + 1)', A, 'f(x) = ((d/dx (x)))/(((int_{0}^{(a + (3))} ((u (a))) du))^2 + 1)', 'g(t) = x', '((int_{0}^{(a)*(1)} ((x (a))) dx))*((∂/∂u (f((u + (1)))))|_{u=x})']]
  ])('%j', (lines) => {
    const sheet = new Sheet(...lines.slice(0, -1));
    const { state, problem } = quickly(() => sheet.ask(lines.at(-1)!));
    expect([state, problem?.message]).toEqual(['open', 'x has no value yet.']);
  });
});

describe('more than anybody would wait for', () => {
  const r = String.raw;
  test('says so, and says nothing wrong', () => {
    const answer = quickly(() => answerTo(r`\int_0^1\int_0^1\int_0^1\int_0^1\sin(\frac{1}{x+y+z+w})dxdydzdw`));
    expect(answer).toBe(`error: ${new TooLong().message}`);
  });

  test('and the others go on', () => {
    const sheet = new Sheet();
    const slow = sheet.tex(r`\int_0^1\int_0^1\int_0^1\int_0^1\sin(\frac{1}{x+y+z+w})dxdydzdw`);
    quickly(() => sheet.read(slow));
    expect(sheet.read(sheet.tex(r`\int_0^1x^2dx`)).parts[0].exact).toBe(r`\frac{1}{3}`);
  });
});
