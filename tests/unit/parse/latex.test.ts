import { describe, expect, test } from 'vitest';
import { latex } from './say';

type Rows = readonly (readonly [src: string, meaning: string])[];

const mean = (rows: Rows, ...words: string[]): void =>
  test.each(rows)('%s', (src, meaning) => {
    expect(latex(src, ...words)).toBe(meaning);
  });

describe('fractions and roots', () => {
  mean([
    ['\\frac{a}{b}', '(a / b)'],
    ['\\frac12', '(1 / 2)'],
    ['\\frac1{x}', '(1 / x)'],
    ['\\frac{x}2', '(x / 2)'],
    ['\\frac12x', '((1 / 2) * x)'],
    ['\\frac\\pi2', '(pi / 2)'],
    ['\\frac 1 2', '(1 / 2)'],
    ['\\dfrac{a}{b}', '(a / b)'],
    ['\\tfrac{a}{b}', '(a / b)'],
    ['\\frac{\\frac{a}{b}}{c}', '((a / b) / c)'],
    ['\\left(\\frac{1}{2}\\right)^2', '((1 / 2) ^ 2)'],
    ['\\frac{1}{2}^2', '((1 / 2) ^ 2)'],
    ['\\sqrt{x+1}', 'sqrt((x + 1))'],
    ['\\sqrt2', 'sqrt(2)'],
    ['\\sqrt2x', '(sqrt(2) * x)'],
    ['\\sqrt x', 'sqrt(x)'],
    ['\\sqrt[3]{x}', 'root(x, 3)'],
    ['\\sqrt[n+1]{x}', 'root(x, (n + 1))'],
    ['\\sqrt{x}^2', '(sqrt(x) ^ 2)'],
    ['\\binom{n}{k}', 'choose(n, k)']
  ]);
});

describe('exponents and subscripts', () => {
  mean([
    ['x^2', '(x ^ 2)'],
    ['x^{10}', '(x ^ 10)'],
    ['x^10', '((x ^ 1) * 0)'],
    ['x^23', '((x ^ 2) * 3)'],
    ['x^{y^2}', '(x ^ (y ^ 2))'],
    ['\\left(x^2\\right)^3', '((x ^ 2) ^ 3)'],
    ['-x^2', '-((x ^ 2))'],
    ['\\left(-x\\right)^2', '(-(x) ^ 2)'],
    ['2^{-1}', '(2 ^ -(1))'],
    ['e^{-x}', '(e ^ -(x))'],
    ['x_1', 'x[1]'],
    ['x_{12}', 'x[12]'],
    ['x_{max}', 'x[max]'],
    ['x_{\\max}', 'x[max]'],
    ['x_{\\mathrm{max}}', 'x[max]'],
    ['x_{\\operatorname{max}}', 'x[max]'],
    ['x_\\theta', 'x[theta]'],
    ['x_{n+1}', 'x[(n + 1)]'],
    ['A_{1,2}', 'A[1, 2]'],
    ['A_{ij}', 'A[(i * j)]'],
    ['A_{i,j+1}', 'A[i, (j + 1)]'],
    ['x_1^2', '(x[1] ^ 2)'],
    ['x^2_1', '(x[1] ^ 2)'],
    ['x_{max}^{2}', '(x[max] ^ 2)'],
    ['x_{a_1}', 'x[a[1]]'],
    ['\\left(1,2\\right)_1', 'vector<1, 2>[1]'],
    ['v[1]', 'v[1]'],
    ['x²', '(x ^ 2)'],
    ['x₁²', '(x[1] ^ 2)'],
    ['x^{-1}y', '((x ^ -(1)) * y)']
  ]);
});

describe('names', () => {
  mean([
    ['\\alpha', 'alpha'],
    ['\\varepsilon+\\epsilon', '(epsilon + epsilon)'],
    ['\\phi+\\varphi', '(phi + phi)'],
    ['\\vartheta', 'theta'],
    ['θ+π', '(theta + pi)'],
    ['\\infty', 'infinity'],
    ['\\hat{x}', 'x_hat'],
    ['\\hat x', 'x_hat'],
    ['\\bar{x}', 'x_bar'],
    ['\\overline{x}', 'x_bar'],
    ['\\hat{\\imath}', 'i_hat'],
    ['\\hat{\\jmath}+\\hat{k}', '(j_hat + k_hat)'],
    ['\\vec{v}', 'v'],
    ['\\vec{v}+v', '(v + v)'],
    ['\\mathbf{v}', 'v'],
    ['\\overrightarrow{v}', 'v'],
    ['\\mathrm{loss}', 'loss'],
    ['\\mathit{loss}', 'loss'],
    ['\\operatorname{loss}', 'loss'],
    ['\\mathrm{loss}x', '(loss * x)'],
    ['\\differentialD x', 'dx'],
    ['\\mathrm{d}x', 'dx'],
    ['d\\theta', 'dtheta'],
    ['ddf', 'ddf'],
    ['dx_1', 'dx[1]'],
    ['\\exponentialE^{\\imaginaryI\\pi}', '(e ^ (i * pi))'],
    ['\\ell', 'ell']
  ]);
});

