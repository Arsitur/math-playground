import { describe as suite, expect, test } from 'vitest';
import { real } from '../../../src/lib/math/num/builtins';
import { integral, product, roughly, series } from '../../../src/lib/math/num/calculus';
import { chose } from '../../../src/lib/math/num/choices';
import { near } from './helpers';

type Fn = (n: number) => number;

const oo = Infinity;
const { PI, exp, sin, cos, expm1, tanh } = Math;
/** Σ sin(n²x)/n², from twenty million terms. */
const RIEMANN = [
  [0.5, 0.620149855801],
  [1, 0.626745126796],
  [2.2, 0.995379662317]
];
const alternating = (n: number) => (n % 2 ? -1 : 1);
const from1 = (term: Fn) => series(term, 1, oo);

/** ζ(p) without its first a terms (Euler, Maclaurin). */
function zeta(p: number, a: number): number {
  let sum = 0;
  for (let k = 1; k <= 50; k++) sum += (a + k) ** -p;
  const b = a + 51;
  return sum + b ** (1 - p) / (p - 1) + b ** -p / 2 + (p * b ** (-p - 1)) / 12 - (p * (p + 1) * (p + 2) * b ** (-p - 3)) / 720;
}

suite('endless sums that only begin to end far away', () => {
  type Row = [name: string, term: (s: number) => Fn, sum: (s: number) => number, sizes: number[]];
  const rows: Row[] = [
    ['e^(-n/s)', (s) => (n) => exp(-n / s), (s) => 1 / expm1(1 / s), [0.1, 1, 30, 1e3, 1e5, 1e9]],
    ['n e^(-n/s)', (s) => (n) => n * exp(-n / s), (s) => exp(1 / s) / expm1(1 / s) ** 2, [0.1, 1, 30, 1e3, 1e5, 1e9]],
    ['1/(n²+s²)', (s) => (n) => 1 / (n * n + s * s), (s) => (PI / tanh(PI * s) - 1 / s) / (2 * s), [1, 30, 1e3, 1e5, 1e9]],
    ['1/(n+s)²', (s) => (n) => (n + s) ** -2, (s) => zeta(2, s), [0, 1, 30, 1e3, 1e5, 1e9]],
    ['sin(n/s)/n', (s) => (n) => sin(n / s) / n, (s) => (PI - 1 / s) / 2, [0.3, 1, 30, 1e3, 1e5, 1e9]],
    ['cos(n/s)/n²', (s) => (n) => cos(n / s) / n ** 2, (s) => PI ** 2 / 6 - PI / (2 * s) + 1 / (4 * s * s), [1, 30, 1e3, 1e5, 1e9]],
    ['1/n^(1+1/s)', (s) => (n) => n ** (-1 - 1 / s), (s) => zeta(1 + 1 / s, 0), [1, 10, 100, 1e3, 1e5]],
    ['(-1)ⁿ e^(-n/s)', (s) => (n) => alternating(n) * exp(-n / s), (s) => -1 / (exp(1 / s) + 1), [0.1, 1, 30, 1e3, 1e5, 1e9]],
    // waves that grow for a long time before they fade away
    ['(-1)ⁿ n e^(-n/s)', (s) => (n) => alternating(n) * n * exp(-n / s), (s) => -1 / (4 * Math.cosh(1 / (2 * s)) ** 2), [0.1, 1, 30, 1e3, 1e5, 1e9]],
    ['(-1)ⁿ sin(n/s)/n', (s) => (n) => (alternating(n) * sin(n / s)) / n, (s) => -1 / (2 * s), [1, 30, 1e3, 1e5, 1e8]]
  ];
  test.each(rows)('%s', (name, term, sum, sizes) => {
    for (const s of sizes) near(from1(term(s)), sum(s), 2e-9, `${name} for ${s}`);
  });

  test('next to a full turn, where sin(nx) looks like a wave that is long', () => {
    for (const e of [0.3, 1e-2, 1e-3, 1e-5, 1e-8]) {
      for (const x of [2 * PI + e, 2 * PI - e, 6 * PI + e]) {
        const off = Math.abs(x - 2 * PI * Math.round(x / (2 * PI)));
        near(from1((n) => cos(n * x) / n ** 2), PI ** 2 / 6 - (PI * off) / 2 + off ** 2 / 4, 1e-10, `cos at ${x}`);
      }
    }
    for (const e of [0.3, 1e-2, 1e-3]) {
      near(from1((n) => sin(n * (2 * PI + e)) / n), (PI - e) / 2, 1e-10, `sin ${e} above 2π`);
      near(from1((n) => sin(n * (2 * PI - e)) / n), (e - PI) / 2, 1e-10, `sin ${e} below 2π`);
    }
  });

  test('or have a pole on the way', () => {
    for (const s of [0.3, 5.3, 50.4, 100.45]) {
      near(from1((n) => (2 * s) / (s * s - n * n)), PI / Math.tan(PI * s) - 1 / s, 1e-9, `${s}`);
    }
    for (const s of [100.45, 1000.3, 3160.472, 10000.3, 1e6 + 0.3]) {
      for (const sign of [() => 1, alternating]) {
        let sum: number | undefined;
        const real = PI / (sign === alternating ? sin(PI * s) : Math.tan(PI * s)) - 1 / s;
        try {
          sum = from1((n) => (sign(n) * 2 * s) / (s * s - n * n));
        } catch {
          // that is all right, a number that is wrong is not
        }
        if (sum !== undefined) near(sum, real, 1e-9, `${s}`);
      }
    }
  });

  test('the area under a power just below 1/x', () => {
    for (const e of [0.1, 1e-2, 1e-3, 1e-5, 1e-7]) {
      for (const a of [1, 123, 1019]) {
        near(integral((x) => x ** (-1 - e), a, oo), a ** -e / e, 1e-9, `from ${a}, ${e} below`);
      }
    }
    expect(integral((x) => 1 / x, 1, oo)).toBe(oo);
  });
});

