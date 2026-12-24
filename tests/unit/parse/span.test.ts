import { describe, expect, test } from 'vitest';
import { walk, type Node } from '../../../src/lib/math/ast';
import { parse, type ParseOptions } from '../../../src/lib/math/parse';

/** The source of every node, from the outside in. */
function sources(
  src: string,
  kinds: readonly Node['k'][],
  format: ParseOptions['format'] = 'latex'
): string[] {
  const parsed = parse(src, { format, words: new Set(['loss']) });
  if (!parsed.ok) throw new Error(parsed.message);
  const found: string[] = [];
  const visit = (node: Node): void =>
    walk(node, (n) => {
      if (kinds.includes(n.k)) found.push(src.slice(...n.at!));
    });
  for (const part of parsed.parts) {
    if (part.k === 'define' || part.k === 'recur') visit(part.lhs);
    visit(part.k === 'relate' ? part.cmp : part.k === 'drive' ? part.to : part.body);
  }
  return found;
}

describe('names and numbers know where they are', () => {
  test.each([
    ['2x+13.5y', ['2', 'x', '13.5', 'y']],
    ['\\frac12x', ['1', '2', 'x']],
    ['\\frac{ab}{c}', ['a', 'b', 'c']],
    ['\\alpha\\beta', ['\\alpha', '\\beta']],
    ['\\textcolor{red}{x}+1', ['x', '1']],
    ['{x}+{\\htmlData{mark=1}{12}}', ['x', '12']],
    ['x^{\\textcolor{red}{2}}', ['x', '2']],
    ['\\mathrm{loss}+1', ['loss', '1']],
    ['2loss', ['2', 'loss']],
    ['xdx', ['x', 'dx']],
    ['x\\,d\\theta', ['x', 'd\\theta']],
    ['\\differentialD x', ['\\differentialD x']],
    ['{\\textcolor{red}{d}}x', ['{\\textcolor{red}{d}}x']],
    ['\\hat{x}+1', ['\\hat{x}', '1']],
    ['\\vec{v}', ['v']],
    ['a = 3', ['a', '3']],
    ['f\\left(x\\right)=x', ['f', 'x', 'x']],
    ['v_{12}', ['v', '12']],
    ['v_{\\mathrm{max}}', ['v', 'max']],
    ['\\sin x', ['\\sin', 'x']],
    ['\\operatorname{rect}\\left(1,2,3,4\\right)', ['rect', '1', '2', '3', '4']]
  ])('%s', (src, names) => {
    expect(sources(src, ['sym', 'num'])).toEqual(names);
  });

  test('typed', () => {
    expect(sources('2 pi r dr', ['sym', 'num'], 'text')).toEqual(['2', 'pi', 'r', 'dr']);
    expect(sources('x_max + x²', ['sym', 'num'], 'text')).toEqual(['x', 'max', 'x', '²']);
    expect(sources('alpha/loss', ['sym', 'num'], 'text')).toEqual(['alpha', 'loss']);
  });
});

test.each<[string, Node['k'], string[]]>([
  ['x_1+v_{max}^2', 'index', ['x_1', 'v_{max}']],
  ['a+b\\cdot c', 'bin', ['a+b\\cdot c', 'b\\cdot c']],
  ['2\\left(x+1\\right)', 'bin', ['2\\left(x+1\\right)', 'x+1']],
  ['f\\left(x\\right)+\\sin2x', 'call', ['f\\left(x\\right)', '\\sin2x']],
  ['1+\\left(2,3\\right)', 'vec', ['\\left(2,3\\right)']],
  ['a<b', 'cmp', ['a<b']],
  ['-x+1', 'neg', ['-x']],
  ['\\int_0^1x\\,dx+1', 'int', ['\\int_0^1x\\,dx']],
  ['\\frac{d}{dx}x^2+1', 'deriv', ['\\frac{d}{dx}x^2']],
  ['\\textcolor{red}{x}^2+1', 'bin', ['\\textcolor{red}{x}^2+1', '\\textcolor{red}{x}^2']]
])('%s: where every %s is', (src, kind, pieces) => {
  expect(sources(src, [kind])).toEqual(pieces);
});

describe('names that signs bring along know it too', () => {
  const bound = (src: string, format?: ParseOptions['format']): string[] => {
    const parsed = parse(src, { format });
    if (!parsed.ok) throw new Error(parsed.message);
    return (parsed.bound ?? []).map(({ name, at }) => `${name} ${src.slice(...at)}`);
  };

  test.each<[string, string[]]>([
    ['x^2+1', []],
    ['\\sum_{n=1}^{10}n^2', ['n n']],
    ['\\sum_{x<2}x', []],
    ['\\int_0^3x^2\\,dx', ['dx dx']],
    ['\\int_0^1x\\,d x_1', ['dx_1 d x_1']],
    ['\\int_0^1\\frac{dx}{x}', ['dx dx']],
    ['\\int_0^1\\int_0^2xy\\,dx\\,dy', ['dy dy', 'dx dx']],
    ['\\frac{d}{dx}x^2', ['dx dx']],
    ['\\frac{d^2}{d\\theta^2}\\theta^3', ['dtheta d\\theta']],
    ['\\frac{\\partial^2f}{\\partial x\\partial y}', ['dx \\partial x', 'dy \\partial y']],
    ['\\partial_xf', ['dx x']],
    // two nudges are ordinary names
    ['\\frac{dy}{dx}', []],
    ['\\lim_{h\\to0}h', ['h h']],
    ['x\\mapsto x^2', ['x x']],
    ['\\left(x,y_1\\right)\\mapsto x', ['x x', 'y_1 y_1']],
    ['x^2|_{x=3}', ['x x']],
    ['\\left.xy\\right|_{x=1,y=2}', ['x x', 'y y']],
    ['x^2|_0^3', []],
    ['x^2|_{x=0}^{x=3}', ['x x', 'x x']]
  ])('%s', (src, names) => {
    expect(bound(src)).toEqual(names);
  });

  test('typed', () => {
    expect(bound('sum_{n=1}^{10} n + int_0^1 x dx', 'text')).toEqual(['n n', 'dx dx']);
    expect(bound('d/dx x^2 + ∂f/∂y', 'text')).toEqual(['dx dx', 'dy ∂y']);
  });
});

describe('letters that were probably meant as a word', () => {
  const runs = (src: string, ...words: string[]): (string | undefined)[] => {
    const parsed = parse(src, { words: new Set(words) });
    const found: (string | undefined)[] = [];
    if (parsed.ok && parsed.parts[0].k === 'show') {
      walk(parsed.parts[0].body, (n) => {
        if (n.k === 'sym') found.push(n.run);
      });
    }
    return found;
  };

  test('know the whole word', () => {
    expect(runs('mass')).toEqual(['mass', 'mass', 'mass', 'mass']);
    expect(runs('2mass+x')).toEqual(['mass', 'mass', 'mass', 'mass', undefined]);
  });

  test('unless it is short, or known', () => {
    expect(runs('xy')).toEqual([undefined, undefined]);
    expect(runs('mass', 'mass')).toEqual([undefined]);
    expect(runs('x\\sin x')).toEqual([undefined, undefined, undefined]);
  });
});
