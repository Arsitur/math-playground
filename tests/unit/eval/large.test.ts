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

describe('sines of large numbers', () => {
  test.each([
    // rounded, both are next to a multiple of π, and only one of them is one
    [r`\sin(10^{16})`, '0.779688'],
    [r`\sin(10^{16}\pi)`, '0'],
    [r`\cos(10^{20}\pi)`, '1'],
    [r`n=10^{17}@\sin n`, '−0.4645301'],
    [r`\lim_{n\to\infty}\sin(\pi n)`, '0']
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});

describe('numbers too large on the way to a limit', () => {
  test.each([
    [r`\lim_{x\to\infty}\frac{e^x}{x^{100}}`, '∞'],
    [r`\lim_{n\to\infty}\frac{n!}{n^n}`, '0'],
    [r`\lim_{x\to\infty}\max(0,x-200)`, '∞'],
    [r`\lim_{x\to\infty}(\frac1x+\frac{x}{10^{12}})`, '∞'],
    [r`\lim_{n\to\infty}\prod_{k=2}^n(1-\frac{1}{k^2})`, '0.5'],
    [r`\lim_{n\to\infty}\frac1n\sum_{k=1}^n\frac{1}{1+\frac kn}`, '0.6931472'],
    [r`\lim_{b\to\infty}\int_0^b\frac{\sin x}{x}dx`, '1.570796']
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
    [r`\int_1^\infty\frac{1}{x}dx`, '∞'],
    [r`\int_0^\infty-e^xdx`, '−∞'],
    [r`\int_0^\infty\sin xdx`, 'undefined'],
    [r`\int_1^\infty\frac{1}{x^2}dx`, '1'],
    [r`\infty`, '∞']
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});
