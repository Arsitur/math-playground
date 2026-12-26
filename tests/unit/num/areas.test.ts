import { describe as suite, expect, test } from 'vitest';
import { integral } from '../../../src/lib/math/num/calculus';
import { TooMany } from '../../../src/lib/math/value';
import { dice, near } from './helpers';

type Fn = (x: number) => number;

const { PI, SQRT2, exp, sin, cos, sqrt, abs, sign, atan, log: ln } = Math;
const oo = Infinity;

/** The area, and how many values it took. */
function area(f: Fn, a: number, b: number): { value: number; asked: number } {
  let asked = 0;
  return { value: integral((x) => (asked++, f(x)), a, b), asked };
}

suite('singular points', () => {
  const places = [
    // close to a place where a stretch is cut
    0.015624997344374947, 0.9843750000002279,
    // where the digits look as if there was no noise in them
    0.2137 / 32, 0.23999371191020763,
    0.006678125, 0.30548, 0.969239, 0.08148, 1 / 3, 0.5, 0.7
  ];

  test('anywhere', () => {
    for (const p of places) {
      const root = integral((x) => 1 / sqrt(abs(x - p)), 0, 1);
      near(root, 2 * sqrt(p) + 2 * sqrt(1 - p), 1e-9, `1/√|x - ${p}|`);
      const log = integral((x) => ln(abs(x - p)), 0, 1);
      near(log, p * ln(p) + (1 - p) * ln(1 - p) - 1, 1e-11, `ln|x - ${p}|`);
      const steep = integral((x) => abs(x - p) ** -0.9, 0, 1);
      near(steep, 10 * (p ** 0.1 + (1 - p) ** 0.1), 1e-7, `|x - ${p}|^-0.9`);
    }
    // so close to a cut that there are only a thousand numbers in between
    const p = 0.8750000000007813;
    const root = integral((x) => 1 / sqrt(abs(x - p)), 0, 1);
    near(root, 2 * sqrt(p) + 2 * sqrt(1 - p), 1e-9, `1/√|x - ${p}|`);
  });

  test('that are infinite, or none', () => {
    for (const p of places) {
      expect(integral((x) => 1 / abs(x - p), 0, 1), `1/|x - ${p}|`).toBe(oo);
      expect(integral((x) => -1 / (x - p) ** 2, 0, 1), `-1/(x - ${p})²`).toBe(-oo);
      expect(integral((x) => 1 / (x - p), 0, 1), `1/(x - ${p})`).toBe(NaN);
    }
  });

  test('right at the end', () => {
    near(integral((x) => (1 - x) ** -0.9, 0, 1), 10, 1e-11);
    near(integral((x) => (2 - x) ** -0.9, 0, 2), 10 * 2 ** 0.1, 1e-11);
    near(integral((x) => 1 / (1 - (1 - 1e-9) * x), 0, 1), ln(1e9) / (1 - 1e-9), 1e-8);
  });

  test('next to something larger', () => {
    const [p, q] = [2.03, -21];
    const both = integral((x) => 3 * abs(x - p) ** (-1 / 3) - (x - q) ** 2, -30, 5);
    const pole = 4.5 * ((5 - p) ** (2 / 3) + (p + 30) ** (2 / 3));
    near(both, pole - ((5 - q) ** 3 + (30 + q) ** 3) / 3, 1e-9, 'under a parabola');

    const [c, d] = [0.5799523244449185, 0.5820610609753345];
    const close = integral((x) => 1 / sqrt(abs(x - c)) + 2 * abs(x - d) ** -0.1, -2, 1);
    const [near1, near2] = [sqrt(2 + c) + sqrt(1 - c), (2 + d) ** 0.9 + (1 - d) ** 0.9];
    near(close, 2 * near1 + (2 / 0.9) * near2, 1e-9, 'two of them side by side');

    const e = 0.04999999999999993;
    const cut = integral((x) => sqrt(abs(x + 0.7)) - abs(x - e) ** -0.75, -0.9, 0.1);
    const kink = (2 / 3) * (0.2 ** 1.5 + 0.8 ** 1.5);
    near(cut, kink - 4 * ((0.9 + e) ** 0.25 + (0.1 - e) ** 0.25), 1e-8, 'one digit beside a cut');
  });
});

