import { describe, expect, test } from 'vitest';
import { region } from '../../src/lib/draw/contour';
import { Frame } from '../../src/lib/draw/frame';
import { PLANE, Sheet } from './eval/sheet';

/** Every row of `docs/LANGUAGE.md`, in its order. */

const near = (x: unknown, y: number, digits = 1e-9) => {
  expect(typeof x).toBe('number');
  expect(Math.abs((x as number) - y)).toBeLessThanOrEqual(digits * Math.max(1, Math.abs(y)));
};

/** What the board says about a claim. */
const says = (line: string, ...given: string[]): string | undefined => new Sheet(...given).part(line).verdict?.say;

describe('1. Naming things', () => {
  test('a = 2 is a number that can be dragged', () => {
    const { kind, tune, value, name } = new Sheet().part('a = 2');
    expect({ kind, name, value }).toEqual({ kind: 'number', name: 'a', value: 2 });
    expect(tune).toMatchObject({ line: 'line0', value: 2 });
  });

  test('f(x) = x(8 - x) is a function', () => {
    const sheet = new Sheet('f(x) = x(8 - x)');
    expect(sheet.read('line0').parts[0]).toMatchObject({ kind: 'function', name: 'f', params: ['x'] });
    expect(sheet.number('f(3)')).toBe(15);
  });

  test('an input reaches into everything the function uses', () => {
    const sheet = new Sheet('q = x^2', 'f(x) = x + q', 'F(a) = int_0^a q dx');
    expect(sheet.number('f(3)')).toBe(12);
    near(sheet.number("f'(3)"), 7);
    near(sheet.number('int_0^3 q dx'), 9);
    expect(sheet.ask('f(t)').parts[0].exact).toBe('t^{2}+t');
    expect(sheet.ask('F(x)').parts[0].exact).toBe('\\frac{x^{3}}{3}');
    // ∂ holds q fixed
    expect(sheet.ask('∂/∂x (x q)').parts[0].exact).toBe('q');
    expect(sheet.ask('d/dx (x q)').parts[0].exact).toBe('3x^{2}');
  });

  test('vectors, matrices, words, subscripts', () => {
    const sheet = new Sheet('v = (1, 2)', 'A = [1, 2; 3, 4]', 'y = 5', 'p = 3', 'loss = (y - p)^2');
    expect(sheet.value('v')).toEqual([1, 2]);
    expect(sheet.value('A')).toEqual([[1, 2], [3, 4]]);
    expect(sheet.number('loss + 1')).toBe(5);
    sheet.write('v_0 = 3');
    sheet.write('x_max = 10');
    expect(sheet.number('v_0 x_max')).toBe(30);
  });

  test('several definitions on one line', () => {
    const sheet = new Sheet('a = 1, b = 2');
    expect(sheet.read('line0').parts).toHaveLength(2);
    expect(sheet.number('a + b')).toBe(3);
  });

  test('order does not matter', () => {
    const sheet = new Sheet();
    const first = sheet.write('2a + 1');
    expect(sheet.read(first).state).toBe('open');
    sheet.write('a = 4', { owner: 'another note' });
    expect(sheet.read(first).parts[0].value).toBe(9);
  });

  test('names are looked up from the inside out, and the closest wins', () => {
    const sheet = new Sheet();
    sheet.world.setIdeas([
      { id: 'outer', parent: null },
      { id: 'inner', parent: 'outer' }
    ]);
    const at = (x: number) => ({ at: { x, y: 0 } });
    sheet.write('a = 1', { owner: 'far', ...at(1000) });
    sheet.write('a = 2', { owner: 'near', ...at(10) });
    sheet.write('a = 3', { owner: 'in outer', idea: 'outer', ...at(500) });
    sheet.write('b = 7', { owner: 'in inner', idea: 'inner' });
    expect(sheet.part('a', { owner: 'open' }).value).toBe(2);
    expect(sheet.part('a', { owner: 'n', idea: 'inner' }).value).toBe(3);
    expect(sheet.ask('b', { owner: 'open' }).state).toBe('open');
    sheet.write('a = 4', { owner: 'mine', idea: 'inner', ...at(900) });
    expect(sheet.part('a', { owner: 'mine', idea: 'inner', ...at(900) }).value).toBe(4);
    sheet.write('g(a) = 10a', { owner: 'open' });
    expect(sheet.part('g(5)', { owner: 'open' }).value).toBe(50);
  });

  test('what only another idea defines has no value here, and the line knows where it has one', () => {
    const sheet = new Sheet();
    sheet.world.setIdeas([
      { id: 'one', parent: null },
      { id: 'two', parent: null }
    ]);
    sheet.write('f(x) = x^2', { owner: 'a', idea: 'one' });
    sheet.write('dx = 0.5, c = 3', { owner: 'a', idea: 'one' });
    sheet.write('c = 4', { owner: 'b', idea: 'two', at: { x: 1000, y: 0 } });
    const from = (idea: string | null) => sheet.write('f(2) + c dx + z', { owner: `in ${idea}`, idea });
    const [open, two] = [from(null), from('two')];
    expect(sheet.read(open).problem?.missing).toEqual(['f', 'c', 'dx', 'z']);
    expect(sheet.read(two).problem?.missing).toEqual(['f', 'dx', 'z']);
    for (const line of [open, two]) {
      expect(sheet.world.elsewhere(line, 'f')).toEqual({ line: 'line0', idea: 'one', latex: 'f\\left(x\\right)=x^{2}' });
      expect(sheet.world.elsewhere(line, 'dx')).toMatchObject({ idea: 'one', latex: 'dx=0.5' });
      expect(sheet.world.elsewhere(line, 'z')).toBeUndefined();
    }
    // the closest of several
    expect(sheet.world.elsewhere(open, 'c')).toMatchObject({ idea: 'one', latex: 'c=3' });
    // written here as well, it is the same thing here
    sheet.write('f(x) = x^2', { owner: 'in two', idea: 'two' });
    expect(sheet.read(two).problem?.missing).toEqual(['dx', 'z']);
    expect(sheet.read(open).problem?.missing).toEqual(['f', 'c', 'dx', 'z']);
  });

  test('letters next to each other are a product, or a name on the left of =', () => {
    expect(new Sheet('ab = 5').number('ab')).toBe(5);
    const sheet = new Sheet('a = 2', 'b = 3');
    expect(sheet.read(sheet.tex('ab=5')).parts[0].verdict!.say).toBe('false: 6 and 5, off by 1');
    expect(says('ab = ba')).toBe('always true');
    expect(new Sheet('A = (1, 2)', 'B = (4, 6)', 'AB = B - A').value('AB')).toEqual([3, 4]);
  });

  test('d, e and i are letters where a line goes through the alphabet', () => {
    const sheet = new Sheet('M = [a, b; c, d]', 'v = (x, y)');
    expect(sheet.part('M v = (ax + by, cx + dy)').verdict).toMatchObject({ is: 'always' });
    expect(new Sheet('N = [a, b, c; d, e, f; g, h, i]').ask('trace(N)').parts[0].exact).toBe('a+e+i');
    near(new Sheet('x = 3', 'dx = 0.01').number('d(x^2)'), 0.0601);
  });

  test('functions are made of functions', () => {
    const sheet = new Sheet('f(x) = x^2', 'g(x) = 2x + 1', 'h = f + g');
    expect(sheet.number('h(3)')).toBe(16);
    expect(sheet.number("(f g)'(2)")).toBe(4 * 5 + 4 * 2);
    near(sheet.number('int_0^1 f dx'), 1 / 3);
    expect(sheet.number('lim_{x->2} f')).toBe(4);
  });

  test('defining twice in one note is a claim', () => {
    const sheet = new Sheet('a = 2');
    expect(sheet.part('a = 1 + 1').verdict).toMatchObject({ is: 'true' });
    expect(sheet.part('a = 3').verdict).toMatchObject({ is: 'false' });
    expect(sheet.number('a')).toBe(2);
  });
});

