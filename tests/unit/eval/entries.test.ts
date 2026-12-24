import { describe, expect, test } from 'vitest';
import { Sheet } from './sheet';

/** Formulas about the entries of a vector: `c_2` of `c = (1, -2)`. */

const formula = (sheet: Sheet, text: string): string | undefined => sheet.ask(text).parts[0].exact;

describe('entries of a vector in formulas', () => {
  const curve = ['c = (1, -2, -0.5, 0.5)', 'f(x) = c_1 + c_2 x + c_3 x^2 + c_4 x^3'];

  test('keep their names, like numbers do', () => {
    const sheet = new Sheet(...curve);
    expect(formula(sheet, "f'(x)")).toBe('3c_{4}x^{2}+2c_{3}x+c_{2}');
    expect(sheet.number("f'(2)")).toBe(2);
    expect(sheet.number("f''(2)")).toBe(5);
    expect(formula(sheet, 'int f(x) dx')).toBe(
      '\\frac{c_{4}x^{4}}{4}+\\frac{c_{3}x^{3}}{3}+\\frac{c_{2}x^{2}}{2}+c_{1}x+C'
    );
  });

  test('also when they were worked out', () => {
    const sheet = new Sheet(...curve, 'D = [0,1,0,0; 0,0,2,0; 0,0,0,3; 0,0,0,0]', 'm = D c');
    sheet.write('g(x) = m_1 + m_2 x + m_3 x^2 + m_4 x^3');
    expect(formula(sheet, "g'(x)")).toBe('3m_{4}x^{2}+2m_{3}x+m_{2}');
    expect(sheet.part("f'(x) = g(x)").verdict!.is).toBe('always');
    expect(sheet.part("f'(x) = g(x) + 0.001").verdict!.is).not.toBe('always');
  });

  test('are what is written there when that is more than a number', () => {
    const sheet = new Sheet('p(t) = (t^2, t^3)', 'q = (x^2, sin x)', 'h = q_1 q_2');
    expect(formula(sheet, 'dh/dx')).toBe('x^{2}\\cos\\left(x\\right)+2x\\sin\\left(x\\right)');
    expect(formula(sheet, 'd/dx q_2')).toBe('\\cos\\left(x\\right)');
    const area = new Sheet('A(v) = v_1 v_2');
    expect(formula(area, 'A((s, s + 1))')).toMatch(/s\^\{2\}\+s|s\(s\+1\)/);
  });

  test('change when what they are made of changes', () => {
    const sheet = new Sheet('x = 2', 'dx = 0.1', 'v = [1, 2; 3, 4] (x, 1)', 'y = v_1 v_2');
    // v = (x + 2, 3x + 4)
    expect(sheet.number('y')).toBe(40);
    expect(sheet.number('dy')).toBeCloseTo(4.1 * 10.3 - 40, 12);
    expect(sheet.number('dy/dx')).toBeCloseTo((4.1 * 10.3 - 40) / 0.1, 10);
    const open = new Sheet('v = [1, 2; 3, 4] (x, 1)', 'y = v_1 v_2', 'x = 2');
    expect(open.number('dy/dx')).toBeCloseTo(3 * 4 + 10, 8);
    // y itself is about v, so this goes on to what v is made of
    expect(open.number('∂y/∂x')).toBeCloseTo(22, 8);
    expect(open.number('∂y/∂v_1')).toBeCloseTo(10, 8);
    expect(open.number('int_0^1 v_1 dx')).toBeCloseTo(2.5, 10);
  });

  test('of a point that moves over a landscape', () => {
    const sheet = new Sheet('w = (3, 2)', 'L = w_1^2 + 3 w_2^2');
    expect(sheet.number('∂L/∂w_1')).toBeCloseTo(6, 10);
    expect(sheet.number('∂L/∂w_2')).toBeCloseTo(12, 10);
    expect(sheet.number('dL/dw_1')).toBeCloseTo(6, 10);
    expect(sheet.part('∂L/∂w_2').formula).toBe('6w_{2}');
  });

  test('also when all of it is used at once', () => {
    const sheet = new Sheet('w = (3, 2)', 'x = (1, -2)', 'z = w . x', 'S = w . w');
    expect(sheet.number('∂z/∂w_1')).toBeCloseTo(1, 10);
    expect(sheet.number('∂z/∂w_2')).toBeCloseTo(-2, 10);
    expect(sheet.number('∂S/∂w_2')).toBeCloseTo(4, 10);
    expect(sheet.number('∂/∂w_1 tanh(w . x)')).toBeCloseTo(1 - Math.tanh(-1) ** 2, 9);
    // worked out, and used through a function
    const more = new Sheet('A = [1, 2; 3, 4]', 'w = A (1, 1)', 'f(a) = w . (a, a^2)', 'y = f(2) w_1');
    expect(more.number('dy/dw_1')).toBeCloseTo(3 * 2 + 6 + 28, 8);
    expect(more.part('∂y/∂w_1')).toMatchObject({ notes: ['holds f still'] });
    expect(more.number('∂y/∂w_1')).toBeCloseTo(6 + 28, 8);
    expect(more.number('∂y/∂w_2')).toBeCloseTo(4 * 3, 8);
    expect(more.number('∂f/∂w_1 (2)')).toBeCloseTo(2, 8);
  });
});