/** Something that is a little different for every distance d, from 0 up to b. */
type Making = (d: number) => readonly [Fn, area: (b: number) => number];

const distances = (from: number, to: number, count: number): number[] =>
  Array.from({ length: count }, (_, k) => 10 ** (from + ((to - from) * k) / (count - 1)));

suite('something close to an end', () => {
  const jumps: Record<string, Making> = {
    'twice as much': (d) => [(x) => (x < d ? 2 : 1), (b) => b + d],
    'a little more': (d) => [(x) => (x < d ? 1.01 : 1), (b) => b + 0.01 * d],
    'a lot more': (d) => [(x) => (x < d ? 100 : 1), (b) => b + 99 * d],
    'nothing at first': (d) => [(x) => (x < d ? 0 : 1), (b) => b - d],
    'on top of a root': (d) => [(x) => 1 / sqrt(x) + (x < d ? 5 : 0), (b) => 2 * sqrt(b) + 5 * d],
    'in a root': (d) => [(x) => (x < d ? 3 : 1) / sqrt(x), (b) => 2 * sqrt(b) + 4 * sqrt(d)]
  };

  test.each(Object.entries(jumps))('a jump: %s', (name, make) => {
    for (const d of distances(-1, -8, 40)) {
      const [f, up] = make(d);
      for (const b of [1, 3]) {
        near(integral(f, 0, b), up(b), 3e-9, `${name}, up to ${d}`);
        // and the same at the other end
        near(integral((x) => f(b - x), 0, b), up(b), 3e-9, `${name}, from ${b} - ${d} on`);
      }
    }
  });

  const changes: Record<string, Making> = {
    '1/√(x + d)': (d) => [(x) => 1 / sqrt(x + d), (b) => 2 * sqrt(b + d) - 2 * sqrt(d)],
    '(x + d)^-0.2': (d) => [(x) => (x + d) ** -0.2, (b) => ((b + d) ** 0.8 - d ** 0.8) / 0.8],
    '1/(x + d)': (d) => [(x) => 1 / (x + d), (b) => Math.log1p(b / d)],
    'd/(x² + d²)': (d) => [(x) => d / (x * x + d * d), (b) => atan(b / d)],
    '1/√(x² + d²)': (d) => [(x) => 1 / sqrt(x * x + d * d), (b) => Math.asinh(b / d)],
    '√d/(√x (x + d))': (d) => [(x) => sqrt(d) / sqrt(x) / (x + d), (b) => 2 * atan(sqrt(b / d))]
  };

  test.each(Object.entries(changes))('%s changes only there', (name, make) => {
    for (const d of [...distances(-1, -15, 50), 1e-20, 1e-28, 1e-40]) {
      const [f, up] = make(d);
      for (const b of [1, 0.7]) near(integral(f, 0, b), up(b), 1e-9, `${name} with d = ${d}`);
    }
    // at an end that is not 0 there are not as many numbers to look at
    for (const d of distances(-1, -7, 25)) {
      const [f, up] = make(d);
      for (const [a, b] of [[0, 3], [5, 7]]) {
        near(integral((x) => f(b - x), a, b), up(b - a), 1e-7, `${name} before ${b} with d = ${d}`);
      }
    }
  });

  test('a jump on top of a strong pole at the other end', () => {
    for (const d of distances(-1, -8, 60)) {
      const f: Fn = (x) => x ** -0.75 + (x < d ? 5 : 0);
      for (const b of [3, 0.7]) near(integral((x) => f(b - x), 0, b), 4 * b ** 0.25 + 5 * d, 3e-8, `up to ${d}`);
    }
  });

  test('a pole at an end that is far away from 0', () => {
    for (const at of [92500, 1e6 + 0.5, 1e9]) {
      // there are only so many numbers close to it
      for (const [power, tolerance] of [[0.1, 1e-8], [0.5, 1e-6]]) {
        const f: Fn = (x) => abs(x - at) ** -power;
        near(integral(f, at, at + 1), 1 / (1 - power), tolerance, `|x - ${at}|^-${power}`);
        near(integral(f, at - 3, at), 3 ** (1 - power) / (1 - power), tolerance, `|x - ${at}|^-${power}`);
      }
    }
  });

  test('a pole right behind an end', () => {
    for (const d of distances(-9, -16, 15)) {
      const want = 2 * sqrt(d) + 2 * sqrt(1 - d);
      near(integral((x) => 1 / sqrt(abs(x - d)), 0, 1), want, 1e-12, `1/√|x - ${d}|`);
    }
  });

  test('a pole that is as strong as it gets', () => {
    const at = 7.630047424524115;
    for (const q of [0.05, 0.1, 0.25]) {
      const want = ((at + 3) ** q + (10 - at) ** q) / q;
      near(integral((x) => abs(x - at) ** (q - 1), -3, 10), want, 5e-9, `|x - ${at}|^${q - 1}`);
    }
  });
});