describe('2. Running quantities', () => {
  test('x = 0 -> 3 with dx = 0.001 covers the interval with 3000 pieces', () => {
    const sheet = new Sheet('x = 0 -> 3', 'dx = 0.001');
    const [axis] = sheet.read('line0').parts[0].axes;
    expect(axis.values).toHaveLength(3000);
    expect(axis.values[0]).toBe(0);
    expect(axis.values[2999]).toBeCloseTo(2.999, 12);
    expect(axis).toMatchObject({ from: 0, to: 3, step: 0.001, counting: false });
  });

  test('without a step there are 100 pieces, and dx is that step', () => {
    const sheet = new Sheet('x = 0 -> 3');
    expect(sheet.read('line0').parts[0].axes[0].values).toHaveLength(100);
    expect(sheet.number('dx')).toBeCloseTo(0.03, 15);
  });

  test('n = 1 -> 10 counts, both ends included', () => {
    const sheet = new Sheet('n = 1 -> 10');
    expect(Array.from(sheet.read('line0').parts[0].axes[0].values)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10
    ]);
  });

  test('x in [0, 3] is the same as x = 0 -> 3', () => {
    const sheet = new Sheet('x in [0, 3]', 'dx = 0.5');
    expect(sheet.value('x')).toEqual([0, 0.5, 1, 1.5, 2, 2.5]);
  });

  test('what does not fit is left over, and the line says so', () => {
    const sheet = new Sheet('x = 0 -> 1', 'dx = 0.3');
    const [part] = sheet.read('line0').parts;
    expect(part.axes[0].values).toHaveLength(3);
    expect(part.notes?.join()).toMatch(/0\.1 left over/);
  });

  test('an interval can go down', () => {
    const sheet = new Sheet('x = 3 -> 0', 'dx = -1');
    expect(sheet.value('x')).toEqual([3, 2, 1]);
    expect(sheet.number('sum dx')).toBe(-3);
    expect(new Sheet('x = 3 -> 0').number('sum dx')).toBeCloseTo(-3, 12);
  });

  test('whatever mentions it becomes a family', () => {
    const sheet = new Sheet('x = 0 -> 3', 'dx = 0.5');
    expect(sheet.value('x')).toEqual([0, 0.5, 1, 1.5, 2, 2.5]);
    expect(sheet.value('x^2')).toEqual([0, 0.25, 1, 2.25, 4, 6.25]);
    expect(sheet.value('x^2 dx')).toEqual([0, 0.125, 0.5, 1.125, 2, 3.125]);
  });

  test('two of them make a grid', () => {
    const sheet = new Sheet('x = 0 -> 2', 'y = 0 -> 1', 'dx = 0.5', 'dy = 0.25');
    const { family } = sheet.part('x y dx dy');
    expect(family!.dims).toEqual([4, 4]);
    // the middle of the pieces would give 1; the left edges give 0.75 · 0.375 · 2
    expect(sheet.number('sum x y dx dy')).toBeCloseTo(1.5 * 0.375, 12);
  });
});

