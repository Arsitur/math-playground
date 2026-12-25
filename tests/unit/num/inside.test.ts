import { describe as suite, expect, test } from 'vitest';
import { integral, Routine } from '../../../src/lib/math/num/calculus';
import { dice, near } from './helpers';

const { PI, SQRT2, E, exp, sin, cos, sqrt, abs, log: ln } = Math;
const oo = Infinity;

type Ends = (...before: number[]) => readonly [from: number, to: number];

/** An area of areas, the way a board works it out: every sign of its own remembers what it met. */
function area(f: (...at: number[]) => number, ...levels: Ends[]): { value: number; asked: number } {
  const routines = levels.map(() => new Routine());
  let asked = 0;
  const level = (k: number, before: number[]): number => {
    const [from, to] = levels[k](...before);
    const inside = (x: number): number => {
      if (k + 1 < levels.length) return level(k + 1, [...before, x]);
      asked++;
      return f(...before, x);
    };
    return integral(inside, from, to, routines[k]);
  };
  return { value: level(0, []), asked };
}

const always =
  (from: number, to: number): Ends =>
  () => [from, to];

suite('areas of areas', () => {
  const unit = always(0, 1);
  const half = always(0, oo);
  const all = always(-oo, oo);
  const known: [string, value: number, f: (...at: number[]) => number, ...Ends[]][] = [
    ['x + y', 1, (y, x) => x + y, unit, unit],
    ['|x - y|', 1 / 3, (y, x) => abs(x - y), unit, unit],
    ['1/(1 - xy)', PI ** 2 / 6, (y, x) => 1 / (1 - x * y), unit, unit],
    ['1/(x + y)', 2 * ln(2), (y, x) => 1 / (x + y), unit, unit],
    ['1/√(x + y)', (8 * SQRT2 - 8) / 3, (y, x) => 1 / sqrt(x + y), unit, unit],
    ['ln(xy)', -2, (y, x) => ln(x * y), unit, unit],
    ['sin(xy)', 0.23981174200056473, (y, x) => sin(x * y), unit, unit],
    ['e^(-x² - y²)', PI, (y, x) => exp(-x * x - y * y), all, all],
    ['1/(1 + x² + y²)²', PI, (y, x) => 1 / (1 + x * x + y * y) ** 2, all, all],
    ['e^-(x + y)', 1, (y, x) => exp(-x - y), half, half],
    ['x e^-x(1 + y)', 1, (y, x) => x * exp(-x * (1 + y)), half, half],
    ['a disc', PI, (y, x) => (x * x + y * y < 1 ? 1 : 0), always(-1, 1), always(-1, 1)],
    ['a disc in circles', PI, (_, r) => r, always(0, 2 * PI), unit],
    ['a triangle', 1 / 24, (x, y) => x * y, unit, (x) => [0, 1 - x]],
    ['a triangle, slanted', (E - 1) / 2, (y) => exp(y * y), unit, (y) => [0, y]],
    ['a ball in slices', (4 * PI) / 3, (x, y) => 2 * sqrt(abs(1 - x * x - y * y)), always(-1, 1), (x) => [-sqrt(1 - x * x), sqrt(1 - x * x)]],
    ['a ball in shells', (4 * PI) / 3, (_, p, r) => r * r * sin(p), always(0, 2 * PI), always(0, PI), unit],
    ['a cone', PI / 3, (r) => 2 * PI * r, unit, (r) => [r, 1]],
    ['xyz in a box', 1 / 8, (x, y, z) => x * y * z, unit, unit, unit],
    ['e^(x + y + z) in a corner', E / 2 - 1, (x, y, z) => exp(x + y + z), unit, (x) => [0, 1 - x], (x, y) => [0, 1 - x - y]]
  ];

  test.each(known)('%s', (name, value, f, ...levels) => {
    near(area(f, ...levels).value, value, 1e-9, name);
  });

  test('small things in there are found', () => {
    const isIn = (y: number, x: number) => (x - 0.31) ** 2 + (y - 0.62) ** 2 < 4e-4;
    near(area((y, x) => (isIn(y, x) ? 1 : 0), unit, unit).value, PI * 4e-4, 1e-7);
    near(area((y, x) => (isIn(y, x) ? 2 : 1), unit, unit).value, 1 + PI * 4e-4, 1e-9);
    const bell = (y: number, x: number) => exp(-1e4 * ((x - 0.31) ** 2 + (y - 0.62) ** 2));
    near(area(bell, unit, unit).value, PI * 1e-4, 1e-7);
    near(area((y, x) => 1 + bell(y, x), unit, unit).value, 1 + PI * 1e-4, 1e-9);
  });

  test('without a value inside there is none outside', () => {
    expect(area((_, x) => 1 / x, unit, always(-1, 1)).value).toBeNaN();
    expect(area((y, x) => 1 / (x - y), unit, unit).value).toBeNaN();
    expect(area((_, x) => x, half, always(-1, 1)).value).toBe(0);
  });

  test('take far fewer values than one by one', () => {
    const { asked } = area((t, s, u) => sin(s * t * u), always(0, 3), (t) => [0, t], (_, s) => [0, s]);
    expect(asked).toBeLessThan(3e6);
    expect(area((y, x) => sin(x * y), unit, unit).asked).toBeLessThan(20_000);
  });
});

