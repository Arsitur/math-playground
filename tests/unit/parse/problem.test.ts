import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import {
  definedNames,
  paint,
  parse,
  textToLatex,
  type ParseOptions
} from '../../../src/lib/math/parse';

interface Wrong {
  why: string;
  message: string;
  /** The part of the source it points at. */
  at?: string;
}

function wrong(src: string, format: ParseOptions['format'] = 'latex'): Wrong | string {
  const parsed = parse(src, { format });
  if (parsed.ok) return 'it can be read';
  const { why, message, at } = parsed;
  return at ? { why, message, at: src.slice(...at) } : { why, message };
}

test('an empty line', () => {
  for (const src of ['', '   ', '\\ ', '\\,\\quad', '{}']) {
    expect(parse(src), src).toMatchObject({ ok: false, why: 'empty' });
  }
});

describe('a line somebody is still writing is not wrong, only unfinished', () => {
  test.each([
    'x+',
    'x-',
    '2\\cdot',
    'x=',
    'x<',
    '-',
    'f(',
    'f(x',
    'f(x,',
    'f\\left(x\\right)=',
    '\\left(x+1',
    '\\left(x+\\right)',
    '\\left(\\right)',
    '\\left(1,\\right)',
    '\\left(1,2',
    '[1,2',
    '|x',
    '\\left|x',
    'x^{}',
    'x^',
    'x_{}',
    'x_',
    'x^{2',
    '\\frac{1}{\\placeholder{}}',
    '\\frac{\\placeholder{}}{\\placeholder{}}',
    '\\frac{1}{}',
    '\\frac{1}',
    '\\frac',
    '\\sqrt{}',
    '\\sqrt',
    '\\placeholder{}',
    '\\sin',
    '\\sin\\left(\\right)',
    '\\sin\\left(',
    '\\sum',
    '\\sum_{n=1}',
    '\\sum_{n=1}^{10}',
    '\\sum_{n=}^{10}n',
    '\\sum_{\\placeholder{}}^{\\placeholder{}}\\placeholder{}',
    '\\int',
    '\\int_0^1',
    '\\int_{0}',
    '\\int_{\\placeholder{}}^{\\placeholder{}}\\placeholder{}\\,dx',
    '\\int_0^1x+',
    '\\lim',
    '\\lim_{x\\to}',
    '\\lim_{x\\to0}',
    '\\lim_{\\placeholder{}}x',
    '\\frac{d}{dx}',
    '\\nabla',
    '\\begin{pmatrix}1&2\\\\3',
    '\\begin{pmatrix}1&2\\\\3\\end{pmatrix}',
    '\\begin{pmatrix}\\placeholder{}&2\\\\3&4\\end{pmatrix}',
    '\\begin{cases}x&\\placeholder{}\\end{cases}',
    'a=1,',
    'a=1,b=',
    'x\\in',
    'x\\in[0,',
    'x\\to',
    'x\\mapsto',
    '"text'
  ])('%s', (src) => {
    expect(wrong(src)).toMatchObject({ why: 'incomplete' });
  });

  test.each([
    'x +',
    'f(',
    'f(x) =',
    'sum',
    'sum_{n=1}^{10}',
    'sum_{n=1',
    'int_0^',
    'int',
    'lim_{h->',
    'sqrt(',
    'sqrt',
    'x^',
    'x^(',
    'x_',
    '1/',
    '[1, 2;',
    '{x < 0: ',
    '{x < 0: -x, ',
    'x |->',
    '0 ->',
    'not',
    'x > 2 and',
    'grad',
    'label("te'
  ])('%s, typed', (src) => {
    expect(wrong(src, 'text')).toMatchObject({ why: 'incomplete' });
  });

  /** Everything one sees on the way to a line. */
  const steps = (src: string): string[] => [...src].map((_, i) => src.slice(0, i + 1));

  test.each([
    'f(x) = x(8 - x)',
    'A = [1, 2; 3, 4]',
    'x = 0 -> 3, dx = 0.5',
    'sum_{n=1}^{10} n^2',
    's(T) = sum_{t < T} v(t) dt',
    'lim_{h->0} ((2+h)^3 - 2^3)/h',
    'sin(x)^2 + cos(x)^2 = 1',
    '(1,2) . (3,4)',
    '[0, 0.5 ... 2]',
    '||v|| + |x|',
    'w_{n+1} = w_n - 0.1 grad L(w_n)',
    "f''(0) = 3!",
    'x |-> x^2 + 1',
    '(x, y) |-> x y',
    'label("a b", (1, 2))'
  ])('%s, letter by letter', (src) => {
    const mistakes = steps(src).filter((text) => {
      const parsed = parse(text, { format: 'text' });
      return !parsed.ok && parsed.why === 'syntax';
    });
    expect(mistakes).toEqual([]);
  });
});

