import { describe, expect, test } from 'vitest';
import { parse, statementLatex, toText } from '../../../src/lib/math/parse';
import { Sheet } from './sheet';

/** What stands in front of brackets: a number to multiply with, or a function to call. */

/** What a line says while nobody has said what `x` is. */
const formula = (sheet: Sheet, text: string): string | undefined => sheet.ask(text).parts[0].exact;

describe('x^2 (6 - x) is a product', () => {
  test('in its slope as well', () => {
    const sheet = new Sheet('s(t) = t^2 (6 - t)/8', 't = 1.5');
    expect(sheet.number('s(t)')).toBeCloseTo((2.25 * 4.5) / 8, 12);
    expect(sheet.number("s'(t)")).toBeCloseTo((12 * 1.5 - 3 * 2.25) / 8, 12);
    expect(sheet.number("s''(t)")).toBeCloseTo((12 - 6 * 1.5) / 8, 12);
  });

  test('in its formulas', () => {
    const sheet = new Sheet('g(x) = x^2 (6 - x)');
    expect(formula(sheet, "g'(x)")).toBe('12x-3x^{2}');
    expect(formula(sheet, 'dg/dx')).toBe('12x-3x^{2}');
    expect(formula(sheet, 'int g(x) dx')).toBe('2x^{3}-\\frac{x^{4}}{4}+C');
    expect(sheet.part('g(x) = 6x^2 - x^3').verdict?.is).toBe('always');
    expect(sheet.part('x^2 (6 - x) = 0').verdict?.say).toBe('true for x = 0, x = 6');
  });

  test('and in the change of it', () => {
    const sheet = new Sheet('a = 2', 'da = 0.1', 'b = a^2 (3 - a)');
    expect(sheet.number('db')).toBeCloseTo(2.1 ** 2 * 0.9 - 4, 12);
    const open = new Sheet('a = 2', 'b = a^2 (3 - a)');
    expect(open.number('db/da')).toBeCloseTo(12 - 12, 12);
  });

  test('with other exponents, and with a point in the brackets', () => {
    const sheet = new Sheet('a = 2', 'n = 3');
    expect(sheet.value('a^n (1 + a)')).toBe(24);
    expect(sheet.value('a^2 (1, 2)')).toEqual([4, 8]);
  });
});

describe('f^2(x) is f(x) squared', () => {
  test('when f is a function', () => {
    const sheet = new Sheet('f(x) = x + 1');
    expect(sheet.value('f^2(3)')).toBe(16);
    expect(formula(sheet, 'd/dx f^2(x)')).toBe('2x+2');
    expect(sheet.part('sin^2(x) + cos^2(x) = 1').verdict?.is).toBe('always');
  });
});