describe('letters next to each other', () => {
  mean([
    ['xy', '(x * y)'],
    ['2xy', '((2 * x) * y)'],
    ['xdx', '(x * dx)'],
    ['x^2dx', '((x ^ 2) * dx)'],
    ['xydxdy', '(((x * y) * dx) * dy)'],
    ['2\\pi rdr', '(((2 * pi) * r) * dr)'],
    ['mass', '(((m * a) * s) * s)'],
    ['xsinx', '(x * sin(x))'],
    ['r\\cos\\theta', '(r * cos(theta))']
  ]);

  describe('with words that are known', () => {
    mean(
      [
        ['area', 'area'],
        ['2area', '(2 * area)'],
        ['areax', '(area * x)'],
        ['darea', 'darea'],
        ['ab', 'ab'],
        ['aab', '(a * ab)'],
        ['abc', '(ab * c)']
      ],
      'area',
      'ab'
    );
  });

  describe('with a quantity called d', () => {
    mean(
      [
        ['dx', '(d * x)'],
        ['\\frac{d}{2}', '(d / 2)'],
        ['\\frac{d}{dx}x^2', 'slope{x}((x ^ 2))'],
        ['\\int x\\,dx', 'int{x}(x)']
      ],
      'd'
    );
  });
});

describe('names with a hat', () => {
  test.each([
    // a small change of one, like any other
    ['d\\hat{y}', 'dy_hat'],
    ['x\\,d\\hat{x}', '(x * dx_hat)'],
    ['2\\hat{x}d\\hat{x}', '((2 * x_hat) * dx_hat)'],
    ['d\\,\\hat{x}', '(d * x_hat)'],
    ['\\differentialD\\bar{\\theta}', 'dtheta_bar'],
    ['\\frac{dL}{d\\hat{y}}', '(dL / dy_hat)'],
    ['\\frac{d}{d\\hat{y}}\\hat{y}^2', 'slope{y_hat}((y_hat ^ 2))'],
    ['\\frac{\\partial L}{\\partial\\hat{y}}', 'partial{y_hat}(L)'],
    ['\\int_0^1\\hat{x}\\,d\\hat{x}+1', '(int{x_hat 0..1}(x_hat) + 1)'],
    ['\\sum\\hat{x}\\,d\\hat{x}', 'sum{}((x_hat * dx_hat))'],
    ['\\lim_{d\\hat{x}\\to0}d\\hat{x}', 'lim{dx_hat -> 0}(dx_hat)'],
    // the mark is on the y, wherever the subscript was written
    ['\\hat{y}_i', 'y_hat[i]'],
    ['\\hat{y_i}', 'y_hat[i]'],
    ['\\left(y_i-\\hat{y_i}\\right)^2', '((y[i] - y_hat[i]) ^ 2)'],
    ['d\\hat{y_i}', 'dy_hat[i]'],
    // not a word that ends in a hat
    ['mass\\hat{x}', '((((m * a) * s) * s) * x_hat)'],
    ['\\sin2\\hat{x}d\\hat{x}', '(sin((2 * x_hat)) * dx_hat)']
  ])('%s', (src, meaning) => {
    expect(latex(src)).toBe(meaning);
  });

  test('d is a quantity when somebody says so', () => {
    expect(latex('d\\hat{x}', 'd')).toBe('(d * x_hat)');
  });
});