suite('sizes', () => {
  // the same shape s times as wide has s times the area
  const shapes: [string, Fn, from: number, area: number][] = [
    ['e^-x', (x) => exp(-x), 0, 1],
    ['e^-x² on both sides', (x) => exp(-x * x), -oo, sqrt(PI)],
    ['1/(1 + x²)', (x) => 1 / (1 + x * x), 0, PI / 2],
    ['1/(1 + x)²', (x) => 1 / (1 + x) ** 2, 0, 1],
    ['x³/(e^x - 1)', (x) => (x * x * x) / Math.expm1(x), 0, PI ** 4 / 15],
    ['e^-x/√x', (x) => exp(-x) / sqrt(x), 0, sqrt(PI)],
    ['sin x/x', (x) => (x ? sin(x) / x : 1), 0, PI / 2],
    ['1 where x < 1', (x) => (x < 1 ? 1 : 0), 0, 1],
    ['e^-(x - 3)² on both sides', (x) => exp(-((x - 3) ** 2)), -oo, sqrt(PI)],
    ['1/(1 + x)', (x) => 1 / (1 + x), 0, oo],
    ['1/√(1 + x)', (x) => 1 / sqrt(1 + x), 0, oo]
  ];

  test.each(shapes)('%s', (_, f, from, want) => {
    for (const s of [1e-60, 1e-34, 1e-15, 1e-6, 1e-3, 1e3, 1e6, 1e12, 1e30, 1e60]) {
      near(integral((x) => f(x / s), from, oo) / s, want, 1e-9, `${s} times as wide`);
    }
  });

  test('of what light a warm body gives off', () => {
    const [h, c, k] = [6.62607015e-34, 299792458, 1.380649e-23];
    for (const T of [2.725, 300, 5778]) {
      const planck: Fn = (v) => (2 * PI * h * v ** 3) / c ** 2 / Math.expm1((h * v) / (k * T));
      const want = (2 * PI ** 5 * (k * T) ** 4) / (15 * h ** 3 * c ** 2);
      near(integral(planck, 0, oo), want, 1e-9, `${T} K`);
    }
  });

  test('numbers that are too large are not taken for an end', () => {
    near(integral((x) => (x < 10000 ? 1 : 0), 0, oo), 10000, 1e-9);
    // x⁴ is too large for the computer long before 1/x adds up to anything
    near(integral((x) => x ** 3 / (1 + x ** 4), 0, oo), oo);
  });
});

