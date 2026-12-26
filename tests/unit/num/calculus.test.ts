import * as fc from 'fast-check';
import { describe as suite, expect, test } from 'vitest';
import {
  derivative,
  flow,
  integral,
  limit,
  limitOfTerms,
  series,
  zeros
} from '../../../src/lib/math/num/calculus';
import { real } from '../../../src/lib/math/num/builtins';
import { erf, factorial, gamma, isPrime, zeta } from '../../../src/lib/math/num/special';
import { TooMany, type P } from '../../../src/lib/math/value';
import { dice, near, nearPoint } from './helpers';

type Fn = (x: number) => number;

const { PI, E, LN2, SQRT2, exp, sin, cos, tan, sqrt, cbrt } = Math;
const ln = Math.log;
/** These say what they choose, as they have to for limits. */
const { abs, floor, clamp } = real;
const oo = Infinity;
/** Euler's constant. */
const G = 0.5772156649015329;
const GOLDEN = (1 + sqrt(5)) / 2;

suite('derivative', () => {
  type Case = [name: string, f: Fn, x: number, slope: number, tolerance?: number];
  const check = (cases: readonly Case[], order = 1) => {
    for (const [name, f, x, slope, tolerance] of cases) {
      near(derivative(f, x, order), slope, tolerance, name);
    }
  };

  test('where everything is smooth', () => {
    check([
      ['x(8-x) at 1', (x) => x * (8 - x), 1, 6],
      ['x² at 3', (x) => x * x, 3, 6],
      ['sin at 0', sin, 0, 1],
      ['sin at 1', sin, 1, cos(1)],
      ['sin at 1000', sin, 1000, cos(1000)],
      ['sin 1000x at 0.3', (x) => sin(1000 * x), 0.3, 1000 * cos(300), 1e-10],
      ['eˣ at 20', exp, 20, exp(20)],
      ['ln at 10⁻⁶', ln, 1e-6, 1e6],
      ['1/x at 10⁻³', (x) => 1 / x, 1e-3, -1e6],
      ['√x at 10⁻⁸', sqrt, 1e-8, 5000],
      ['xˣ at 2', (x) => x ** x, 2, 4 * (1 + LN2)],
      ['Γ at 1', gamma, 1, -G],
      ['erf at 0', erf, 0, 2 / sqrt(PI)],
      ['tanh 10⁴x at 0', (x) => Math.tanh(1e4 * x), 0, 1e4, 1e-10],
      ['x² at 10⁹', (x) => x * x, 1e9, 2e9],
      ['a constant', () => 5, 2, 0]
    ]);
  });

  test('corners and jumps have none', () => {
    check([
      ['|x| at 0', abs, 0, NaN],
      ['|x - 1/3| at 1/3', (x) => abs(x - 1 / 3), 1 / 3, NaN],
      ['√|x| at 0', (x) => sqrt(abs(x)), 0, NaN],
      ['relu at 0', (x) => Math.max(0, x), 0, NaN],
      ['floor at 1', floor, 1, NaN],
      ['sign at 0', Math.sign, 0, NaN],
      ['x² | 3x - 2 at 1', (x) => (x < 1 ? x * x : 3 * x - 2), 1, NaN],
      ['x sin(1/x) at 0', (x) => (x ? x * sin(1 / x) : 0), 0, NaN],
      ['ln at 0', ln, 0, NaN],
      ['nothing', () => NaN, 1, NaN]
    ]);
  });

  test('but right next to them there is one', () => {
    check([
      ['|x| at 10⁻⁵', abs, 1e-5, 1],
      ['|x| at -10⁻⁵', abs, -1e-5, -1],
      ['relu at 0.001', (x) => Math.max(0, x), 0.001, 1],
      ['floor at 1.5', floor, 1.5, 0],
      ['x² | 2x - 1 at 1', (x) => (x < 1 ? x * x : 2 * x - 1), 1, 2],
      ['x² sin(1/x) at 0', (x) => (x ? x * x * sin(1 / x) : 0), 0, 0],
      ['x² sin(1/x) at 0.1', (x) => x * x * sin(1 / x), 0.1, 0.2 * sin(10) - cos(10), 1e-11],
      ['x|x| at 0', (x) => x * abs(x), 0, 0],
      ['|x|^1.2 at 0', (x) => abs(x) ** 1.2, 0, 0],
      ['only to the right of 0', (x) => (x < 0 ? NaN : x * x + x), 0, 1]
    ]);
  });

  test('straight up', () => {
    check([
      ['√x at 0', sqrt, 0, oo],
      ['∛x at 0', cbrt, 0, oo],
      ['-∛x at 0', (x) => -cbrt(x), 0, -oo],
      ['arcsin at 1', Math.asin, 1, oo]
    ]);
  });

  test('again and again', () => {
    check([
      ["sin'' at 0", sin, 0, 0],
      ["x⁴'' at 2", (x) => x ** 4, 2, 48],
      ["eˣ'' at 1", exp, 1, E, 2e-11],
      ["ln'' at 10⁻³", ln, 1e-3, -1e6, 1e-9],
      ["x|x|'' at 0", (x) => x * abs(x), 0, NaN],
      ["x|x|'' at 1", (x) => x * abs(x), 1, 2]
    ], 2);
    check([['x⁴ at 2', (x) => x ** 4, 2, 48]], 3);
    check([['sin at 1', sin, 1, sin(1), 1e-9]], 4);
    check([['1/(1-x) at 0', (x) => 1 / (1 - x), 0, 120, 1e-6]], 5);
    expect(derivative(sin, 1, 0)).toBe(sin(1));
  });

  test('has no gaps next to a flat place', () => {
    const flat: [name: string, f: Fn, slope: Fn, top: number][] = [
      ['1 - sin x', (x) => 1 - sin(x), (x) => -cos(x), PI / 2],
      ['cos x - 1', (x) => cos(x) - 1, (x) => -sin(x), 0],
      ['(x-1)²', (x) => (x - 1) ** 2, (x) => 2 * (x - 1), 1],
      ['x² - 2x + 1', (x) => x * x - 2 * x + 1, (x) => 2 * (x - 1), 1],
      ['x - sin x', (x) => x - sin(x), (x) => 1 - cos(x), 0]
    ];
    for (const [name, f, slope, top] of flat) {
      for (let k = -14; k <= -1; k++) {
        for (const x of [top + 1.2345 * 10 ** k, top - 1.2345 * 10 ** k]) {
          const gap = abs(derivative(f, x) - slope(x));
          expect(gap, `${name}, 10^${k} from the top`).toBeLessThan(1e-11);
        }
      }
    }
  });

  test('comes to an end for the smallest and the largest numbers', () => {
    check([
      ['x² at the smallest number', (x) => x * x, 5e-324, 0],
      ['x at the largest number', (x) => x, Number.MAX_VALUE, NaN],
      ['sin at -10³⁰⁰', sin, -1e300, NaN]
    ]);
    // formulas fail next to the pole, and must not start over within themselves
    check([['1/x at 0.1', (x) => 1 / x, 0.1, -120 / 0.1 ** 6, 1e-6]], 5);
    check([['floor at 10⁻⁸', floor, 1e-8, 0]], 5);
  });

  test('of sums and multiples', async () => {
    await fc.assert(
      fc.property(
        fc.double({ min: -3, max: 3, noNaN: true }),
        fc.double({ min: -5, max: 5, noNaN: true }),
        fc.double({ min: -5, max: 5, noNaN: true }),
        (x, a, b) => {
          const slope = derivative((u) => a * sin(u) + b * exp(u), x);
          const gap = abs(slope - (a * cos(x) + b * exp(x)));
          expect(gap).toBeLessThan(1e-10 + 1e-11 * abs(slope));
        }
      )
    );
  });
});