describe('what only changes the looks', () => {
  mean([
    ['\\textcolor{red}{x}+1', '(x + 1)'],
    ['\\textcolor{#ff0000}{x+1}\\cdot2', '(x + (1 dot 2))'],
    ['\\color{red}x', 'x'],
    ['\\htmlData{mark=1,grab=1}{x}', 'x'],
    ['\\class{big}{x}', 'x'],
    ['\\cssId{one}{x}', 'x'],
    ['\\displaystyle\\frac12', '(1 / 2)'],
    ['{x}', 'x'],
    ['{{x}}^2', '(x ^ 2)'],
    ['a\\,b\\;c\\quad m\\ n\\!k', '(((((a * b) * c) * m) * n) * k)'],
    ['a~b', '(a * b)'],
    ['\\boxed{x=2}', 'define x as 2'],
    ['\\underline{x}', 'x'],
    ['{\\textcolor{red}{d}}x', 'dx'],
    ['\\frac{\\textcolor{red}{1}}{\\htmlData{mark=2}{2}}', '(1 / 2)'],
    ['x^{\\textcolor{red}{2}}', '(x ^ 2)'],
    ['\\mathord{\\textcolor{red}{x}^2}+1', '((x ^ 2) + 1)']
  ]);
});

describe('brackets and bars', () => {
  mean([
    ['\\left(x\\right)', 'x'],
    ['(x+1)y', '((x + 1) * y)'],
    ['\\bigl(x+1\\bigr)', '(x + 1)'],
    ['\\Bigg(x\\Bigg)', 'x'],
    ['\\lparen x\\rparen', 'x'],
    ['\\left(1,2\\right)', 'vector<1, 2>'],
    ['\\left(1,2,3\\right)', 'vector<1, 2, 3>'],
    ['\\left\\lbrack1,4,9\\right\\rbrack', 'list<1, 4, 9>'],
    ['[1,4,9]', 'list<1, 4, 9>'],
    ['\\lbrack1,2;3,4\\rbrack', 'matrix<1, 2; 3, 4>'],
    ['[1;2]', 'column<1, 2>'],
    ['[1,2,3;]', 'matrix<1, 2, 3>'],
    ['[x]', 'list<x>'],
    ['2[x+1]', '(2 * (x + 1))'],
    ['\\{x+1\\}y', '((x + 1) * y)'],
    ['|x|', 'size<x>'],
    ['\\left|x\\right|', 'size<x>'],
    ['\\lvert x\\rvert', 'size<x>'],
    ['|x||y|', '(size<x> * size<y>)'],
    ['|x-|y||', 'size<(x - size<y>)>'],
    ['||x|-1|', 'size<(size<x> - 1)>'],
    ['2|x|', '(2 * size<x>)'],
    ['\\|v\\|', 'norm<v>'],
    ['\\lVert v\\rVert', 'norm<v>'],
    ['\\left\\Vert v\\right\\Vert', 'norm<v>'],
    ['||v||', 'norm<v>'],
    ['\\left\\Vert v\\right\\Vert_2', 'norm<v>'],
    ['\\left\\lfloor x\\right\\rfloor', 'floor(x)'],
    ['\\lceil x\\rceil', 'ceil(x)']
  ]);
});

describe('lists that count', () => {
  mean([
    ['[1\\ldots5]', 'list<1 ... 5>'],
    ['[1\\dots5]', 'list<1 ... 5>'],
    ['[1...5]', 'list<1 ... 5>'],
    ['[1,\\ldots,5]', 'list<1 ... 5>'],
    ['[0,0.5\\ldots2]', 'list<0, 0.5 ... 2>'],
    ['[0,0.5,\\cdots,2]', 'list<0, 0.5 ... 2>'],
    ['[1,2,3,\\ldots,10]', 'list<1, 2 ... 10>']
  ]);
});

describe('tables', () => {
  mean([
    ['\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}', 'matrix<1, 2; 3, 4>'],
    ['\\begin{bmatrix}1&2\\\\3&4\\end{bmatrix}', 'matrix<1, 2; 3, 4>'],
    ['\\begin{matrix}1&2\\\\3&4\\end{matrix}', 'matrix<1, 2; 3, 4>'],
    ['\\left[\\begin{matrix}1&2\\\\3&4\\end{matrix}\\right]', 'matrix<1, 2; 3, 4>'],
    ['\\begin{pmatrix}1\\\\2\\end{pmatrix}', 'column<1, 2>'],
    ['\\begin{vmatrix}a&b\\\\c&d\\end{vmatrix}', 'size<matrix<a, b; c, d>>'],
    ['\\begin{bmatrix}1&2\\end{bmatrix}', 'matrix<1, 2>'],
    ['\\begin{bmatrix}1&2\\\\3&4\\end{bmatrix}^{-1}', '(matrix<1, 2; 3, 4> ^ -(1))'],
    ['\\begin{bmatrix}1&2\\\\3&4\\end{bmatrix}\\begin{pmatrix}1\\\\1\\end{pmatrix}', '(matrix<1, 2; 3, 4> * column<1, 1>)']
  ]);
});

