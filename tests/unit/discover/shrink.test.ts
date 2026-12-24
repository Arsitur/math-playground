import { describe, expect, test } from 'vitest';
import { shrink } from '../../../src/lib/math/discover';
import type { Sweep } from '../../../src/lib/math/world-types';

type Curve = (x: number) => number;
/** What it is called, the curve, from, to, the first dx, where it goes, and the hint about that. */
type Area = [string, Curve, number, number, number, number, string | undefined];
const { PI, E, LN2, SQRT2 } = Math;

/** Adds up f(x) dx from a to b in whole pieces of about dx, as the engine does. */
function pieces(f: Curve, a: number, b: number) {
  const count = (dx: number): number => Math.max(1, Math.round(Math.abs((b - a) / dx)));
  let added = 0;
  const at = (dx: number): number => {
    const n = count(dx);
    const step = (b - a) / n;
    added += n;
    let sum = 0;
    let lost = 0;
    for (let i = 0; i < n; i++) {
      const y = f(a + i * step) * step - lost;
      const next = sum + y;
      lost = next - sum - y;
      sum = next;
    }
    return sum;
  };
  return { at, count, added: () => added };
}

const sweep = (f: Curve, a: number, b: number, dx: number): Sweep => {
  const { at, count } = pieces(f, a, b);
  return shrink(at, dx, 'dx', count);
};

const nudges = (s: Sweep): number[] => s.rows.map((r) => r.nudge);

describe('adding up smaller and smaller pieces', () => {
  test('of a disk made of rings: 2πr dr from 0 to 3', () => {
    const found = sweep((r) => 2 * PI * r, 0, 3, 0.1);
    expect(found.name).toBe('dx');
    expect(nudges(found)).toEqual([0.1, 0.01, 0.001, 0.0001]);
    expect(found.rows.map((r) => Number(r.value.toFixed(3)))).toEqual([27.332, 28.18, 28.265, 28.273]);
    expect(found.limit).toBeCloseTo(9 * PI, 12);
    expect(found.hint).toEqual({ text: '9π', latex: '9 \\pi' });
  });

  const steep: Curve = (x) => 1 / Math.sqrt(1 - x * x);
  test.each<Area>([
    ['x²', (x) => x * x, 0, 3, 0.5, 9, undefined],
    ['x², in pieces that do not fit', (x) => x * x, 0, 3, 0.7, 9, undefined],
    ['x², from right to left', (x) => x * x, 3, 0, -0.1, -9, undefined],
    ['x², in tiny pieces', (x) => x * x, 0, 3, 0.00001, 9, undefined],
    ['t(8 − t)', (t) => t * (8 - t), 0, 8, 0.25, 256 / 3, '256/3'],
    ['sin', Math.sin, 0, PI, PI / 100, 2, undefined],
    ['1/x', (x) => 1 / x, 1, 2, 0.1, LN2, 'ln 2'],
    ['4/(1 + x²)', (x) => 4 / (1 + x * x), 0, 1, 0.1, PI, 'π'],
    ['√x, steep at the start', Math.sqrt, 0, 1, 0.01, 2 / 3, '2/3'],
    ['∛x', Math.cbrt, 0, 1, 0.01, 3 / 4, undefined],
    ['1/√(1 − x²), without bound at the end', steep, 0, 1, 0.01, PI / 2, 'π/2'],
    ['x ln x', (x) => (x ? x * Math.log(x) : 0), 0, 1, 0.01, -1 / 4, undefined],
    ['e^(−x²)', (x) => Math.exp(-x * x), 0, 1, 0.01, 0.746824132812427, undefined]
  ])('of %s', (_, f, a, b, dx, limit, hint) => {
    const found = sweep(f, a, b, dx);
    expect(found.limit).toBeCloseTo(limit, 9);
    expect(found.hint?.text).toBe(hint);
    expect(found.rows[0].nudge).toBe(dx);
  });

  test('a jump that never falls between two pieces has no end that can be seen', () => {
    expect(sweep((x) => (x < 1 / 3 ? 0 : 1), 0, 1, 0.1).limit).toBeUndefined();
  });

  test('the work stays bounded, whatever the size it starts from', () => {
    for (const dx of [1, 0.1, 0.003, 1e-5, 1e-6]) {
      const { at, count, added } = pieces((x) => x ** 0.3, 0, 1);
      shrink(at, dx, 'dx', count);
      expect(added() - count(dx)).toBeLessThan(5e5);
    }
  });

  test('when a single value is slow, it stops asking for more', () => {
    let calls = 0;
    const found = shrink(
      (h) => {
        calls++;
        const until = performance.now() + 200;
        while (performance.now() < until);
        return 1 + h;
      },
      0.1,
      'h',
      (h) => 1 / h
    );
    expect(calls).toBeLessThanOrEqual(3);
    expect(found.rows.length).toBeGreaterThanOrEqual(1);
  });
});

