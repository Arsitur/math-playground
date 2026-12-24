import { describe, expect, test } from 'vitest';
import {
  add,
  bin,
  call,
  div,
  mul,
  neg,
  num,
  pow,
  sub,
  sym,
  type Node
} from '../../../src/lib/math/ast';
import {
  nameLatex,
  parse,
  statementLatex,
  textToLatex,
  toLatex,
  toText,
  latexToText
} from '../../../src/lib/math/parse';
import { brief, expression } from './say';

const x = sym('x');
const y = sym('y');
const WORDS = new Set(['loss']);

/** The tree on the other side of a typed line. */
const read = (text: string): Node => expression(parse(text, { format: 'text', words: WORDS }));

describe('brackets that somebody wrote on purpose stay', () => {
  test.each([
    ['(a b) c', '\\left(ab\\right)c'],
    ['(a b) c = a (b c)', '\\left(ab\\right)c=a\\left(bc\\right)'],
    ['(x + y) + z', '\\left(x+y\\right)+z'],
    ['(x + y) - z', '\\left(x+y\\right)-z'],
    ['((x + y) + z) + 1', '\\left(\\left(x+y\\right)+z\\right)+1'],
    ['(a xx b) xx c', '\\left(a\\times b\\right)\\times c'],
    ['(f + g)(2)', '\\left(f+g\\right)\\left(2\\right)'],
    ['(f + g)(2)^2', '\\left(f+g\\right)\\left(2\\right)^{2}'],
    ['(f g)(x)', '\\left(fg\\right)\\left(x\\right)'],
    // these only say what goes over a line, or up
    ['(a b)/c', '\\frac{ab}{c}'],
    ['x^(a b)', 'x^{ab}']
  ])('%s', (typed, latex) => {
    expect(textToLatex(typed)).toBe(latex);
    expect(textToLatex(latexToText(latex)!)).toBe(latex);
  });
});

