import { describe, expect, it } from 'vitest';
import { complex } from '../../../src/lib/math/value';
import {
  binom,
  cgamma,
  choose,
  czeta,
  erf,
  erfc,
  factorial,
  gamma,
  gauss,
  gausscdf,
  gcd,
  isPrime,
  lcm,
  lnGamma,
  poisson,
  sinPi,
  whole,
  zeta
} from '../../../src/lib/math/num/special';
import { cmul } from '../../../src/lib/math/num/complex';
import { near, nearComplex } from './helpers';

// Expected values were computed to 50 digits with decimal arithmetic, outside this project.

describe('gamma', () => {
  it.each([
    [0.5, 1.772453850905516],
    [0.1, 9.513507698668732],
    [1.5, 0.886226925452758],
    [2.5, 1.329340388179137],
    [3.7, 4.1706517837966034],
    [7.3, 1271.4236336639093],
    [20.5, 540624298233507504.47],
    [1.4616321449683623, 0.8856031944108887]
  ])('Γ(%f)', (x, y) => near(gamma(x), y, 4e-15));

  it('stays accurate until it overflows', () => {
    near(gamma(100.25), 2.948466281838769970e156, 3e-14);
    near(gamma(170.5), 5.562092414559999610e305, 6e-14);
    expect(gamma(172)).toBe(Infinity);
    expect(gamma(171.9)).toBe(Infinity);
  });

  it('is exact at whole numbers and undefined at the poles', () => {
    expect([1, 2, 5, 11].map(gamma)).toEqual([1, 1, 24, 3628800]);
    expect(factorial(20)).toBe(2432902008176640000);
    expect(factorial(170)).toBe(7.257415615307999e306);
    expect(factorial(0)).toBe(1);
    for (const x of [0, -1, -2, -30]) expect(gamma(x)).toBeNaN();
    expect(factorial(-1)).toBeNaN();
    expect(gamma(NaN)).toBeNaN();
  });

  it('mirrors to the left', () => {
    near(gamma(-0.5), -2 * Math.sqrt(Math.PI), 1e-15);
    near(gamma(-1.5), (4 / 3) * Math.sqrt(Math.PI), 2e-15);
    near(gamma(-200.5), 0);
  });

  it.each([
    [0.001, 6.907178885383853],
    [0.3, 1.0957979948180756],
    [1.2, -0.08537409000331585],
    [5.5, 3.9578139676187163],
    [15.1, 25.458999750992664],
    [123.4, 469.33609744219056],
    [5000.5, 37586.88488728106],
    [1e6, 12815504.569147611]
  ])('ln Γ(%f)', (x, y) => near(lnGamma(x), y, 1e-14));

  it('takes complex numbers', () => {
    // |Γ(1 + i)|² = π / sinh π, and Γ(z + 1) = z Γ(z) everywhere
    const g = cgamma(complex(1, 1));
    near(g.re * g.re + g.im * g.im, Math.PI / Math.sinh(Math.PI), 1e-14);
    for (const z of [complex(0.3, 2), complex(-2.4, 0.7), complex(5, -9), complex(0.5, 30)]) {
      const next = cgamma(complex(z.re + 1, z.im));
      const byHand = cmul(z, cgamma(z));
      nearComplex(next, byHand.re, byHand.im, 1e-12);
    }
  });
});

describe('the bell curve', () => {
  it.each([
    [0.001, 0.0011283787909692364],
    [0.1, 0.1124629160182849],
    [0.5, 0.5204998778130465],
    [1, 0.8427007929497149],
    [1.99, 0.9951114131996169972],
    [2, 0.9953222650189527],
    [3, 0.9999779095030014],
    [5, 0.9999999999984626]
  ])('erf(%f)', (x, y) => {
    near(erf(x), y, 4e-16);
    near(erf(-x), -y, 4e-16);
  });

  it.each([
    [0.5, 0.4795001221869535],
    [0.99, 0.1614919304446302],
    [1, 0.15729920705028513],
    [1.5, 0.03389485352468927],
    [2, 0.004677734981047266],
    [3, 2.2090496998585441e-5],
    [5, 1.5374597944280349e-12],
    [8, 1.12242971729829264e-29]
  ])('erfc(%f)', (x, y) => near(erfc(x), y, 5e-15));

  it('gauss and gausscdf', () => {
    near(gauss(0), 1 / Math.sqrt(2 * Math.PI), 4e-16);
    near(gauss(7, 5, 2), gauss(1) / 2, 1e-15);
    near(gausscdf(0), 0.5, 1e-16);
    near(gausscdf(1.959963984540054), 0.975, 1e-15);
    near(gausscdf(-10), 7.61985302416052606597e-24, 1e-13);
    expect(gauss(1, 0, 0)).toBeNaN();
    expect(gauss(1, 0, -1)).toBeNaN();
  });
});