suite('narrow things', () => {
  test('are found', () => {
    near(integral((x) => 2 * exp(-1000 * (x + 64)), -64, -9), 0.002, 1e-12, 'a quick decay');
    const bell = (at: number, width: number) => (x: number) => exp(-(((x - at) / width) ** 2));
    near(integral(bell(3000, 1), -oo, oo), sqrt(PI), 1e-10, 'a bell at 3000');
    near(integral(bell(-0.4, 0.01), -3, 3), 0.01 * sqrt(PI), 1e-12, 'a bell in the middle');
    near(integral((x) => (abs(x - 400) < 0.5 ? 1 : 0), -oo, oo), 1, 1e-9, 'a box at 400');
    // the digits run out in this one
    const peak = integral((x) => 1 / (x * x - 2 * x + 1 + 1e-9), 0, 2);
    near(peak, 2 * sqrt(1e9) * atan(sqrt(1e9)), 1e-8, 'a peak, multiplied out');
  });

  test('that are next to nothing are 0 rather than undefined', () => {
    const area = integral((x) => exp(-(((x - 8.45) / 0.256) ** 2)), -2.92, 1.564);
    expect(abs(area)).toBeLessThan(1e-280);
  });
});

suite('corners', () => {
  test('take few values', () => {
    const cases: [string, Fn, number, number, number, number][] = [
      ['|x - 0.3456|', (x) => abs(x - 0.3456), 0, 1, (0.3456 ** 2 + 0.6544 ** 2) / 2, 1000],
      ['relu', (x) => Math.max(0, 2 * x - 0.7), -1, 3, 5.3 ** 2 / 4, 800],
      ['|x² - 2|', (x) => abs(x * x - 2), -3, 3, 6 + (16 * SQRT2) / 3, 1500],
      ['|cos 3x|', (x) => abs(cos(3 * x)), 0, 2 * PI, 4, 2500],
      ['|sin x|', (x) => abs(sin(x)), 0, 100, 63 - cos(100 - 31 * PI) + 0, 12_000],
      ['e⁻ˣ|sin x|', (x) => exp(-x) * abs(sin(x)), 0, oo, 0.5 / Math.tanh(PI / 2), 8000]
    ];
    for (const [name, f, a, b, value, most] of cases) {
      const found = area(f, a, b);
      near(found.value, value, 1e-12, name);
      expect(found.asked, name).toBeLessThan(most);
    }
  });

  test('up to infinity', () => {
    near(integral((x) => abs(sin(x)) / x ** 2, 1, oo), 0.7744299073684, 1e-9);
  });
});

suite('waves', () => {
  test('that never go below 0 are infinite in the end', () => {
    for (const w of [0.1, 1, 2, 3, PI, 10, 25]) {
      expect(integral((x) => sin(w * x) ** 2, 0, oo), `sin²(${w}x)`).toBe(oo);
      expect(integral((x) => -1 - cos(w * x), 0, oo), `-1 - cos(${w}x)`).toBe(-oo);
      expect(integral((x) => sin(w * x) ** 2 / x, 1, oo), `sin²(${w}x)/x`).toBe(oo);
    }
    expect(integral((x) => abs(sin(3 * x)), 0, oo)).toBe(oo);
  });

  test('that go round in circles have no area', () => {
    for (const w of [0.3, 1, 2, 5]) {
      expect(integral((x) => sin(w * ln(x)) / x, 1, oo), `sin(${w} ln x)/x`).toBe(NaN);
    }
  });
});

