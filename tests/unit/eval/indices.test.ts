import { describe, expect, test } from 'vitest';
import { answerTo } from './answers';

/** Entries of vectors and matrices with values, and claims about them. */

const r = String.raw;

describe('of a vector', () => {
  test.each([
    [r`v=(3,4)@v_1`, '3'],
    [r`v=(3,4)@v_1=3`, 'true'],
    [r`v=(3,4)@v_1=5`, 'false: 3 and 5, off by 2'],
    [r`v=(3,4)@v_1=5@v_1`, '3'],
    [r`w=(1,2,3)@w_4`, 'error: This vector has 3 entries, so there is no entry 4.'],
    [r`v=(1,2,3)@\sum_iv_i`, '6'],
    [r`v=(1,2,3)@\sum_iv_iv_{i+1}`, '8'],
    [r`v=(3,4)@\sum_iv_i\sum_iv_i`, '49'],
    [r`v_1=(1,2)@v_2=(3,1)@2v_1+v_2`, '(5, 5)'],
    [r`x=0\to3@x_1=2@x_1`, '2']
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});

describe('of a matrix', () => {
  test.each([
    [r`A=\begin{pmatrix}1&2\\3&4\end{pmatrix}@A_{12}`, '2'],
    [r`A=\begin{pmatrix}1&2\\3&4\end{pmatrix}@a_{21}`, '3'],
    [r`A=\begin{pmatrix}1&2\\3&4\end{pmatrix}@A_{1,2}`, '2'],
    [r`A=\begin{pmatrix}1&2\\3&4\end{pmatrix}@A_1`, '(1, 2)'],
    [r`A=\begin{pmatrix}1&2\\3&4\end{pmatrix}@A_{12}=5`, 'false: 2 and 5, off by 3'],
    [r`A=\begin{pmatrix}1&2\\3&4\end{pmatrix}@A_{12}=2`, 'true'],
    [r`A=\begin{pmatrix}1&2\\3&4\end{pmatrix}@i=2@j=1@A_{ij}`, '3'],
    [r`A=\begin{pmatrix}1&2\\3&4\end{pmatrix}@(A^2)_{12}`, '10'],
    [r`A=\begin{pmatrix}1&2\\3&4\end{pmatrix}@\sum_kA_{kk}`, '5'],
    [r`A=\begin{pmatrix}1&2\\3&4\end{pmatrix}@\sum_{i,j}A_{ij}`, '10'],
    [r`A=\begin{pmatrix}1&2\\3&4\end{pmatrix}@B=\begin{pmatrix}0&1\\1&1\end{pmatrix}@\sum_kA_{1k}B_{k2}`, '3'],
    [r`A=\begin{pmatrix}1&2\\3&4\end{pmatrix}@B=\begin{pmatrix}0&1\\1&1\end{pmatrix}@i=1@j=2@(AB)_{ij}`, '3']
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});

describe('for every place there is', () => {
  test.each([
    [r`A=\begin{pmatrix}1&2\\3&4\end{pmatrix}@A_{ij}=A_{ji}`, 'not for every i and j: with i = 1, j = 2 it is 2 and 3'],
    [r`A=\begin{pmatrix}1&2\\2&4\end{pmatrix}@A_{ij}=A_{ji}`, 'true for every i and j'],
    [r`A=\begin{pmatrix}1&2\\3&4\end{pmatrix}@A_{ij}>0`, 'true for every i and j'],
    [r`A=\begin{pmatrix}1&2\\3&4\end{pmatrix}@(A^T)_{ij}=A_{ji}`, 'true for every i and j'],
    [r`A=\begin{pmatrix}1&2\\3&4\end{pmatrix}@B=\begin{pmatrix}0&1\\1&1\end{pmatrix}@(AB)_{ij}=\sum_kA_{ik}B_{kj}`, 'true for every i and j']
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});