describe('3. Adding up', () => {
  test('sums over pieces', () => {
    near(new Sheet('x = 0 -> 3', 'dx = 0.001').number('sum x^2 dx'), 8.9955005);
    near(new Sheet('r = 0 -> 3', 'dr = 0.1').number('sum 2 pi r dr'), 27.331856, 1e-7);
    near(new Sheet('t = 0 -> 8', 'dt = 0.25').number('sum t(8-t) dt'), 85.25);
  });

  test('over one quantity only, the other one stays', () => {
    const sheet = new Sheet('x = 0 -> 2', 'dx = 1', 'y = 0 -> 3', 'dy = 1');
    expect(sheet.value('sum_x x y dx')).toEqual([0, 1, 2]);
  });

  test('only the pieces where a condition holds', () => {
    const sheet = new Sheet('x = 0 -> 3', 'dx = 0.5');
    expect(sheet.number('sum_{x < 2} x^2 dx')).toBeCloseTo(0.125 + 0.5 + 1.125, 12);
  });

  test('with bounds, endless ones and products', () => {
    const sheet = new Sheet();
    expect(sheet.number('sum_{n=1}^{10} n^2')).toBe(385);
    near(sheet.number('sum_{n=0}^{oo} 1/n!'), 2.718281828459045, 1e-15);
    expect(sheet.number('prod_{k=1}^{5} k')).toBe(120);
  });

  test('a sum takes the product that follows', () => {
    const sheet = new Sheet('x = 0 -> 1', 'dx = 0.5');
    expect(sheet.number('sum x dx + 1')).toBe(1.25);
  });

  test('the distance travelled up to T', () => {
    const sheet = new Sheet('t = 0 -> 8', 'dt = 0.25', 'v(t) = t(8 - t)', 's(T) = sum_{t < T} v(t) dt');
    expect(sheet.number('s(8)')).toBeCloseTo(85.25, 10);
    expect(sheet.number('s(0.5)')).toBeCloseTo(0.25 * (0.25 * 7.75), 12);
    expect(sheet.number('s(0)')).toBe(0);
  });

  test('other ways to turn a family into one value', () => {
    const sheet = new Sheet('x = 0 -> pi', 'dx = 0.01');
    near(sheet.number('mean(sin x)'), 2 / Math.PI, 1e-3);
    expect(sheet.number('max(sin x)')).toBeCloseTo(1, 4);
    expect(sheet.number('count(x)')).toBe(314);
    const small = new Sheet('n = 1 -> 4');
    expect(small.number('median(n^2)')).toBe(6.5);
    expect(small.number('var(n)')).toBe(1.25);
    expect(small.number('min(-n)')).toBe(-4);
  });

  test('running totals and changes', () => {
    const sheet = new Sheet('n = 1 -> 4');
    expect(sheet.value('cumsum(n)')).toEqual([1, 3, 6, 10]);
    expect(sheet.value('diff(n^2)')).toEqual([3, 5, 7, 9]);
  });

  test('everything that runs, as one list', () => {
    const sheet = new Sheet('n = 1 -> 4', 'c_n = (n - 2)^2', 'L = [5, 3, 4]', 'P = [3, 1; 2, 4]');
    expect(sheet.value('sort(c_n)')).toEqual([0, 1, 1, 4]);
    expect(sheet.value('reverse(c_n)')).toEqual([4, 1, 0, 1]);
    expect(sheet.number('sort(c_n)_4')).toBe(4);
    expect(sheet.value('hist(c_n, 4)')).toEqual([1, 2, 0, 1]);
    expect(sheet.value('sort(cumsum(-c_n))')).toEqual([-6, -2, -1, -1]);
    const mixed = sheet.part('shuffle(c_n)');
    expect(mixed.random).toBe(true);
    expect(sheet.number('sum shuffle(c_n)')).toBe(6);
    // a list is one already, and entries can be gone through like anything else
    expect(sheet.value('sort(L)')).toEqual([3, 4, 5]);
    expect(sheet.value('sort(10 - L_i)')).toEqual([5, 6, 7]);
    // rows are lists: one for each
    expect(new Sheet('P = [3, 1; 2, 4]', 'k = 1 -> 2').value('sort(row(P, k))')).toEqual([[1, 3], [2, 4]]);
    expect(sheet.problem('sort(7)')).toBe('In sort(L), L has to be a list of numbers, not a number.');
  });
});