describe('cases and conditions', () => {
  mean([
    ['\\begin{cases}-x&x<0\\\\x&\\text{otherwise}\\end{cases}', 'cases<-(x) if <x < 0>; x>'],
    ['\\begin{cases}-x&\\text{if }x<0\\\\x\\end{cases}', 'cases<-(x) if <x < 0>; x>'],
    ['\\begin{cases}0,&x<0\\\\1,&x\\ge0\\end{cases}', 'cases<0 if <x < 0>; 1 if <x >= 0>>'],
    ['\\left\\lbrace x<0:-x,x\\right\\rbrace', 'cases<-(x) if <x < 0>; x>'],
    ['f\\left(x\\right)\\left\\lbrace0<x<3\\right\\rbrace', '(f?(x) where <0 < x < 3>)'],
    ['x^2\\text{ if }x>0', '((x ^ 2) where <x > 0>)'],
    ['x>0\\land x<1', '(<x > 0> and <x < 1>)'],
    ['x>0\\text{ and }x<1', '(<x > 0> and <x < 1>)'],
    ['x<0\\lor x>1', '(<x < 0> or <x > 1>)'],
    ['a>0\\lor b>0\\land c>0', '(<a > 0> or (<b > 0> and <c > 0>))'],
    ['\\lnot x>0', 'not(<x > 0>)']
  ]);
});

describe('primes', () => {
  mean([
    ["f'\\left(x\\right)", "f'?(x)"],
    ["f''\\left(x\\right)", "f''?(x)"],
    ['f^{\\prime}\\left(x\\right)', "f'?(x)"],
    ['f^{\\prime\\prime}\\left(x\\right)', "f''?(x)"],
    ['f^\\prime(x)', "f'?(x)"],
    ['f^{(3)}\\left(x\\right)', "f'''?(x)"],
    ["f'", "f'"],
    ["\\sin'\\left(x\\right)", "sin'(x)"],
    ['f^{-1}\\left(x\\right)', '(f ^ -(1))?(x)'],
    ['f^2\\left(x\\right)', '(f ^ 2)?(x)'],
    ["(x^2)'", "(x ^ 2)'"]
  ]);
});

describe('percent, degrees and factorials', () => {
  mean([
    ['5\\%', '(5 / 100)'],
    ['5\\%x', '((5 / 100) * x)'],
    ['90^{\\circ}', '(90 * (pi / 180))'],
    ['90^\\circ', '(90 * (pi / 180))'],
    ['90\\degree', '(90 * (pi / 180))'],
    ['90°', '(90 * (pi / 180))'],
    ['\\sin90^{\\circ}', 'sin((90 * (pi / 180)))'],
    ['n!', 'n!'],
    ['2n!', '(2 * n!)'],
    ['\\left(n+1\\right)!', '(n + 1)!'],
    ['\\frac{1}{n!}', '(1 / n!)']
  ]);
});

describe('products', () => {
  mean([
    ['2x', '(2 * x)'],
    ['2\\cdot3', '(2 dot 3)'],
    ['2\\times3', '(2 cross 3)'],
    ['2*3', '(2 * 3)'],
    ['a\\odot b', '(a odot b)'],
    ['a/b', '(a / b)'],
    ['a\\div b', '(a / b)'],
    ['a/b/c', '((a / b) / c)'],
    ['a/bc', '((a / b) * c)'],
    ['a\\bmod b', '(a mod b)'],
    ['\\operatorname{mod}\\left(a,b\\right)', '(a mod b)'],
    ['-2x', '-((2 * x))'],
    ['-7\\bmod3', '(-(7) mod 3)'],
    ['2\\cdot-3', '(2 dot -(3))'],
    ['a+-b', '(a + -(b))'],
    ['--x', '-(-(x))'],
    ['+x', 'x'],
    ['a-b-c', '((a - b) - c)'],
    ['a-b+c', '((a - b) + c)'],
    ['a+b\\cdot c^2', '(a + (b dot (c ^ 2)))'],
    ['x3', 'x[3]'],
    ['x\\cdot3', '(x dot 3)']
  ]);
});

