import { describe as suite, expect, test } from 'vitest';
import { answerTo } from './answers';
import { Sheet } from './sheet';

const r = String.raw;

suite('areas inside each other', () => {
  test.each([
    [r`\int_0^1\int_0^1xydxdy`, '0.25'],
    [r`\int_0^1\int_0^y\frac{1}{\sqrt{x+y}}dxdy`, r`0.5522847 = \frac{4\sqrt{2}-4}{3}`],
    [r`\int_{-\infty}^\infty\int_{-\infty}^\infty e^{-x^2-y^2}dxdy`, r`3.141593 = \pi`],
    [r`\int_0^{2\pi}\int_0^\pi\int_0^1r^2\sin\phi drd\phi d\theta`, r`4.18879 = \frac{4\pi}{3}`],
    [r`\int_0^1\int_0^1\frac{1}{x-y}dxdy`, 'undefined'],
    // one by one: every entry of a vector is an area of its own
    [r`\int_0^1\int_0^1(xy,x+y)dxdy`, '(0.25, 1)'],
    // more than one of them in the same place
    [r`\int_0^1\left(\int_0^1\sin(xy)dx\right)^2dy`, '0.07543119'],
    [r`\int_0^1\left(\int_0^ye^{-x^2}dx\cdot\int_0^1\cos(xy)dx\right)dy`, '0.3977052'],
    // and with a name in between
    [r`f(x,y)=\sin(xy)@g(y)=\int_0^1f(x,y)dx@\int_0^1g(y)dy`, '0.2398117'],
    [r`P(a)=\int_0^\infty e^{-ax}dx@\int_1^2P(a)da`, r`0.6931472 = \ln\left(2\right)`]
  ])('%s', (typed, said) => {
    expect(answerTo(typed)).toBe(said);
  });

  test('one for every value of something that runs', () => {
    const sheet = new Sheet('a = 9', 'x = 0 -> 0.9', 'dx = 0.03', 'F = int_0^x int_0^t sin(a s t) ds dt');
    const { family } = sheet.part('F');
    expect(family?.dims).toEqual([30]);
    // the second one is so small that sin(a s t) is hardly anything else than a s t
    const [first, second] = family!.data as Float64Array;
    expect(first).toBe(0);
    expect(second / ((9 * 0.03 ** 4) / 8)).toBeCloseTo(1, 5);
  });

  test('what was remembered about one is not taken for another one', () => {
    const sheet = new Sheet('c = 2', 'g(t) = int_0^1 cos(c t x) dx', 'A = int_0^1 g(t) dt');
    // Si(c)/c
    expect(sheet.number('A')).toBeCloseTo(1.6054129768026948 / 2, 12);
    sheet.rewrite('line1', 'g(t) = int_0^1 {x < t/c: 1, else 0} dx');
    expect(sheet.number('A')).toBeCloseTo(1 / 4, 9);
    sheet.rewrite('line0', 'c = 1/2');
    expect(sheet.number('A')).toBeCloseTo(3 / 4, 9);
    sheet.rewrite('line1', 'g(t) = int_0^1 1/sqrt(x + c t) dx');
    expect(sheet.number('A')).toBeCloseTo((8 / 3) * (1.5 ** 1.5 - 1 - 0.5 ** 1.5), 10);
  });
});