describe('x (6 - x)^2: the power belongs to the brackets when x is a number', () => {
  const sheet = new Sheet('x = 2', 'n = 5', 'v = (3, 4)', 'f(t) = t + 1');
  test.each<[string, unknown]>([
    ['x (6 - x)^2', 32],
    ['(x (6 - x))^2', 64],
    ['x (x)^2', 8],
    ['x^2 (6 - x)^2', 64],
    ['(x^2 (6 - x))^2', 256],
    ['3 x (6 - x)^2', 96],
    ['1/(x (6 - x)^2)', 1 / 32],
    ['x (6 - x)^2^2', 2 * 4 ** 4],
    ['-x (6 - x)^2', -32],
    ['n (n - 1)!', 120],
    ['(n - 2) (n - 3)!', 6],
    ['x (v)_1', 6],
    ['f(x)^2', 9],
    ['x f(x)^2', 18],
    ['f(x) (6 - x)^2', 48],
    ['f (x)^2', 9],
    ['sin(0)^2 + cos(0)^2', 1],
    ['sum_{k=1}^{2} k (6 - k)^2', 25 + 32],
    ['prod_{k=1}^{2} k (4 - k)^2', 9 * 8]
  ])('%s = %s', (text, value) => {
    expect(sheet.value(text)).toEqual(value);
  });

  test('in areas, slopes and formulas', () => {
    const sheet = new Sheet('g(t) = t (6 - t)^2', 'x = 2');
    expect(sheet.number('g(2)')).toBe(32);
    expect(sheet.number("g'(2)")).toBeCloseTo(0, 12);
    expect(sheet.number("g'(1)")).toBeCloseTo(15, 12);
    expect(sheet.number('int_0^2 t (6 - t)^2 dt')).toBeCloseTo(44, 9);
    expect(sheet.number('(t (6 - t)^2)|_{t=2}')).toBe(32);
    expect(sheet.part('g(t) = t^3 - 12 t^2 + 36 t').verdict?.is).toBe('always');
    expect(new Sheet().part('n! = n (n - 1)!').verdict?.is).not.toBe('never');
  });

  test('the same for quantities, for running numbers and for inputs of functions', () => {
    const sheet = new Sheet('a = 2', 'b = a + 1', 'r = [1, 2, 3]', 'h(u, w) = u (w - 1)^2');
    expect(sheet.value('b (5 - b)^2')).toBe(12);
    expect(sheet.value('b (b - 1)!')).toBe(6);
    expect(sheet.value('h(2, 4)')).toBe(18);
    expect(sheet.value('h(b, b)')).toBe(12);
    expect(sheet.number("(d/dw h(2, w))|_{w=4}")).toBeCloseTo(12, 9);
    expect(sheet.value('r (4 - r)^2')).toEqual([9, 8, 3]);
    expect(new Sheet('t = 1 -> 3', 'dt = 1').value('t (4 - t)^2')).toEqual([9, 8]);
  });

  test('and when what stands in front turns out to be a function only later', () => {
    const sheet = new Sheet(
      'twice(k, x) = k (x)^2',
      's(t) = t + 1',
      'same = s',
      'A = [1, 2; 3, 4]',
      'u = (1, 1)'
    );
    expect(sheet.value('twice(3, 2)')).toBe(12);
    expect(sheet.value('twice(s, 2)')).toBe(9);
    expect(sheet.value('same (2)^2')).toBe(9);
    expect(sheet.value('A (u)_1')).toEqual([
      [1, 2],
      [3, 4]
    ]);
    expect(sheet.value('(A (u))_2')).toBe(7);
    expect(sheet.value('(A u)_2')).toBe(7);
  });
});

describe('letters in front of brackets', () => {
  test('one letter is a number nobody has given yet, a word or f, g, h a function', () => {
    expect(formula(new Sheet(), 'alpha (b + c) - alpha b')).toBe('\\alpha c');
    expect(formula(new Sheet(), 'x_1 (b + c) - x_1 b')).toBe('cx_{1}');
    expect(new Sheet().part('a (b + c)^2 - a b^2 = 2 a b c + a c^2').verdict?.is).toBe('always');
    expect(formula(new Sheet(), 'loss(b) + loss(b)')).toMatch(/^2/);
  });
});

describe('functions nobody has said anything about', () => {
  test.each([
    ["d/dx (f(x) g(x)) = f'(x) g(x) + f(x) g'(x)"],
    ["d/dx f(g(x)) = f'(g(x)) g'(x)"],
    ["d/dx f(x)^2 = 2 f(x) f'(x)"]
  ])('%s', (rule) => {
    expect(new Sheet().part(rule).verdict).toMatchObject({ is: 'always', by: 'proof' });
  });

  test("f' says that f(x) is no product", () => {
    expect(formula(new Sheet(), "d/dx (f(x) f'(x))")).toBe(
      'f^{\\prime}\\left(x\\right)^{2}+f\\left(x\\right)f^{\\prime\\prime}\\left(x\\right)'
    );
  });
});

describe('they stay apart when they are written back', () => {
  const sheet = new Sheet('x = 2');
  test.each<[string, number]>([
    ['x^2 (6 - x)', 16],
    ['x (6 - x)^2', 32],
    ['(x (6 - x))^2', 64],
    ['x (6 - x)!', 48],
    ['(x (4 - x))!', 24],
    ['((x (6 - x))^2)^2', 4096],
    ['x ((6 - x)^2)^2', 512]
  ])('%s = %s', (text, value) => {
    const read = parse(text, { format: 'text' });
    if (!read.ok || read.parts[0].k !== 'show') throw new Error(text);
    expect(sheet.value(text)).toBe(value);
    expect(sheet.value(toText(read.parts[0].body))).toBe(value);
    expect(sheet.read(sheet.tex(statementLatex(read.parts[0]))).parts[0].value).toBe(value);
  });
});