describe('functions', () => {
  mean([
    ['\\sin x', 'sin(x)'],
    ['\\sin\\left(x\\right)', 'sin(x)'],
    ['\\sin2x', 'sin((2 * x))'],
    ['\\sin2x\\cos x', '(sin((2 * x)) * cos(x))'],
    ['\\frac{1}{n2^n}', '(1 / (n * (2 ^ n)))'],
    ['x2^{-x}', '(x * (2 ^ -(x)))'],
    ['x2^2', '(x[2] ^ 2)'],
    ['x2^T', '(x[2] ^ T)'],
    ['\\sin x+1', '(sin(x) + 1)'],
    ['\\sin x\\,dx', '(sin(x) * dx)'],
    ['\\sin\\frac{x}{2}', 'sin((x / 2))'],
    ['\\sin-x', 'sin(-(x))'],
    ['\\sin^2x', '(sin(x) ^ 2)'],
    ['\\sin^2\\left(x\\right)', '(sin(x) ^ 2)'],
    ['\\sin\\left(x\\right)^2', '(sin(x) ^ 2)'],
    ['\\sin^{-1}x', 'arcsin(x)'],
    ['\\sinh^{-1}\\left(x\\right)', 'arcsinh(x)'],
    ['\\ln^{-1}\\left(x\\right)', '(ln ^ -(1))(x)'],
    ['\\ln\\left(x\\right)^{-1}', '(ln(x) ^ -(1))'],
    ['\\coth x', 'coth(x)'],
    ['\\operatorname{sgn}\\left(x\\right)', 'sign(x)'],
    // upright it is the trace, and letters next to each other are a product
    ['\\operatorname{tr}\\left(A\\right)', 'trace(A)'],
    ['tr\\left(A\\right)', '(t * r?(A))'],
    ['\\log_28', 'log(8, 2)'],
    ['\\log_{2}\\left(8\\right)', 'log(8, 2)'],
    ['\\log_2^3x', '(log(x, 2) ^ 3)'],
    ['\\ln\\sin x', 'ln(sin(x))'],
    ['\\max\\left(a,b\\right)', 'max(a, b)'],
    ['\\operatorname{rect}\\left(x,0,dx,y\\right)', 'rect(x, 0, dx, y)'],
    ['\\operatorname{random}\\left(\\right)', 'random()'],
    ['\\operatorname{tg}x', 'tan(x)'],
    ['\\arctan\\left(x\\right)', 'arctan(x)'],
    ['f\\left(x\\right)', 'f?(x)'],
    ['f\\left(x,y\\right)', 'f?(x, y)'],
    ['a\\left(b+c\\right)', 'a?((b + c))'],
    ['2\\left(b+c\\right)', '(2 * (b + c))'],
    ['f\\left(x\\right)\\left(y\\right)', '(f?(x) * y)'],
    ['f_1\\left(x\\right)', 'f[1]?(x)'],
    ['\\mathrm{loss}\\left(w\\right)', 'loss?(w)'],
    ['\\pi\\left(x+1\\right)', '(pi * (x + 1))'],
    ['x\\mapsto x^2', '(x => (x ^ 2))'],
    ['\\left(x,y\\right)\\mapsto xy', '(x, y => (x * y))'],
    ['\\left(x\\mapsto x^2\\right)\\left(3\\right)', '(x => (x ^ 2))(3)'],
    ['\\operatorname{iterate}\\left(\\cos,1,20\\right)', 'iterate(cos, 1, 20)']
  ]);

  test('a name can be used for something else than the function', () => {
    expect(latex('\\operatorname{length}+1', 'length')).toBe('(length + 1)');
    expect(latex('length+1', 'length')).toBe('(length + 1)');
  });
});