describe('4. Nudges are real', () => {
  test('df is the actual change, df/dx their ratio, f′ the limit', () => {
    const sheet = new Sheet('f(x) = x^2', 'x = 3', 'dx = 0.01');
    near(sheet.number('df'), 0.0601);
    const ratio = sheet.part('df/dx');
    near(ratio.value, 6.01, 1e-12 * 100);
    expect(ratio.notes?.join()).toMatch(/dx = 0\.01/);
    near(sheet.number("f'(x)"), 6);
    near(sheet.number('2x dx'), 0.06);
  });

  test('every name with a nudge is nudged', () => {
    const sheet = new Sheet('s = x^2 + y^2', 'x = 3', 'y = 4', 'dx = -0.02', 'dy = -0.01');
    near(sheet.number('ds'), -0.1995);
    near(sheet.number('2x dx + 2y dy'), -0.2);
  });

  test('without any dx, df/dx is the derivative', () => {
    const sheet = new Sheet('f(x) = x^2', 'x = 3');
    near(sheet.number('df/dx'), 6);
  });

  test('ddf is the change of the change', () => {
    const sheet = new Sheet('f(x) = x^2', 'x = 3', 'dx = 0.01');
    near(sheet.number('ddf'), 2 * 0.01 * 0.01, 1e-12);
  });

  test('d(...) is the change of any expression', () => {
    const sheet = new Sheet('x = 3', 'dx = 0.01');
    near(sheet.number('d(x^2)'), 0.0601);
    near(sheet.number('d(x^2)/dx'), 6.01, 1e-10);
    near(new Sheet('d = 4').number('d(3)'), 12);
    expect(new Sheet().ask('d(x^2)/dx').parts[0].exact).toBe('2x');
  });

  test('a change is written out in its pieces', () => {
    const square = new Sheet('f(x) = x^2', 'x = 3', 'dx = 0.01');
    expect(square.part('df').formula).toBe('2x\\,dx+dx^{2}');
    expect(square.part('df/dx').formula).toBe('2x+dx');
    expect(square.part("f'(x)").formula).toBe('2x');
    const cube = new Sheet('s(t) = t^3', 't = 2', 'dt = 0.001');
    expect(cube.part('ds/dt').formula).toBe('3t^{2}+3t\\,dt+dt^{2}');
    const area = new Sheet('w = 3, h = 2', 'A = w h', 'dw = 0.1, dh = 0.05');
    near(area.number('dA'), 0.355);
    expect(area.part('dA').formula).toBe('w\\,dh+h\\,dw+dh\\,dw');
    expect(new Sheet().ask('d(x^2)')).toMatchObject({
      state: 'open',
      problem: { missing: ['x', 'dx'] },
      parts: [{ exact: '2x\\,dx+dx^{2}' }]
    });
  });

  test('dy can be chosen while y is free, and follows when it is not', () => {
    const free = new Sheet('y = 4', 'dy = 0.1');
    near(free.number('dy'), 0.1);
    const made = new Sheet('x = 3', 'dx = 0.01', 'y = x^2');
    expect(made.part('dy = 0.5')).toMatchObject({ kind: 'claim', verdict: { is: 'false' } });
    near(made.number('dy'), 0.0601);
    made.rewrite('line2', 'y = 4');
    near(made.number('dy'), 0.5);
  });

  test('the change in between cancels', () => {
    const sheet = new Sheet('x = 3', 'y = x^2', 'z = y^3', 'dx = 0.01');
    near(sheet.number('dz/dy'), (9.0601 ** 3 - 729) / 0.0601, 1e-6);
    expect(sheet.part('dz/dx = (dz/dy) (dy/dx)').verdict!.is).toBe('true');
    // without a dx they are the exact slopes, and still agree
    sheet.world.delete('line3');
    near(sheet.number('dz/dy'), 243, 1e-9);
    expect(sheet.part('dz/dx = (dz/dy) (dy/dx)').verdict!.is).toBe('true');
  });

  test('d/dx x^3 is a formula while x has no value', () => {
    expect(new Sheet().ask('d/dx x^3').parts[0].exact).toBe('3x^{2}');
  });

  test('exact limits', () => {
    near(new Sheet('f(x) = x(8 - x)').number("f'(1)"), 6);
    near(new Sheet('f(x) = sin x').number("f''(0)"), 0, 1e-7);
    const sheet = new Sheet();
    const whole = sheet.part('int_0^8 t(8 - t) dt');
    near(whole.value, 256 / 3);
    expect(whole.exact).toBe('\\frac{256}{3}');
    near(sheet.number('int_1^7 t(8 - t) dt'), 78);
    near(sheet.number('int_0^oo e^(-x) dx'), 1);
    expect(sheet.ask('int x^2 dx').parts[0].exact).toBe('\\frac{x^{3}}{3}+C');
    near(sheet.number('lim_{h->0} ((2+h)^3 - 2^3)/h'), 12);
    near(sheet.number('lim_{x->1} sin(pi x)/(x^2 - 1)'), -Math.PI / 2);
  });

  test('where something is heading, said exactly when it can be shown', () => {
    const exact = (line: string) => new Sheet().ask(line).parts[0].exact;
    expect(exact('lim_{h->0} (sin(x+h) - sin x)/h')).toBe('\\cos\\left(x\\right)');
    expect(exact('lim_{n->oo} (1 + a/n)^n')).toBe('e^{a}');
    expect(exact('sum_{n=0}^oo x^n/n!')).toBe('e^{x}');
    expect(exact('lim_{x->0} a/x')).toBeUndefined();
    const limit = new Sheet('a = 1').part('lim_{n->oo} (1 + a/n)^n');
    near(limit.value, Math.E);
    expect(limit.exact).toBe('e');
  });

  test.each([
    ['lim_{n->oo} sin(pi n)', 0],
    ['lim_{x->oo} sin(pi x)', NaN],
    ['lim_{n->oo} (-1)^n', NaN],
    ['lim_{n->oo} sum_{k=1}^n 1/k^2', Math.PI ** 2 / 6],
    ['int_1^oo 1/x dx', Infinity],
    ['int_0^oo (sin x)^2 dx', Infinity],
    ['int_0^oo sin x dx', NaN],
    ['int_{-1}^1 1/x dx', NaN],
    ['int_0^oo (sin x)/x dx', Math.PI / 2]
  ])('%s', (line, expected) => {
    const value = new Sheet().number(line);
    if (Number.isFinite(expected)) near(value, expected);
    else expect(value).toBe(expected);
  });

  test('gradients', () => {
    const [a, b] = new Sheet('f(x, y) = x^2 y').value('grad f(1, 2)') as number[];
    near(a, 4);
    near(b, 1);
  });

  test('gradients with a whole arrow or a whole matrix', () => {
    const near2 = (value: unknown, expected: number[]) =>
      (value as number[]).flat().forEach((x, k) => near(x, expected[k], 1e-8));
    near2(new Sheet('L(w) = w . w + 3 w_1').value('grad L((1, 2))'), [5, 4]);
    const sheet = new Sheet('W = [1, 2; 3, 4]', 'L(M) = |M (1, 2) - (0, 1)|^2', 'F(v) = (v_1^2 v_2, 5 v_1)');
    near2(sheet.value('grad L(W)'), [10, 20, 20, 40]);
    near2(sheet.value('∂F/∂v ((1, 0))'), [0, 1, 5, 0]);
  });

  test('slopes somewhere in particular', () => {
    const f = new Sheet('f(x, y) = x^2 y');
    near(f.number('∂f/∂x (1, 2)'), 4);
    near(f.number('∂_x f(1, 2)'), 4);
    near(f.number('∂f/∂x|_{(1, 2)}'), 4);
    near(f.number('∂f/∂x|_{x=1, y=2}'), 4);
    const g = new Sheet('g(t) = t^3');
    for (const line of ['dg/dt(2)', 'dg/dt|_{t=2}', 'dg/dt|_2', 'd^2g/dt^2 (2)', "g'|_2"]) {
      near(g.number(line), 12);
    }
    expect(g.problem('dg/dx')).toBe('g takes t, and no x. Write dg/dt.');
    g.write('dt = 0.1');
    near(g.number('dg/dt(2)'), 12.61);
    near(g.number('dg/dt|_{t=2}'), 12.61);
    near(new Sheet('y = x^2').number('dy/dx|_{x=3}'), 6);
    near(new Sheet().number('d/dx x^2|_{x=3}'), 6);
    // t is x^2 here, so g does change with x
    expect(new Sheet('g(t) = t^3', 't = x^2').ask('dg/dx').parts[0].exact).toBe('6x^{5}');
  });

  test('how much something grows in between', () => {
    const sheet = new Sheet('a = 2', 'y = x^2');
    near(sheet.number('x^3/3|_0^3'), 9);
    near(sheet.number('[x^3/3]_0^3'), 9);
    near(sheet.number('(x^3/3 + x)|_0^3'), 12);
    near(sheet.number('-e^(-x)|_0^oo'), 1);
    near(sheet.number('a x^2|_0^3'), 18);
    near(sheet.number('2y|_0^3'), 18);
    expect(sheet.problem('x t|_0^3')).toBe(
      'x and t can both change here. Say which one: |_{x=…}.'
    );
    expect(sheet.problem('5|_0^3')).toBe('Nothing in front of this bar can change.');
    expect(() => sheet.ask('x^3/3 + x|_0^3')).toThrow('Put brackets around everything');
  });

  test('dx -> 0 drives dx', () => {
    const sheet = new Sheet('dx = 0.1');
    expect(sheet.part('dx -> 0')).toMatchObject({
      kind: 'drive',
      name: 'dx',
      drive: { line: 'line0', name: 'dx', to: 0 }
    });
  });
});

