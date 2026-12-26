import { describe as suite, expect, test } from 'vitest';
import { real } from '../../../src/lib/math/num/builtins';
import { Accumulated, integral, limit } from '../../../src/lib/math/num/calculus';
import { asOne, chose, isMeant, isWatched, unfolded, unwatched } from '../../../src/lib/math/num/choices';
import { near } from './helpers';

type Fn = (x: number) => number;

const { PI, exp, sin, cos, tan, sqrt, sinh } = Math;
const ln = Math.log;
const oo = Infinity;
const { abs, floor, clamp, sign, round } = real;

suite('limits of functions that are not about as large as 1', () => {
  type Row = [name: string, f: Fn, at: number, goal: number];
  // f(x / s) has the same limit as f(x) at 0 and at infinity, whatever s is
  const rows: Row[] = [
    ['sin x/x', (x) => sin(x) / x, 0, 1],
    ['(1 - cos x)/x²', (x) => (1 - cos(x)) / x ** 2, 0, 0.5],
    ['(x - sin x)/x³', (x) => (x - sin(x)) / x ** 3, 0, 1 / 6],
    ['(eˣ - 1 - x)/x²', (x) => (exp(x) - 1 - x) / x ** 2, 0, 0.5],
    ['(√(1+x) - 1)/x', (x) => (sqrt(1 + x) - 1) / x, 0, 0.5],
    ['ln(1+x)/x', (x) => ln(1 + x) / x, 0, 1],
    ['x sin(1/x)', (x) => x * sin(1 / x), 0, 0],
    ['√(x²+x) - x', (x) => sqrt(x * x + x) - x, oo, 0.5],
    ['x²(1 - cos(1/x))', (x) => x * x * (1 - cos(1 / x)), oo, 0.5],
    ['x²/(1+x²)', (x) => (x * x) / (1 + x * x), oo, 1],
    ['sin x/x further and further out', (x) => sin(x) / x, oo, 0]
  ];
  test.each(rows)('%s', (name, f, at, goal) => {
    for (const s of [1e-10, 1e-7, 1e-4, 1e-2, 1, 1e2, 1e4, 1e7, 1e10]) {
      near(limit((x) => f(x / s), at), goal, 1e-6, `${name} for x/${s}`);
    }
  });

  test('with the numbers of physics', () => {
    const c = 299792458;
    // what is left of the energy of something slow: v²/2
    near(limit((v) => (c * c * (1 / sqrt(1 - (v / c) ** 2) - 1)) / v ** 2, 0), 0.5, 1e-6);
  });

  test('with parts that all are of another size', () => {
    near(limit((x) => 1 / (x - sin(x)), 0, 1), oo);
    near(limit((x) => (5.5 * x) / (exp(0.17 * x) - 1 - 0.17 * x), 0, 1), oo);
    near(limit((x) => (x + 3.1) * (sqrt(1 + 1.4 * x) - 1), 0), 0, 1e-12);
    near(limit((x) => sinh(26 * x) + 1.6, 0), 1.6, 1e-9);
    const both = (x: number) => (0.59 * x * x * exp(0.14 * x)) / (exp(0.55 * x) - 1 - 0.55 * x) + 0.84;
    near(limit(both, 0), (2 * 0.59) / 0.55 ** 2 + 0.84, 1e-7);
  });
});

suite('steps that are meant', () => {
  test('are where they are, also at places nobody would type', () => {
    const at = 1.0191797302438672;
    near(limit((x) => floor(x), at, -1), 1);
    near(limit((x) => floor(1000 * x) / 1000, 1.015005281673236), 1.015);
    for (const side of [-1, 1] as const) {
      // 1.26 · 20 is a bit more than 8π
      near(limit((x) => sign(sin(20 * x)), 1.26, side), 1);
      near(limit((x) => floor(x), 3, side), side < 0 ? 2 : 3);
      near(limit((x) => round(x, 1), 0.25, side), side < 0 ? 0.2 : 0.3, 1e-12);
    }
    near(limit((x) => sign(sin(20 * x)), PI / 20), NaN);
  });

  test('have slopes everywhere else', () => {
    const slope = (f: Fn, x: number) => limit((h) => (f(x + h) - f(x)) / h, 0);
    near(slope((x) => clamp(x - 0.7, 0, oo), 0.8059853838551722), 1, 1e-7);
    near(slope((x) => clamp(x - 0.7, 0, oo), 0.7), NaN);
    near(slope((x) => x * floor(x), 2.3), 2, 1e-7);
    near(slope((x) => abs(x), -0.37), -1, 1e-7);
  });

  test('come closer and closer together', () => {
    near(limit((x) => x * floor(1 / x), 0), 1, 1e-9);
    near(limit((x) => floor(sin(1 / x)) * x, 0), 0, 1e-9);
    near(limit((x) => floor(1 / x) - 1 / x, 0), NaN);
  });
});