describe('sums and products', () => {
  mean([
    ['\\sum x^2dx', 'sum{}(((x ^ 2) * dx))'],
    ['\\sum x\\,dx+1', '(sum{}((x * dx)) + 1)'],
    ['\\sum_{n=1}^{10}n^2', 'sum{n=1..10}((n ^ 2))'],
    ['\\sum_{n=1}^{\\infty}\\frac{1}{n^2}', 'sum{n=1..infinity}((1 / (n ^ 2)))'],
    ['\\sum^{10}_{n=1}n', 'sum{n=1..10}(n)'],
    ['\\sum\\limits_{n=1}^{10}n', 'sum{n=1..10}(n)'],
    ['\\sum_{x}xy\\,dx', 'sum{x}(((x * y) * dx))'],
    ['\\sum_xxy', 'sum{x}((x * y))'],
    ['\\sum_{x,y}xy', 'sum{x, y}((x * y))'],
    ['\\sum_{x<2}x\\,dx', 'sum{<x < 2>}((x * dx))'],
    ['\\sum_{t<T}v\\left(t\\right)dt', 'sum{<t < T>}((v?(t) * dt))'],
    ['\\prod_{k=1}^{5}k', 'prod{k=1..5}(k)'],
    ['2\\sum_{n=1}^3n', '(2 * sum{n=1..3}(n))'],
    ['\\sum_{n=1}^3-n', 'sum{n=1..3}(-(n))'],
    ['\\sum_{i=1}^3\\sum_{j=1}^3ij', 'sum{i=1..3}(sum{j=1..3}((i * j)))'],
    ['\\left(\\sum x\\right)y', '(sum{}(x) * y)'],
    ['\\frac{\\sum x}{2}', '(sum{}(x) / 2)'],
    ['\\sum_{x\\in\\left\\lbrack0,1\\right\\rbrack}x', 'sum{<x in <0 -> 1>>}(x)']
  ]);
});

describe('integrals', () => {
  mean([
    ['\\int x^2\\,dx', 'int{x}((x ^ 2))'],
    ['\\int_0^8t\\left(8-t\\right)dt', 'int{t 0..8}(t?((8 - t)))'],
    ['\\int_{0}^{\\infty}e^{-x}\\,dx', 'int{x 0..infinity}((e ^ -(x)))'],
    ['\\int_0^1x^2+1\\,dx+5', '(int{x 0..1}(((x ^ 2) + 1)) + 5)'],
    ['\\int\\frac{dx}{x}', 'int{x}((1 / x))'],
    ['\\int\\frac{x\\,dx}{1+x^2}', 'int{x}((x / (1 + (x ^ 2))))'],
    ['\\int dx', 'int{x}(1)'],
    ['\\int_0^1\\int_0^xxy\\,dy\\,dx', 'int{x 0..1}(int{y 0..x}((x * y)))'],
    ['\\iint xy\\,dx\\,dy', 'int{y}(int{x}((x * y)))'],
    ['\\int x\\,\\differentialD x', 'int{x}(x)'],
    ['\\int x\\,\\mathrm{d}x', 'int{x}(x)'],
    ['\\int\\sin\\theta\\,d\\theta', 'int{theta}(sin(theta))'],
    ['\\int_a^bf\\left(x\\right)dx', 'int{x a..b}(f?(x))'],
    ['\\int f\\left(x\\right)dx\\cdot2', '(int{x}(f?(x)) dot 2)'],
    ['\\int\\frac{dy}{dx}\\,dx', 'int{x}((dy / dx))']
  ]);
});

describe('limits', () => {
  mean([
    ['\\lim_{h\\to0}\\frac{h}{h}', 'lim{h -> 0}((h / h))'],
    ['\\lim_{x\\rightarrow\\infty}\\frac1x', 'lim{x -> infinity}((1 / x))'],
    ['\\lim_{x\\to0^+}\\frac1x', 'lim{x -> 0 from above}((1 / x))'],
    ['\\lim_{x\\to0^{-}}\\frac1x', 'lim{x -> 0 from below}((1 / x))'],
    ['\\lim_{x\\to0}x+1', '(lim{x -> 0}(x) + 1)'],
    ['\\lim_{\\theta\\to0}\\frac{\\sin\\theta}{\\theta}', 'lim{theta -> 0}((sin(theta) / theta))']
  ]);
});