suite('integral', () => {
  type Case = [name: string, f: Fn, a: number, b: number, area: number, tolerance?: number];
  const check = (cases: readonly Case[]) => {
    for (const [name, f, a, b, area, tolerance = 1e-13] of cases) {
      near(integral(f, a, b), area, tolerance, name);
    }
  };

  test('from the documentation', () => {
    check([
      ['t(8-t) from 0 to 8', (t) => t * (8 - t), 0, 8, 256 / 3],
      ['t(8-t) from 1 to 7', (t) => t * (8 - t), 1, 7, 78],
      ['e⁻ˣ', (x) => exp(-x), 0, oo, 1]
    ]);
  });

  test('simple ones are exact', () => {
    check([
      ['x²', (x) => x * x, 0, 3, 9, 0],
      ['backwards', (x) => x * x, 3, 0, -9, 0],
      ['sin over an arch', sin, 0, PI, 2, 0],
      ['sin over a wave', sin, 0, 2 * PI, 0, 0],
      ['nothing', () => 0, 0, 3, 0, 0],
      ['no width', sin, 2, 2, 0, 0],
      ['1/x', (x) => 1 / x, 1, E, 1],
      ['x¹⁰⁰', (x) => x ** 100, 0, 1, 1 / 101],
      ['huge numbers', (x) => 1e200 * x, 0, 1, 5e199],
      ['tiny numbers', (x) => 1e-30 * x, 0, 1, 5e-31]
    ]);
  });

  test('corners, jumps and single places', () => {
    check([
      ['|x|', abs, -1, 2, 2.5],
      ['|x - 1/3|', (x) => abs(x - 1 / 3), 0, 1, 5 / 18],
      ['|sin|', (x) => abs(sin(x)), 0, 10, 7 - cos(10 - 3 * PI)],
      ['floor up to 100', floor, 0, 100, 4950],
      ['floor up to π', floor, 0, PI, 3 * (PI - 2)],
      ['a step at 1/3', (x) => (x < 1 / 3 ? 0 : 1), 0, 1, 2 / 3],
      ['50 at a single place', (x) => (x === 1 ? 50 : x), 0, 2, 2],
      ['0/0 at 1', (x) => (x * x - 1) / (x - 1), 0, 3, 7.5],
      ['0/0 at the end', (x) => (1 - cos(x)) / x ** 2, 0, 1, 0.486385376235323, 1e-11]
    ]);
  });

  test('up to infinitely high places', () => {
    check([
      ['1/√x', (x) => 1 / sqrt(x), 0, 1, 2],
      ['1/√(1-x)', (x) => 1 / sqrt(1 - x), 0, 1, 2, 1e-12],
      ['1/√|x - 1|', (x) => 1 / sqrt(abs(x - 1)), 0, 3, 2 + 2 * SQRT2, 1e-11],
      ['1/√|x - 1/3|', (x) => 1 / sqrt(abs(x - 1 / 3)), 0, 2 / 3, 4 / sqrt(3), 1e-11],
      ['x^-0.9', (x) => x ** -0.9, 0, 1, 10, 1e-12],
      ['ln', ln, 0, 1, -1],
      ['ln|x|', (x) => ln(abs(x)), -1, 2, 2 * LN2 - 3],
      ['1/√(x(1-x))', (x) => 1 / sqrt(x * (1 - x)), 0, 1, PI, 1e-12]
    ]);
  });

  test('without an end', () => {
    check([
      ['the bell curve', (x) => exp(-x * x), -oo, oo, sqrt(PI)],
      ['far away', (x) => exp(-((x - 100) ** 2)), -oo, oo, sqrt(PI)],
      ['very narrow', (x) => exp(-(((x - 5.3) / 0.01) ** 2)), -oo, oo, 0.01 * sqrt(PI)],
      ['1/(1+x²)', (x) => 1 / (1 + x * x), -oo, oo, PI],
      ['1/x²', (x) => 1 / x ** 2, 1, oo, 1],
      ['1/x^1.1', (x) => x ** -1.1, 1, oo, 10, 1e-11],
      ['x²⁰ e⁻ˣ', (x) => x ** 20 * exp(-x), 0, oo, factorial(20)],
      ['x³/(eˣ-1)', (x) => x ** 3 / (exp(x) - 1), 0, oo, PI ** 4 / 15],
      ['eˣ up to 0', exp, -oo, 0, 1]
    ]);
  });

  test('waves that never end', () => {
    check([
      ['sin x/x', (x) => sin(x) / x, 0, oo, PI / 2],
      ['sin x²', (x) => sin(x * x), 0, oo, sqrt(PI / 8), 1e-12],
      ['cos x/√x', (x) => cos(x) / sqrt(x), 0, oo, sqrt(PI / 2), 1e-12],
      ['sin(1/x)', (x) => sin(1 / x), 0, 1, 0.504067061906928, 1e-12],
      ['cos x/(1+x²)', (x) => cos(x) / (1 + x * x), -oo, oo, PI / E, 1e-11],
      ['cos 100x/(1+x²)', (x) => cos(100 * x) / (1 + x * x), 0, oo, 0],
      ['√x cos x²', (x) => sqrt(x) * cos(x * x), 0, oo, (gamma(0.75) * cos((3 * PI) / 8)) / 2, 1e-11],
      ['sin x³', (x) => sin(x ** 3), 0, oo, gamma(1 / 3) / 6, 1e-12],
      ['sin(√x)/x', (x) => sin(sqrt(x)) / x, 1, oo, PI - 2 * 0.946083070367183, 1e-11],
      ['x sin x/(1+x²)', (x) => (x * sin(x)) / (1 + x * x), 0, oo, PI / 2 / E, 1e-12],
      ['sin²x/x²', (x) => (sin(x) / x) ** 2, 0, oo, PI / 2, 1e-12],
      // two of them on top of each other
      ['sin x cos(0.9x)/x', (x) => (sin(x) * cos(0.9 * x)) / x, 0, oo, PI / 2, 1e-12],
      ['sin x cos(√2x)/x', (x) => (sin(x) * cos(sqrt(2) * x)) / x, 0, oo, 0, 1e-12]
    ]);
  });

  test('waves take few values', () => {
    for (const k of [0.01, 0.3, 1, 2.95, 10, 100]) {
      let asked = 0;
      const wave = (x: number) => (asked++, cos(k * x) / (1 + x * x));
      expect(abs(integral(wave, 0, oo) - (PI / 2) * exp(-k)), `k = ${k}`).toBeLessThan(1e-15);
      expect(asked, `k = ${k}`).toBeLessThan(10_000);
    }
  });

  test('none', () => {
    check([
      ['1/x across 0', (x) => 1 / x, -1, 1, NaN],
      ['tan across a pole', tan, 0, PI, NaN],
      ['cos to infinity', cos, 0, oo, NaN],
      ['x over the whole line', (x) => x, -oo, oo, NaN],
      ['√x below 0', sqrt, -1, 1, NaN],
      ['no beginning', sin, NaN, 2, NaN]
    ]);
  });

  test('waves that get smaller, but not small', () => {
    check([
      ['(1 + 1/x) sin x', (x) => (1 + 1 / x) * sin(x), 0, oo, NaN],
      ['(1 + 10/x) sin x', (x) => (1 + 10 / x) * sin(x), 0, oo, NaN],
      ['sin x + 1/x²', (x) => sin(x) + 1 / x ** 2, 1, oo, NaN],
      ['sin(ln x)/x, which goes round in circles', (x) => sin(ln(x)) / x, 1, oo, NaN],
      ['x cos x²', (x) => x * cos(x * x), 0, oo, NaN],
      ['eˣ cos x', (x) => exp(x) * cos(x), 0, oo, NaN]
    ]);
  });

  test('infinite', () => {
    check([
      ['1/x from 0', (x) => 1 / x, 0, 1, oo],
      ['1/x to infinity', (x) => 1 / x, 1, oo, oo],
      ['1/x² across 0', (x) => 1 / x ** 2, -1, 1, oo],
      ['1/x + 1/(2-x)', (x) => 1 / x + 1 / (2 - x), 0, 2, oo],
      ['1/x + 1/(x-2)', (x) => 1 / x + 1 / (x - 2), 0, 2, NaN],
      ['x² over the whole line', (x) => x * x, -oo, oo, oo],
      ['-eˣ', (x) => -exp(x), 0, oo, -oo],
      ['e^x²', (x) => exp(x * x), 0, oo, oo],
      ['sin²', (x) => sin(x) ** 2, 0, oo, oo],
      ['tan up to its pole', tan, 0, PI / 2, oo],
      ['1/x^1.001, which only looks like that', (x) => x ** -1.001, 1, oo, 1000, 1e-8]
    ]);
  });

  test('over nearly nothing and over nearly everything', () => {
    const least = 5e-324;
    const most = Number.MAX_VALUE;
    check([
      ['the smallest numbers', cos, 0, least, least],
      ['across 0', cos, -least, 1, sin(1)],
      ['a sliver that counts', (x) => abs(x) ** -0.99, -1e-260, 1, 100 + 100 * 1e-260 ** 0.01],
      ['two neighbours', cos, 1, 1 + 2 ** -52, 2 ** -52 * cos(1)],
      ['1/√x', (x) => 1 / sqrt(x), 0, 1e-300, 2e-150],
      ['from the lowest to the highest', (x) => exp(-x * x), -most, most, sqrt(PI)]
    ]);
  });

  test('inside each other', () => {
    near(integral((x) => integral((y) => x * y, 0, x), 0, 1), 1 / 8);
  });

  test('of a slope is the climb', async () => {
    await fc.assert(
      fc.property(
        fc.double({ min: -4, max: 4, noNaN: true }),
        fc.double({ min: -4, max: 4, noNaN: true }),
        (a, b) => {
          const f: Fn = (x) => sin(2 * x) + x ** 3 / 7 - 1 / (1 + x * x);
          const climb = integral((x) => derivative(f, x), a, b);
          expect(abs(climb - (f(b) - f(a)))).toBeLessThan(1e-9);
        }
      ),
      { numRuns: 25 }
    );
  });

  test('the slope of an area is the height', () => {
    for (const x of [-1.5, 0.2, 2]) {
      near(derivative((b) => integral(cos, 0, b), x), cos(x), 1e-10, `at ${x}`);
    }
  });

  test('of sums, multiples and parts', async () => {
    const f: Fn = (x) => abs(x - 0.4) * exp(x);
    const g: Fn = (x) => floor(3 * x);
    await fc.assert(
      fc.property(
        fc.double({ min: -2, max: 2, noNaN: true }),
        fc.double({ min: -2, max: 2, noNaN: true }),
        fc.double({ min: -5, max: 5, noNaN: true }),
        (a, b, k) => {
          const whole = integral(f, a, b);
          const together = integral((x) => f(x) + k * g(x), a, b);
          expect(abs(together - (whole + k * integral(g, a, b)))).toBeLessThan(1e-10);
          const halves = integral(f, a, 0.1) + integral(f, 0.1, b);
          expect(abs(halves - whole)).toBeLessThan(1e-10);
        }
      ),
      { numRuns: 25 }
    );
  });
});