describe('5. Building shapes out of pieces', () => {
  const circle = () => new Sheet('r = 0 -> 3', 'dr = 0.1', 't = 0.5');

  test('the area of a circle, by hand', () => {
    const sheet = circle();
    const rings = sheet.part('ring((0,0), r, dr)');
    expect(rings.family!.data).toHaveLength(30);
    near(rings.total!.value, 9 * Math.PI, 1e-9);
    const straight = sheet.part('rect(r, 0, dr, 2 pi r)');
    expect(straight.family!.data).toHaveLength(30);
    near(straight.total!.value, 27.331856, 1e-7);
    expect(sheet.part('morph(ring((0,0), r, dr), rect(r, 0, dr, 2 pi r), t)').family!.data).toHaveLength(30);
    near(sheet.number('sum 2 pi r dr'), 27.331856, 1e-7);
  });

  test('and 9π as dr goes to zero', () => {
    const sheet = circle();
    const sweep = sheet.world.sweep(sheet.write('sum 2 pi r dr'));
    near(sweep!.limit, 9 * Math.PI, 1e-6);
    expect(sweep!.hint?.text).toBe('9π');
  });

  test('measuring and moving', () => {
    const sheet = new Sheet();
    expect(sheet.number('area(rect(0, 0, 2, 3))')).toBe(6);
    near(sheet.number('length(circle((0,0), 1))'), 2 * Math.PI);
    expect(sheet.value('center(rect(0, 0, 2, 4))')).toEqual([1, 2]);
    expect(sheet.value('center(move(rect(0, 0, 2, 4), (10, 0)))')).toEqual([11, 2]);
    near(sheet.number('area(scale(disk((0,0), 1), 2))'), 4 * Math.PI);
    near(sheet.number('area([2, 0; 0, 3] rect(0, 0, 1, 1))'), 6);
    near(sheet.number('area(rotate(rect(0, 0, 2, 3), 1))'), 6);
  });
});

describe('6. Sequences', () => {
  test('a formula for every n', () => {
    const sheet = new Sheet('a_n = 1/n^2');
    expect(sheet.number('a_2')).toBe(0.25);
    near(sheet.number('sum_{n=1}^{oo} a_n'), Math.PI ** 2 / 6);
  });

  test('each one from the one before', () => {
    const sheet = new Sheet('x_0 = 1', 'x_{n+1} = 1 + 1/x_n');
    near(sheet.number('x_5'), 13 / 8);
    near(sheet.number('x_20'), 1.618033985, 1e-9);
    sheet.write('n = 0 -> 20');
    const all = sheet.value('x_n') as number[];
    expect(all).toHaveLength(21);
    expect(all.slice(0, 3)).toEqual([1, 2, 1.5]);
  });

  test('gradient descent', () => {
    const sheet = new Sheet('L(x, y) = x^2 + y^2', 'w_0 = (3, 2)', 'w_{n+1} = w_n - 0.1 grad L(w_n)');
    const [a, b] = sheet.value('w_10') as number[];
    near(a, 3 * 0.8 ** 10, 1e-6);
    near(b, 2 * 0.8 ** 10, 1e-6);
    near(sheet.number('w_{10,1}'), a);
    near(sheet.number('(w_10)_2'), b);
  });

  test('two that are built from each other', () => {
    const sheet = new Sheet('x_0 = 1', 'v_0 = 0', 'dt = 0.001', 'x_{n+1} = x_n + v_n dt', 'v_{n+1} = v_n - sin(x_n) dt');
    // a swing let go at 1 needs a little longer than 2π to come back
    near(sheet.number('x_{6700}'), 1, 0.01);
    expect(new Sheet('x_0 = 1', 'x_{n+1} = x_n + v_n', 'v_{n+1} = v_n - x_n').problem('v_n')).toMatch(/^v does not/);
  });

  test('a rule that says itself how it begins', () => {
    expect(new Sheet('F_n = {n < 2: n, F_{n-1} + F_{n-2}}').number('F_{10}')).toBe(55);
  });

  test('without an n they are counted from where they can begin, and say where they end', () => {
    const sheet = new Sheet('x_0 = 1', 'x_{n+1} = 1 + 1/x_n', 'P = (4, 5, 6, 7)', 'a_n = P_n');
    const [plain, rule] = ['b_n = 1/n', 'x_n'].map((text) => sheet.view('dots', text));
    expect([plain.x[0], plain.y[0], rule.x[0], rule.y[0]]).toEqual([1, 1, 0, 1]);
    // as many as fit on a plane, and no last one
    expect(rule.more!(20)).toBeCloseTo(1.618033985, 9);
    expect(sheet.read('line3').parts[0].notes).toEqual(['undefined after a₄']);
  });
});