suite('endless sums that go another way later', () => {
  test('when there is something to add until then', () => {
    // counted with every term
    near(from1((n) => (chose(n < 1000, n - 1000) ? 1 : 0)), 999);
    near(from1((n) => (chose(n < 1000, n - 1000) ? 1 / n : 0)), 7.484470860550345);
    near(from1((n) => (chose(n < 1000, n - 1000) ? 1 : 1 / n ** 2)), 999 + zeta(2, 999));
    near(from1((n) => real.relu(1000.5 - n)), 500000);
    near(from1((n) => real.abs(n - 26.3) * exp(-n / 9)), 151.59677595968887, 1e-10);
    near(from1((n) => (chose(n < 549, n - 549) ? 1 : 0.5) / n ** 2), zeta(2, 0) - zeta(2, 548) / 2);
    near(from1((n) => (1 + real.floor(n / 3) % 2) / 2 ** n), 11 / 9);
  });

  test('or nobody can tell', () => {
    const slowly = 'too slowly to tell';
    expect(() => from1((n) => (chose(n < 1e8, n - 1e8) ? 1 : 0))).toThrow(slowly);
    expect(() => from1((n) => (chose(n < 1e8, n - 1e8) ? 1 / n ** 2 : 1))).toThrow(slowly);
    expect(() => from1((n) => (n - 1e6 - 0.5) ** -2)).toThrow(slowly);
  });
});

suite('endless sums without a pattern', () => {
  const parts = new Uint8Array(2 ** 21 + 1);
  for (let k = 2; k * k < parts.length; k++) {
    if (!parts[k]) for (let n = k * k; n < parts.length; n += k) parts[n] = 1;
  }
  const isPrime = (n: number) => n > 1 && !parts[n];

  test('are added until the rest hardly counts', () => {
    near(from1((n) => (isPrime(n) ? 1 / n ** 2 : 0)), 0.4522474200410655, 1e-7);
    // 1/p goes on for ever, but nobody sees that
    expect(() => from1((n) => (isPrime(n) ? 1 / n : 0))).toThrow('too slowly to tell');
  });

  test('sin(n²x)/n², where one shows every now and then', () => {
    for (const [x, sum] of RIEMANN) near(from1((n) => sin(n * n * x) / n ** 2), sum, 2e-6, `at ${x}`);
    for (const [x, sum] of RIEMANN) {
      const drawn = roughly(() => from1((n) => sin(n * n * x) / n ** 2));
      expect(Math.abs(drawn - sum), `drawn at ${x}`).toBeLessThan(1e-3);
    }
  });
});

suite('endless products', () => {
  test('that settle', () => {
    near(product((n) => 1 + 1 / n ** 2, 1), Math.sinh(PI) / PI);
    near(product((n) => 1 - 1 / n ** 2, 2), 0.5);
    near(product((n) => (4 * n * n) / (4 * n * n - 1), 1), PI / 2);
    for (const x of [0.5, 3.7, 20.4]) near(product((n) => 1 - (x / n) ** 2, 1), sin(PI * x) / (PI * x), 1e-9, `sin at ${x}`);
    for (const x of [0.5, 3.7, 40]) near(product((n) => cos(x / 2 ** n), 1), sin(x) / x, 1e-11, `cos at ${x}`);
    near(product((n) => 1 + (n / 1e6) * exp(-n / 1e3), 1), exp(series((n) => Math.log1p((n / 1e6) * exp(-n / 1e3)), 1, oo)), 1e-9);
    expect(product((n) => (chose(n < 5, n - 5) ? n : 1), 1)).toBe(24);
    expect(product((n) => (chose(n < 4, n - 4) ? -1 : 1), 1)).toBe(-1);
  });

  test('that do not, or end in 0', () => {
    expect(product((n) => 1 + 1 / n, 1)).toBe(oo);
    expect(product((n) => n, 1)).toBe(oo);
    expect(product((n) => 1 - 1 / n, 2)).toBe(0);
    expect(product((n) => 1 / n, 1)).toBe(0);
    expect(product((n) => n - 3, 1)).toBe(0);
    expect(product((n) => -1 - 1 / n ** 2, 1)).toBeNaN();
    expect(product(() => -1, 1)).toBeNaN();
    expect(product((n) => -n, 1)).toBeNaN();
    expect(product(() => -0.5, 1)).toBe(0);
  });
});
