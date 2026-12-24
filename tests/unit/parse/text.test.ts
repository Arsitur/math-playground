import { describe, expect, test } from 'vitest';
import { typed } from './say';

type Rows = readonly (readonly [src: string, meaning: string])[];

const mean = (rows: Rows, ...words: string[]): void =>
  test.each(rows)('%s', (src, meaning) => {
    expect(typed(src, ...words)).toBe(meaning);
  });

describe('everything that is typed in docs/LANGUAGE.md', () => {
  describe('1. naming things', () => {
    mean([
      ['a = 2', 'define a as 2'],
      ['f(x) = x(8 - x)', 'define f(x) as x?((8 - x))'],
      ['v = (1, 2)', 'define v as vector<1, 2>'],
      ['A = [1, 2; 3, 4]', 'define A as matrix<1, 2; 3, 4>'],
      ['loss = (y - p)^2', 'define loss as ((y - p) ^ 2)'],
      ['v_0 = 3', 'define v_0 as 3'],
      ['x_max = 10', 'define x_max as 10'],
      ['a = 1, b = 2', 'define a as 1 ; define b as 2']
    ]);
  });

  describe('2. running quantities', () => {
    mean([
      ['x = 0 -> 3', 'define x as <0 -> 3>'],
      ['dx = 0.001', 'define dx as 0.001'],
      ['n = 1 -> 10', 'define n as <1 -> 10>'],
      ['x in [0, 3]', 'define x as <0 -> 3>'],
      ['x^2 dx', '((x ^ 2) * dx)'],
      ['x y dx dy', '(((x * y) * dx) * dy)']
    ]);
  });

  describe('3. adding up', () => {
    mean([
      ['sum x^2 dx', 'sum{}(((x ^ 2) * dx))'],
      ['sum_x x y dx', 'sum{x}(((x * y) * dx))'],
      ['sum_{x < 2} x^2 dx', 'sum{<x < 2>}(((x ^ 2) * dx))'],
      ['sum_{n=1}^{10} n^2', 'sum{n=1..10}((n ^ 2))'],
      ['sum_{n=0}^{oo} 1/n!', 'sum{n=0..infinity}((1 / n!))'],
      ['prod_{k=1}^{5} k', 'prod{k=1..5}(k)'],
      ['sum x dx + 1', '(sum{}((x * dx)) + 1)'],
      ['sum 2 pi r dr', 'sum{}((((2 * pi) * r) * dr))'],
      ['sum t(8-t) dt', 'sum{}((t?((8 - t)) * dt))'],
      ['s(T) = sum_{t < T} v(t) dt', 'define s(T) as sum{<t < T>}((v?(t) * dt))'],
      ['mean(sin x)', 'mean(sin(x))']
    ]);
  });

  describe('4. nudges are real', () => {
    mean([
      ['df', 'df'],
      ['df/dx', '(df / dx)'],
      ["f'(x)", "f'?(x)"],
      ['2x dx', '((2 * x) * dx)'],
      ['2x dx + 2y dy', '(((2 * x) * dx) + ((2 * y) * dy))'],
      ['ddf', 'ddf'],
      ['d(x^2)', 'd?((x ^ 2))'],
      ['d(x y) = x dy', 'claim <d?((x * y)) = (x * dy)>'],
      ['s = x^2 + y^2', 'define s as ((x ^ 2) + (y ^ 2))'],
      ['df = 2x dx', 'define df as ((2 * x) * dx)'],
      ['dz/dx = dz/dy dy/dx', 'claim <(dz / dx) = ((dz / dy) * (dy / dx))>'],
      ['x df/dx + 1', '((x * (df / dx)) + 1)'],
      ['(x df)/dx', '((x * df) / dx)'],
      ['d/dx x^3', 'slope{x}((x ^ 3))'],
      ["f'(1)", "f'?(1)"],
      ["f''(0)", "f''?(0)"],
      ['int_0^8 t(8 - t) dt', 'int{t 0..8}(t?((8 - t)))'],
      ['int_0^oo e^(-x) dx', 'int{x 0..infinity}((e ^ -(x)))'],
      ['int x^2 dx', 'int{x}((x ^ 2))'],
      [
        'lim_{h->0} ((2+h)^3 - 2^3)/h',
        'lim{h -> 0}(((((2 + h) ^ 3) - (2 ^ 3)) / h))'
      ],
      ['lim_{x->1} sin(pi x)/(x^2 - 1)', 'lim{x -> 1}((sin((pi * x)) / ((x ^ 2) - 1)))'],
      ['grad f(1, 2)', 'nabla(f)(1, 2)'],
      ['∂f/∂x (1, 2)', 'partial{x}(f)?(1, 2)'],
      ['∂_x f(1, 2)', 'partial{x}(f?(1, 2))'],
      ['dg/dt(2)', '(dg / dt)?(2)'],
      ['3 dg/dt(2)^2', '(3 * ((dg / dt)?(2) ^? 2))'],
      ['dg/dt|_{t=2}', 'bar{t}<(dg / dt)>(2)'],
      ['dg/dt|_2', 'bar{}<(dg / dt)>(2)'],
      ['d/dx x^2|_{x=3}', 'bar{x}<slope{x}((x ^ 2))>(3)'],
      ['x^3/3|_0^3', '(bar{}<((x ^ 3) / 3)>(3) - bar{}<((x ^ 3) / 3)>(0))'],
      ['[x^3/3]_0^3', '(bar{}<((x ^ 3) / 3)>(3) - bar{}<((x ^ 3) / 3)>(0))'],
      ['-e^(-x)|_0^oo', '-((bar{}<(e ^ -(x))>(infinity) - bar{}<(e ^ -(x))>(0)))'],
      ['dx -> 0', 'drive dx to 0']
    ]);
  });

  describe('5. building shapes out of pieces', () => {
    mean([
      ['(x, y)', 'vector<x, y>'],
      ['segment(P, Q)', 'segment(P, Q)'],
      ['rect(x, y, w, h)', 'rect(x, y, w, h)'],
      ['ring(C, r, dr)', 'ring(C, r, dr)'],
      ['label("text", P)', 'label("text", P)'],
      ['brace(P, Q, "text")', 'brace(P, Q, "text")'],
      ['area(S)', 'area(S)'],
      ['A S', '(A * S)'],
      ['r = 0 -> 3,  dr = 0.1', 'define r as <0 -> 3> ; define dr as 0.1'],
      ['ring((0,0), r, dr)', 'ring(vector<0, 0>, r, dr)'],
      ['rect(r, 0, dr, 2 pi r)', 'rect(r, 0, dr, ((2 * pi) * r))'],
      [
        'morph(ring((0,0), r, dr), rect(r, 0, dr, 2 pi r), t)',
        'morph(ring(vector<0, 0>, r, dr), rect(r, 0, dr, ((2 * pi) * r)), t)'
      ]
    ]);
  });

  describe('6. sequences', () => {
    mean([
      ['a_n = 1/n^2', 'define a[n] as (1 / (n ^ 2))'],
      ['x_0 = 1', 'define x_0 as 1'],
      ['x_{n+1} = 1 + 1/x_n', 'define x[n+1] as (1 + (1 / x[n]))'],
      ['w_0 = (3, 2)', 'define w_0 as vector<3, 2>'],
      ['w_{n+1} = w_n - 0.1 grad L(w_n)', 'define w[n+1] as (w[n] - (0.1 * nabla(L)(w[n])))'],
      ['x_5', 'x[5]'],
      ['x_n', 'x[n]']
    ]);
  });

  describe('7. claims', () => {
    mean([
      [
        '(a + b)^2 = a^2 + 2 a b + b^2',
        'claim <((a + b) ^ 2) = (((a ^ 2) + ((2 * a) * b)) + (b ^ 2))>'
      ],
      ['x^2 = 4', 'claim <(x ^ 2) = 4>'],
      ['x^2 = -1', 'claim <(x ^ 2) = -(1)>'],
      ['sin(x)^2 + cos(x)^2 = 1', 'claim <((sin(x) ^ 2) + (cos(x) ^ 2)) = 1>'],
      ['sum_{k=1}^{n} k = n(n+1)/2', 'claim <sum{k=1..n}(k) = (n?((n + 1)) / 2)>'],
      ['2 + 2 = 5', 'claim <(2 + 2) = 5>'],
      ['a = b = c', 'define a as b also c'],
      ['sum 2 pi r dr = 9 pi', 'claim <sum{}((((2 * pi) * r) * dr)) = (9 * pi)>']
    ]);
  });

  describe('8. vectors, matrices, lists', () => {
    mean([
      ['(1,2) + (3,4)', '(vector<1, 2> + vector<3, 4>)'],
      ['(1,2) . (3,4)', '(vector<1, 2> dot vector<3, 4>)'],
      ['(1,0,0) xx (0,1,0)', '(vector<1, 0, 0> cross vector<0, 1, 0>)'],
      ['[1,2;3,4] (1,1)', '(matrix<1, 2; 3, 4> * vector<1, 1>)'],
      ['[1,2;3,4][0,1;1,0]', '(matrix<1, 2; 3, 4> * matrix<0, 1; 1, 0>)'],
      ['det [1,2;3,4]', 'det(matrix<1, 2; 3, 4>)'],
      ['[1,2;3,4]^-1', '(matrix<1, 2; 3, 4> ^ -(1))'],
      ['A^T', '(A ^ T)'],
      ['||v||', 'norm<v>'],
      ['v_1', 'v[1]'],
      ['A_{1,2}', 'A[1, 2]'],
      ['[1, 4, 9]', 'list<1, 4, 9>'],
      ['[1 ... 5]', 'list<1 ... 5>'],
      ['[0, 0.5 ... 2]', 'list<0, 0.5 ... 2>'],
      ['[1,2,3] + 1', '(list<1, 2, 3> + 1)'],
      ['relu(v)', 'relu(v)']
    ]);
  });

  describe('9. everything else', () => {
    mean([
      ['{x < 0: -x, x}', 'cases<-(x) if <x < 0>; x>'],
      ['f(x) {0 < x < 3}', '(f?(x) where <0 < x < 3>)'],
      ['x |-> x^2', '(x => (x ^ 2))'],
      ['|x|', 'size<x>'],
      ['n!', 'n!'],
      ['5%', '(5 / 100)'],
      ['90°', '(90 * (pi / 180))'],
      ['a mod b', '(a mod b)'],
      ['mod(a, b)', '(a mod b)'],
      ['n + mod(i j, 4)^2', '(n + (((i * j) mod 4) ^ 2))'],
      ['random()', 'random()'],
      ['random(100)', 'random(100)'],
      ['e^(i pi) = -1', 'claim <(e ^ (i * pi)) = -(1)>']
    ]);
  });
});