describe('letters on the left of an equals sign', () => {
  const R = 'R = [0, -1; 1, 0]';
  const S = 'S = [1, 1; 0, 1]';
  const says = (sheet: Sheet, id: string) => sheet.read(id).parts[0]?.verdict?.say;

  test('are a product when each of them means something', () => {
    const sheet = new Sheet(R, S);
    const id = sheet.tex('SR=RS');
    expect(says(sheet, id)).toMatch(/^false/);
    expect(sheet.read(sheet.tex('SR')).parts[0].value).toMatchObject({ rows: 2, cols: 2 });
    expect(sheet.value('S R')).toEqual([[1, -1], [1, 0]]);
    expect(sheet.value('R S')).toEqual([[0, -1], [1, 1]]);
    expect(says(sheet, sheet.tex('RSR=R(SR)'))).toBe('true');
  });

  test('whatever is written first', () => {
    const sheet = new Sheet();
    const claim = sheet.tex('SR=RS');
    const product = sheet.tex('SR');
    // a rule about all matrices, as long as the board says nothing about them
    expect(says(sheet, claim)).toBe('true for numbers, but not for matrices');
    sheet.write(R);
    expect(says(sheet, claim)).toMatch(/^true for S = /);
    const s = sheet.write(S);
    expect(says(sheet, claim)).toMatch(/^false/);
    expect(sheet.read(product).parts[0].value).toMatchObject({ d: Float64Array.of(1, -1, 1, 0) });
    sheet.rewrite(s, 'S = [2, 0; 0, 2]');
    expect(says(sheet, claim)).toBe('true');
    // without the S it is looked for again
    sheet.world.delete(s);
    expect(says(sheet, claim)).toMatch(/^true for S = /);
  });

  test('small letters as well, however many, and the names of axes', () => {
    const sheet = new Sheet('a = 2', 'b = 3');
    expect(says(sheet, sheet.tex('ab=ba'))).toMatch(/true$/);
    expect(says(sheet, sheet.tex('ab=5'))).toBe('false: 6 and 5, off by 1');
    expect(sheet.number('a b')).toBe(6);
    const id = sheet.write('t', { owner: 'plane', coords: ['t', 's'] });
    sheet.world.set({ ...sheet.world.lines.get(id)!.line, src: 'ts=4' });
    expect(sheet.world.view(id).map((view) => view.k)).toEqual(['implicit']);
    const all = sheet.write('x', { owner: 'space', coords: ['x', 'y', 'z'] });
    sheet.world.set({ ...sheet.world.lines.get(all)!.line, src: 'xyz=1' });
    expect(sheet.world.view(all).map((view) => view.k)).toEqual(['solid']);
  });

  test('small and large ones together', () => {
    const sheet = new Sheet(R, S, 't = 3');
    expect(says(sheet, sheet.tex('tSR=tRS'))).toMatch(/^false/);
    expect(sheet.value('t S R')).toEqual([[3, -3], [3, 0]]);
    expect(says(sheet, sheet.tex('SRt=tSR'))).toBe('true');
  });

  test('but a word stays a word', () => {
    const sheet = new Sheet('r = 2', 'a = 3', 't = 5');
    sheet.tex('rate=0.1');
    expect(sheet.read(sheet.tex('rate')).parts[0].value).toBe(0.1);
    sheet.tex('KE=8');
    expect(sheet.read(sheet.tex('KE')).parts[0].value).toBe(8);
    sheet.tex('dt=0.5');
    expect(sheet.read(sheet.tex('dt')).parts[0].value).toBe(0.5);
  });

  test('in another idea they are what they are there', () => {
    const sheet = new Sheet();
    sheet.world.setIdeas([{ id: 'one', parent: null }, { id: 'two', parent: null }]);
    sheet.write(R, { owner: 'n1', idea: 'one' });
    sheet.write(S, { owner: 'n1', idea: 'one' });
    const there = sheet.write('x', { owner: 'n2', idea: 'two' });
    sheet.world.set({ ...sheet.world.lines.get(there)!.line, src: 'SR=4' });
    expect(sheet.part('SR + 1', { owner: 'n2', idea: 'two' }).value).toBe(5);
  });
});
