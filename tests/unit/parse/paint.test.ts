import { describe, expect, test } from 'vitest';
import type { Span } from '../../../src/lib/math/ast';
import { paint, type Mark } from '../../../src/lib/math/parse';
import { latex } from './say';

/** A mark on the n-th time some text is there. */
function mark(src: string, text: string, n = 0, look: Omit<Mark, 'at'> = { color: 'red' }): Mark {
  let from = -1;
  for (let k = 0; k <= n; k++) from = src.indexOf(text, from + 1);
  if (from < 0) throw new Error(`There is no ${text} in ${src}`);
  return { at: [from, from + text.length], ...look };
}

const red = (src: string, text: string, n = 0): string => paint(src, [mark(src, text, n)]);

describe('each layer only when it is asked for', () => {
  test.each<[Omit<Mark, 'at'>, string]>([
    [{ color: 'red' }, '\\textcolor{red}{x}+1'],
    [{ id: 'a' }, '\\htmlData{mark=a}{x}+1'],
    [{ color: '#c33', id: 'a' }, '\\textcolor{#c33}{\\htmlData{mark=a}{x}}+1'],
    [{}, 'x+1']
  ])('%o', (look, out) => {
    expect(paint('x+1', [mark('x+1', 'x', 0, look)])).toBe(out);
  });
});

describe('braces only where TeX takes one thing', () => {
  test.each([
    ['x^2', '2', 'x^{\\textcolor{red}{2}}'],
    ['x^{2}', '2', 'x^{\\textcolor{red}{2}}'],
    ['x_1+1', '1', 'x_{\\textcolor{red}{1}}+1'],
    ['\\frac12', '1', '\\frac{\\textcolor{red}{1}}2'],
    ['\\frac12', '2', '\\frac1{\\textcolor{red}{2}}'],
    ['\\frac{1}{2}', '2', '\\frac{1}{\\textcolor{red}{2}}'],
    ['\\frac\\pi2', '\\pi', '\\frac{\\textcolor{red}{\\pi}}2'],
    ['\\sqrt2x', '2', '\\sqrt{\\textcolor{red}{2}}x'],
    ['a+\\alpha', '\\alpha', 'a+\\textcolor{red}{\\alpha}'],
    ['2x', 'x', '2\\textcolor{red}{x}']
  ])('%s: %s', (src, text, out) => {
    expect(red(src, text)).toBe(out);
  });
});

describe('exponents, subscripts and primes stay with what they belong to', () => {
  test.each([
    ['x^2+1', 'x', '\\mathord{\\textcolor{red}{x}^2}+1'],
    ['x_{1}^{2}=5', 'x_{1}', '\\mathord{\\textcolor{red}{x_{1}}^{2}}=5'],
    ["f'(x)", 'f', "\\mathord{\\textcolor{red}{f}'}(x)"],
    ['\\sin^2(x)', '\\sin', '\\mathop{\\textcolor{red}{\\sin}^2}(x)'],
    ['x ^2', 'x', '\\mathord{\\textcolor{red}{x} ^2}']
  ])('%s: %s', (src, text, out) => {
    expect(red(src, text)).toBe(out);
  });

  test('with an id, the element is all of it', () => {
    const src = 'x^2+1';
    expect(paint(src, [mark(src, 'x', 0, { color: 'red', id: 'a' })])).toBe(
      '\\htmlData{mark=a}{\\textcolor{red}{x}^2}+1'
    );
    expect(paint('2\\sin(x)', [mark('2\\sin(x)', '\\sin', 0, { id: 'a' })])).toBe(
      '2\\mathop{\\htmlData{mark=a}{\\sin}}(x)'
    );
  });
});

test('all of a name that has a font or an arrow', () => {
  expect(red('\\mathrm{loss}+1', 'loss')).toBe('\\textcolor{red}{\\mathrm{loss}}+1');
  expect(red('\\operatorname{area}(S)', 'area')).toBe('\\textcolor{red}{\\operatorname{area}}(S)');
  expect(red('\\vec{v}+1', 'v', 1)).toBe('\\textcolor{red}{\\vec{v}}+1');
  expect(red('\\vec v+1', 'v', 1)).toBe('\\textcolor{red}{\\vec v}+1');
  // but not more than the name
  expect(red('\\mathbf{v+1}', 'v')).toBe('\\mathbf{\\textcolor{red}{v}+1}');
});

test('marks inside of each other, and in what hangs on something marked', () => {
  const src = 'x^{y}+1';
  expect(paint(src, [mark(src, 'y', 0, { color: 'blue' }), mark(src, 'x')])).toBe(
    '\\mathord{\\textcolor{red}{x}^{\\textcolor{blue}{y}}}+1'
  );
  expect(paint(src, [mark(src, 'x^{y}', 0, { id: 'all' }), mark(src, 'y')])).toBe(
    '\\htmlData{mark=all}{x^{\\textcolor{red}{y}}}+1'
  );
});

test('the order of the marks does not matter', () => {
  const src = 'a+b=c';
  const marks = ['a', 'b', 'c'].map((text) => mark(src, text));
  expect(paint(src, [...marks].reverse())).toBe(paint(src, marks));
});

describe('a mark that does not fit the line is left out', () => {
  test.each<[string, Span]>([
    ['x+1', [0, 0]],
    ['x+1', [2, 9]],
    ['x+1', [-1, 1]],
    ['\\frac{1}{2}', [6, 9]],
    ['\\alpha', [1, 3]],
    ['\\left(x\\right)', [0, 7]],
    ['12', [0, 1]]
  ])('%s at %o', (src, at) => {
    expect(paint(src, [{ at, color: 'red' }])).toBe(src);
  });

  test('and the others are still there', () => {
    const out = paint('x+1', [{ at: [2, 9], color: 'red' }, mark('x+1', 'x')]);
    expect(out).toBe('\\textcolor{red}{x}+1');
  });
});

test('the line still means the same', () => {
  const src = '\\frac12x_1^2+\\sin^2\\theta-f\'\\left(x\\right)\\cdot\\sqrt2';
  const marks = ['1', '2', 'x_1', '\\theta', "f'\\left(x\\right)", '\\sin'].map((text, i) =>
    mark(src, text, 0, { color: 'red', id: `m${i}` })
  );
  const out = paint(src, marks);
  expect(latex(out)).toBe(latex(src));
  expect(out.match(/mark=m\d/g)).toHaveLength(marks.length);
});