describe('signs that are typed', () => {
  mean([
    ['a <= b', 'claim <a <= b>'],
    ['a >= b', 'claim <a >= b>'],
    ['a != b', 'claim <a != b>'],
    ['a ~ b', 'claim <a ~ b>'],
    ['a := 2', 'define a as 2'],
    ['2 * 3', '(2 dot 3)'],
    ['2 · 3', '(2 dot 3)'],
    ['2 × 3', '(2 cross 3)'],
    ['2 xx 3', '(2 cross 3)'],
    ['a − b', '(a - b)'],
    ['0 → 3', '<0 -> 3>'],
    ['x ↦ x + 1', '(x => (x + 1))'],
    ['x ≤ 3', 'claim <x <= 3>'],
    ['x ∈ [0, 3]', 'define x as <0 -> 3>'],
    ['√2', 'sqrt(2)'],
    ['∞', 'infinity'],
    ['∑ x', 'sum{}(x)'],
    ['∫ x dx', 'int{x}(x)'],
    ['∇f', 'nabla(f)'],
    ['½ x', '((1 / 2) * x)'],
    ['x² + x³', '((x ^ 2) + (x ^ 3))'],
    ['x₁', 'x[1]'],
    ['θ', 'theta']
  ]);
});

describe('names that are typed', () => {
  mean([
    ['alpha', 'alpha'],
    ['2 pi', '(2 * pi)'],
    ['2pi r', '((2 * pi) * r)'],
    ['dtheta', 'dtheta'],
    ['x_hat', 'x_hat'],
    ['i_hat + j_hat', '(i_hat + j_hat)'],
    ['y_hat_i', 'y_hat[i]'],
    ['y_i_hat', 'y_hat[i]'],
    ['x_hat dx_hat', '(x_hat * dx_hat)'],
    ['v_max', 'v[max]'],
    ['x1', 'x[1]'],
    ['x_10', 'x[10]'],
    ['xy', '(x * y)'],
    ['r cos(theta)', '(r * cos(theta))'],
    ['epsilon', 'epsilon'],
    ['infinity', 'infinity'],
    ['oo', 'infinity']
  ]);
});