describe('∂ moves what is written in the definition itself', () => {
  test('and goes on to others only when it is not there', () => {
    const sheet = new Sheet('w = 2', 'x = 3', 't = 1', 'y = w x + 1', 'L = (y - t)^2');
    // L = (w x + 1 - t)^2: zero would be of no use to anybody
    expect(sheet.number('∂L/∂w')).toBeCloseTo(2 * 6 * 3, 10);
    expect(sheet.number('∂L/∂y')).toBeCloseTo(2 * 6, 10);
    expect(sheet.part('∂L/∂w = ∂L/∂y ∂y/∂w').verdict!.is).toBe('true');
    expect(sheet.part('∂L/∂w').notes ?? []).toEqual([]);
  });

  test('and says what it holds still', () => {
    const sheet = new Sheet('x = 3', 'y = 2x', 's = x^2 y');
    expect(sheet.part('∂s/∂x')).toMatchObject({ value: 36, notes: ['holds y still'] });
    expect(sheet.number('ds/dx')).toBeCloseTo(54, 9);
    expect(sheet.part('ds/dx = ∂s/∂x + ∂s/∂y dy/dx').verdict!.is).toBe('true');
    // y does not follow x here
    const free = new Sheet('x = 3', 'y = 2', 's = x^2 y');
    expect(free.part('∂s/∂x').notes ?? []).toEqual([]);
  });

  test('of a function by something that is none of its inputs', () => {
    const sheet = new Sheet('w = 2', 't = 5', 'q = w^2', 'g(t) = w t + q');
    expect(sheet.part('∂g/∂w')).toMatchObject({ value: 5, notes: ['holds q still'] });
    expect(sheet.number('dg/dw')).toBeCloseTo(5 + 4, 9);
    expect(sheet.number('∂g/∂t')).toBeCloseTo(2, 9);
    expect(sheet.number('∂g/∂q')).toBeCloseTo(1, 9);
  });
});

describe('formulas take names for numbers', () => {
  const M = ['A = [1, 2; 3, 4]', 'B = [0, 1; 1, 0]', 'v = (3, 4)', 't = 2'];

  test('but matrices keep their order', () => {
    const sheet = new Sheet(...M);
    expect(sheet.value('∂/∂t (t B A - t A B)')).toEqual([[1, 3], [-3, -1]]);
    sheet.write('f(t, M, N) = t N M - t M N');
    expect(sheet.value('∂f/∂t (1, A, B)')).toEqual([[1, 3], [-3, -1]]);
    expect(sheet.number('∂f/∂t (1, 2, 3)')).toBe(0);
  });

  test('and vectors are vectors', () => {
    const sheet = new Sheet(...M, 'g(t, u) = (t, 1) . u', 'k(u, t) = t u . u');
    expect(sheet.number('∂/∂t ((t, 1) . v)')).toBeCloseTo(3, 9);
    expect(sheet.number('∂g/∂t (2, v)')).toBeCloseTo(3, 9);
    expect(sheet.number('∂k/∂t (v, 2)')).toBeCloseTo(25, 9);
  });

  test('limits, slopes and areas of them come entry by entry', () => {
    const sheet = new Sheet('A = [1, 2; 3, 4]', 'v = (3, 4)');
    expect(sheet.value('lim_(h->0) (A h + A)')).toEqual([[1, 2], [3, 4]]);
    expect(sheet.value('lim_(h->0) ((1 + h)^2 v - v)/h')).toEqual([6, 8]);
    expect(sheet.value('lim_(n->oo) (1/n, 1 + 2^(-n))')).toEqual([0, 1]);
    const turn = new Sheet('z(t) = sum_(k=0)^12 (i t)^k/k!');
    const slope = turn.value("z'(0.5)") as { re: number; im: number };
    expect(slope.re).toBeCloseTo(-Math.sin(0.5), 8);
    expect(slope.im).toBeCloseTo(Math.cos(0.5), 8);
  });
});

describe('two sides that only differ by rounding', () => {
  test('are equal, however far out', () => {
    // nobody has a formula for the slope of this one
    const sheet = new Sheet('f(x) = sum_{k=0}^{3} k x^k', 'g(x) = 1 + 4x + 9x^2');
    expect(sheet.part("f'(x) = g(x)").verdict!.is).toBe('always');
    expect(sheet.part("f'(x) = g(x) + x/10^4").verdict!.is).toBe('sometimes');
  });
});
