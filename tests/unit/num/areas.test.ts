import { describe as suite, expect, test } from 'vitest';
import { integral } from '../../../src/lib/math/num/calculus';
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

  test('is not what fast waves do', () => {
    // no answer is fine, but not that there is nothing
    for (const w of [1e6, 1e11]) expect(integral((x) => abs(sin(w * x)), 0, 1)).not.toBe(0);
    expect(integral((x) => 0.1 + sin(1e11 * x), 0, 1)).not.toBe(0);
  });
});

suite('inside each other', () => {
  const square = (f: (x: number, y: number) => number) =>
    integral((y) => integral((x) => f(x, y), 0, 1), 0, 1);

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