describe('exponents and fractions that are typed', () => {
  mean([
    ['x^10', '(x ^ 10)'],
    ['x^(1/2)', '(x ^ (1 / 2))'],
    ['x^-1', '(x ^ -(1))'],
    ['x^-1 y', '((x ^ -(1)) * y)'],
    ['2^x y', '((2 ^ x) * y)'],
    ['x^y^2', '(x ^ (y ^ 2))'],
    ['-x^2', '-((x ^ 2))'],
    ['1/2 x', '((1 / 2) * x)'],
    ['1/2x', '((1 / 2) * x)'],
    ['a/b/c', '((a / b) / c)'],
    ['a/(b c)', '(a / (b * c))'],
    ['x^2/2', '((x ^ 2) / 2)'],
    ['1e-3', '0.001'],
    ['2.5e-3 x', '(0.0025 * x)'],
    ['2e3', '2000'],
    ['x_n^2', '(x[n] ^ 2)'],
    ['x_{n+1}^2', '(x[(n + 1)] ^ 2)'],
    ['x_(n+1)', 'x[(n + 1)]']
  ]);
});

describe('functions that are typed', () => {
  mean([
    ['sin x', 'sin(x)'],
    ['sin 2x cos x', '(sin((2 * x)) * cos(x))'],
    ['sin^2 x', '(sin(x) ^ 2)'],
    ['sin^-1 x', 'arcsin(x)'],
    ['log_2 8', 'log(8, 2)'],
    ['log_2(8)', 'log(8, 2)'],
    ['sqrt(x)', 'sqrt(x)'],
    ['sqrt x', 'sqrt(x)'],
    ['root(x, 3)', 'root(x, 3)'],
    ['choose(n, k)', 'choose(n, k)'],
    ['sum(1, 2, 3)', 'sum(1, 2, 3)'],
    ['sum (x + 1)', 'sum{}((x + 1))'],
    ['f(x)(y + 1)', '(f?(x) * (y + 1))'],
    ['f (x)', 'f?(x)'],
    ['f^2(x)', '(f ^ 2)?(x)'],
    ['f^(-1)(x)', '(f ^ -(1))?(x)'],
    ["f'''(x)", "f'''?(x)"],
    ['f^(4)(x)', "f''''?(x)"],
    ['(x |-> x^2)(3)', '(x => (x ^ 2))(3)'],
    ['iterate(cos, 1, 20)', 'iterate(cos, 1, 20)'],
    ['apply(x |-> x^2, 3) + sin 2', '(apply((x => (x ^ 2)), 3) + sin(2))'],
    ['f(sin, x |-> x) sin x', '(f?(sin, (x => x)) * sin(x))']
  ]);
});