suite('the quick way and the careful one', () => {
  interface Term {
    name: string;
    f: (x: number, t: number) => number;
  }

  const roll = dice(77);
  const pick = <T>(all: readonly T[]): T => all[Math.floor(roll() * all.length)];
  const small = () => Math.round((roll() * 6 - 3) * 10) / 10;

  /** Something whose special place moves with t. */
  function term(): Term {
    const [c, p, q] = [pick([1, 2, -1, 0.5, 3]), small(), pick([0, 1, -1, 0.5])];
    const at = (t: number) => p + q * t;
    const place = `(${p} + ${q}t)`;
    return pick<Term>([
      { name: `${c} sin(${p}x + ${q}t)`, f: (x, t) => c * sin(p * x + q * t) },
      { name: `${c} e^(${q}xt/2)`, f: (x, t) => c * exp((q * x * t) / 2) },
      { name: `${c}|x - ${place}|`, f: (x, t) => c * abs(x - at(t)) },
      { name: `${c}√|x - ${place}|`, f: (x, t) => c * sqrt(abs(x - at(t))) },
      { name: `${c}/√|x - ${place}|`, f: (x, t) => c / sqrt(abs(x - at(t))) },
      { name: `${c}[x < ${place}]`, f: (x, t) => (x < at(t) ? c : 0) },
      { name: `${c}/(1 + 100(x - ${place})²)`, f: (x, t) => c / (1 + 100 * (x - at(t)) ** 2) },
      { name: `${c}(x - ${place})²`, f: (x, t) => c * (x - at(t)) ** 2 }
    ]);
  }

  test('agree on every slice', () => {
    for (let k = 0; k < 80; k++) {
      const terms = Array.from({ length: 1 + Math.floor(2 * roll()) }, term);
      const [a, b] = [small(), small()].sort((x, y) => x - y);
      if (b - a < 0.2) continue;
      const f = (x: number, t: number) => terms.reduce((sum, one) => sum + one.f(x, t), 0);
      const name = `${terms.map((one) => one.name).join(' + ')} from ${a} to ${b}`;
      const routine = new Routine();
      const seen: [t: number, value: number][] = [];
      // only what is inside of another area is remembered, and that one shall not take long
      integral((t) => {
        seen.push([t, integral((x) => f(x, t), a, b, routine)]);
        return 1;
      }, -1.1, 1.3);
      const step = Math.max(1, Math.floor(seen.length / 8));
      for (let i = seen.length - 1; i >= 0; i -= step) {
        const [t, value] = seen[i];
        const careful = integral((x) => f(x, t), a, b);
        const size = integral((x) => abs(f(x, t)), a, b);
        expect(abs(value - careful) / (size + 1e-3), `${name}, t = ${t}`).toBeLessThan(1e-8);
      }
    }
  });

  test('a surprise late in the day', () => {
    // smooth nearly everywhere, and something else where nobody has looked for a long time
    const value = area(
      (t, x) => cos(x * t) + (abs(t - 0.7131) < 0.002 && x > 0.4 ? 50 : 0),
      always(0, 1),
      always(0, 1)
    ).value;
    const smooth = area((t, x) => cos(x * t), always(0, 1), always(0, 1)).value;
    near(value, smooth + 50 * 0.004 * 0.6, 1e-7);
  });
});
