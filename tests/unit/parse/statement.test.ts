import { describe, expect, test } from 'vitest';
import { flatName, type Statement } from '../../../src/lib/math/ast';
import { definedNames, parse } from '../../../src/lib/math/parse';
import { brief, latex, typed } from './say';

type Rows = readonly (readonly [src: string, meaning: string])[];

const mean = (rows: Rows, ...words: string[]): void =>
  test.each(rows)('%s', (src, meaning) => {
    expect(latex(src, ...words)).toBe(meaning);
  });

const only = (src: string, format: 'latex' | 'text' = 'text'): Statement => {
  const parsed = parse(src, { format });
  if (!parsed.ok) throw new Error(parsed.message);
  expect(parsed.parts).toHaveLength(1);
  return parsed.parts[0];
};

describe('definitions', () => {
  mean([
    ['a=2', 'define a as 2'],
    ['ab=3', 'define ab as 3'],
    ['loss=3', 'define loss as 3'],
    ['\\mathrm{loss}=3', 'define loss as 3'],
    ['\\alpha=1', 'define alpha as 1'],
    ['\\hat{x}=1', 'define x_hat as 1'],
    ['d\\hat{x}=0.1', 'define dx_hat as 0.1'],
    ['d\\hat{x}\\to0', 'drive dx_hat to 0'],
    ['\\hat{x_1}=3', 'define x_hat_1 as 3'],
    ['\\hat{y_i}=2x_i', 'define y_hat[i] as (2 * x[i])'],
    ['\\vec{v}=\\left(1,2\\right)', 'define v as vector<1, 2>'],
    ['v_0=3', 'define v_0 as 3'],
    ['v_{max}=3', 'define v_max as 3'],
    ['f\\left(x\\right)=x^2', 'define f(x) as (x ^ 2)'],
    ['f(x,y)=x+y', 'define f(x, y) as (x + y)'],
    ['f_1(x)=x', 'define f_1(x) as x'],
    ['f(x_1)=x_1', 'define f(x_1) as x[1]'],
    ['dx=0.1', 'define dx as 0.1'],
    ['x=0\\to3', 'define x as <0 -> 3>'],
    ['x\\in\\left\\lbrack0,3\\right\\rbrack', 'define x as <0 -> 3>'],
    ['x\\in(0,3)', 'define x as <0 -> 3>'],
    ['x,y\\in[0,1]', 'define x as <0 -> 1> ; define y as <0 -> 1>'],
    ['f=x\\mapsto x^2', 'define f as (x => (x ^ 2))'],
    ['y=x^2', 'define y as (x ^ 2)'],
    ['a=b=c', 'define a as b also c'],
    ['a=b=c=d', 'define a as b also c and d'],
    ['a=1,b=2', 'define a as 1 ; define b as 2'],
    ['a=1,\\ b=2;c=3', 'define a as 1 ; define b as 2 ; define c as 3'],
    ['f=\\begin{cases}1&x=0\\\\0\\end{cases}', 'define f as cases<1 if <x = 0>; 0>']
  ]);

  test('keep the left side, to turn into a claim or a curve', () => {
    const s = only('f(x, y) = x');
    expect(s.k === 'define' && [brief(s.lhs), s.params]).toEqual(['f?(x, y)', ['x', 'y']]);
    const v = only('v_max = 2');
    expect(v.k === 'define' && flatName(v.lhs)).toBe('v_max');
  });
});

describe('sequences', () => {
  mean([
    ['a_n=n^2', 'define a[n] as (n ^ 2)'],
    ['x_{n+1}=x_n+1', 'define x[n+1] as (x[n] + 1)'],
    ['x_{n-2}=1', 'define x[n-2] as 1'],
    ['v_{max,n}=1', 'claim <v[max, n] = 1>'],
    // only counting names count
    ['v_t=1', 'define v_t as 1'],
    ['v_{ij}=1', 'define v_ij as 1']
  ]);
});