describe('LaTeX, with as few brackets as possible', () => {
  test.each([
    ['1/2', '\\frac{1}{2}'],
    ['(1/2)^2', '\\left(\\frac{1}{2}\\right)^{2}'],
    ['a/b/c', '\\frac{\\frac{a}{b}}{c}'],
    ['a/(b/c)', '\\frac{a}{\\frac{b}{c}}'],
    ['sqrt(x + 1)', '\\sqrt{x+1}'],
    ['root(x, 3)', '\\sqrt[3]{x}'],
    ['x^2', 'x^{2}'],
    ['x^(n+1)', 'x^{n+1}'],
    ['(x^2)^3', '\\left(x^{2}\\right)^{3}'],
    ['x^(y^2)', 'x^{y^{2}}'],
    ['(-x)^2', '\\left(-x\\right)^{2}'],
    ['-x^2', '-x^{2}'],
    ['e^(-x)', 'e^{-x}'],
    ['x_1^2', 'x_{1}^{2}'],
    ['v_max', 'v_{\\mathrm{max}}'],
    ['x_{n+1}', 'x_{n+1}'],
    ['A_{1,2}', 'A_{1,2}'],
    ['A_{ij}', 'A_{ij}'],
    ['2 x y', '2xy'],
    ['x^2 dx', 'x^{2}\\,dx'],
    ['2 pi r dr', '2\\pi r\\,dr'],
    ['(x + 1) y', '\\left(x+1\\right)y'],
    ['x (y + 1)', 'x\\left(y+1\\right)'],
    ['x + y - z', 'x+y-z'],
    ['x - (y - z)', 'x-\\left(y-z\\right)'],
    ['x + (y + z)', 'x+\\left(y+z\\right)'],
    ['x + (-y)', 'x+\\left(-y\\right)'],
    ['-(x + y)', '-\\left(x+y\\right)'],
    ['-(2 x)', '-2x'],
    ['x * y', 'x\\cdot y'],
    ['x xx y', 'x\\times y'],
    ['a mod b', 'a\\bmod b'],
    ['sin(x)', '\\sin\\left(x\\right)'],
    ['sin(x)^2', '\\sin^{2}\\left(x\\right)'],
    ['arcsin(x)', '\\arcsin\\left(x\\right)'],
    ['log_2(8)', '\\log_{2}\\left(8\\right)'],
    ['rect(x, 0, dx, y)', '\\operatorname{rect}\\left(x,0,dx,y\\right)'],
    ['loss(w)', '\\mathrm{loss}\\left(w\\right)'],
    ["f'(x)", 'f^{\\prime}\\left(x\\right)'],
    ["f''(x)", 'f^{\\prime\\prime}\\left(x\\right)'],
    ['f^(-1)(x)', 'f^{-1}\\left(x\\right)'],
    ['(x + 1)!', '\\left(x+1\\right)!'],
    ['5%', '5\\%'],
    ['90°', '90^{\\circ}'],
    ['|x|', '\\left|x\\right|'],
    ['||v||', '\\left\\Vert v\\right\\Vert'],
    ['floor(x)', '\\left\\lfloor x\\right\\rfloor'],
    ['choose(n, k)', '\\binom{n}{k}'],
    ['(1, 2)', '\\left(1,2\\right)'],
    ['[1; 2]', '\\begin{pmatrix}1\\\\2\\end{pmatrix}'],
    ['[1, 2; 3, 4]', '\\begin{bmatrix}1&2\\\\3&4\\end{bmatrix}'],
    ['[1, 4, 9]', '\\left\\lbrack1,4,9\\right\\rbrack'],
    ['[1 ... 5]', '\\left\\lbrack1\\ldots5\\right\\rbrack'],
    ['sum_{n=1}^{10} n^2', '\\sum_{n=1}^{10}n^{2}'],
    ['sum_{x<2} x dx', '\\sum_{x<2}x\\,dx'],
    ['(sum x) y', '\\left(\\sum x\\right)y'],
    ['sum (x + 1)', '\\sum\\left(x+1\\right)'],
    ['int_0^8 t^2 dt', '\\int_{0}^{8}t^{2}\\,dt'],
    ['int x + 1 dx', '\\int\\left(x+1\\right)\\,dx'],
    ['int dx', '\\int dx'],
    ['lim_{h->0+} h', '\\lim_{h\\to0^{+}}h'],
    ['d/dx x^2', '\\frac{d}{dx}x^{2}'],
    ['d/dx (x + 1)', '\\frac{d}{dx}\\left(x+1\\right)'],
    ['d^2 f/dx^2', '\\frac{d^{2}f}{dx^{2}}'],
    ['∂^2 f/∂x∂y', '\\frac{\\partial^{2}f}{\\partial x\\,\\partial y}'],
    ['df/dx', '\\frac{df}{dx}'],
    ['d(x^2)', 'd\\left(x^{2}\\right)'],
    ['grad f(1, 2)', '\\nabla f\\left(1,2\\right)'],
    ['x |-> x^2', 'x\\mapsto x^{2}'],
    ['0 -> 3', '0\\to3'],
    ['{x < 0: -x, x}', '\\begin{cases}-x&x<0\\\\x&\\text{otherwise}\\end{cases}'],
    ['f(x) {0 < x < 3}', 'f\\left(x\\right)\\left\\lbrace0<x<3\\right\\rbrace'],
    ['i_hat + x_bar', '\\hat{\\imath}+\\bar{x}'],
    ['oo', '\\infty'],
    ['label("50% & more", P)', '\\operatorname{label}\\left(\\text{50\\% \\& more},P\\right)']
  ])('%s', (text, src) => {
    const tree = read(text);
    expect(toLatex(tree)).toBe(src);
    expect(brief(expression(parse(src, { words: WORDS })))).toBe(brief(tree));
  });
});