describe('calculus that is typed', () => {
  mean([
    ['d/dx (x^2)', 'slope{x}((x ^ 2))'],
    ['d/dx(x^2)', 'slope{x}((x ^ 2))'],
    ['d(x^2)/dx', '(d?((x ^ 2)) / dx)'],
    ['dx^2', '(dx ^ 2)'],
    ['d^2/dx^2 x^3', 'slope{x 2}((x ^ 3))'],
    ['d^2f/dx^2', 'slope{x 2}(f)'],
    ['d^2 f/dx^2', 'slope{x 2}(f)'],
    ['d^2 (x^3)/dx^2', 'slope{x 2}((x ^ 3))'],
    ['∂f/∂x', 'partial{x}(f)'],
    ['∂(x^2 y)/∂x', 'partial{x}(((x ^ 2) * y))'],
    ['∂^2 f/∂x∂y', 'partial{x}(partial{y}(f))'],
    ['∂f/∂x (1, 2)', 'partial{x}(f)?(1, 2)'],
    ['∂/∂x ∂f/∂y', 'partial{x}(partial{y}(f))'],
    ['int ||x| - 1| dx', 'int{x}(size<(size<x> - 1)>)'],
    ['int_1^7 dx', 'int{x 1..7}(1)'],
    ['int x dx/(1 + x^2)', 'int{x}((x / (1 + (x ^ 2))))'],
    ['int d/dx f(x) dx', 'int{x}(slope{x}(f?(x)))'],
    ['int dy/dx dx', 'int{x}((dy / dx))'],
    ['int_0^1 int_0^x x y dy dx', 'int{x 0..1}(int{y 0..x}((x * y)))'],
    ['int_(1,2)^(3,4) x dx', 'int{x vector<1, 2>..vector<3, 4>}(x)'],
    ['lim_{x->0+} 1/x', 'lim{x -> 0 from above}((1 / x))'],
    ['lim_{x->0^-} 1/x', 'lim{x -> 0 from below}((1 / x))'],
    ['lim_(h->0) h', 'lim{h -> 0}(h)'],
    ['sum_(n=1)^10 n', 'sum{n=1..10}(n)'],
    ['sum_{n=1 -> 10} n', 'sum{n=1..10}(n)'],
    ['sum_{i=j and i>2} i', 'sum{(<i = j> and <i > 2>)}(i)'],
    ['grad . F', '(nabla dot F)'],
    ['grad xx F', '(nabla cross F)']
  ]);
});

