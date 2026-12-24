import { describe, expect, test } from 'vitest';
import { answerTo } from './answers';

/** Numbers too large for a computer, and what has no value at all. */

const r = String.raw;

describe('too large to count', () => {
  test.each([
    [r`200!`, r`∞ = 7.886579 \times 10^{374}`],
    [r`\sum_{k=1}^{200}k!`, r`∞ = 7.926211 \times 10^{374}`],
    [r`\frac{200!}{198!}`, '39 800'],
    [r`e^{1000}`, r`∞ = 1.970071 \times 10^{434}`],
    [r`\frac{e^{1000}}{e^{999}}`, '2.718282 = e'],
    [r`(-3)^{1001}`, r`−∞ = -3.966212 \times 10^{477}`],
    [r`2^{5000}`, r`∞ = 1.412467 \times 10^{1505}`]
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});

describe('not defined', () => {
  test.each([
    [r`\frac{1}{0}`, 'undefined'],
    [r`\ln0`, 'undefined'],
    [r`\tan\frac{\pi}{2}`, 'undefined'],
    [r`x=0@y=\frac{1}{x}@y+1`, 'undefined'],
    [r`x=0@y=\frac{1}{x}@\frac{1}{y}`, 'undefined'],
    [r`\begin{pmatrix}1&2\\2&4\end{pmatrix}^{-1}`, 'undefined']
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});

describe('without end', () => {
  test.each([
    [r`\lim_{x\to0}\frac{1}{x^2}`, '∞'],
    [r`\sum_{n=1}^\infty\frac{1}{n}`, '∞'],
    [r`\int_1^\infty\frac{1}{x}dx`, 'undefined'],
    [r`\int_1^\infty\frac{1}{x^2}dx`, '1'],
    [r`\infty`, '∞']
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});