describe('claims', () => {
  mean([
    ['x^2=4', 'claim <(x ^ 2) = 4>'],
    ['x+1=2', 'claim <(x + 1) = 2>'],
    ['2=x', 'claim <2 = x>'],
    ['f(2)=4', 'claim <f?(2) = 4>'],
    ['f(x,x)=4', 'claim <f?(x, x) = 4>'],
    ['f(x+1)=4', 'claim <f?((x + 1)) = 4>'],
    ["f'(x)=2x", "claim <f'?(x) = (2 * x)>"],
    ['xy=1', 'claim <(x * y) = 1>'],
    ['\\lambda v=Av', 'claim <(lambda * v) = (A * v)>'],
    ['a<b', 'claim <a < b>'],
    ['a=b<c', 'claim <a = b < c>'],
    ['\\pi=3', 'claim <pi = 3>'],
    ['a=1\\land b=2', '(<a = 1> and <b = 2>)'],
    ['x\\in[1,2,3]', 'claim <x in list<1, 2, 3>>']
  ]);

  test('a product of names that are known is not a new name', () => {
    expect(latex('ab=3', 'ab')).toBe('define ab as 3');
    expect(latex('uv=3')).toBe('define uv as 3');
    expect(latex('mg=3', 'loss')).toBe('define mg as 3');
  });
});

describe('letting something go somewhere', () => {
  mean([
    ['dx\\to0', 'drive dx to 0'],
    ['a\\to5', 'drive a to 5'],
    ['v_0\\to-1', 'drive v_0 to -(1)'],
    ['2x\\to0', '<(2 * x) -> 0>'],
    ['0\\to3', '<0 -> 3>']
  ]);
});

describe('several statements on a line', () => {
  mean([
    ['dx=0.1,x=0\\to3', 'define dx as 0.1 ; define x as <0 -> 3>'],
    ['f(x,y)=xy,\\ g=2', 'define f(x, y) as (x * y) ; define g as 2'],
    ['\\left(1,2\\right)', 'vector<1, 2>'],
    ['[1,2;3,4]', 'matrix<1, 2; 3, 4>'],
    ['x,y', 'x ; y'],
    ['a=1;', 'define a as 1']
  ]);

  test('say where each of them is', () => {
    const src = 'a = 1,  b = 2';
    const parsed = parse(src, { format: 'text' });
    const at = parsed.ok ? parsed.parts.map((s) => src.slice(...s.at!)) : [];
    expect(at).toEqual(['a = 1', 'b = 2']);
  });
});

describe('the names a line defines', () => {
  test.each([
    ['a=2', ['a']],
    ['loss=3', ['loss']],
    ['f(x)=x', ['f']],
    ['a=1,b=2', ['a', 'b']],
    ['x\\in[0,3]', ['x']],
    ['v_{max}=3', ['v_max']],
    ['x_{n+1}=x_n', ['x']],
    ['dx\\to0', []],
    ['x^2=4', []],
    ['x+1', []],
    ['', []],
    // the right side does not have to be finished
    ['loss=', ['loss']],
    ['loss=\\frac{1}{', ['loss']],
    ['loss=)', ['loss']]
  ] as const)('%s', (src, names) => {
    expect(definedNames(src)).toEqual(names);
  });

  test('typed', () => {
    expect(definedNames('loss = (y - p)^2, x in [0, 1]', { format: 'text' })).toEqual(['loss', 'x']);
    expect(definedNames('cost(weight) = weight +', { format: 'text' })).toEqual(['cost']);
    expect(definedNames('x = 0 -> 3', { format: 'text' })).toEqual(['x']);
  });
});

describe('the same line, typed and in LaTeX', () => {
  test.each([
    ['x_{n+1} = 1 + 1/x_n', 'x_{n+1}=1+\\frac{1}{x_n}'],
    ['int_0^8 t(8 - t) dt', '\\int_0^8t\\left(8-t\\right)dt'],
    ['x = 0 -> 3', 'x=0\\to3'],
    ['{x < 0: -x, x}', '\\begin{cases}-x&x<0\\\\x\\end{cases}']
  ])('%s', (text, src) => {
    expect(typed(text)).toBe(latex(src));
  });
});