describe('a mistake is explained', () => {
  test.each<[src: string, message: string, at?: string]>([
    ['x)', 'This ) closes nothing.', ')'],
    ['(x]', 'This ( is closed by ]. Use a pair of the same kind.', ']'],
    ['x}', 'This } closes nothing.', '}'],
    ['*x', 'There is nothing before ·.', '*'],
    ['x+*y', 'Something is missing between + and ·.', '*'],
    ['=2', 'There is nothing before =.', '='],
    ['2\\,3', 'Put a sign between 2 and 3: 2 · 3.', '2\\,3'],
    ['x=0,5', 'Write decimals with a point: 0.5.', '0,5'],
    ['\\int x^2', 'Say what runs in this integral: end it with dx.', '\\int x^2'],
    ['\\int_0^1t', 'Say what runs in this integral: end it with dt.', '\\int_0^1t'],
    ['\\lim x', 'Say where it goes under lim, with an arrow: h → 0.', '\\lim'],
    ['\\sum^{10}n', 'Say what counts and where it starts under Σ, like n = 1.', '\\sum'],
    ['\\max_xf(x)', 'max cannot have a subscript. It works on everything that runs: max(f(x)).', '\\max_x'],
    ['x\\pm1', '± is two answers at once. Write them as a list: [a + b, a - b].', '\\pm'],
    ['1+2+\\ldots+n', 'I cannot guess what … stands for. A sum over k = 1 … n is written with Σ.', '\\ldots'],
    ['\\sin+1', 'sin needs something after it: sin(x).', '\\sin'],
    ['(1;2)', 'Use commas inside round brackets: (1, 2).', ';'],
    ['n!!', 'I only know one !. Write (n!)! with brackets.', '!'],
    ['\\nabla^3f', 'Only ∇^2 has a meaning.', '\\nabla'],
    ['\\frac{d^3f}{dx^2}', 'The powers do not match: 3 above the line, 2 below.', '\\frac{d^3f}{dx^2}'],
    ['f\\circ g', 'Write a function of a function as f(g(x)).', '\\circ'],
    [
      '\\frac{x^3}{3}+x|_0^3',
      'Put brackets around everything this bar belongs to, like (x^2 + x)|.',
      '|_0^3'
    ],
    [
      'x+\\left.x\\right|_{x=3}',
      'Put brackets around everything this bar belongs to, like (x^2 + x)|.',
      '\\right|_{x=3}'
    ],
    ['xy|_{1,2}', 'Say which name gets which value: |_{x=1, y=2}.', '|_{1,2}'],
    ['xy|_{x=1,2}', 'Say which name gets which value: |_{x=1, y=2}.', 'x=1,2'],
    ['\\foo x', "I don't know \\foo.", '\\foo'],
    ['x§', "I don't know the sign §.", '§']
  ])('%s', (src, message, at) => {
    expect(wrong(src)).toEqual({ why: 'syntax', message, at });
  });

  test('a table with rows of different lengths', () => {
    expect(wrong('\\begin{pmatrix}1&2\\\\3\\\\4&5\\end{pmatrix}')).toMatchObject({
      why: 'syntax',
      message: 'Every row needs the same number of entries: row 1 has 2, row 2 has 1.'
    });
  });

  test('typed', () => {
    expect(wrong('2 3', 'text')).toEqual({
      why: 'syntax',
      message: 'Put a sign between 2 and 3: 2 · 3.',
      at: '2 3'
    });
    expect(wrong('x # 2', 'text')).toEqual({
      why: 'syntax',
      message: "I don't know the sign #.",
      at: '#'
    });
  });
});

describe('nothing breaks it', () => {
  const pieces = fc.constantFrom(
    ...[
      'x y 2 3.5 + - * / ^ _ = < ( ) [ ] { } | || , ; : . ... ! % \' " & \\ \\\\ d dx f sin sum',
      'int lim \\frac \\sqrt \\left( \\right) \\left| \\right| \\left \\right \\sum_ \\int_0^1 \\lim_',
      '\\begin{cases} \\end{cases} \\begin{pmatrix} \\end{pmatrix} \\text{ \\mathrm{ \\to \\in',
      '\\textcolor{red}{ \\mapsto \\nabla \\partial \\frac{d}{dx} \\placeholder{}',
      '² ₁ ½ √ ° → ∫ ∂ -> |-> <= and if'
    ].flatMap((line) => line.split(' ')),
    ' '
  );
  const lines = fc.oneof(
    fc.array(pieces, { maxLength: 14 }).map((list) => list.join('')),
    fc.string({ maxLength: 24 }),
    fc.string({ unit: 'binary', maxLength: 12 })
  );

  test('every line gets an answer, with a place inside of it', async () => {
    await fc.assert(
      fc.property(lines, fc.constantFrom('latex' as const, 'text' as const), (src, format) => {
        const parsed = parse(src, { format });
        if (!parsed.ok) {
          expect(parsed.message).toMatch(/\S.*[.!?]$|\)\.$/s);
          const [a, b] = parsed.at ?? [0, 0];
          expect(a >= 0 && a <= b && b <= src.length, `${a} to ${b}`).toBe(true);
        }
        definedNames(src, { format });
        textToLatex(src);
        paint(src, [{ at: [0, src.length], color: 'red' }, { at: [1, 2], id: 'a' }]);
      }),
      { numRuns: 5000 }
    );
  });

  test('not even very long or deep ones', () => {
    const deep = '('.repeat(5000) + 'x' + ')'.repeat(5000);
    expect(wrong(deep)).toMatchObject({ why: 'syntax' });
    expect(wrong('\\frac{1}{'.repeat(3000))).toMatchObject({ why: expect.any(String) as string });
    expect(wrong(Array(3000).fill('x').join('+'))).toMatchObject({
      message: 'This line is too long for me. Give parts of it a name.'
    });
    expect(parse('|'.repeat(300)).ok).toBe(false);
    expect(parse(Array(300).fill('x').join('+')).ok).toBe(true);
  });
});