suite('limit', () => {
  type Case = [name: string, f: Fn, at: number, goal: number, side?: 1 | -1];
  const check = (cases: readonly Case[]) => {
    for (const [name, f, at, goal, side] of cases) near(limit(f, at, side), goal, 1e-12, name);
  };

  test('0/0', () => {
    check([
      ['((2+h)³ - 8)/h', (h) => ((2 + h) ** 3 - 8) / h, 0, 12],
      ['sin(πx)/(x²-1)', (x) => sin(PI * x) / (x * x - 1), 1, -PI / 2],
      ['sin x/x', (x) => sin(x) / x, 0, 1],
      ['(1 - cos x)/x²', (x) => (1 - cos(x)) / x ** 2, 0, 0.5],
      ['(x - sin x)/x³', (x) => (x - sin(x)) / x ** 3, 0, 1 / 6],
      ['(√(1+x) - 1)/x', (x) => (sqrt(1 + x) - 1) / x, 0, 0.5],
      ['(x²-4)/(x-2)', (x) => (x * x - 4) / (x - 2), 2, 4],
      ['x ln x', (x) => x * ln(x), 0, 0],
      ['xˣ', (x) => x ** x, 0, 1]
    ]);
  });

  test('where the digits run out before it settles', () => {
    check([
      ['(x - sin x)/(x - tan x)', (x) => (x - sin(x)) / (x - Math.tan(x)), 0, -0.5],
      ['(eˣ - e⁻ˣ - 2x)/(x - sin x)', (x) => (exp(x) - exp(-x) - 2 * x) / (x - sin(x)), 0, 2],
      ['x²(1 - cos(1/x))', (x) => x * x * (1 - cos(1 / x)), oo, 0.5]
    ]);
    // the last digits of what heads for 0 are as large as anything
    near(limit((x) => sin(sqrt(x + 1) - sqrt(x)), oo), 0, 1e-12);
  });

  test('from one side', () => {
    check([
      ['|x|/x', (x) => abs(x) / x, 0, NaN],
      ['|x|/x from the right', (x) => abs(x) / x, 0, 1, 1],
      ['|x|/x from the left', (x) => abs(x) / x, 0, -1, -1],
      ['1/x', (x) => 1 / x, 0, NaN],
      ['1/x from the right', (x) => 1 / x, 0, oo, 1],
      ['1/x from the left', (x) => 1 / x, 0, -oo, -1],
      ['1/x²', (x) => 1 / x ** 2, 0, oo],
      ['floor at 1', floor, 1, NaN],
      ['floor at 1 from the left', floor, 1, 0, -1],
      ['√x, which begins at 0', sqrt, 0, 0],
      ['ln x, which begins at 0', ln, 0, -oo]
    ]);
  });

  test('wild ones', () => {
    check([
      ['sin(1/x)', (x) => sin(1 / x), 0, NaN],
      ['x sin(1/x)', (x) => x * sin(1 / x), 0, 0],
      ['5 + x sin(1/x)', (x) => 5 + x * sin(1 / x), 0, 5],
      ['x floor(1/x)', (x) => x * floor(1 / x), 0, 1],
      ['e^(-1/x²)', (x) => exp(-1 / x ** 2), 0, 0],
      ['1/ln x', (x) => 1 / ln(x), 0, 0]
    ]);
  });

  test('towards infinity', () => {
    check([
      ['(1 + 1/x)ˣ', (x) => (1 + 1 / x) ** x, oo, E],
      ['arctan', Math.atan, oo, PI / 2],
      ['arctan the other way', Math.atan, -oo, -PI / 2],
      ['sin', sin, oo, NaN],
      ['sin x/x', (x) => sin(x) / x, oo, 0],
      ['ln', ln, oo, oo],
      ['-x²', (x) => -x * x, oo, -oo],
      ['x sin x', (x) => x * sin(x), oo, NaN],
      ['√(x²+x) - x', (x) => sqrt(x * x + x) - x, oo, 0.5],
      ['x²⁰/eˣ', (x) => x ** 20 / exp(x), oo, 0]
    ]);
  });

  test('what looks the same at every power of two', () => {
    check([
      ['cos 2πx', (x) => cos(2 * PI * x), oo, NaN],
      ['cos(2π/x)', (x) => cos((2 * PI) / x), 0, NaN],
      ['(-1)ˣ for whole x', (x) => (Number.isInteger(x) ? (x % 2 ? -1 : 1) : NaN), oo, NaN]
    ]);
  });

  test('what comes later counts', () => {
    check([
      ['max(0, x - 200)', (x) => clamp(x - 200, 0, oo), oo, oo],
      ['the same without saying it', (x) => sqrt((x - 200) ** 2) + x - 200, oo, oo],
      ['floor(x/1000)', (x) => floor(x / 1000), oo, oo],
      ['min(x, 1000)', (x) => clamp(x, -oo, 1000), oo, 1000],
      ['1/x + x/10¹²', (x) => 1 / x + x / 1e12, oo, oo],
      ['eˣ/x³⁰', (x) => exp(x) / x ** 30, oo, oo]
    ]);
  });

  test('numbers that get too large on the way', () => {
    check([
      ['eˣ/(eˣ+1)', (x) => exp(x) / (exp(x) + 1), oo, 1],
      ['(2ˣ+3ˣ)^(1/x)', (x) => (2 ** x + 3 ** x) ** (1 / x), oo, 3],
      ['x¹⁰⁰/eˣ', (x) => x ** 100 / exp(x), oo, 0],
      ['eˣ/x¹⁰⁰', (x) => exp(x) / x ** 100, oo, oo],
      ['e^e^x', (x) => exp(exp(x)), oo, oo]
    ]);
    near(limitOfTerms((n) => factorial(n) / n ** n), 0);
    near(limitOfTerms((n) => n ** n / factorial(n)), oo);
    // 1/e, but it is still far from that when n! is too large
    expect(() => limitOfTerms((n) => factorial(n) ** (1 / n) / n)).toThrow('far enough out');
  });

  test('of terms that only exist for whole n', () => {
    const golden = (n: number) => {
      let x = 1;
      for (let i = 0; i < n; i++) x = 1 + 1 / x;
      return x;
    };
    near(limitOfTerms((n) => (1 + 1 / n) ** n), E);
    near(limitOfTerms(golden, 1000), GOLDEN);
    near(limitOfTerms((n) => (-1) ** n / n), 0);
    near(limitOfTerms((n) => (-1) ** n), NaN);
    near(limitOfTerms((n) => n % 3), NaN);
    near(limitOfTerms((n) => n), oo);
    near(limitOfTerms((n) => sin(PI * n) + 1 / n), 0);
  });

  test('of sums of ever more terms', () => {
    const upTo = (term: Fn) => (n: number) => {
      if (n > 1e5) throw new TooMany('Too many.');
      return series(term, 1, n);
    };
    near(limitOfTerms(upTo((k) => 1 / k ** 2)), PI ** 2 / 6, 1e-12);
    near(limitOfTerms((n) => upTo((k) => sin(k / n))(n) / n), 1 - cos(1));
    near(limitOfTerms(upTo((k) => 1 / k)), oo);
    expect(() => limitOfTerms(upTo((k) => 1 / (k * ln(k + 1))))).toThrow('Too many.');
  });
});

