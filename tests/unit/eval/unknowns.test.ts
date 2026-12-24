import { describe, expect, test } from 'vitest';
import { answerTo } from './answers';

/** Equations for vectors, matrices and the numbers in front of them are solved. */

const r = String.raw;

describe('a matrix that is known', () => {
  test.each([
    [r`A=\begin{pmatrix}2&1\\1&3\end{pmatrix}@b=(3,4)@Ax=b`, 'true for x = (1, 1)'],
    [r`A=\begin{pmatrix}2&1\\1&3\end{pmatrix}@Ax=0`, 'true only for x = 0'],
    [r`A=\begin{pmatrix}2&1\\1&3\end{pmatrix}@XA=I`, 'true for X = [3/5, −1/5; −1/5, 2/5]'],
    [r`A=\begin{pmatrix}2&1\\1&3\end{pmatrix}@AX=XA`, 'true for X = t [1, −1; −1, 0] + s [1, 0; 0, 1], for every t and s'],
    [r`A=\begin{pmatrix}2&1\\1&3\end{pmatrix}@Av=\lambda v`, 'true for λ = (5+√5)/2 with v along (0.618034, 1), λ = (5−√5)/2 with v along (1.618034, −1)'],
    [r`A=\begin{pmatrix}2&1\\1&3\end{pmatrix}@A^2x=x`, 'true only for x = 0'],
    [r`A=\begin{pmatrix}2&1\\1&3\end{pmatrix}@Ax\cdot x=0`, 'true for x = (0, 0), but not for x = (1, 2)'],
    [r`A=\begin{pmatrix}2&1\\1&3\end{pmatrix}@Ax\cdot x=-1`, 'false for every x tried: with x = (1, 2) it is 18 and −1'],
    [r`A=\begin{pmatrix}2&1\\1&3\end{pmatrix}@Ax\cdot x>0`, 'true for all vectors tried but x = (0, 0)'],
    [r`A=\begin{pmatrix}2&1\\1&3\end{pmatrix}@X^2=A`, 'true for X = [−0.3249197, 1.376382; 1.376382, 1.051462] (there may be more)'],
    [r`B=\begin{pmatrix}1&2\\2&4\end{pmatrix}@Bx=(1,2)`, 'true for x = (1, 0) + t (2, −1), for every t'],
    [r`B=\begin{pmatrix}1&2\\2&4\end{pmatrix}@Bx=(1,3)`, 'no x can make this true'],
    [r`B=\begin{pmatrix}1&2\\2&4\end{pmatrix}@Bv=\lambda v`, 'true for λ = 5 with v along (1, 2), λ = 0 with v along (2, −1)'],
    [r`B=\begin{pmatrix}0&-1\\1&0\end{pmatrix}@Bv=\lambda v`, 'true only for v = 0: λ would have to be i or −i'],
    [r`B=\begin{pmatrix}0&-1\\1&0\end{pmatrix}@X^2=B`, 'true for X = [0.7071068, −0.7071068; 0.7071068, 0.7071068] (there may be more)'],
    [r`B=\begin{pmatrix}1&1\\0&1\end{pmatrix}@Bv=\lambda v`, 'true for λ = 1 with v along (1, 0)'],
    [r`B=\begin{pmatrix}1&1\\1&0\end{pmatrix}@Bv=\lambda v`, 'true for λ = (1+√5)/2 with v along (1.618034, 1), λ = (1−√5)/2 with v along (0.618034, −1)'],
    [r`K=\begin{pmatrix}1&0&2\\0&1&1\end{pmatrix}@Kx=0`, 'true for x = t (2, 1, −1), for every t'],
    [r`A=\begin{pmatrix}1&2\\3&4\end{pmatrix}@Av=(v_1+2v_2,3v_1+4v_2)`, 'always true'],
    [r`A=\begin{pmatrix}1&2\\3&4\end{pmatrix}@Ax=x_1(1,3)+x_2(2,4)`, 'always true'],
    [r`A=\begin{pmatrix}1&2\\3&4\end{pmatrix}@Ax=x_1(1,3)+x_2(2,5)`, 'true for x = t (1, 0), for every t']
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});

describe('combinations of arrows', () => {
  test.each([
    [r`x(1,3)+y(2,4)=(5,11)`, 'true for x = 1, y = 2'],
    [r`c_1(1,3)+c_2(2,4)=(5,11)`, 'true for c₁ = 1, c₂ = 2'],
    [r`\lambda(1,2)=(3,6)`, 'true for λ = 3'],
    [r`v=(1,2)@w=(3,1)@u=(5,5)@av+bw=u`, 'true for a = 2, b = 1'],
    [r`v=(1,2)@w=(3,1)@u=(5,5)@c_1v+c_2w=u`, 'true for c₁ = 2, c₂ = 1'],
    [r`v=(3,4)@v=(x,y)`, 'true for x = 3, y = 4'],
    [r`M=\begin{pmatrix}1&2\\3&4\end{pmatrix}@u=(a,b)@Mu=(5,11)`, 'true for a = 1, b = 2']
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});

describe('lengths and right angles', () => {
  test.each([
    [r`v=(3,4)@\|x\|=\|v\|`, 'true for x = (3, 4), but not for x = (1, 2)'],
    [r`v=(3,4)@\|u+v\|^2=\|u\|^2+\|v\|^2`, 'true for u = t (4, −3), for every t'],
    [r`v=(3,4)@\|x\|=-1`, 'false for all vectors tried: with x = (1, 2) it is 2.236068 and −1'],
    [r`v=(3,4)@x\cdot v=0`, 'true for x = t (4, −3), for every t']
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});