suite('steps', () => {
  const { floor, log2 } = Math;
  const euler = 0.5772156649015329;

  test('at every whole number, up to infinity', () => {
    near(integral((x) => (x - floor(x)) / x ** 2, 1, oo), 1 - euler, 1e-13);
    near(integral((x) => 1 / floor(x) - 1 / x, 1, oo), euler, 1e-13);
    near(integral((x) => 1 / floor(x) ** 2, 1, oo), PI ** 2 / 6, 1e-14);
    near(integral((x) => (x - floor(x) - 0.5) / x, 1, oo), ln(sqrt(2 * PI)) - 1, 1e-13);
    near(integral((x) => (-1) ** floor(x) / floor(x), 1, oo), -Math.LN2, 1e-10);
    near(integral((x) => 2 ** -floor(x), 0, oo), 2, 1e-15);
  });

  test('ever closer together towards a point', () => {
    near(integral((x) => 1 / x - floor(1 / x), 0, 1), 1 - euler, 1e-13);
    near(integral((x) => x * floor(1 / x), 0, 1), PI ** 2 / 12, 1e-12);
    // at every square number, seen from 0
    near(integral((x) => 1 / sqrt(x) - floor(1 / sqrt(x)), 0, 1), 2 - PI ** 2 / 6, 1e-13);
    // the same next to 1, where the steps are not quite at whole numbers any more
    near(integral((x) => (1 - x) * floor(1 / (1 - x)), 0, 1), PI ** 2 / 12, 1e-12);
    near(integral((x) => sign(sin(1 / x)), 0, 1), 1 - (2 * Math.LN2) / PI, 1e-11);
    near(integral((x) => floor(log2(x)), 0, 1), -2, 1e-13);
  });
});