describe('derivatives', () => {
  mean([
    ['\\frac{d}{dx}x^2', 'slope{x}((x ^ 2))'],
    ['\\frac{d}{dx}\\left(x^2+1\\right)', 'slope{x}(((x ^ 2) + 1))'],
    ['\\frac{d}{dx}x^2+1', '(slope{x}((x ^ 2)) + 1)'],
    ['\\frac{\\mathrm{d}}{\\mathrm{d}x}x^2', 'slope{x}((x ^ 2))'],
    ['\\frac{\\differentialD}{\\differentialD x}x^2', 'slope{x}((x ^ 2))'],
    ['\\frac{d^2}{dx^2}x^3', 'slope{x 2}((x ^ 3))'],
    ['\\frac{d^2f}{dx^2}', 'slope{x 2}(f)'],
    ['\\frac{d^{2}f}{dx^{2}}', 'slope{x 2}(f)'],
    ['\\frac{\\partial f}{\\partial x}', 'partial{x}(f)'],
    ['\\frac{\\partial}{\\partial x}x^2y', 'partial{x}(((x ^ 2) * y))'],
    ['\\frac{\\partial^2f}{\\partial x\\partial y}', 'partial{x}(partial{y}(f))'],
    ['\\frac{\\partial^2f}{\\partial x^2}', 'partial{x 2}(f)'],
    ['\\frac{\\partial f}{\\partial x}\\left(1,2\\right)', 'partial{x}(f)?(1, 2)'],
    ['\\frac{\\partial f}{\\partial x_1}', 'partial{x_1}(f)'],
    ['\\partial_xf', 'partial{x}(f)'],
    ['\\frac{df}{dx}', '(df / dx)'],
    ['\\frac{\\differentialD f}{\\differentialD x}', '(df / dx)'],
    ['\\frac{df}{d\\theta}', '(df / dtheta)'],
    ['\\frac{d\\theta}{dt}^2', '((dtheta / dt) ^ 2)'],
    ['\\frac{dg}{dt}\\left(2\\right)', '(dg / dt)?(2)'],
    ['3\\frac{dg}{dt}\\left(2\\right)+1', '((3 * (dg / dt)?(2)) + 1)'],
    ['\\frac{dg}{dt}\\left(2\\right)^2', '((dg / dt)?(2) ^? 2)'],
    ['\\frac{dg}{dt}\\frac{dt}{dx}', '((dg / dt) * (dt / dx))'],
    ['\\frac{a}{b}\\left(2\\right)', '((a / b) * 2)'],
    ['\\frac{d^2g}{dt^2}\\left(2\\right)', 'slope{t 2}(g)?(2)']
  ]);
});

describe('at a place', () => {
  mean([
    ['x^2|_{x=3}', 'bar{x}<(x ^ 2)>(3)'],
    ['\\left.x^2\\right|_{x=3}', 'bar{x}<(x ^ 2)>(3)'],
    ['\\left.x^2+x\\right|_{x=3}', 'bar{x}<((x ^ 2) + x)>(3)'],
    ['x^2\\Big|_{x=3}', 'bar{x}<(x ^ 2)>(3)'],
    ['\\frac{dg}{dt}|_{t=2}', 'bar{t}<(dg / dt)>(2)'],
    ['\\left.\\frac{dg}{dt}\\right|_2', 'bar{}<(dg / dt)>(2)'],
    ['\\left.xy\\right|_{x=1,y=2}', 'bar{x, y}<(x * y)>(1, 2)'],
    ['\\left.\\frac{\\partial f}{\\partial x}\\right|_{\\left(1,2\\right)}', 'partial{x}(f)(1, 2)'],
    ['\\nabla f|_{\\left(1,2\\right)}', 'nabla(f)(1, 2)'],
    // how much it grows
    ['x^2|_0^3', '(bar{}<(x ^ 2)>(3) - bar{}<(x ^ 2)>(0))'],
    ['x^2|^3_0', '(bar{}<(x ^ 2)>(3) - bar{}<(x ^ 2)>(0))'],
    ['x^2|_{x=0}^{x=3}', '(bar{x}<(x ^ 2)>(3) - bar{x}<(x ^ 2)>(0))'],
    ['x^2|_{x=0}^3', '(bar{x}<(x ^ 2)>(3) - bar{x}<(x ^ 2)>(0))'],
    ['\\left[x^2\\right]_0^3', '(bar{}<(x ^ 2)>(3) - bar{}<(x ^ 2)>(0))'],
    ['\\left[x^2+x\\right]_{x=3}', 'bar{x}<((x ^ 2) + x)>(3)'],
    // it belongs to the whole product before it, and comes after everything that works on one
    ['2x|_{x=3}', 'bar{x}<(2 * x)>(3)'],
    ['-x^2|_{x=3}', '-(bar{x}<(x ^ 2)>(3))'],
    ['x|_{x=3}y', '(bar{x}<x>(3) * y)'],
    ['1+x|_{x=3}', '(1 + bar{x}<x>(3))'],
    ['\\left(x^2+x\\right)|_{x=3}', 'bar{x}<((x ^ 2) + x)>(3)'],
    ['x+\\left(x^2+x\\right)|_{x=3}', '(x + bar{x}<((x ^ 2) + x)>(3))'],
    ['x+\\frac{dy}{dx}|_{x=3}', '(x + bar{x}<(dy / dx)>(3))'],
    ['\\frac{d}{dx}x^2|_{x=3}', 'bar{x}<slope{x}((x ^ 2))>(3)'],
    ['\\sum_{n=1}^3nx|_{x=2}', 'bar{x}<sum{n=1..3}((n * x))>(2)'],
    ['\\sin x|_0^\\pi', '(bar{}<sin(x)>(pi) - bar{}<sin(x)>(0))'],
    ['\\int_0^1x\\,dx|_{x=2}', 'bar{x}<int{x 0..1}(x)>(2)'],
    // all other bars are what they were
    ['|x|', 'size<x>'],
    ['|x|_{x=3}', 'size<x>[<x = 3>]'],
    ['|x||_{x=3}', 'bar{x}<size<x>>(3)']
  ]);
});