describe('bars and brackets that are typed', () => {
  mean([
    ['|x - 1| + |y|', '(size<(x - 1)> + size<y>)'],
    ['||x| - 1|', 'size<(size<x> - 1)>'],
    ['2|x|', '(2 * size<x>)'],
    ['[1; 2]', 'column<1, 2>'],
    ['[1, 2, 3;]', 'matrix<1, 2, 3>'],
    ['[x]', 'list<x>'],
    ['[[1], [2]]', 'list<list<1>, list<2>>'],
    ['2[x + 1]', '(2 * (x + 1))'],
    ['x > 2 and x < 5', '(<x > 2> and <x < 5>)'],
    ['not x > 2', 'not(<x > 2>)'],
    ['x if x > 0', '(x where <x > 0>)'],
    ['{x if x > 0, -x otherwise}', 'cases<x if <x > 0>; -(x)>']
  ]);
});

describe('words that somebody has defined', () => {
  mean(
    [
      ['2 loss', '(2 * loss)'],
      ['loss dx', '(loss * dx)'],
      ['dloss', 'dloss'],
      ['sum loss', 'sum{}(loss)'],
      ['loss_1', 'loss[1]']
    ],
    'loss'
  );

  test('a line knows its own words everywhere', () => {
    expect(typed('loss = 2, 3 loss')).toBe('define loss as 2 ; (3 * loss)');
    expect(typed('cost(weight) = weight^2')).toBe('define cost(weight) as (weight ^ 2)');
    expect(typed('sum_{step=1}^{3} step^2')).toBe('sum{step=1..3}((step ^ 2))');
    expect(typed('size |-> size + 1')).toBe('(size => (size + 1))');
  });

  test('a word for a sign can be the name of something', () => {
    expect(typed('sum + 1', 'sum')).toBe('(sum + 1)');
    expect(typed('2 mod', 'mod')).toBe('(2 * mod)');
  });

  test('nothing else can be called π or ∞', () => {
    expect(typed('pi = 3')).toBe('claim <pi = 3>');
    expect(typed('oo = 3')).toBe('claim <infinity = 3>');
  });
});
