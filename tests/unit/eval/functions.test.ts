import { describe, expect, test } from 'vitest';
import { answerTo } from './answers';

/** Functions that are made of functions, and rules about them. */

const r = String.raw;

describe('what is made of functions is a function', () => {
  test.each([
    [r`f(x)=x^2@g(x)=\sin x@f+g`, r`a function = x^{2}+\sin\left(x\right)`],
    [r`f(x)=x^2@g(x)=\sin x@(f+g)(2)`, r`4.909297 = 4+\sin\left(2\right)`],
    [r`f(x)=x^2@g(x)=\sin x@(f+g)'`, r`a function = 2x+\cos\left(x\right)`],
    [r`f(x)=x^2@g(x)=\sin x@(fg)'(1)`, r`2.223244 = \cos\left(1\right)+2\sin\left(1\right)`],
    [r`f(x)=x^2@g(x)=\sin x@f'g+fg'`, r`a function = x^{2}\cos\left(x\right)+2x\sin\left(x\right)`],
    [r`f(x)=x^2@2f'`, 'a function = 4x'],
    [r`f(x)=x^2@|f|`, 'a function = x^{2}'],
    [r`f(x)=x^2@g(x)=\sin x@f(g)`, r`a function = \sin^{2}\left(x\right)`],
    [r`f(x)=x^2@\sin(f)`, r`a function = \sin\left(x^{2}\right)`],
    [r`r(t)=(\cos t,\sin t)@\|r\|`, 'a function = 1'],
    [r`f(x)=x^3@g=f'@g(2)`, '12'],
    [r`f(x)=x^3@g=f'@g'`, 'the function g′ = 6x'],
    [r`f(x)=x^3@g=f'@h=f+f'@h'(1)`, '9'],
    [r`f(x)=x^3@D(h)=h(3)-h(1)@D(f)`, '26'],
    [r`f(x)=2x@\operatorname{iterate}(f,2,3)`, '16'],
    [r`(x^2)'`, '2x'],
    [r`(x^2)'(3)`, '6'],
    [r`\sin'(0)`, '1']
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});

describe('a prime on what is not a function', () => {
  test.each([
    [r`y=x^2@y'`, '2x'],
    [r`a=2@x=3@y=ax^2@y'`, '12 = 2ax'],
    [r`a=2@x=3@y=ax^2@y''`, '4 = 2a'],
    [r`a=2@x=3@y=ax^2@y'(1)`, '4 = 2a']
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});

describe('a function where only a number makes sense', () => {
  test.each([
    [r`f(x)=x^2@\int_0^1f\,dx`, r`0.3333333 = \frac{1}{3}`],
    [r`f(x)=x^2@\lim_{x\to2}f`, '4'],
    [r`f(x)=x^2@\sum_{x=0}^3f`, '14'],
    [r`f(x)=x^2@g(x)=\sin x@\frac{d}{dx}(f+g)`, r`2x+\cos\left(x\right)`],
    [r`f(x)=x^2@x=3@dx=0.1@f\,dx`, '0.9'],
    [r`f(x)=x^2@x=3@dx=0.1@f'dx`, r`0.6 = 2x\,dx`],
    [r`f(x)=x^2@x=3@dx=0.1@df`, r`0.61 = 2x\,dx+dx^{2}`],
    [r`f(x)=x^2@g(x)=x^3@x=2@dx=0.1@f\,dg+g\,df`, r`8.324 = 5x^{4}\,dx+4x^{3}\,dx^{2}+x^{2}\,dx^{3}`]
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});

describe('claims between functions', () => {
  test.each([
    [r`f(x)=x^2@f'=2x`, 'always true'],
    [r`f(x)=x^2@f'=3x`, 'true for x = 0'],
    [r`f(x)=x^2@f''=2`, 'always true'],
    [r`f(x)=x^2@f=x^2`, 'always true'],
    [r`f(x)=x^2@g(x)=2x@f'=g`, 'always true'],
    [r`r(t)=(\cos t,\sin t)@r''=-r`, 'always true'],
    [r`r(t)=(\cos t,\sin t)@\|r\|=1`, 'always true'],
    [r`r(t)=(\cos t,\sin t)@r\cdot r'=0`, 'always true'],
    [r`r(t)=(\cos t,\sin t)@r=r'`, 'no solution found'],
    [r`\sin'=\cos`, 'always true'],
    [r`\cos'=\sin`, 'true for x = −π, x = 0, x = π and more']
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});

describe('for functions that nobody has written: proven', () => {
  test.each([
    [r`(f+g)'=f'+g'`, 'always true'],
    [r`(fg)'=f'g+fg'`, 'always true'],
    [r`(fg)''=f''g+2f'g'+fg''`, 'always true'],
    [r`\left(\frac{f}{g}\right)'=\frac{f'g-fg'}{g^2}`, 'always true'],
    [r`\frac{d}{dx}f(g(x))=f'(g(x))g'(x)`, 'always true'],
    [r`(f^2)'=2ff'`, 'always true'],
    [r`\int f'(x)dx=f(x)`, 'always true'],
    [r`(f+g+h)'=f'+g'+h'`, 'always true']
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});

describe('for functions that nobody has written: tried with some', () => {
  test.each([
    [r`(fg)'=f'g'`, 'true for constant functions, but not always: with f(x) = x², g(x) = x³ it is 5 and 6 at x = 1'],
    [r`\left(\frac{f}{g}\right)'=\frac{f'}{g'}`, 'false for all functions tried: with f(x) = x², g(x) = x³ it is −1 and 0.6666667 at x = 1'],
    [r`f(g(x))'=f'(g(x))`, 'true for constant functions, but not always: with f(x) = x², g(x) = x³ it is 6 and 2 at x = 1'],
    [r`f(a+b)=f(a)+f(b)`, 'true for some functions, like f(x) = 2x, but not for f(x) = x²'],
    [r`f(a+b)=f(a)f(b)`, 'true for some functions, like f(x) = e^x, but not for f(x) = x²'],
    [r`f(ab)=f(a)+f(b)`, 'true for some functions, like f(x) = ln x, but not for f(x) = x²'],
    [r`f(-x)=f(x)`, 'true for some functions, like f(x) = x², but not for f(x) = x³'],
    [r`f(-x)=-f(x)`, 'true for some functions, like f(x) = x³, but not for f(x) = x²'],
    [r`f'=f`, 'true for some functions, like f(x) = e^x, but not for f(x) = x²'],
    [r`f''=-f`, 'true for some functions, like f(x) = sin x, but not for f(x) = x²'],
    [r`f'(t)=f(t)`, 'true for some functions, like f(t) = e^t, but not for f(t) = t²'],
    [r`f'=g,g'=-f`, 'true for some functions, like f(x) = sin x, g(x) = cos x, but not for f(x) = x², g(x) = x³'],
    [r`f'(x)=0`, 'true for constant functions, but not always: with f(x) = x² it is 2 and 0 at x = 1'],
    [r`f(2)=5`, 'open: f'],
    [r`f(x)+g(x)=5`, 'open: f, g']
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});