describe('7. Claims', () => {
  test.each([
    ['(a + b)^2 = a^2 + 2 a b + b^2', 'always'],
    ['sin(x)^2 + cos(x)^2 = 1', 'always'],
    ['x^2 = -1', 'never'],
    ['x^2 = 4', 'sometimes'],
    ['2 + 2 = 5', 'false'],
    ['2 + 2 = 4', 'true']
  ])('%s is %s', (line, is) => {
    expect(new Sheet().part(line).verdict).toMatchObject({ is });
  });

  test('a counterexample is friendly', () => {
    const { verdict } = new Sheet().part('(a + b)^2 = a^2 + b^2');
    expect(verdict!.is).toBe('sometimes');
    expect(verdict!.counter).toMatchObject({ at: { a: 1, b: 1 }, left: 4, right: 2 });
  });

  test('solutions are listed', () => {
    const { verdict } = new Sheet().part('x^2 = 4');
    expect([...verdict!.solutions!.at].sort((a, b) => a - b)).toEqual([-2, 2]);
  });

  test('checked for everything that runs', () => {
    const sheet = new Sheet('n = 1 -> 50');
    const { verdict } = sheet.part('sum_{k=1}^{n} k = n(n+1)/2');
    expect(verdict).toMatchObject({ is: 'true', say: 'true for all 50' });
  });

  test('every = of a chain is checked', () => {
    const sheet = new Sheet();
    const { parts } = sheet.ask('a = 1 + 1 = 2');
    expect(parts.map((p) => p.kind)).toEqual(['definition', 'claim']);
    expect(parts[1].verdict).toMatchObject({ is: 'true' });
    expect(sheet.ask('b = 1 + 1 = 3').parts[1].verdict).toMatchObject({ is: 'false' });
  });

  test.each<[string, string, ...string[]]>([
    ['A B = B A', 'true for numbers, but not for matrices'],
    ['(A B)^T = B^T A^T', 'true for all matrices tried'],
    ['A^2 = -I', 'never true for numbers, but for some matrices, like A = [0, −1; 1, 0]'],
    ['u . (u xx v) = 0', 'true for vectors in space, but not for vectors in the plane'],
    ['det(A) = A_{11} A_{22} - A_{12} A_{21}', 'true for 2 × 2 matrices, but not for 3 × 3 matrices'],
    ["(f g)' = f' g + f g'", 'always true'],
    [
      "(f g)' = f' g'",
      'true for constant functions, but not always: with f(x) = x², g(x) = x³ it is 5 and 6 at x = 1'
    ],
    ["f' = f", 'true for some functions, like f(x) = e^x, but not for f(x) = x²'],
    ['f(a b) = f(a) + f(b)', 'true for some functions, like f(x) = ln x, but not for f(x) = x²'],
    ['A x = b', 'true for x = (1, 1)', 'A = [2, 1; 1, 3]', 'b = (3, 4)'],
    ['B v = λ v', 'true for λ = 5 with v along (1, 2), λ = 0 with v along (2, −1)', 'B = [1, 2; 2, 4]'],
    ['B x = (1, 3)', 'no x can make this true', 'B = [1, 2; 2, 4]'],
    ['x (1, 3) + y (2, 4) = (5, 11)', 'true for x = 1, y = 2']
  ])('%s: %s', (line, answer, ...given) => {
    expect(says(line, ...given)).toBe(answer);
  });

  test('false for every dr, true in the end', () => {
    const sheet = new Sheet('r = 0 -> 3', 'dr = 0.1');
    expect(sheet.part('sum 2 pi r dr = 9 pi').verdict).toMatchObject({ is: 'limit' });
  });

  test('small changes: what shrinks faster than dx does not count', () => {
    const verdict = (sheet: Sheet, claim: string) => sheet.part(claim).verdict!;
    const given = new Sheet('f(x) = x^2', 'x = 3', 'dx = 0.01');
    expect(verdict(given, 'df = 2x dx')).toMatchObject({
      is: 'limit',
      say: 'off by 0.0001, which shrinks faster than dx'
    });
    expect(verdict(given, 'df = 5x dx').is).toBe('false');
    expect(verdict(given, 'df = 0.1').is).toBe('false');

    const nothing = new Sheet('f(x) = x^2');
    const ignoring = { is: 'limit', say: 'true, ignoring what shrinks faster than dx' };
    expect(verdict(nothing, 'd(x^2) = 2x dx')).toMatchObject(ignoring);
    expect(verdict(nothing, 'df = 2x dx')).toMatchObject(ignoring);
    expect(verdict(nothing, 'd(sin x) = cos x dx')).toMatchObject(ignoring);
    expect(verdict(nothing, 'd(sin x) = sin x dx').is).toBe('sometimes');
    expect(verdict(nothing, 'd(x y) = x dy + y dx').is).toBe('limit');
    expect(verdict(nothing, 'd(x y) = x dy').say).toMatch(/x held still/);

    const pieces = new Sheet('x = 0 -> 3', 'dx = 0.5', 'f(x) = x^2');
    expect(verdict(pieces, 'df = 2x dx')).toMatchObject({
      is: 'limit',
      say: 'off by up to 0.25, which shrinks faster than dx'
    });
    expect(verdict(pieces, 'df = 2x dx + dx^2').is).toBe('true');
    expect(verdict(pieces, 'df = 5x dx').is).toBe('false');
  });

  test('the one nudge that makes it true', () => {
    const ladder = new Sheet('x = 3, y = 4', 'dy = -0.01');
    const { is, solutions } = ladder.part('2x dx + 2y dy = 0').verdict!;
    expect(is).toBe('sometimes');
    near(solutions!.at[0], 0.04 / 3, 1e-9);
  });
});