describe('a change divided by the nudge that caused it', () => {
  const slope = (f: Curve, x: number): Curve => (h) => (f(x + h) - f(x)) / h;

  test('the rows are ten times smaller each', () => {
    const found = shrink(slope((x) => x ** 3, 2), 0.1, 'h');
    expect(nudges(found)).toEqual([0.1, 0.01, 0.001, 0.0001, 0.00001, 0.000001, 1e-7]);
    expect(found.rows[0].value).toBeCloseTo(12.61, 10);
    expect(found.limit).toBe(12);
    // 12 explains itself
    expect(found.hint).toBeUndefined();
  });

  test.each<[string, Curve, number, number, string | undefined]>([
    ['x³ at 2', (x) => x ** 3, 2, 12, undefined],
    ['x¹⁰ at 3', (x) => x ** 10, 3, 196830, undefined],
    ['√x at 2', Math.sqrt, 2, SQRT2 / 4, '√2/4'],
    ['eˣ at 1', Math.exp, 1, E, 'e'],
    ['2ˣ at 0', (x) => 2 ** x, 0, LN2, 'ln 2'],
    ['xˣ at 2', (x) => x ** x, 2, 4 + 4 * LN2, '4 + 4 ln 2'],
    ['3x + 1 at 2', (x) => 3 * x + 1, 2, 3, undefined]
  ])('of %s, from either side', (_, f, x, limit, hint) => {
    for (const from of [0.5, 0.1, 0.01, 0.001, -0.1]) {
      const found = shrink(slope(f, x), from, 'dx');
      expect(found.limit, `from ${from}`).toBeCloseTo(limit, 7);
      expect(found.hint?.text, `from ${from}`).toBe(hint);
    }
  });

  test('at a corner it depends on the side, and at a cusp there is none', () => {
    expect(shrink(slope(Math.abs, 0), 0.1, 'h').limit).toBe(1);
    expect(shrink(slope(Math.abs, 0), -0.1, 'h').limit).toBe(-1);
    expect(shrink(slope((x) => Math.sqrt(Math.abs(x)), 0), 0.1, 'h').limit).toBeUndefined();
  });
});

describe('any other quantity', () => {
  /** (f(x + 2h) - 2f(x + h) + f(x))/h², the second change over the nudge squared. */
  const second = (f: Curve, x: number): Curve => (h) =>
    (f(x + 2 * h) - 2 * f(x + h) + f(x)) / h ** 2;

  test.each<[string, Curve, number, number, string | undefined]>([
    ['sin(h)/h', (h) => Math.sin(h) / h, 0.1, 1, undefined],
    ['(h − sin h)/h³', (h) => (h - Math.sin(h)) / h ** 3, 0.1, 1 / 6, '1/6'],
    ['(1 + h)^(1/h)', (h) => (1 + h) ** (1 / h), 0.1, E, 'e'],
    ['h', (h) => h, 0.1, 0, undefined],
    ['√h', Math.sqrt, 0.1, 0, undefined],
    ['h sin(1/h)', (h) => h * Math.sin(1 / h), 0.1, 0, undefined],
    ['always 5', () => 5, 0.1, 5, undefined],
    ['the second change of x²', second((x) => x * x, 3), 0.1, 2, undefined],
    ['the second change of sin', second(Math.sin, 1), 0.01, -Math.sin(1), '−sin 1']
  ])('%s', (_, f, from, limit, hint) => {
    const found = shrink(f, from, 'h');
    expect(found.limit).toBeCloseTo(limit, 8);
    expect(found.hint?.text).toBe(hint);
  });

  test.each<[string, Curve]>([
    ['1/h', (h) => 1 / h],
    ['ln h', Math.log],
    ['sin(1/h)', (h) => Math.sin(1 / h)],
    ['something that is never defined', () => NaN]
  ])('%s goes nowhere, and no limit is named', (_, f) => {
    const found = shrink(f, 0.1, 'h');
    expect(found.limit).toBeUndefined();
    expect(found.hint).toBeUndefined();
  });

  test('what changes course late is followed to where it really goes', () => {
    // 1, 1, 1, and only below a hundred-thousandth does it drop
    expect(shrink((h) => Math.tanh(1e5 * h), 0.1, 'h').limit).toBeCloseTo(0, 9);
    // 1 000 001 at first, and in the end still 1
    expect(shrink((h) => 1 + 1e8 * h * h, 0.1, 'h').limit).toBeCloseTo(1, 9);
  });

  test('the size on the page is always the first row, defined or not', () => {
    const found = shrink((h) => (h > 0.05 ? NaN : 1 + h), 0.1, 'h');
    expect(found.rows[0]).toEqual({ nudge: 0.1, value: NaN });
    expect(found.rows[1]).toEqual({ nudge: 0.01, value: 1.01 });
    expect(found.limit).toBe(1);
  });

  test('from zero there is nowhere to go', () => {
    expect(shrink((h) => 3 + h, 0, 'h')).toEqual({ name: 'h', rows: [{ nudge: 0, value: 3 }] });
  });
});
