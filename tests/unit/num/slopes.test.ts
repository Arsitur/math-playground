import { describe as suite, expect, test } from 'vitest';
import { real } from '../../../src/lib/math/num/builtins';
import { derivative, integral } from '../../../src/lib/math/num/calculus';
import { near } from './helpers';

type Fn = (x: number) => number;

const { PI, exp, sin, cos, sqrt, atan, tanh } = Math;
const ln = Math.log;
const { abs, floor, relu } = real;

const SIZES = [1e-15, 1e-10, 1e-7, 1e-4, 1e-2, 1, 1e2, 1e4, 1e7, 1e10, 1e15];

suite('slopes of functions that are not about as large as 1', () => {
  type Row = [name: string, f: Fn, first: Fn, second: Fn, places: number[]];
  const rows: Row[] = [
    ['sin x', sin, cos, (x) => -sin(x), [0, 0.3, 1, 40]],
    ['cos x', cos, (x) => -sin(x), (x) => -cos(x), [0, 0.3, 1, 40]],
    ['eˣ', exp, exp, exp, [0, -2, 1, 30]],
    ['ln x', ln, (x) => 1 / x, (x) => -1 / x ** 2, [0.01, 1, 50]],
    ['√x', sqrt, (x) => 0.5 / sqrt(x), (x) => -0.25 / x ** 1.5, [0.01, 1, 50]],
    ['x³ - x', (x) => x ** 3 - x, (x) => 3 * x * x - 1, (x) => 6 * x, [0, 0.3, 2.5]],
    ['1/(1+x²)', (x) => 1 / (1 + x * x), (x) => (-2 * x) / (1 + x * x) ** 2, (x) => (6 * x * x - 2) / (1 + x * x) ** 3, [0, 1, 9]],
    ['e^(-x²)', (x) => exp(-x * x), (x) => -2 * x * exp(-x * x), (x) => (4 * x * x - 2) * exp(-x * x), [0, 0.3, 2]],
    ['atan x', atan, (x) => 1 / (1 + x * x), (x) => (-2 * x) / (1 + x * x) ** 2, [0, 1, 9]]
  ];
  test.each(rows)('%s', (name, f, first, second, places) => {
    for (const s of SIZES) {
      const g = (x: number) => f(x / s);
      for (const place of places) {
        const x = place * s;
        near(derivative(g, x) * s, first(x / s), 1e-6, `${name} at ${place}, ${s} times as wide`);
        near(derivative(g, x, 2) * s * s, second(x / s), 1e-4, `${name} at ${place}, ${s} times as wide, second`);
      }
    }
  });

  test('with hardly anything to see', () => {
    near(derivative((x) => 1 + 1e-9 * x, 0), 1e-9, 1e-6);
    near(derivative((x) => 5 - x / 1e12, 0), -1e-12, 1e-3);
    near(derivative((x) => x ** 3 - x, 1e-10), -1, 1e-12);
    // what is left of a slope close to 0
    near(derivative((x) => ln(cos(x)), 1e-6), -1e-6, 1e-3);
  });

  test('of fast waves, which look slow to whoever asks at regular places', () => {
    near(derivative((x) => sin(1e10 * x), 0, 3), -1e30, 1e-4);
    near(derivative((x) => sin(2 * PI * 64 * x), 0), 2 * PI * 64, 1e-9);
    near(derivative((x) => cos(2 * PI * 4096 * x) + x, 0, 2), -((2 * PI * 4096) ** 2), 1e-4);
    // a small one on top of something large
    near(derivative((x) => (0.11 * x) ** 2 + tanh(sin(81000 * x)), -4500), 1388.118136, 1e-3);
  });

  test('of areas with a moving end', () => {
    for (const s of [1e-4, 1, 1e4]) {
      const area = (x: number) => integral((t) => sin((t / s) ** 2), 0, x);
      near(derivative(area, 1.3 * s), sin(1.69), 1e-6, `${s} times as wide`);
    }
  });
});

suite('slopes where two formulas meet', () => {
  const NONE = [NaN, NaN, NaN];
  type Row = [name: string, f: Fn, x: number, slopes: number[]];
  const rows: Row[] = [
    ['|x| at 0', abs, 0, NONE],
    ['|x| at 1', abs, 1, [1, 0, 0]],
    ['relu at 0', relu, 0, NONE],
    ['relu at -1', relu, -1, [0, 0, 0]],
    ['relu at 2', relu, 2, [1, 0, 0]],
    ['x|x| at 0', (x) => x * abs(x), 0, [0, NaN, NaN]],
    ['|x|³ at 0', (x) => abs(x) ** 3, 0, [0, 0, NaN]],
    ['⌊x⌋ at 0', floor, 0, NONE],
    ['⌊x⌋ at 1.5', floor, 1.5, [0, 0, 0]],
    ['∛x at 0', Math.cbrt, 0, [Infinity, NaN, NaN]]
  ];
  test.each(rows)('%s', (name, f, x, slopes) => {
    slopes.forEach((slope, i) => near(derivative(f, x, i + 1), slope, 1e-6, `${name}, slope ${i + 1}`));
  });

  test('right next to it', () => {
    for (const close of [1e-1, 1e-3, 1e-6]) {
      near(derivative((x) => abs(x) + x * x, close), 1 + 2 * close, 1e-6, `|x| + x² at ${close}`);
      near(derivative((x) => abs(x) + x * x, -close), -1 - 2 * close, 1e-6, `|x| + x² at -${close}`);
      near(derivative(floor, 3 + close), 0, 1e-9, `⌊x⌋ at 3 + ${close}`);
    }
  });

  test('at every size', () => {
    for (const s of SIZES) {
      const corner = (x: number) => abs(x / s);
      expect(derivative(corner, 0), `|x| at 0, ${s} times as wide`).toBeNaN();
      near(derivative(corner, s) * s, 1, 1e-6, `|x| at 1, ${s} times as wide`);
    }
  });
});

test('slopes take few values', () => {
  let asked = 0;
  const count = (f: Fn): Fn => (x) => {
    asked++;
    return f(x);
  };
  const cost = (f: Fn, x: number, order = 1) => {
    asked = 0;
    derivative(count(f), x, order);
    return asked;
  };
  expect(cost(exp, 1)).toBeLessThan(20);
  expect(cost(exp, 1, 2)).toBeLessThan(400);
  expect(cost((x) => sin(x / 1e10), 1, 2)).toBeLessThan(1000);
  // the most it ever takes: corners, looked at from both sides and at every size
  expect(cost(abs, 0)).toBeLessThan(15_000);
  expect(cost(abs, 0, 3)).toBeLessThan(15_000);
});