suite('where digits get lost', () => {
  test('two ways to write the same have no area in between', () => {
    const same: [string, Fn, number, number][] = [
      ['(x + 1)²', (x) => (x + 1) ** 2 - x ** 2 - 2 * x - 1, 0, 10],
      ['(x + 1)² far out', (x) => (x + 1) ** 2 - x ** 2 - 2 * x - 1, 0, 1000],
      ['(x + 1)² for ever', (x) => (x + 1) ** 2 - x ** 2 - 2 * x - 1, 0, oo],
      ['sin² + cos²', (x) => sin(x) ** 2 + cos(x) ** 2 - 1, 0, oo],
      ['sin 2x', (x) => abs(sin(2 * x) - 2 * sin(x) * cos(x)), 0, 3],
      ['(x² - 1)/(x - 1)', (x) => (x * x - 1) / (x - 1) - x - 1, 0, 3],
      ['tan', (x) => Math.tan(x) - sin(x) / cos(x), 0, 3],
      ['e²ˣ', (x) => exp(2 * x) - exp(x) ** 2, 0, 5],
      ['√x²', (x) => sqrt(x) * sqrt(x) - x, 0, 9]
    ];
    for (const [name, f, a, b] of same) expect(area(f, a, b).value, name).toBe(0);
  });

  test('and what else there is is still found', () => {
    const none: Fn = (x) => sin(x) ** 2 + cos(x) ** 2 - 1;
    near(integral((x) => exp(-1000 * x) + none(x), 0, 5), 0.001, 1e-11, 'a quick decay');
    near(integral((x) => exp(-x) + none(x), 0, oo), 1, 1e-12, 'a slow one');
    near(integral((x) => none(x) + (x > 3.3 ? 1 : 0), 0, 10), 6.7, 1e-12, 'a step');
    near(integral((x) => 1 / x ** 2 + 1000 - 1000, 1, oo), 1, 1e-10, 'stairs');
    near(integral((x) => ln(1 + x) - ln(x) - 1 / x, 1, oo), 1 - 2 * Math.LN2, 1e-9, 'ever less');
  });

  test('the change over a tiny nudge still adds up', () => {
    const climbs: [string, Fn, number, number][] = [
      ['x²', (x) => x * x, 0, 3],
      ['sin', sin, 0, 3],
      ['eˣ', exp, 0, 2],
      ['ln', ln, 1, 10]
    ];
    for (const [name, f, a, b] of climbs) {
      for (const [h, most] of [
        [1e-6, 1e-5],
        [1e-9, 1e-6],
        [1e-12, 1e-3]
      ]) {
        const { value, asked } = area((x) => (f(x + h) - f(x)) / h, a, b);
        near(value, f(b) - f(a), most, `${name}, with ${h}`);
        expect(asked, `${name}, with ${h}`).toBeLessThan(4000);
      }
    }
  });

  // what is left of a function without the first terms of its series, divided by a power of x
  const factorial = (n: number): number => (n < 2 ? 1 : n * factorial(n - 1));
  const series: Record<string, [Fn, term: (k: number) => number]> = {
    'e^x': [exp, (k) => 1 / factorial(k)],
    'sin x': [sin, (k) => (k % 2 ? (k % 4 === 1 ? 1 : -1) / factorial(k) : 0)],
    'cos x': [cos, (k) => (k % 2 ? 0 : (k % 4 ? -1 : 1) / factorial(k))],
    'ln(1 + x)': [(x) => ln(1 + x), (k) => (k ? (k % 2 ? 1 : -1) / k : 0)],
    '1/(1 - x)': [(x) => 1 / (1 - x), () => 1]
  };

  test.each(Object.entries(series))('%s without its first terms', (name, [f, term]) => {
    let lost = 0;
    for (const n of [1, 2, 3, 4]) {
      for (const power of [n - 0.5, n]) {
        for (const b of [0.9, 0.7, 0.3]) {
          const g: Fn = (x) => {
            let y = f(x);
            for (let k = 0; k < n; k++) y -= term(k) * x ** k;
            return y / x ** power;
          };
          let want = 0;
          for (let k = n; k < 170; k++) want += (term(k) * b ** (k - power + 1)) / (k - power + 1);
          const value = integral(g, 0, b);
          if (value !== value) lost++;
          // the digits that are left are not worth more than that
          else near(value, want, 1e-5, `${name} without ${n} terms, over x^${power}, up to ${b}`);
        }
      }
    }
    expect(lost).toBeLessThan(4);
  });

  test('around a place that is not 0', () => {
    for (const c of [0, 1, 0.3, -0.7, 1 / 3]) {
      for (const [a, b] of [[c, c + 0.9], [c - 0.8, c], [c - 0.6, c + 0.9]]) {
        const cosine: Fn = (x) => (1 - cos(x - c)) / (x - c) ** 2;
        const exact: Fn = (x) => (x === c ? 0.5 : 2 * (sin((x - c) / 2) / (x - c)) ** 2);
        near(integral(cosine, a, b), integral(exact, a, b), 1e-7, `around ${c}, from ${a} to ${b}`);
        const slope: Fn = (x) => (exp(x - c) - 1) / (x - c);
        const better: Fn = (x) => (x === c ? 1 : Math.expm1(x - c) / (x - c));
        near(integral(slope, a, b), integral(better, a, b), 1e-7, `around ${c}, from ${a} to ${b}`);
      }
    }
  });

  test('around a hole that somebody has filled in', () => {
    const holes: [string, Fn, better: Fn][] = [
      ['(1 - cos t)/t²', (t) => (1 - cos(t)) / t / t, (t) => 2 * (sin(t / 2) / t) ** 2],
      ['(e^t - 1)/t', (t) => (exp(t) - 1) / t, (t) => Math.expm1(t) / t],
      ['(√(1 + t) - 1)/t', (t) => (sqrt(1 + t) - 1) / t, (t) => 1 / (sqrt(1 + t) + 1)]
    ];
    for (const [name, f, better] of holes) {
      // with what belongs there, or with anything else
      for (const filling of [better(1e-9), 0, 7]) {
        for (const c of [0, 1, 1 / 3, 100]) {
          for (const [from, to] of [[0, 0.9], [-0.8, 0], [-0.7, 0.9], [0, 0.03]]) {
            const [a, b] = [c + from, c + to];
            const value = integral((x) => (x === c ? filling : f(x - c)), a, b);
            const want = integral((t) => (t ? better(t) : better(1e-9)), a - c, b - c);
            near(value, want, 1e-7, `${name}, ${filling} at 0, moved by ${c}, from ${from} to ${to}`);
          }
        }
      }
    }
  });

  test('is not what fast waves do', () => {
    // that nobody can tell is fine, but not that there is nothing
    const isNothing = (f: (x: number) => number): boolean => {
      try {
        return integral(f, 0, 1) === 0;
      } catch (e) {
        expect(e).toBeInstanceOf(TooMany);
        return false;
      }
    };
    for (const w of [1e6, 1e11]) expect(isNothing((x) => abs(sin(w * x)))).toBe(false);
    expect(isNothing((x) => 0.1 + sin(1e11 * x))).toBe(false);
  });
});