describe('typed, the way one would type it', () => {
  test.each([
    ['\\frac{1}{2}x', '1/2 x'],
    ['\\frac{a}{bc}', 'a/(b c)'],
    ['\\frac{a+b}{c}', '(a + b)/c'],
    ['x^{10}', 'x^10'],
    ['x^{\\frac{1}{2}}', 'x^(1/2)'],
    ['e^{-x}', 'e^(-x)'],
    ['x_{n+1}', 'x_{n + 1}'],
    ['v_{\\mathrm{max}}', 'v_max'],
    ['A_{ij}', 'A_ij'],
    ['2\\pi r\\,dr', '2 pi r dr'],
    ['x\\left(y+1\\right)', 'x(y + 1)'],
    ['\\left(1,2\\right)\\cdot\\left(3,4\\right)', '(1, 2) * (3, 4)'],
    ['\\left(1,0\\right)\\times\\left(0,1\\right)', '(1, 0) xx (0, 1)'],
    ['\\sqrt{x}', 'sqrt(x)'],
    ['\\sqrt[3]{x}', 'root(x, 3)'],
    ['\\sum_{n=1}^{10}n^2', 'sum_{n=1}^{10} n^2'],
    ['\\sum_{x<2}x\\,dx', 'sum_{x < 2} x dx'],
    ['\\int_0^8t\\left(8-t\\right)dt', 'int_0^8 t(8 - t) dt'],
    ['\\lim_{h\\to0}h', 'lim_{h -> 0} h'],
    ['\\frac{d}{dx}x^2', 'd/dx x^2'],
    ['\\frac{d^2f}{dx^2}', 'd^2 f/dx^2'],
    ['\\frac{\\partial f}{\\partial x}', '∂f/∂x'],
    ['\\nabla f\\left(1,2\\right)', 'grad f(1, 2)'],
    ['0\\to3', '0 -> 3'],
    ['x\\mapsto x^2', 'x |-> x^2'],
    ['\\begin{bmatrix}1&2\\\\3&4\\end{bmatrix}', '[1, 2; 3, 4]'],
    ['\\begin{cases}-x&x<0\\\\x\\end{cases}', '{x < 0: -x, x}'],
    ['90^{\\circ}', '90°'],
    ['\\left|\\left|x\\right|-1\\right|', '|(|x| - 1)|'],
    ['\\left\\Vert v\\right\\Vert', '||v||'],
    ['f^{\\prime}\\left(x\\right)', "f'(x)"],
    ['\\infty', 'oo'],
    ['a\\ne b\\land c\\le d', 'a != b and c <= d']
  ])('%s', (src, text) => {
    const tree = expression(parse(src));
    expect(toText(tree)).toBe(text);
    expect(brief(expression(parse(text, { format: 'text' })))).toBe(brief(tree));
  });
});

describe('trees that somebody computed', () => {
  test.each<[string, Node]>([
    ['x\\cdot3', mul(x, num(3))],
    ['2\\cdot3', mul(num(2), num(3))],
    ['2\\cdot3x', mul(mul(num(2), num(3)), x)],
    ['2x\\cdot3', mul(mul(num(2), x), num(3))],
    ['2\\cdot3', bin('dot', num(2), num(3))],
    // without the space it would be a call
    ['x\\,\\left(-1\\right)', mul(x, neg(num(1)))],
    ['x^{-3}', pow(x, num(-3))],
    ['\\left(-3\\right)^{2}', pow(num(-3), num(2))],
    ['x-\\left(-3\\right)', sub(x, num(-3))],
    ['2\\cdot1e+21', mul(num(2), num(1e21))],
    ['1.5e-9', num(1.5e-9)],
    // 2e-7 would be 2e - 7
    ['2.0e-7', num(2e-7)],
    ['\\left(1.5e-9\\right)^{2}', pow(num(1.5e-9), num(2))],
    ['\\infty', num(Infinity)],
    ['-\\infty', num(-Infinity)],
    ['0.1x', mul({ k: 'num', v: 0.1, raw: '0.1' }, x)],
    ['v_{\\mathrm{max}}^{2}', pow(sym('v_max'), num(2))],
    ['\\frac{x}{100}', div(x, { k: 'num', v: 100, raw: '100' })],
    ['\\left(x+y\\right)\\left(x-y\\right)', mul(add(x, y), sub(x, y))],
    ['\\sin\\left(x\\right)\\cos\\left(y\\right)', mul(call('sin', x), call('cos', y))],
    ['\\frac{\\placeholder{}}{2}', div({ k: 'hole' }, num(2))]
  ])('%s', (src, tree) => {
    expect(toLatex(tree)).toBe(src);
  });

  test('typed, a label is one whether or not its product says how it was written', () => {
    const at: Node = { k: 'index', of: x, sub: [mul(num(2), sym('n'))] };
    const tree = mul(pow(at, sym('n')), add(y, num(1)));
    expect(brief(read(toText(tree)))).toBe(brief(tree));
    expect(toText(read('90° x'))).toBe('90° x');
  });

  test('numbers keep the way they were typed', () => {
    for (const src of ['0.10', '1.50', '007']) {
      expect(toLatex(expression(parse(src))), src).toBe(src);
      expect(toText(expression(parse(src))), src).toBe(src);
    }
  });

  test('what is computed reads back as the very same value', () => {
    const back = (src: string, format: 'latex' | 'text'): number =>
      valueOf(expression(parse(src, { format })));
    for (const v of [0, 1, -1, 0.1, 1 / 3, 1e21, 1e-7, 123456789.125, 6.02e23, -2.5e-12]) {
      expect(back(toLatex(num(v)), 'latex'), toLatex(num(v))).toBe(v);
      expect(back(toText(num(v)), 'text'), toText(num(v))).toBe(v);
    }
  });
});

