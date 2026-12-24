import { describe, expect, test } from 'vitest';
import { answerTo } from './answers';
import { Sheet } from './sheet';

/** Rules about matrices and vectors that have no value: tried with some of them, in the plane and in space. */

const r = String.raw;

describe('matrices', () => {
  test.each([
    [r`AB=BA`, 'true for numbers, but not for matrices'],
    [r`IA=A`, 'always true, for matrices too'],
    [r`AI=IA`, 'always true, for matrices too'],
    [r`A^{-1}A=I`, 'true wherever both sides are defined, for matrices too'],
    [r`(AB)^T=B^TA^T`, 'true for all matrices tried'],
    [r`(AB)^T=A^TB^T`, 'true for some matrices, like A = [0, 1; 1, 0], B = [0, 1; 1, 0], but not for A = [1, 2; 0, 1], B = [0, 1; 1, 1]'],
    [r`(AB)^{-1}=B^{-1}A^{-1}`, 'always true, for matrices too'],
    [r`(AB)^{-1}=A^{-1}B^{-1}`, 'true for numbers, but not for matrices'],
    [r`(A+B)C=AC+BC`, 'always true, for matrices too'],
    [r`(A+B)^2=A^2+2AB+B^2`, 'true for numbers, but not for matrices'],
    [r`(A+B)^2=A^2+AB+BA+B^2`, 'always true, for matrices too'],
    [r`(AB)C=A(BC)`, 'always true, for matrices too'],
    [r`\det(AB)=\det(A)\det(B)`, 'true for all matrices tried'],
    [r`\det(A+B)=\det(A)+\det(B)`, 'true for some matrices, like A = [1, 0; 0, −1], B = [0, 1; 1, 0], but not for A = [1, 2; 0, 1], B = [0, 1; 1, 1]'],
    [r`\det(2A)=4\det(A)`, 'true for 2 × 2 matrices, but not for 3 × 3 matrices'],
    [r`\det(A^T)=\det(A)`, 'true for all matrices tried'],
    [r`\det(I)=1`, 'true'],
    [r`\operatorname{trace}(AB)=\operatorname{trace}(BA)`, 'always true, for matrices too'],
    [r`\operatorname{trace}(AB)=\operatorname{trace}(A)\operatorname{trace}(B)`, 'true for some matrices, like A = [1, 0; 0, −1], B = [0, 1; 1, 0], but not for A = [1, 2; 0, 1], B = [0, 1; 1, 1]'],
    [r`\operatorname{trace}(A+B)=\operatorname{trace}(A)+\operatorname{trace}(B)`, 'true for all matrices tried'],
    [r`\operatorname{inv}(A)=A^{-1}`, 'true for all matrices tried'],
    [r`A^2=I`, 'true for A = −1, A = 1, and for some matrices, like A = [0, 1; 1, 0]'],
    [r`A^2=-I`, 'never true for numbers, but for some matrices, like A = [0, −1; 1, 0]'],
    [r`A^2=0`, 'true for A = 0, and for some matrices, like A = [0, 1; 0, 0]'],
    [r`A^2=2I`, 'true for A = −√2, A = √2, and for some matrices, like A = [1, 1; 1, −1]'],
    [r`A^3=I`, 'true for A = 1, and for some matrices, like A = [0, −1; 1, −1]'],
    [r`P^2=P`, 'true for P = 0, P = 1, and for some matrices, like P = [1, 0; 0, 0]'],
    [r`A^TA=I`, 'true for some matrices, like A = [0, 1; 1, 0], but not for A = [1, 2; 0, 1]'],
    [r`A^T=-A`, 'true for some matrices, like A = [0, −1; 1, 0], but not for A = [1, 2; 0, 1]'],
    [r`A^T=A`, 'true for some matrices, like A = [0, 1; 1, 1], but not for A = [1, 2; 0, 1]'],
    [r`\operatorname{rank}(A)=1`, 'true for some matrices, like A = [1, 0; 0, 0], but not for A = [1, 2; 0, 1]'],
    [r`\det(A)=0`, 'true for some matrices, like A = [1, 0; 0, 0], but not for A = [1, 2; 0, 1]'],
    [r`\det(A)=7`, 'true for some matrices, like A = [2, 0, 1; 1, 1, 0; 0, 1, 3], but not for A = [1, 2; 0, 1]'],
    [r`V-IR=0`, 'not always: with V = 2, I = 1, R = 1 it is 1 and 0'],
    [r`F-ma=0`, 'not always: with F = 2, m = 1, a = 1 it is 1 and 0'],
    [r`AB=BA@AB=0`, 'not always: with A = 1, B = 1 it is 1 and 0']
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});

describe('vectors', () => {
  test.each([
    [r`\|u+v\|\le\|u\|+\|v\|`, 'true for all vectors tried'],
    [r`\|u+v\|=\|u\|+\|v\|`, 'true for some vectors, like u = (1, 0), v = (1, 0), but not for u = (1, 2), v = (3, 0)'],
    [r`|u\cdot v|\le\|u\|\|v\|`, 'always true, for vectors too'],
    [r`u\cdot v=v\cdot u`, 'always true, for vectors too'],
    [r`u\times v=v\times u`, 'true for numbers, but not for vectors'],
    [r`u\times v=-v\times u`, 'true for all vectors tried'],
    [r`u\cdot(u\times v)=0`, 'true for vectors in space, but not for vectors in the plane'],
    [r`u\cdot v=0`, 'true for some vectors, like u = (3, 0), v = (0, 1), but not for u = (1, 2), v = (3, 0)'],
    [r`u\cdot v=\|u\|\|v\|\cos\theta`, 'true for some vectors, like u = (1, 0), v = (1, 0), θ = 0, but not for u = (1, 2), v = (3, 0), θ = 0.5'],
    [r`\|v\|>0`, 'true for all vectors tried but v = (0, 0)'],
    [r`\|v\|=-1`, 'false for all vectors tried: with v = (1, 2) it is 2.236068 and −1'],
    [r`Au\cdot v=u\cdot A^Tv`, 'true for all matrices and vectors tried'],
    [r`A(u+v)=Au+Av`, 'always true, for matrices and vectors too'],
    [r`\operatorname{cross}(F,G)=-\operatorname{cross}(G,F)`, 'true for all vectors tried'],
    [r`\operatorname{cross}(u,v)=\operatorname{cross}(v,u)`, 'true for some vectors, like u = (1, 0), v = (1, 0), but not for u = (1, 2), v = (3, 0)'],
    [r`\operatorname{proj}(v,w)=\frac{v\cdot w}{w\cdot w}w`, 'true for all vectors tried'],
    [r`\operatorname{unit}(v)=\frac{v}{\|v\|}`, 'true for all vectors tried'],
    [r`\operatorname{norm}(v)=\sqrt{\operatorname{dot}(v,v)}`, 'true for all vectors tried'],
    [r`\operatorname{norm}(v)=5`, 'true for some vectors, like v = (5, 0), but not for v = (1, 2)'],
    [r`\operatorname{outer}(u,v)=uv^T`, 'true for all vectors tried'],
    [r`\|v\|^2=v\cdot v`, 'always true, for vectors too']
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});

describe('entries of vectors', () => {
  test.each([
    [r`\|v\|^2=v_1^2+v_2^2`, 'true for vectors in the plane, but not for vectors in space'],
    [r`u\cdot v=u_1v_1+u_2v_2`, 'true for vectors in the plane, but not for vectors in space'],
    [r`u\cdot v=u_1v_1+u_2v_2+u_3v_3`, 'true for all vectors tried'],
    [r`u\times v=(u_2v_3-u_3v_2,u_3v_1-u_1v_3,u_1v_2-u_2v_1)`, 'always true'],
    [r`\operatorname{norm}(v)=|v_1|+|v_2|`, 'true for some vectors, like v = (3, 0), but not for v = (1, 2)'],
    [r`\sum_{i=1}^3x_i=x_1+x_2+x_3`, 'true for all vectors tried'],
    [r`\sum_{i=1}^3x_i=6`, 'true for some vectors, like x = (6, 0, 0), but not for x = (1, 2, 0)'],
    [r`\sum_{i=1}^4x_i=x_1+x_2+x_3+x_4`, 'true for all vectors tried'],
    [r`\frac{1}{4}\sum_{i=1}^4x_i=\operatorname{mean}(x)`, 'true for all vectors tried'],
    [r`\sum_i(a_i+b_i)=\sum_ia_i+\sum_ib_i`, 'true for all vectors tried'],
    [r`\sum_ica_i=c\sum_ia_i`, 'true for all vectors tried'],
    [r`\sum_ia_ib_i=\sum_ia_i\sum_ib_i`, 'true for some vectors, like a = (1, 0), b = (1, 0), but not for a = (1, 2), b = (3, 0)'],
    [r`\sum_ia_ib_i=a\cdot b`, 'true for all vectors tried']
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});

describe('entries of matrices', () => {
  test.each([
    [r`\det(A)=A_{11}A_{22}-A_{12}A_{21}`, 'true for 2 × 2 matrices, but not for 3 × 3 matrices'],
    [r`\det(A)=a_{11}a_{22}-a_{12}a_{21}`, 'true for 2 × 2 matrices, but not for 3 × 3 matrices'],
    [r`(AB)_{12}=A_{11}B_{12}+A_{12}B_{22}`, 'true for 2 × 2 matrices, but not for 3 × 3 matrices'],
    [r`(AB)_{ij}=\sum_kA_{ik}B_{kj}`, 'true for all matrices tried'],
    [r`(AB)_{ij}=\sum_{k=1}^2A_{ik}B_{kj}`, 'true for 2 × 2 matrices, but not for 3 × 3 matrices'],
    [r`(Av)_i=\sum_jA_{ij}v_j`, 'true for all matrices and vectors tried'],
    [r`(A^T)_{ij}=A_{ji}`, 'true for all matrices tried'],
    [r`(A^T)_{ij}=A_{ij}`, 'true for some matrices, like A = [1, 2; 0, 1], j = 1, i = 1, but not for A = [2, 0; 1, 1], j = 1, i = 2'],
    [r`\operatorname{trace}(A)=\sum_iA_{ii}`, 'true for all matrices tried'],
    [r`\sum_{i=1}^2A_{ii}=\operatorname{trace}(A)`, 'true for 2 × 2 matrices, but not for 3 × 3 matrices'],
    [r`\sum_{i,j}A_{ij}^2=\operatorname{trace}(A^TA)`, 'true for all matrices tried']
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});

describe('an I that nobody has given a value is the identity next to a matrix', () => {
  test.each([
    [r`A=\begin{bmatrix}2&1\\1&2\end{bmatrix}@D(\lambda)=\det(A-\lambda I)`, 'function = \\lambda^{2}-4\\lambda+3'],
    [r`A=\begin{bmatrix}2&1\\1&2\end{bmatrix}@D(\lambda)=\det(A-\lambda I)@D(3)`, '0'],
    [r`A=\begin{bmatrix}2&1\\1&2\end{bmatrix}@D(\lambda)=\det(A-\lambda I)@D(\lambda)=0`, 'true for λ = 1, λ = 3'],
    [r`A=\begin{bmatrix}2&1\\1&2\end{bmatrix}@M(t)=(1-t)I+tA@M(0.5)`, '[1.5, 0.5; 0.5, 1.5]'],
    [r`A=\begin{bmatrix}2&1\\1&2\end{bmatrix}@v=(1,1)@Av-3Iv`, '(0, 0)'],
    [r`A=\begin{bmatrix}2&1\\1&2\end{bmatrix}@k(v)=Av-3Iv@k((1,2))`, '(1, −1)'],
    [r`A=\begin{bmatrix}2&1\\1&2\end{bmatrix}@3IA`, '[6, 3; 3, 6]'],
    // but not a current, and not on its own
    [r`V=5@f(R)=V-IR`, 'open: I'],
    [r`h(x)=x+2I`, 'open: I']
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});

test('a function of an arrow has no formula with numbers', () => {
  const sheet = new Sheet('A = [2, 1; 1, 2]', 'f(w) = A w');
  const formula = (text: string) => sheet.ask(text).parts[0].exact;
  for (const text of ['g(v) = A v', 'g(x) = A x + (1, 1)', 'q(v) = v . (A v)', 'n(v) = |A v|', 'A u', 'h(v) = f(f(v))']) {
    expect(formula(text), text).toBeUndefined();
  }
  expect(formula('s(t) = t A')).toBe('\\begin{bmatrix}2t&t\\\\t&2t\\end{bmatrix}');
  expect(formula('F(x, y) = A (x, y)')).toBe('\\left(2x+y,x+2y\\right)');
});

test('a formula that only comes in another order is not repeated', () => {
  const sheet = new Sheet('c = (1, -2, 3)');
  const formula = (text: string) => sheet.ask(text).parts[0].exact;
  expect(formula('f(x) = c_1 + c_2 x + c_3 x^2')).toBeUndefined();
  expect(formula('g(x) = c_1 + c_2 x + c_2 x')).toBe('2c_{2}x+c_{1}');
});
