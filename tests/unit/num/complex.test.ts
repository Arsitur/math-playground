import { describe, expect, it } from 'vitest';
import {
  cabs,
  cacos,
  cacosh,
  casin,
  casinh,
  catan,
  catanh,
  cdiv,
  cexp,
  ccos,
  ccosh,
  cln,
  cmul,
  cpow,
  cpowInt,
  csin,
  csinh,
  csqrt,
  ctan,
  ctanh,
  lower
} from '../../../src/lib/math/num/complex';
import { complex, type Complex } from '../../../src/lib/math/value';
import { dice, near, nearComplex } from './helpers';

const c = complex;
type F = (z: Complex) => Complex;

describe('inverse functions agree with C99 and Python, cuts included', () => {
  const rows: [string, F, Complex, number, number][] = [
    ['asin', casin, c(2, 0), 1.5707963267948966, 1.3169578969248166],
    ['asin', casin, c(-2, 0), -1.5707963267948966, 1.3169578969248166],
    ['asin', casin, c(-0.3, 0.7), -0.2457320061010797, 0.6703367429877897],
    ['acos', cacos, c(2, 0), 0, -1.3169578969248166],
    ['acos', cacos, c(-2, 0), Math.PI, -1.3169578969248166],
    ['acos', cacos, c(-3, -2), 2.5354548312024994, 1.9686379257930964],
    ['atan', catan, c(2, 1), 1.1780972450961724, 0.17328679513998632],
    ['atan', catan, c(-3, -2), -1.3389725222944935, -0.14694666622552977],
    ['asinh', casinh, c(2, 1), 1.5285709194809982, 0.4270785863924761],
    ['asinh', casinh, c(-3, -2), -1.9833870299165355, -0.5706527843210994],
    ['acosh', cacosh, c(-2, 0), 1.3169578969248166, Math.PI],
    ['acosh', cacosh, c(0.5, 0), 0, 1.0471975511965979],
    ['atanh', catanh, c(2, 0), 0.5493061443340549, 1.5707963267948966],
    ['atanh', catanh, c(-2, 0), -0.5493061443340549, 1.5707963267948966],
    ['atanh', catanh, c(-3, -2), -0.22907268296853878, -1.4099210495965755]
  ];
  it.each(rows)('%s %#', (_, f, z, re, im) => nearComplex(f(z), re, im, 2e-15));
});

describe('identities at random points', () => {
  const roll = dice(7);
  const points = Array.from({ length: 200 }, () => c(roll() * 6 - 3, roll() * 6 - 3));
  const undo: [string, F, F][] = [
    ['exp ln', cexp, cln],
    ['sin asin', csin, casin],
    ['cos acos', ccos, cacos],
    ['tan atan', ctan, catan],
    ['sinh asinh', csinh, casinh],
    ['cosh acosh', ccosh, cacosh],
    ['tanh atanh', ctanh, catanh]
  ];
  it.each(undo)('%s', (_, f, g) => {
    for (const z of points) nearComplex(f(g(z)), z.re, z.im, 2e-14);
  });

  it('sqrt squared, and always on the right side', () => {
    for (const z of points) {
      const r = csqrt(z);
      expect(r.re).toBeGreaterThanOrEqual(0);
      nearComplex(cmul(r, r), z.re, z.im, 1e-15);
    }
    expect(csqrt(c(-4, 0))).toEqual(c(0, 2));
  });

  it('division undoes multiplication, also for huge numbers', () => {
    for (const z of points) {
      const w = points[(points.indexOf(z) + 1) % points.length];
      nearComplex(cdiv(cmul(z, w), w), z.re, z.im, 1e-14);
    }
    nearComplex(cdiv(c(1e300, 1e300), c(1e300, 0)), 1, 1, 1e-15);
  });

  it('powers', () => {
    for (const z of points) {
      const cube = cmul(cmul(z, z), z);
      nearComplex(cpow(z, c(3, 0)), cube.re, cube.im, 1e-14);
      const root = cpow(z, c(1 / 3, 0));
      nearComplex(cpowInt(root, 3), z.re, z.im, 1e-14);
    }
  });
});

describe('what a person expects to see', () => {
  it('e^(iπ) is -1 and i² is -1', () => {
    expect(lower(cpow(c(Math.E, 0), c(0, Math.PI)))).toBe(-1);
    expect(lower(cexp(c(0, 2 * Math.PI)))).toBe(1);
    expect(lower(cexp(c(0, 200 * Math.PI)))).toBe(1);
    expect(lower(cpow(c(0, 1), c(2, 0)))).toBe(-1);
    expect(lower(cexp(c(0, Math.PI / 2)))).toEqual(c(0, 1));
    near(lower(cpow(c(0, 1), c(0, 1))), Math.exp(-Math.PI / 2), 1e-15);
  });

  it('division by zero, zero powers, overflow', () => {
    expect(lower(cdiv(c(1, 1), c(0, 0)))).toBe(Infinity);
    expect(lower(cdiv(c(0, 0), c(0, 0)))).toBeNaN();
    expect(lower(cpow(c(0, 0), c(0, 0)))).toBe(1);
    expect(lower(cpow(c(0, 0), c(2, 1)))).toBe(0);
    expect(lower(cpow(c(0, 0), c(0, 1)))).toBeNaN();
    expect(lower(cexp(c(1000, Math.PI)))).toBe(-Infinity);
    expect(lower(cexp(c(-1000, 5)))).toBe(0);
    nearComplex(ctan(c(1, 400)), 0, 1, 1e-15);
    near(cabs(cexp(c(0, 1e9))), 1, 1e-15);
  });
});