suite('numbers too large for a computer', () => {
  const { sinh, cosh, tan } = Math;

  test('next to the end of something that grows without end', () => {
    const rows: [name: string, f: Fn, a: number, b: number, value: number][] = [
      ['e^(1/x)', (x) => exp(1 / x), 0, 1, oo],
      ['e^(100/x)', (x) => exp(100 / x), 0, 1, oo],
      ['e^(0.01/x)', (x) => exp(0.01 / x), 0, 1, oo],
      ['e^(1/x²)', (x) => exp(1 / x ** 2), 0, 1, oo],
      ['e^(1/(1 - x))', (x) => exp(1 / (1 - x)), 0, 1, oo],
      ['-e^(x²)', (x) => -exp(x * x), 0, oo, -oo],
      ['cosh(1/x)', (x) => cosh(1 / x), -1, 1, oo],
      ['e^(tan x)', (x) => exp(tan(x)), 0, PI / 2, oo],
      // as much below 0 as above
      ['sinh(1/x)', (x) => sinh(1 / x), -1, 1, NaN],
      ['e^(1/x) sin(1/x)', (x) => exp(1 / x) * sin(1 / x), 0, 1, NaN],
      // on that side there is hardly anything
      ['e^(1/x) before 0', (x) => exp(1 / x), -1, 0, 0.14849550677592205]
    ];
    for (const [name, f, a, b, value] of rows) near(integral(f, a, b), value, 1e-12, name);
  });

  test('times very small ones', () => {
    // n! as an area: tⁿ is infinite long before e⁻ᵗ is 0
    const factorial = (n: number) => integral((t) => t ** n * exp(-t), 0, oo);
    let product = 1;
    for (let n = 1; n <= 170; n++) {
      product *= n;
      if (n % 5 || n > 125) continue;
      near(factorial(n), product, 1e-11, `${n}!`);
    }
    // when there would be something left, that is said
    for (const n of [130, 150, 170, 400]) expect(() => factorial(n), `${n}!`).toThrow('get too large');

    near(integral((x) => exp(x * x) * exp(-2 * x * x), 0, oo), sqrt(PI) / 2, 1e-12, 'e^(x²) e^(-2x²)');
    near(integral((x) => cosh(x) * exp(-2 * x), 0, oo), 2 / 3, 1e-12, 'cosh x e^(-2x)');
    near(integral((x) => (x * exp(x)) / (exp(x) + 1) ** 2, 0, oo), Math.LN2, 1e-12, 'x eˣ/(eˣ + 1)²');
  });
});

test('says when nobody can measure an area', () => {
  const what = (f: Fn, a: number, b: number) => () => integral(f, a, b);
  expect(what((x) => sin(1e5 * x) ** 2, 0, 1)).toThrow(TooMany);
  expect(what((x) => sin(1e5 * x) ** 2, 0, 1)).toThrow('There are too many waves or steps in there');
  expect(what((x) => exp(sin(x)), 0, 23978)).toThrow('There are too many waves or steps in there');
  const roll = dice(7);
  expect(what(roll, 0, 1)).toThrow('The values in there jump about too much');
  // nothing to measure is something else
  near(integral((x) => sqrt(x), -1, 1), NaN);
});