describe('8. Vectors, matrices, lists', () => {
  test.each<[string, unknown]>([
    ['(1,2) + (3,4)', [4, 6]],
    ['(1,2) . (3,4)', 11],
    ['(1,0,0) xx (0,1,0)', [0, 0, 1]],
    ['[1,2;3,4] (1,1)', [3, 7]],
    ['[1,2;3,4][0,1;1,0]', [[2, 1], [4, 3]]],
    ['det [1,2;3,4]', -2],
    ['[1,2;3,4]^T', [[1, 3], [2, 4]]],
    ['||(3,4)||', 5],
    ['[1, 4, 9]', [1, 4, 9]],
    ['[1 ... 5]', [1, 2, 3, 4, 5]],
    ['[0, 0.5 ... 2]', [0, 0.5, 1, 1.5, 2]],
    ['[1,2,3] + 1', [2, 3, 4]],
    ['relu((-1, 2))', [0, 2]]
  ])('%s', (line, value) => {
    const found = new Sheet().value(line);
    if (typeof value === 'number') near(found, value);
    else expect(found).toEqual(value);
  });

  test('the inverse', () => {
    const [[a, b], [c, d]] = new Sheet().value('[1,2;3,4]^-1') as number[][];
    [a, b, c, d].forEach((x, k) => near(x, [-2, 1, 1.5, -0.5][k], 1e-12));
  });

  test('entries are counted from 1', () => {
    const sheet = new Sheet('v = (5, 6)', 'A = [1, 2; 3, 4]');
    expect(sheet.number('v_1')).toBe(5);
    expect(sheet.number('A_{1,2}')).toBe(2);
  });

  test('softmax and eigenvalues work on the whole', () => {
    const sheet = new Sheet();
    const p = sheet.value('softmax((1, 2, 3))') as number[];
    near(p.reduce((a, b) => a + b), 1);
    expect(sheet.value('eigenvalues([2, 0; 0, 3])')).toEqual([3, 2]);
    expect(sheet.value('eigenvectors([2, 0; 0, 3])')).toHaveLength(2);
  });

  test('the same numbers in other rows', () => {
    const sheet = new Sheet('v = (1, 2, 3, 4, 5, 6)', 'M = reshape(v, 2, 3)');
    expect(sheet.number('M_{2,1}')).toBe(4);
  });

  test('entries, and matrices made of letters', () => {
    const sheet = new Sheet('A = [1, 2; 3, 4]', 'B = [0, 1; 1, 1]', 'v = (3, 4)');
    expect(sheet.number('A_{12}')).toBe(2);
    expect(sheet.number('sum_k A_{1k} B_{k2}')).toBe(3);
    expect(sheet.part('v_1 = 5').verdict).toMatchObject({ is: 'false' });
    const letters = new Sheet('M = [a, b; c, d]', 'w = (w_1, w_2)');
    const formula = (text: string) => letters.ask(text).parts[0].exact;
    expect(formula('det(M)')).toBe('ad-bc');
    expect(formula('M^-1')).toBe('\\frac{1}{ad-bc}\\begin{bmatrix}d&-b\\\\-c&a\\end{bmatrix}');
    expect(formula('w . w')).toBe('w_{1}^{2}+w_{2}^{2}');
  });

  test('a function of several numbers accepts a vector', () => {
    const sheet = new Sheet('L(x, y) = x y', 'w = (3, 2)');
    expect(sheet.number('L(w)')).toBe(6);
  });
});

describe('9. Everything else', () => {
  test('cases and conditions', () => {
    const sheet = new Sheet('f(x) = {x < 0: -x, x}', 'g(x) = x^2 {0 < x < 3}');
    expect(sheet.value('[f(-2), f(3)]')).toEqual([2, 3]);
    expect(sheet.number('g(2)')).toBe(4);
    expect(sheet.number('g(5)')).toBeNaN();
  });

  test('functions without a name', () => {
    const sheet = new Sheet('h = x |-> x^2');
    expect(sheet.number('h(3)')).toBe(9);
  });

  test.each<[string, number]>([
    ['|-3|', 3],
    ['|(3,4)|', 5],
    ['|[1,2;3,4]|', -2],
    ['5!', 120],
    ['5%', 0.05],
    ['90°', Math.PI / 2],
    ['7 mod 3', 1],
    ['mod(7, 3)', 1],
    ['e^(i pi)', -1]
  ])('%s', (line, value) => near(new Sheet().number(line), value));

  test('brackets after a number multiply, after a function they call it', () => {
    const sheet = new Sheet('x = 2', 'f(t) = t + 1');
    expect(sheet.value('x^2 (6 - x)')).toBe(16);
    expect(sheet.value('x (6 - x)^2')).toBe(32);
    expect(sheet.value('(x (6 - x))^2')).toBe(64);
    expect(sheet.value('[f^2(x), f(x)^2]')).toEqual([9, 9]);
    near(sheet.number('sin^2 x'), Math.sin(2) ** 2);
  });

  test('random numbers stay put until they are rolled again', () => {
    const sheet = new Sheet();
    const id = sheet.write('random()');
    const first = sheet.read(id).parts[0].value as number;
    expect(first).toBeGreaterThanOrEqual(0);
    expect(first).toBeLessThan(1);
    sheet.write('a = 1');
    expect(sheet.read(id).parts[0].value).toBe(first);
    sheet.world.roll();
    expect(sheet.read(id).parts[0].value).not.toBe(first);
    expect(sheet.value('random(100)')).toHaveLength(100);
  });

  test('a matrix of random numbers', () => {
    const { world } = new Sheet('R = random(3, 4)', 'N = normal(3, 4)');
    for (const id of ['line0', 'line1']) {
      expect(world.read(id).parts[0].value).toMatchObject({ t: 'matrix', rows: 3, cols: 4 });
    }
  });

  test('i is a name like any other once it is defined', () => {
    expect(new Sheet().value('i^2')).toBe(-1);
    expect(new Sheet('i = 5').value('i^2')).toBe(25);
  });
});