function valueOf(node: Node): number {
  if (node.k === 'num') return node.v;
  if (node.k === 'neg') return -valueOf(node.a);
  throw new Error(node.k);
}

test.each([
  ['x', 'x'],
  ['x_1', 'x_{1}'],
  ['v_max', 'v_{\\mathrm{max}}'],
  ['loss', '\\mathrm{loss}'],
  ['alpha', '\\alpha'],
  ['epsilon', '\\varepsilon'],
  ['phi', '\\varphi'],
  ['pi', '\\pi'],
  ['infinity', '\\infty'],
  ['dx', 'dx'],
  ['dtheta', 'd\\theta'],
  ['ddf', 'ddf'],
  ['dx_1', 'dx_{1}'],
  ['x_hat', '\\hat{x}'],
  ['i_hat', '\\hat{\\imath}'],
  ['x_bar', '\\bar{x}'],
  ['dx_hat', 'd\\hat{x}'],
  ['alpha_0', '\\alpha_{0}'],
  ['v_theta', 'v_{\\theta}']
])('the name %s is drawn as %s', (name, src) => {
  expect(nameLatex(name)).toBe(src);
});

describe('whole lines', () => {
  test.each([
    ['a = 2', 'a=2'],
    ['f(x) = x(8 - x)', 'f\\left(x\\right)=x\\left(8-x\\right)'],
    ['loss = (y - p)^2', '\\mathrm{loss}=\\left(y-p\\right)^{2}'],
    ['x_{n+1} = 1 + 1/x_n', 'x_{n+1}=1+\\frac{1}{x_{n}}'],
    ['x = 0 -> 3, dx = 0.001', 'x=0\\to3,\\ dx=0.001'],
    ['x in [0, 3]', 'x=0\\to3'],
    ['dx -> 0', 'dx\\to0'],
    ['a = b = c', 'a=b=c'],
    ['2 + 2 = 5', '2+2=5'],
    ['a < b <= c', 'a<b\\le c']
  ])('%s', (text, src) => {
    expect(textToLatex(text)).toBe(src);
    const parsed = parse(src);
    expect(parsed.ok && parsed.parts.map(statementLatex).join(',\\ ')).toBe(src);
  });

  test('words are only words when they are known', () => {
    expect(textToLatex('2 loss', new Set(['loss']))).toBe('2\\mathrm{loss}');
    expect(textToLatex('2 loss')).toBe('2loss');
  });

  test('there is none for what cannot be read', () => {
    expect(textToLatex('x +')).toBeNull();
    expect(textToLatex('x )')).toBeNull();
    expect(textToLatex('')).toBeNull();
  });
});

describe('a whole line as text', () => {
  test.each([
    ['f\\left(x\\right)=x^2', 'f(x) = x^2'],
    ['a=b=\\frac{1}{2}', 'a = b = 1/2'],
    ['a_{n}=\\frac{1}{n^2}', 'a_n = 1/n^2'],
    ['x^2+y^2=4', 'x^2 + y^2 = 4'],
    ['dx\\to0', 'dx -> 0'],
    ['\\left(1+\\frac{1}{n}\\right)^n', '(1 + 1/n)^n'],
    // nothing to be read: better this than nothing
    ['\\frac{1}{', '\\frac{1}{']
  ])('%s', (latex, text) => {
    expect(latexToText(latex)).toBe(text);
  });
});