suite('series', () => {
  /** The sum, and how many terms it took. No term may be asked for twice. */
  function follow(term: Fn, from: number): { sum: number; terms: number } {
    const seen = new Set<number>();
    let asked = 0;
    const sum = series((n) => {
      seen.add(n);
      asked++;
      return term(n);
    }, from, oo);
    expect(seen.size, 'every term once').toBe(asked);
    return { sum, terms: asked };
  }
  type Case = [name: string, term: Fn, from: number, sum: number, tolerance?: number];
  const check = (cases: readonly Case[]) => {
    for (const [name, term, from, sum, tolerance = 1e-13] of cases) {
      near(follow(term, from).sum, sum, tolerance, name);
    }
  };
  const alternating = (n: number) => (n % 2 ? -1 : 1);

  test('with an end', () => {
    expect(series((n) => n * n, 1, 10)).toBe(385);
    expect(series((n) => n, 5, 5)).toBe(5);
    expect(series((n) => n, 5, 4)).toBe(0);
    expect(series(() => 0.1, 1, 10)).toBe(1);
    // the small one is not swallowed by the large ones
    expect(series((n) => [1, 1e100, 1, -1e100][n], 0, 3)).toBe(2);
    expect(series(sin, NaN, 3)).toBeNaN();
  });

  test('quick ones take few terms', () => {
    const e = follow((n) => 1 / factorial(n), 0);
    near(e.sum, 2.718281828459045, 2e-16);
    expect(e.terms).toBeLessThan(25);
    const basel = follow((n) => 1 / n ** 2, 1);
    near(basel.sum, PI ** 2 / 6, 1e-14);
    expect(basel.terms).toBeLessThan(2000);
    expect(follow((n) => alternating(n) / (2 * n + 1), 0).terms).toBeLessThan(50);
  });

  test('known sums', () => {
    check([
      ['1/n³', (n) => n ** -3, 1, zeta(3)],
      ['1/n^1.5', (n) => n ** -1.5, 1, zeta(1.5)],
      ['1/(n(n+1))', (n) => 1 / (n * (n + 1)), 1, 1],
      ['1/(n²+1)', (n) => 1 / (n * n + 1), 0, (1 + PI / Math.tanh(PI)) / 2],
      ['far along', (n) => 1 / ((n + 200) * (n + 201)), 1, 1 / 201],
      ['1 - 1/3 + 1/5', (n) => alternating(n) / (2 * n + 1), 0, PI / 4],
      ['1 - 1/2 + 1/3', (n) => -alternating(n) / n, 1, LN2],
      ['1/2ⁿ', (n) => 0.5 ** n, 0, 2],
      ['0.999ⁿ', (n) => 0.999 ** n, 0, 1000],
      ['(-0.99)ⁿ', (n) => (-0.99) ** n, 0, 1 / 1.99],
      ['n²/2ⁿ', (n) => n ** 2 / 2 ** n, 0, 6],
      ['50ⁿ/n!', (n) => 50 ** n / factorial(n), 0, exp(50)],
      ['sin n/n', (n) => sin(n) / n, 1, (PI - 1) / 2],
      ['cos n/n²', (n) => cos(n) / n ** 2, 1, PI ** 2 / 6 - PI / 2 + 0.25],
      ['ln n/n²', (n) => ln(n) / n ** 2, 1, 0.9375482543158437, 1e-10],
      ['1/n - ln((n+1)/n)', (n) => 1 / n - ln((n + 1) / n), 1, G]
    ]);
  });

  test('gaps and endings', () => {
    check([
      ['nothing', () => 0, 0, 0],
      ['every second term', (n) => (n % 2 ? 1 / n ** 2 : 0), 1, PI ** 2 / 8],
      ['the sine', (n) => (n % 2 ? alternating((n - 1) / 2) / factorial(n) : 0), 0, sin(1)],
      ['six terms, then nothing', (n) => [1, 5, 10, 10, 5, 1][n] ?? 0, 0, 32],
      ['nothing for fifty terms', (n) => (n >= 50 ? 2 ** (50 - n) : 0), 0, 2]
    ]);
  });

  test('too large, or never settling', () => {
    check([
      ['1/n', (n) => 1 / n, 1, oo],
      ['1/(n+100)', (n) => 1 / (n + 100), 1, oo],
      ['1/√n', (n) => 1 / sqrt(n), 1, oo],
      ['-1/n', (n) => -1 / n, 1, -oo],
      ['1', () => 1, 0, oo],
      ['2ⁿ', (n) => 2 ** n, 0, oo],
      ['n!', factorial, 0, oo],
      ['1/n from 0', (n) => 1 / n, 0, oo],
      ['1 - 1 + 1', alternating, 0, NaN],
      ['1 - 2 + 4', (n) => (-2) ** n, 0, NaN],
      ['sin n', sin, 0, NaN],
      ['one of them undefined', (n) => (n === 5 ? NaN : 0.5 ** n), 0, NaN]
    ]);
    // 1/p over the primes grows forever, but far too slowly to be seen
    expect(follow((n) => (isPrime(n) ? 1 / n : 0), 1).sum).toBeNaN();
  });

  test('families of sums', () => {
    const roll = dice(11);
    const between = (a: number, b: number) => a + (b - a) * roll();
    for (let k = 0; k < 40; k++) {
      const x = between(-0.99, 0.99);
      check([[`xⁿ/n at ${x}`, (n) => x ** n / n, 1, -Math.log1p(-x), 1e-10]]);
      const s = between(1.1, 9);
      check([[`n^-${s}`, (n) => n ** -s, 1, zeta(s), 1e-11]]);
      const a = between(0.1, 3);
      const area = (PI * a) / Math.tanh(PI * a);
      check([[`1/(n²+${a}²)`, (n) => 1 / (n * n + a * a), 1, (area - 1) / (2 * a * a), 1e-11]]);
      const t = between(0.1, 6);
      check([[`sin(${t}n)/n`, (n) => sin(t * n) / n, 1, (PI - t) / 2, 1e-10]]);
    }
  });
});