suite('inside each other', () => {
  const square = (f: (x: number, y: number) => number) =>
    integral((y) => integral((x) => f(x, y), 0, 1), 0, 1);
  // when it is always the careful way, as opposed to what there is in inside.test.ts

  test('with a singular point in every slice', () => {
    near(square((x, y) => 1 / (1 - x * y)), PI ** 2 / 6, 1e-11, '1/(1 - xy)');
    near(square((x, y) => 1 / (x + y)), 2 * Math.LN2, 1e-11, '1/(x + y)');
    near(square((x, y) => 1 / sqrt(abs(x - y))), 8 / 3, 1e-10, '1/√|x - y|');
    near(square((x, y) => abs(x - y)), 1 / 3, 1e-12, '|x - y|');
  });

  test('a disc, slice by slice', () => {
    const slice = (y: number) => integral((x) => (x * x + y * y < 1 ? 1 : 0), -1, 1);
    const roll = dice(4);
    for (let k = 0; k < 500; k++) {
      const y = roll();
      near(slice(y), 2 * sqrt(1 - y * y), 1e-9, `at ${y}`);
    }
    near(integral(slice, -1, 1), PI, 1e-9);
  });
});

suite('sums of anything', () => {
  interface Term {
    name: string;
    f: Fn;
    /** A function whose slope is f. */
    up: Fn;
  }

  const roll = dice(2024);
  const pick = <T>(all: readonly T[]): T => all[Math.floor(roll() * all.length)];
  const typed = () => Math.round((roll() * 20 - 10) * 100) / 100;

  function term(a: number, b: number): Term {
    // half of the places are such that somebody would type them
    const p = roll() < 0.5 ? typed() : a + (b - a) * roll();
    const c = pick([1, 2, -1, 3, 0.5, -2]);
    const power = (q: number): Term => ({
      name: `${c}|x - ${p}|^${q}`,
      f: (x) => c * abs(x - p) ** q,
      up: (x) => (c * sign(x - p) * abs(x - p) ** (q + 1)) / (q + 1)
    });
    const kinds: (() => Term)[] = [
      () => power(pick([-0.75, -0.5, -1 / 3, -0.1])),
      () => power(pick([0.5, 1, 1.5, 2.5])),
      () => ({ name: `${c}[x < ${p}]`, f: (x) => (x < p ? c : 0), up: (x) => c * Math.min(x, p) }),
      () => {
        const s = 10 ** -(3 * roll());
        const f: Fn = (x) => c / (1 + ((x - p) / s) ** 2);
        return { name: `a peak of ${c} at ${p}, ${s} wide`, f, up: (x) => c * s * atan((x - p) / s) };
      },
      () => {
        const w = pick([1, 2, PI, 10, 25]);
        return { name: `${c} sin ${w}x`, f: (x) => c * sin(w * x), up: (x) => (-c * cos(w * x)) / w };
      },
      () => ({ name: `${c}(x - ${p})²`, f: (x) => c * (x - p) ** 2, up: (x) => (c * (x - p) ** 3) / 3 }),
      () => {
        const k = pick([1, 5, 100, 1000]);
        const f: Fn = (x) => c * exp(-k * (x - a));
        return { name: `${c} e^(-${k}(x - ${a}))`, f, up: (x) => -f(x) / k };
      }
    ];
    return pick(kinds)();
  }

  test('are what they should be', () => {
    let lost = 0;
    for (let k = 0; k < 4000; k++) {
      const [a, b] = [typed(), typed()].sort((x, y) => x - y);
      if (b - a < 0.01) continue;
      const terms = Array.from({ length: 1 + Math.floor(3 * roll()) }, () => term(a, b));
      const name = `${terms.map((t) => t.name).join(' + ')} from ${a} to ${b}`;
      const value = integral((x) => terms.reduce((sum, { f }) => sum + f(x), 0), a, b);
      const parts = terms.map(({ up }) => up(b) - up(a));
      const scale = parts.reduce((sum, y) => sum + abs(y), 1e-3);
      if (value !== value) lost++;
      else expect(abs(value - parts.reduce((x, y) => x + y)) / scale, name).toBeLessThan(1e-6);
    }
    // no answer is better than a wrong one, but not much
    expect(lost).toBeLessThan(4);
  });
});