describe('10. On a plane and in space', () => {
  test.each([
    ['f(x) = x^2', 'curve'],
    ['y = x^2', 'curve'],
    ['x^2', 'curve'],
    ['x = y^2', 'curve'],
    ['x = 3', 'curve'],
    ['t^2 dt', 'strips'],
    ['int_0^3 x^2 dx', 'area'],
    ['a_n = 1/n', 'dots'],
    ['(1, 2)', 'shapes'],
    ['(cos t, sin t)', 'trace'],
    ['r = 1 + cos theta', 'trace'],
    ['F(x, y) = (-y, x)', 'field'],
    ['dy/dx = x - y', 'slopes'],
    ['g(x, y) = x y', 'height'],
    ['A = [0, -1; 1, 0]', 'map']
  ] as const)('%s is drawn as: %s', (line, kind) => {
    const sheet = kind === 'strips' ? new Sheet('t = 0 -> 3', 'dt = 0.5') : new Sheet();
    const views = sheet.views(line, PLANE, ['x', 'y']);
    expect(views.filter((view) => !view.other).map(({ k }) => k)).toContain(kind);
    if (line.startsWith('x =')) expect(views[0]).toMatchObject({ along: 'y' });
  });

  test('a function of two numbers is a surface in space, and a point can be dragged', () => {
    const sheet = new Sheet('g(x, y) = x y', 'P = (1, 2)');
    expect(sheet.world.view('line0', ['x', 'y', 'z']).map(({ k }) => k)).toContain('height');
    expect(sheet.world.handles('line1')).toHaveLength(1);
  });

  test('what is typed on a plane stands on its own', () => {
    const sheet = new Sheet('x = 5', 'w = 0.9', 'a = w^2');
    expect(sheet.view('curve', 'x^2', PLANE).f(3)).toBe(9);
    const [parabola] = sheet.world.view('line2', ['w', 'a']);
    expect(parabola.k === 'curve' && [parabola.f(0.9), parabola.f(3)]).toEqual([0.9 ** 2, 9]);
  });

  /** Lines, single points and areas of an equation, on a plane of 10 by 8. */
  const drawn = (line: string) => {
    const { f, op, size } = new Sheet().view('implicit', line, PLANE);
    const frame = new Frame({ x0: -5, x1: 5, y0: -4, y1: 4 }, 500, 400);
    const { edge, points, inside } = region(f, op, frame, size);
    const area = inside.reduce((sum, polygon) => {
      let twice = 0;
      for (let k = 0; k < polygon.length; k += 2) {
        const next = (k + 2) % polygon.length;
        twice += polygon[k] * polygon[next + 1] - polygon[next] * polygon[k + 1];
      }
      return sum + Math.abs(twice) / 2 / 50 ** 2;
    }, 0);
    return { op, lines: edge.length, points: points.length / 2, area: Math.round(10 * area) / 10 };
  };

  test.each([
    ['x^2 + y^2 = 4', { op: '=', lines: 1, points: 0, area: 0 }],
    ['(x - y)^2 = 0', { op: '=', lines: 1, points: 0, area: 0 }],
    ['x^2 + y^2 = 0', { op: '=', lines: 0, points: 1, area: 0 }],
    ['x^2 + y^2 = -1', { op: '=', lines: 0, points: 0, area: 0 }],
    ['x^2 + y^2 < 4', { op: '<', lines: 1, points: 0, area: 12.6 }],
    ['x^2 + y^2 <= 4', { op: '<=', lines: 1, points: 0, area: 12.6 }]
  ])('%s', (line, expected) => expect(drawn(line)).toEqual(expected));

  test('|x + y| = |x| + |y| holds in two whole quarters', () => {
    expect(drawn('|x + y| = |x| + |y|').area).toBeCloseTo(40, 0);
  });
});

describe('11. When something is missing', () => {
  test('the line stays open and says which name', () => {
    const { state, problem } = new Sheet().ask('2a + b');
    expect(state).toBe('open');
    expect(problem!.missing).toEqual(['a', 'b']);
  });

  test('not defined, without end, and too large', () => {
    const sheet = new Sheet();
    for (const nowhere of ['1/0', 'ln 0', 'tan(pi/2)']) expect(sheet.number(nowhere)).toBeNaN();
    expect(sheet.number('0.1 + 0.2 - 0.3')).toBe(0);
    expect(sheet.number('lim_{x->0} 1/x^2')).toBe(Infinity);
    expect(sheet.number('sum_{n=1}^oo 1/n')).toBe(Infinity);
    expect(sheet.part('200!').exact).toBe('7.886579 \\times 10^{374}');
    expect(says('2000! > 2^2000')).toBe('true');
  });

  test('what nobody can tell', () => {
    const problem = (typed: string) => new Sheet().ask(typed).problem?.message;
    expect(problem('sum_{n=3}^oo 1/(n ln(n) ln(ln(n))^2)')).toBe('This settles too slowly to tell where it ends.');
    expect(problem('int_0^1 sin(100000 x)^2 dx')).toMatch('There are too many waves or steps in there');
    expect(problem('lim_{n->oo} (n!)^(1/n)/n')).toMatch('There are no values far enough out');
  });
});