suite('zeros', () => {
  type Case = [name: string, f: Fn, lo: number, hi: number, at: readonly number[]];
  const check = (cases: readonly Case[]) => {
    for (const [name, f, lo, hi, at] of cases) {
      const found = zeros(f, lo, hi);
      expect(found.length, `${name}: ${found.join(', ')}`).toBe(at.length);
      at.forEach((x, i) => near(found[i], x, 1e-13, `${name}, number ${i + 1}`));
    }
  };

  test('where it crosses', () => {
    check([
      ['x', (x) => x, -10, 10, [0]],
      ['x² - 2', (x) => x * x - 2, -10, 10, [-SQRT2, SQRT2]],
      ['sin', sin, -7, 7, [-2 * PI, -PI, 0, PI, 2 * PI]],
      ['both ends', sin, 0, PI, [0, PI]],
      ['cos x - x', (x) => cos(x) - x, -10, 10, [0.7390851332151607]],
      ['x³ - 0.001', (x) => x ** 3 - 0.001, -10, 10, [0.1]],
      ['very steep', (x) => cbrt(x - 0.3), -10, 10, [0.3]],
      ['very flat', (x) => (x - 1.7) ** 9, -10, 10, [1.7]],
      ['close together', (x) => x * x - 1e-6, -10, 10, [-0.001, 0.001]],
      ['next to a whole number', (x) => (x - 3) * (x - 3.01), -10, 10, [3, 3.01]],
      ['far away', (x) => x - 123456.789, -1e6, 1e6, [123456.789]],
      ['no end', (x) => x - 7, -oo, oo, [7]]
    ]);
    expect(zeros((x) => x - 2, 2, 2)).toEqual([2]);
    expect(zeros(sin, 3, 1)).toEqual([]);
    expect(zeros(sin, -100, 100, 3)).toHaveLength(3);
  });

  test('where it touches', () => {
    check([
      ['x²', (x) => x * x, -10, 10, [0]],
      ['(x - 1/3)²', (x) => (x - 1 / 3) ** 2, -10, 10, [1 / 3]],
      ['x² - 2.2x + 1.21', (x) => x * x - 2.2 * x + 1.21, -10, 10, [1.1]],
      ['|x - 1/7|', (x) => abs(x - 1 / 7), -10, 10, [1 / 7]],
      ['1 - sin x', (x) => 1 - sin(x), 0, 10, [PI / 2, 2.5 * PI]],
      ['not quite', (x) => x * x + 1e-6, -10, 10, []],
      ['not at all', (x) => abs(x) + 0.01, -10, 10, []]
    ]);
  });

  test('poles and jumps are none', () => {
    check([
      ['1/x', (x) => 1 / x, -10, 10, []],
      ['tan', tan, -2, 2, [0]],
      ['x - 1/x', (x) => x - 1 / x, -10, 10, [-1, 1]],
      ['a jump over 0', (x) => (x < 0.3 ? -1 : 2), -10, 10, []],
      ['floor(x) - 1/2', (x) => floor(x) - 0.5, -10, 10, []]
    ]);
  });

  test('where the function begins', () => {
    check([
      ['√(x - 1/3)', (x) => sqrt(x - 1 / 3), -10, 10, [1 / 3]],
      ['√(x - 1/3) + 0.001', (x) => sqrt(x - 1 / 3) + 0.001, -10, 10, []],
      ['ln', ln, -10, 10, [1]],
      ['x ln x', (x) => x * ln(x), -10, 10, [1]],
      ['nowhere', () => NaN, -10, 10, []]
    ]);
  });

  test('in intervals with hardly any numbers in them', () => {
    check([
      ['the smallest numbers', (x) => x, 0, 5e-324, [0]],
      ['beyond 2⁵³', (x) => x - 2 ** 53 - 4, 2 ** 53, 2 ** 53 + 10, [2 ** 53 + 4]]
    ]);
  });

  test('a stretch of zeros counts once', () => {
    check([
      ['floor', floor, -10, 10, [0]],
      ['floor - 3', (x) => floor(x) - 3, -10, 10, [3]],
      ['relu', (x) => Math.max(0, x), -10, 10, [0]],
      ['eˣ, too small for a number', exp, -1000, 1000, []]
    ]);
  });
});

