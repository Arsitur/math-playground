import { describe, expect, test } from 'vitest';
import { answerTo } from './answers';

/** Matrices and vectors written in letters: the textbook formulas come out by themselves. */

const r = String.raw;

describe('two by two', () => {
  test.each([
    [r`M=\begin{pmatrix}a&b\\c&d\end{pmatrix}@\det(M)`, 'ad-bc'],
    [r`M=\begin{pmatrix}a&b\\c&d\end{pmatrix}@M^{-1}`, r`\frac{1}{ad-bc}\begin{bmatrix}d&-b\\-c&a\end{bmatrix}`],
    [r`M=\begin{pmatrix}a&b\\c&d\end{pmatrix}@M^2`, r`\begin{bmatrix}a^{2}+bc&ab+bd\\ac+cd&bc+d^{2}\end{bmatrix}`],
    [r`M=\begin{pmatrix}a&b\\c&d\end{pmatrix}@M^T`, r`\begin{bmatrix}a&c\\b&d\end{bmatrix}`],
    [r`M=\begin{pmatrix}a&b\\c&d\end{pmatrix}@\operatorname{trace}(M)`, 'a+d'],
    [r`M=\begin{pmatrix}a&b\\c&d\end{pmatrix}@M^2-(a+d)M+(ad-bc)I=0`, 'always true'],
    [r`M=\begin{pmatrix}a&b\\c&d\end{pmatrix}@M^{-1}M=I`, 'true wherever both sides are defined'],
    [r`M=\begin{pmatrix}a&b\\c&d\end{pmatrix}@M_{12}`, 'b'],
    [r`M=\begin{pmatrix}a&b\\c&d\end{pmatrix}@m_{21}`, 'c'],
    [r`M=\begin{pmatrix}a&b\\c&d\end{pmatrix}@v=(x,y)@Mv`, r`\left(ax+by,cx+dy\right)`],
    [r`M=\begin{pmatrix}a&b\\c&d\end{pmatrix}@v=(x,y)@Mv=(ax+by,cx+dy)`, 'always true'],
    [r`M=\begin{pmatrix}a&b\\c&d\end{pmatrix}@v=(x,y)@M^{-1}v=\frac{1}{ad-bc}(dx-by,ay-cx)`, 'true wherever both sides are defined'],
    [r`M=\begin{pmatrix}a&b\\c&d\end{pmatrix}@u=(u_1,u_2)@Mu=(au_1+bu_2,cu_1+du_2)`, 'always true'],
    [r`M=\begin{pmatrix}a&b\\c&d\end{pmatrix}@N=\begin{pmatrix}e&f\\g&h\end{pmatrix}@MN`, r`\begin{bmatrix}ae+bg&af+bh\\ce+dg&cf+dh\end{bmatrix}`],
    [r`M=\begin{pmatrix}a&b\\c&d\end{pmatrix}@N=\begin{pmatrix}e&f\\g&h\end{pmatrix}@MN=\begin{pmatrix}ae+bg&af+bh\\ce+dg&cf+dh\end{pmatrix}`, 'always true'],
    [r`M=\begin{pmatrix}a&b\\c&d\end{pmatrix}@N=\begin{pmatrix}e&f\\g&h\end{pmatrix}@\det(MN)=\det(M)\det(N)`, 'always true'],
    [r`x(a,c)+y(b,d)=(ax+by,cx+dy)`, 'always true'],
    [r`(a+bi)(c+di)=(ac-bd)+(ad+bc)i`, 'always true']
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});

describe('three by three', () => {
  test.each([
    [r`M=\begin{pmatrix}a&b&c\\d&e&f\\g&h&i\end{pmatrix}@\det(M)=aei+bfg+cdh-ceg-bdi-afh`, 'always true'],
    [r`M=\begin{pmatrix}a&b&c\\d&e&f\\g&h&i\end{pmatrix}@\det(M)`, 'aei-afh-ceg-bdi+bfg+cdh'],
    [r`M=\begin{pmatrix}a&b&c\\d&e&f\\g&h&i\end{pmatrix}@M^{-1}`, r`\frac{1}{aei-afh-ceg-bdi+bfg+cdh}\begin{bmatrix}ei-fh&ch-bi&bf-ce\\fg-di&ai-cg&cd-af\\dh-eg&bg-ah&ae-bd\end{bmatrix}`],
    [r`M=\begin{pmatrix}a&b&c\\d&e&f\\g&h&i\end{pmatrix}@M^{-1}M=I`, 'true wherever both sides are defined'],
    [r`M=\begin{pmatrix}a&b&c\\d&e&f\\g&h&i\end{pmatrix}@\operatorname{trace}(M)`, 'a+e+i'],
    [r`M=\begin{pmatrix}a&b&c\\d&e&f\\g&h&i\end{pmatrix}@M+M^T`, r`\begin{bmatrix}2a&b+d&c+g\\b+d&2e&f+h\\c+g&f+h&2i\end{bmatrix}`],
    [r`M=\begin{pmatrix}a&b&c\\d&e&f\\g&h&i\end{pmatrix}@M\,(x,y,z)`, r`\left(ax+by+cz,dx+ey+fz,gx+hy+iz\right)`],
    [r`M=\begin{pmatrix}a&b&c\\d&e&f\\g&h&i\end{pmatrix}@M^5`, 'open: a, b, c, d, e, f, g, h, i'],
    [r`M=\begin{pmatrix}a&b&c\\d&e&f\\g&h&i\end{pmatrix}@e^M`, 'open: a, b, c, d, e, f, g, h, i']
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});

describe('vectors', () => {
  test.each([
    [r`u=(a,b,c)@v=(d,e,f)@u\cdot v`, 'ad+be+cf'],
    [r`u=(a,b,c)@v=(d,e,f)@u\times v`, r`\left(bf-ce,cd-af,ae-bd\right)`],
    [r`v=(v_1,v_2)@v`, r`\left(v_{1},v_{2}\right)`],
    [r`v=(v_1,v_2)@\|v\|`, r`\sqrt{v_{1}^{2}+v_{2}^{2}}`],
    [r`v=(v_1,v_2)@v_1=3@v_2=4@\|v\|`, '5'],
    [r`u=(u_1,u_2)@v=(v_1,v_2)@u\cdot v`, 'u_{1}v_{1}+u_{2}v_{2}'],
    [r`u=(u_1,u_2)@v=(v_1,v_2)@u+v`, r`\left(u_{1}+v_{1},u_{2}+v_{2}\right)`],
    [r`A=\begin{pmatrix}a_{11}&a_{12}\\a_{21}&a_{22}\end{pmatrix}@x=(x_1,x_2)@Ax`, r`\left(a_{11}x_{1}+a_{12}x_{2},a_{21}x_{1}+a_{22}x_{2}\right)`],
    [r`A=\begin{pmatrix}a_{11}&a_{12}\\a_{21}&a_{22}\end{pmatrix}@A^{-1}`, r`\frac{1}{a_{11}a_{22}-a_{12}a_{21}}\begin{bmatrix}a_{22}&-a_{12}\\-a_{21}&a_{11}\end{bmatrix}`],
    [r`A=\begin{pmatrix}a_{11}&a_{12}\\a_{21}&a_{22}\end{pmatrix}@\det(A)`, 'a_{11}a_{22}-a_{12}a_{21}'],
    [r`A=\begin{pmatrix}a_{11}&a_{12}\\a_{21}&a_{22}\end{pmatrix}@A_{21}`, 'a_{21}']
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});

describe('matrices that numbers make', () => {
  test.each([
    [r`\operatorname{diag}(a,b)`, r`\begin{bmatrix}a&0\\0&b\end{bmatrix}`],
    [r`\operatorname{diag}(a,b)^2`, r`\begin{bmatrix}a^{2}&0\\0&b^{2}\end{bmatrix}`],
    [r`\operatorname{rotation}(t)`, r`\begin{bmatrix}\cos\left(t\right)&-\sin\left(t\right)\\\sin\left(t\right)&\cos\left(t\right)\end{bmatrix}`],
    [r`\operatorname{rotation}(t)=\begin{pmatrix}\cos t&-\sin t\\\sin t&\cos t\end{pmatrix}`, 'always true'],
    [r`R=\operatorname{rotation}(s)@S=\operatorname{rotation}(t)@RS=\operatorname{rotation}(s+t)`, 'always true']
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});

describe('what stays as it is', () => {
  test.each([
    [r`y=e^x@y`, 'e^{x}'],
    [r`e^{i\pi}`, '−1 = -1'],
    [r`a=1,b=2,c=3,d=4,dx=0.1`, '0.1']
  ])('%s', (lines, answer) => {
    expect(answerTo(lines)).toBe(answer);
  });
});