describe('whole numbers', () => {
  it('forgives rounding but nothing more', () => {
    expect(whole(2.9999999999999996)).toBe(3);
    expect(whole(2.9999)).toBeNaN();
    expect(whole(Infinity)).toBeNaN();
  });

  it('gcd and lcm', () => {
    expect(gcd(12, 18)).toBe(6);
    expect(gcd(-12, 18)).toBe(6);
    expect(gcd(0, 5)).toBe(5);
    expect(gcd(0, 0)).toBe(0);
    expect(gcd(2.5, 5)).toBeNaN();
    expect(lcm(4, 6)).toBe(12);
    expect(lcm(0, 6)).toBe(0);
    expect(gcd(Infinity, 2)).toBeNaN();
  });

  it('finds all primes', () => {
    const sieve = new Uint8Array(20000).fill(1);
    sieve[0] = sieve[1] = 0;
    for (let i = 2; i * i < sieve.length; i++) {
      if (sieve[i]) for (let j = i * i; j < sieve.length; j += i) sieve[j] = 0;
    }
    for (let n = 0; n < sieve.length; n++) expect(isPrime(n), String(n)).toBe(sieve[n] === 1);
    expect(isPrime(9999991)).toBe(true);
    expect(isPrime(10000019)).toBe(true);
    expect(isPrime(2147483647)).toBe(true);
    expect(isPrime(9007199254740881)).toBe(true);
    // strong pseudoprimes to several bases, and a Carmichael number
    expect(isPrime(3215031751)).toBe(false);
    expect(isPrime(3474749660383)).toBe(false);
    expect(isPrime(561)).toBe(false);
    expect(isPrime(-7)).toBe(false);
    expect(isPrime(2.5)).toBe(false);
    expect(isPrime(NaN)).toBe(false);
  });

  it('choose', () => {
    expect(choose(5, 2)).toBe(10);
    expect(choose(5, 0)).toBe(1);
    expect(choose(5, 7)).toBe(0);
    expect(choose(5, -1)).toBe(0);
    expect(choose(52, 5)).toBe(2598960);
    expect(choose(100, 98)).toBe(4950);
    expect(choose(-2, 3)).toBe(-4);
    near(choose(0.5, 2), -0.125, 1e-15);
    near(choose(1000, 500), 2.7028824094543655e299, 1e-13);
    // Pascal's rule, for as long as the numbers are exact
    for (let n = 1; n < 55; n++) {
      for (let k = 1; k <= n; k++) {
        expect(choose(n, k)).toBe(choose(n - 1, k - 1) + choose(n - 1, k));
      }
    }
    // smooth between the whole numbers
    near(choose(5, 2.5), gamma(6) / (gamma(3.5) * gamma(3.5)), 1e-14);
  });

  it('chances add up to 1', () => {
    for (const [n, p] of [
      [10, 0.5],
      [40, 0.01],
      [400, 0.3]
    ]) {
      let total = 0;
      for (let k = 0; k <= n; k++) total += binom(k, n, p);
      near(total, 1, 1e-11);
    }
    for (const m of [0.5, 4, 90, 300]) {
      let total = 0;
      for (let k = 0; k < 1000; k++) total += poisson(k, m);
      near(total, 1, 1e-11);
    }
    expect(binom(0, 5, 0)).toBe(1);
    expect(binom(5, 5, 1)).toBe(1);
    expect(binom(2.5, 5, 0.5)).toBe(0);
    expect(binom(1, 5, 1.5)).toBeNaN();
    expect(poisson(3, -1)).toBeNaN();
    near(binom(3, 10, 0.5), 120 / 1024, 1e-15);
  });
});

describe('zeta', () => {
  it.each([
    [0, -0.5],
    [0.5, -1.4603545088095868],
    [0.99, -99.42351297772819],
    [1.01, 100.5779433384969],
    [1.5, 2.6123753486854883],
    [2, Math.PI ** 2 / 6],
    [3, 1.2020569031595943],
    [4, Math.PI ** 4 / 90],
    [10, 1.0009945751278181],
    [25.5, 1.0000000210741061],
    [-1, -1 / 12],
    [-3, 1 / 120],
    [-9, -1 / 132]
  ])('ζ(%f)', (s, y) => near(zeta(s), y, 5e-14));

  it('has its special points', () => {
    expect(zeta(1)).toBe(Infinity);
    expect([-2, -4, -100].map(zeta)).toEqual([0, 0, 0]);
    expect(zeta(100)).toBe(1);
  });

  it.each([
    [0.5, 39.5, 1.5519078058227866, -0.7664401489655095],
    [0.5, 3, 0.5327366709742328, -0.07889651342583338],
    [0.2, 25, -0.46563526057476184, -0.20693608032713776],
    [1, 9.064720283654388, 1.346579542836317, 0.10988313679626964],
    [2, 1, 1.1503557032549028, -0.4375308659196079],
    [3, -30, 0.9365853681541058, 0.13591719880903086],
    [-1.5, 10, 2.9131935600100727, 0.3075260758125608],
    [-4, 39, 3556.0145286721267, 1034.6656496700455],
    [-0.5, 0.001, -0.20788592686289775, -0.0003608541410413539],
    [-7.5, -20, 8899.575240699667, 9367.112526573217],
    [0, 12, 1.1051958965330595, -1.0569441235130588]
  ])('ζ(%f + %fi)', (re, im, x, y) => nearComplex(czeta(complex(re, im)), x, y, 2e-13));

  it('is zero on the critical line where Riemann said', () => {
    for (const t of [14.134725141734694, 21.022039638771555, 25.01085758014569, 37.586178158825671]) {
      const z = czeta(complex(0.5, t));
      expect(Math.hypot(z.re, z.im)).toBeLessThan(1e-13);
    }
  });

  it('far up the line both formulas still agree', () => {
    // crossing Re s = 0 switches formula: the values have to join
    for (const t of [5, 60, 400, 900]) {
      const a = czeta(complex(1e-9, t));
      const b = czeta(complex(-1e-9, t));
      nearComplex(b, a.re, a.im, 1e-7);
    }
  });
});

it('sinPi is exact at whole and half numbers', () => {
  expect([0, 1, -1, 7, 1e15].map(sinPi)).toEqual([0, 0, 0, 0, 0]);
  expect([0.5, 1.5, -0.5, -1.5, 100.5].map(sinPi)).toEqual([1, -1, -1, 1, 1]);
});