suite('flow', () => {
  const last = (path: readonly P[]): P => path[path.length - 1];

  test('growth and waves', () => {
    nearPoint(last(flow((p) => p, [1], 1)), [E]);
    nearPoint(last(flow((p) => p, [1], -1)), [1 / E]);
    nearPoint(last(flow(([x, y]) => [-y, x], [1, 0], 2 * PI)), [1, 0]);
    nearPoint(last(flow((_, t) => [2 * t], [0], 3)), [9]);
    nearPoint(last(flow(() => [0, 0], [1, 2], 5)), [1, 2]);
  });

  test('points come at even times, the last one at the end', () => {
    const path = flow((p) => p, [1], 2.2, 0.5);
    expect(path).toHaveLength(6);
    [0, 0.5, 1, 1.5, 2, 2.2].forEach((t, i) => nearPoint(path[i], [exp(t)]));
    expect(flow((p) => p, [1], 0)).toEqual([[1]]);
  });

  test('stops on the way to infinity, and where the arrows end', () => {
    const away = flow(([x]) => [x * x], [1], 2, 0.15);
    expect(away).toHaveLength(7);
    nearPoint(last(away), [10], 1e-7);
    const fall = flow(([x]) => [-1 / x], [1], 2, 0.1);
    expect(fall.length).toBeLessThan(7);
    expect(fall.every((p) => p.every(Number.isFinite))).toBe(true);
    expect(flow(() => [NaN], [1], 1)).toEqual([[1]]);
  });

  test('stiff fields stay calm', () => {
    const path = flow(([x]) => [-1000 * x], [1], 5);
    expect(path).toHaveLength(129);
    expect(abs(last(path)[0])).toBeLessThan(1e-9);
  });

  test('a swing keeps its energy', () => {
    const path = flow(([a, v]) => [v, -sin(a)], [2, 0], 30);
    const energy = ([a, v]: P) => (v * v) / 2 - cos(a);
    for (const p of path) near(energy(p), energy([2, 0]), 1e-7);
  });
});