suite('how far off something is', () => {
  // the digits run out in jumps to both sides, and without a sign nothing of them is left but corners
  const rows: [name: string, f: Fn, at: number, goal: number][] = [
    ['((x+h)² - x²)/h', (h) => ((1.3 + h) ** 2 - 1.69) / h, 0, 2.6],
    ['(1 - cos x)/x²', (x) => (1 - cos(x)) / x ** 2, 0, 0.5],
    ['(eˣ - 1 - x)/x²', (x) => (exp(x) - 1 - x) / x ** 2, 0, 0.5],
    ['(x - sin x)/x³', (x) => (x - sin(x)) / x ** 3, 0, 1 / 6],
    ['(tan x - x)/x³', (x) => (tan(x) - x) / x ** 3, 0, 1 / 3],
    ['(1 + 1/x)ˣ', (x) => (1 + 1 / x) ** x, oo, Math.E]
  ];
  test.each(rows)('%s', (name, f, at, goal) => {
    near(limit((x) => abs(f(x) - goal), at), 0, 1e-6, `|${name} - its limit|`);
    near(limit((x) => (f(x) - goal) ** 2, at), 0, 1e-6, `(${name} - its limit)²`);
    near(limit((x) => abs(f(x)), at), goal, 1e-6, `|${name}|`);
  });
});

suite('choices', () => {
  test('tell a step from what is only rounded', () => {
    // where ⌊x⌋ gets to 3
    expect(isMeant(floor, 3 - 4e-15, 3, [3.5, 4.4, 6.3])).toBe(true);
    // what is asked for has jumped over 3 by itself, because 10¹⁶ + x cannot be written down
    const rounded = (x: number) => floor(1e16 + x - 1e16);
    expect([rounded(2.99), rounded(3.01)]).toEqual([2, 4]);
    expect(isMeant(rounded, 2.99, 3.01, [3.5, 4.4, 6.3])).toBe(false);
    // nobody has chosen anything
    expect(isMeant((x) => 1 + x - 1, 1e-16, 1.2e-16, [2e-16])).toBe(false);
  });

  test('inside of areas and limits are their own business', () => {
    const areas = (x: number) => integral((t) => floor(t), 0, x);
    // it goes over 3 without a jump, and nothing in it says that it has seen one
    expect(isMeant(areas, 3 - 4e-16, 3 + 4e-16, [4, 5])).toBe(false);
    // but arctan(n x) becomes a step when n grows
    const step = (x: number) => limit((n) => Math.atan(n * x), oo);
    expect(isMeant(step, -1e-300, 1e-300, [0.5])).toBe(true);
  });

  test('are looked at without |x|, and that is never kept', () => {
    const f = (x: number) => abs(x - 3);
    const g = unfolded(f, () => f(1))!;
    expect(g(1)).toBe(-2);
    expect(f(1)).toBe(2);
    expect(unfolded(sin, () => sin(1))).toBeNull();
    // whatever is worked out for later is worked out as usual
    const kept = unfolded(f, () => f(1))!;
    const inside = unfolded((x) => (expect(isWatched()).toBe(true), unwatched(() => f(x))), () => f(1))!;
    expect(kept(2)).toBe(-1);
    expect(inside(2)).toBe(1);
    expect(isWatched()).toBe(false);
    expect(unfolded(() => unwatched(() => f(1)), () => unwatched(() => f(1)))).toBeNull();
  });

  test('are handed back as they are', () => {
    expect(chose(3)).toBe(3);
    expect(chose(true, 0.5)).toBe(true);
    expect(asOne(() => 5)).toBe(5);
    expect(() => asOne(() => { throw new Error('no'); })).toThrow('no');
    expect(isWatched()).toBe(false);
  });

  test('leave clamp and round as they were', () => {
    near(clamp(5, 0, oo), 5);
    near(clamp(-5, 0, oo), 0);
    near(clamp(5, -oo, 3), 3);
    near(clamp(5, 3, 1), 3);
    near(clamp(5, NaN, 7), NaN);
    near(clamp(NaN, 0, 1), NaN);
    near(round(2.675, 2), 2.68);
    near(real.ceil(-0.5), 0);
    near(real.ceil(2.1), 3);
  });
});

suite('areas up to many ends', () => {
  const wave = (t: number) => sin(t * t);

  test('are the same as one by one', () => {
    const F = new Accumulated(wave, 0);
    for (const x of [0, 0.3, 1, 1.7, 2, 3.9, -0.3, -2.5, 1e-9]) near(F.upTo(x), integral(wave, 0, x), 1e-12, `up to ${x}`);
    const G = new Accumulated((t) => 1 / sqrt(t - 1), 1);
    for (const x of [1.001, 1.5, 2, 5, 100]) near(G.upTo(x), 2 * sqrt(x - 1), 1e-12, `from a pole to ${x}`);
  });

  test('do not depend on what has been asked before', () => {
    const [first, second] = [new Accumulated(wave, 0), new Accumulated(wave, 0)];
    for (let k = 1; k < 200; k++) first.upTo(k / 60);
    for (const x of [0.77, 1.3, 2.9]) expect(first.upTo(x)).toBe(second.upTo(x));
  });

  test('that are not there', () => {
    const F = new Accumulated((t) => 1 / (t - 1), 0);
    near(F.upTo(0.5), ln(0.5), 1e-12);
    near(F.upTo(2), NaN);
    near(new Accumulated((t) => 1 / t, 0).upTo(1), oo);
    near(new Accumulated((t) => exp(-t), 0).upTo(oo), 1, 1e-12);
    near(F.upTo(NaN), NaN);
  });

  test('have slopes', () => {
    const F = new Accumulated(wave, 0);
    for (const x of [0.4, 1.3, 2.2]) near(limit((h) => (F.upTo(x + h) - F.upTo(x)) / h, 0), wave(x), 1e-9);
  });
});