describe('d of an expression', () => {
  mean([
    ['d(x^2)', 'd?((x ^ 2))'],
    ['d\\left(x^2\\right)', 'd?((x ^ 2))'],
    ['\\differentialD\\left(x^2\\right)', 'd?((x ^ 2))'],
    ['\\mathrm{d}\\left(x^2\\right)', 'd?((x ^ 2))'],
    ['2\\,d\\left(x^2\\right)', '(2 * d?((x ^ 2)))'],
    ['d\\left(x^2\\right)=2x\\,dx', 'claim <d?((x ^ 2)) = ((2 * x) * dx)>'],
    ['\\frac{d\\left(x^2\\right)}{dx}', '(d?((x ^ 2)) / dx)'],
    ['\\frac{\\mathrm{d}\\left(x^2\\right)}{\\mathrm{d}x}', '(d?((x ^ 2)) / dx)'],
    ['\\frac{d}{dx}\\left(x^2\\right)', 'slope{x}((x ^ 2))'],
    ['dx^2', '(dx ^ 2)'],
    ['dx^2+dy^2', '((dx ^ 2) + (dy ^ 2))']
  ]);
});

describe('the gradient', () => {
  mean([
    ['\\nabla f', 'nabla(f)'],
    ['\\nabla f\\left(1,2\\right)', 'nabla(f)(1, 2)'],
    ['\\nabla\\left(x^2+y^2\\right)', 'nabla(((x ^ 2) + (y ^ 2)))'],
    ['\\nabla f\\cdot v', '(nabla(f) dot v)'],
    ['\\nabla\\cdot F', '(nabla dot F)'],
    ['\\nabla\\times F', '(nabla cross F)'],
    ['w-0.1\\nabla L\\left(w\\right)', '(w - (0.1 * nabla(L)(w)))']
  ]);
});

describe('relations and arrows', () => {
  mean([
    ['a<b', 'claim <a < b>'],
    ['a\\lt b', 'claim <a < b>'],
    ['a\\gt b', 'claim <a > b>'],
    ['a\\le b', 'claim <a <= b>'],
    ['a\\leq b', 'claim <a <= b>'],
    ['a\\leqslant b', 'claim <a <= b>'],
    ['a\\geq b', 'claim <a >= b>'],
    ['a\\ge b', 'claim <a >= b>'],
    ['a\\ne b', 'claim <a != b>'],
    ['a\\neq b', 'claim <a != b>'],
    ['a\\approx b', 'claim <a ~ b>'],
    ['0<x\\le3', 'claim <0 < x <= 3>'],
    ['2x=4', 'claim <(2 * x) = 4>'],
    ['a:=2', 'define a as 2'],
    ['a\\coloneq2', 'define a as 2'],
    ['0\\to3', '<0 -> 3>'],
    ['0\\rightarrow3', '<0 -> 3>'],
    ['a<b\\le c', 'claim <a < b <= c>']
  ]);
});

describe('numbers', () => {
  mean([
    ['0.10', '0.1'],
    ['.5', '0.5'],
    ['3.', '3'],
    ['1e-3', '0.001'],
    ['2.5e-3', '0.0025'],
    ['2e-1', '((2 * e) - 1)'],
    ['10^{-3}', '(10 ^ -(3))'],
    ['½', '(1 / 2)']
  ]);
});

describe('words', () => {
  mean([
    ['\\operatorname{label}\\left(\\text{a word},P\\right)', 'label("a word", P)'],
    ['\\operatorname{label}\\left("a word",P\\right)', 'label("a word", P)'],
    ['9.8\\,\\text{m/s}', '9.8'],
    ['9.8\\,\\text{m/s}^2', '9.8'],
    ['v=3\\text{ m/s}', 'define v as 3'],
    ['\\operatorname{label}\\left(\\text{if},P\\right)', 'label("if", P)']
  ]);
});
