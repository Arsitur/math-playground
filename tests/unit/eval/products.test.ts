import { describe, expect, test } from 'vitest';
import { answerTo } from './answers';

/** Letters next to each other on the left of an equals sign: a product, or one name? */

const r = String.raw;

describe('a product when all letters mean something', () => {
  test.each([
    [r`a=2@b=3@ab=5`, 'false: 6 and 5, off by 1'],
    [r`a=2@b=3@ab=6`, 'true'],
    [r`A=\begin{pmatrix}1&2\\3&4\end{pmatrix}@B=\begin{pmatrix}0&1\\1&1\end{pmatrix}@AB=BA`, 'false: in row 1, column 1 they are 2 and 3'],
    [r`A=\begin{pmatrix}1&2\\3&4\end{pmatrix}@B=\begin{pmatrix}0&1\\1&1\end{pmatrix}@AB=\begin{pmatrix}2&3\\4&7\end{pmatrix}`, 'true']
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});

describe('a product when the other side takes it apart', () => {
  test.each([
    [r`ab=ba`, 'always true'],
    [r`ABA=A`, 'not always: with A = 2, B = 1 it is 4 and 2'],
    [r`f(x)=x^2@f(ab)=f(a)f(b)`, 'always true'],
    [r`f(x)=2x@f(ab)=f(a)f(b)`, 'not always: with a = 1, b = 1 it is 2 and 4']
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});

describe('a name otherwise', () => {
  test.each([
    [r`ab=5@ab`, '5'],
    [r`AB=5@AB`, '5'],
    [r`AB=0@AB`, '0'],
    [r`A=(1,2)@B=(4,6)@AB=B-A@AB`, '(3, 4)'],
    [r`A=(1,2)@B=(4,6)@AB=\operatorname{segment}(A,B)@AB`, 'a segment from (1, 2) to (4, 6)'],
    [r`A=(1,2)@B=(4,6)@AB=\operatorname{dist}(A,B)`, r`\mathrm{dist}\left(\left(1,2\right),\left(4,6\right)\right)`],
    [r`g(ab)=ab^2@g(3)`, '9'],
    [r`\operatorname{rate}=0.1@\operatorname{rate}`, '0.1']
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});

describe('functions in there', () => {
  test.each([
    [r`\sin x=1`, 'true for x = −7π/2, x = −3π/2, x = π/2, x = 5π/2 (there may be more)'],
    [r`\ln x=2`, 'true for x = e²'],
    [r`\det M=0`, 'true for some matrices, like M = [1, 0; 0, 0], but not for M = [1, 2; 0, 1]'],
    [r`\operatorname{trace}M=0`, 'true for some matrices, like M = [0, 1; 1, 0], but not for M = [1, 2; 0, 1]'],
    [r`sinx=1`, 'true for x = −7π/2, x = −3π/2, x = π/2, x = 5π/2 (there may be more)'],
    [r`lnx=2`, 'true for x = e²'],
    [r`detA=5`, 'true for some matrices, like A = [5, 0; 0, 1], but not for A = [1, 2; 0, 1]'],
    [r`xsinx=1`, 'true for x ≈ −2.772605, x ≈ −1.114157, x ≈ 1.114157 and more'],
    [r`tangent=1@tangent`, '1'],
    [r`basin=2@basin`, '2'],
    [r`cost=3@cost`, '3'],
    [r`rank=4@rank`, '4'],
    [r`\operatorname{loss}x=1`, '1']
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});

describe('about functions that are built in', () => {
  test.each([
    [r`\operatorname{norm}(v)=5`, 'true for some vectors, like v = (5, 0), but not for v = (1, 2)'],
    [r`\operatorname{det}(A)=5`, 'true for some matrices, like A = [5, 0; 0, 1], but not for A = [1, 2; 0, 1]'],
    [r`\operatorname{max}(a,b)=3`, 'not always: with a = 1, b = 1 it is 1 and 3'],
    [r`\operatorname{gauss}(x)=e^{-x^2}@\operatorname{gauss}(0)`, '1'],
    [r`\operatorname{area}(r)=\pi r^2@\operatorname{area}(1)`, r`3.141593 = \pi`]
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});
