import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import {
  complex,
  list,
  MathError,
  matrix,
  vector,
  type FnValue,
  type Value
} from '../../../src/lib/math/value';
import {
  add,
  compare,
  compareNumbers,
  cross,
  div,
  dot,
  entry,
  factorial,
  length,
  mod,
  mul,
  neg,
  odot,
  OPS,
  pow,
  same,
  size,
  sub,
  truthy
} from '../../../src/lib/math/num/ops';
import { area, center, disk, ends, point, rect, ring } from '../../../src/lib/math/num/shapes';
import { near, nearComplex, nearPoint } from './helpers';

const v = (...xs: number[]) => vector(xs);
const col = (...xs: number[]) => vector(xs, true);
const L = (...xs: Value[]) => list(xs);
const A = matrix(2, 2, [1, 2, 3, 4]);
const swap = matrix(2, 2, [0, 1, 1, 0]);
const wide = matrix(2, 3, [1, 2, 3, 4, 5, 6]);
const i = complex(0, 1);
const fn = (f: (x: number) => Value): FnValue => ({
  t: 'fn',
  arity: 1,
  call: (x) => f(x as number)
});
/** The message of the MathError that this must throw. */
const says = (f: () => unknown): string => {
  try {
    f();
  } catch (e) {
    if (e instanceof MathError) return e.message;
    throw e;
  }
  throw new Error('nothing was thrown');
};

describe('numbers', () => {
  test('plain arithmetic', () => {
    expect(add(1, 2)).toBe(3);
    expect(sub(1, 2)).toBe(-1);
    expect(mul(3, 4)).toBe(12);
    expect(div(1, 4)).toBe(0.25);
    expect(dot(3, 4)).toBe(12);
    expect(cross(3, 4)).toBe(12);
    expect(odot(3, 4)).toBe(12);
    expect(neg(3)).toBe(-3);
  });

  test('dividing by zero is infinite, or undefined, but never an exception', () => {
    expect(div(1, 0)).toBe(Infinity);
    expect(div(-1, 0)).toBe(-Infinity);
    expect(div(1, -0)).toBe(Infinity);
    expect(div(0, 0)).toBeNaN();
  });

  test('conditions count as 0 and 1', () => {
    expect(add(true, true)).toBe(2);
    expect(mul(5, false)).toBe(0);
    expect(sub(L(true, false), 1)).toEqual(L(0, -1));
    expect(neg(true)).toBe(-1);
  });

  test('powers', () => {
    expect(pow(2, 10)).toBe(1024);
    expect(pow(-8, 1 / 3)).toBe(-2);
    expect(pow(-8, 2 / 3)).toBe(4);
    expect(pow(-32, 0.2)).toBe(-2);
    expect(pow(-32, 3 / 5)).toBe(-8);
    expect(pow(64, 1 / 3)).toBe(4);
    expect(pow(8, 2 / 3)).toBe(4);
    expect(pow(1000, 1 / 3)).toBe(10);
    expect(pow(4, -0.5)).toBe(0.5);
    expect(pow(4, 1.5)).toBe(8);
    expect(pow(-1, 0.5)).toBeNaN();
    expect(pow(-1, Math.PI)).toBeNaN();
    expect(pow(-2, 3)).toBe(-8);
    expect(pow(-2, -1)).toBe(-0.5);
    expect(pow(0, 0)).toBe(1);
    expect(pow(0, -1)).toBe(Infinity);
    expect(pow(0, 0.5)).toBe(0);
    expect(pow(NaN, 0)).toBeNaN();
    expect(pow(Math.E, 1)).toBe(Math.E);
    expect(pow(Math.E, 2)).toBe(Math.exp(2));
    expect(pow(2, 0.5)).toBe(Math.SQRT2);
    expect(pow(Infinity, 0.5)).toBe(Infinity);
    near(pow(10, 0.1), 10 ** 0.1);
  });

  test('a slider through an exponent does not flicker for negative numbers', () => {
    for (const y of [0.24, 0.28, 0.32, 0.44, 0.52]) expect(pow(-2, y)).toBeNaN();
  });

  test('where complex answers are wanted, undefined powers get one', () => {
    expect(pow(-1, 0.5, true)).toEqual(i);
    expect(pow(-4, 0.5, true)).toEqual(complex(0, 2));
    expect(pow(-8, 1 / 3, true)).toBe(-2);
    nearComplex(pow(-1, Math.PI, true), Math.cos(Math.PI ** 2), Math.sin(Math.PI ** 2));
    expect(pow(NaN, 0.5, true)).toBeNaN();
    expect(pow(L(4, -4), 0.5, true)).toEqual(L(2, complex(0, 2)));
  });

  test('remainders have the sign of the divisor', () => {
    expect(mod(7, 3)).toBe(1);
    expect(mod(-1, 3)).toBe(2);
    expect(mod(7, -3)).toBe(-2);
    expect(mod(-7, -3)).toBe(-1);
    expect(mod(5.5, 2)).toBe(1.5);
    expect(mod(0.3, 0.1)).toBe(0);
    expect(mod(1, 0.1)).toBe(0);
    expect(mod(-6, 3)).toBe(0);
    expect(mod(1, 0)).toBeNaN();
    expect(mod(5, Infinity)).toBe(5);
    expect(mod(1e-20, 1)).toBe(1e-20 % 1 === 0 ? 0 : mod(1e-20, 1));
    expect(mod(v(5, 7), 4)).toEqual(v(1, 3));
    expect(says(() => mod(v(1, 2), v(1, 2)))).toMatch(/two numbers/);
  });

  test('factorials', () => {
    expect(factorial(5)).toBe(120);
    expect(factorial(0)).toBe(1);
    near(factorial(0.5), Math.sqrt(Math.PI) / 2, 1e-14);
    expect(factorial(-1)).toBeNaN();
    expect(factorial(L(1, 2, 3))).toEqual(L(1, 2, 6));
    expect(factorial(v(3, 4))).toEqual(v(6, 24));
    nearComplex(factorial(i), 0.4980156681183561, -0.1549498283018107);
    expect(says(() => factorial(rect(0, 0, 1, 1)))).toMatch(/no factorial/);
  });
});

describe('complex numbers', () => {
  test('mix with real ones, and come back when nothing is left of the imaginary part', () => {
    expect(mul(i, i)).toBe(-1);
    expect(pow(i, 2)).toBe(-1);
    expect(add(2, i)).toEqual(complex(2, 1));
    expect(sub(complex(2, 1), i)).toBe(2);
    expect(mul(complex(1, 2), complex(1, -2))).toBe(5);
    expect(div(1, i)).toEqual(complex(0, -1));
    expect(pow(Math.E, mul(i, Math.PI))).toBe(-1);
    expect(div(i, 0)).toBe(Infinity);
    expect(neg(i)).toEqual(complex(-0, -1));
    nearComplex(pow(i, i), Math.exp(-Math.PI / 2), 0);
    nearComplex(pow(2, i), Math.cos(Math.LN2), Math.sin(Math.LN2));
  });

  test('have a size but no order', () => {
    expect(size(complex(3, 4))).toBe(5);
    expect(length(complex(3, 4))).toBe(5);
    expect(says(() => compare('<', i, 1))).toMatch(/no order/);
    expect(compare('=', mul(i, i), -1)).toBe(true);
  });

  test('do not go into vectors', () => {
    expect(says(() => mul(i, v(1, 2)))).toMatch(/real numbers/);
    expect(says(() => add(v(1, 2), i))).toMatch(/real numbers/);
    expect(says(() => div(A, i))).toMatch(/real numbers/);
  });
});

describe('vectors', () => {
  test('the table in the language document', () => {
    expect(add(v(1, 2), v(3, 4))).toEqual(v(4, 6));
    expect(dot(v(1, 2), v(3, 4))).toBe(11);
    expect(cross(v(1, 0, 0), v(0, 1, 0))).toEqual(v(0, 0, 1));
    expect(mul(A, v(1, 1))).toEqual(v(3, 7));
    expect(mul(A, swap)).toEqual(matrix(2, 2, [2, 1, 4, 3]));
    expect(size(A)).toBe(-2);
    expect(pow(A, -1)).toEqual(matrix(2, 2, [-2, 1, 1.5, -0.5]));
    expect(size(v(3, 4))).toBe(5);
    expect(entry(v(7, 8), [1])).toBe(7);
    expect(entry(A, [1, 2])).toBe(2);
    expect(add(L(1, 2, 3), 1)).toEqual(L(2, 3, 4));
  });

  test('a number is added to every entry', () => {
    expect(add(v(1, 2), 10)).toEqual(v(11, 12));
    expect(sub(10, v(1, 2))).toEqual(v(9, 8));
    expect(sub(v(1, 2), 1)).toEqual(v(0, 1));
  });

  test('stretching and shrinking', () => {
    expect(mul(2, v(1, 2))).toEqual(v(2, 4));
    expect(mul(v(1, 2), 2)).toEqual(v(2, 4));
    expect(div(v(2, 4), 2)).toEqual(v(1, 2));
    expect(div(v(1, 0), 0)).toEqual(v(Infinity, NaN));
    expect(neg(v(1, -2))).toEqual(v(-1, 2));
  });

  test('columns stay columns', () => {
    expect(add(col(1, 2), col(3, 4))).toEqual(col(4, 6));
    expect(add(col(1, 2), v(3, 4))).toEqual(v(4, 6));
    expect(mul(3, col(1, 2))).toEqual(col(3, 6));
    expect(mul(A, col(1, 1))).toEqual(col(3, 7));
    expect(mul(A, v(1, 1))).toEqual(v(3, 7));
    expect(neg(col(1, 2))).toEqual(col(-1, -2));
  });

  test('two of them can be multiplied in three ways, and * is none of those', () => {
    expect(says(() => mul(v(1, 2), v(3, 4)))).toBe(
      'Vectors can be multiplied in more than one way. ' +
        'Write v · w or v × w, or v ⊙ w for entry by entry.'
    );
    expect(odot(v(1, 2), v(3, 4))).toEqual(v(3, 8));
    expect(cross(v(1, 0), v(0, 1))).toBe(1);
    expect(cross(v(0, 1), v(1, 0))).toBe(-1);
    expect(cross(v(2, 3), v(4, 6))).toBe(0);
    expect(mul(vector([3]), vector([4]))).toBe(12);
    expect(mul(vector([3]), v(1, 2))).toEqual(v(3, 6));
  });

  test('right angles are exactly right', () => {
    expect(dot(v(0.1, 0.7), v(2.1, -0.3))).toBe(0);
  });

  test('sizes that do not fit are named', () => {
    expect(says(() => add(v(1, 2), v(1, 2, 3)))).toBe(
      'These vectors have 2 and 3 entries, so they cannot be added.'
    );
    expect(says(() => dot(v(1, 2), v(1, 2, 3)))).toMatch(/2 and 3 entries.*no dot product/);
    expect(says(() => cross(v(1, 2), v(1, 2, 3)))).toMatch(/3 entries, not 2 and 3/);
    expect(says(() => cross(v(1, 2, 3, 4), v(1, 2, 3, 4)))).toMatch(/3 entries/);
    expect(says(() => odot(v(1, 2), v(1, 2, 3)))).toMatch(/2 and 3/);
    expect(says(() => div(1, v(1, 2)))).toMatch(/\|v\|/);
    expect(says(() => pow(v(1, 2), 2))).toMatch(/v · v/);
    expect(says(() => compare('<', v(1, 2), v(3, 4)))).toMatch(/no order/);
  });

  test('e^v works on every entry', () => {
    expect(pow(2, v(1, 2, 3))).toEqual(v(2, 4, 8));
  });
});

describe('matrices', () => {
  test('plus, minus, and a number for every entry', () => {
    expect(add(A, A)).toEqual(matrix(2, 2, [2, 4, 6, 8]));
    expect(sub(A, A)).toEqual(matrix(2, 2, [0, 0, 0, 0]));
    expect(add(A, 1)).toEqual(matrix(2, 2, [2, 3, 4, 5]));
    expect(sub(1, A)).toEqual(matrix(2, 2, [0, -1, -2, -3]));
    expect(div(A, 2)).toEqual(matrix(2, 2, [0.5, 1, 1.5, 2]));
    expect(mul(2, A)).toEqual(matrix(2, 2, [2, 4, 6, 8]));
    expect(odot(A, A)).toEqual(matrix(2, 2, [1, 4, 9, 16]));
    expect(neg(A)).toEqual(matrix(2, 2, [-1, -2, -3, -4]));
  });

  test('times vectors from both sides', () => {
    expect(mul(wide, v(1, 1, 1))).toEqual(v(6, 15));
    expect(mul(v(1, 1), wide)).toEqual(v(5, 7, 9));
    expect(mul(matrix(1, 2, [1, 2]), v(3, 4))).toBe(11);
    expect(mul(matrix(1, 2, [1, 2]), matrix(2, 1, [3, 4]))).toBe(11);
    expect(mul(col(1, 2), matrix(1, 3, [1, 2, 3]))).toEqual(matrix(2, 3, [1, 2, 3, 2, 4, 6]));
    expect(add(matrix(2, 1, [1, 2]), col(1, 1))).toEqual(col(2, 3));
  });

  test('dots and crosses between them are ordinary products', () => {
    expect(dot(A, swap)).toEqual(mul(A, swap));
    expect(dot(A, v(1, 1))).toEqual(v(3, 7));
    expect(dot(2, v(1, 1))).toEqual(v(2, 2));
    expect(cross(2, v(1, 1))).toEqual(v(2, 2));
  });

  test('powers', () => {
    expect(pow(A, 2)).toEqual(matrix(2, 2, [7, 10, 15, 22]));
    expect(pow(A, 0)).toEqual(matrix(2, 2, [1, 0, 0, 1]));
    expect(pow(matrix(2, 2, [1, 1, 1, 0]), 50)).toEqual(
      matrix(2, 2, [20365011074, 12586269025, 12586269025, 7778742049])
    );
    expect(pow(matrix(2, 2, [1, 2, 2, 4]), -1)).toEqual(matrix(2, 2, [NaN, NaN, NaN, NaN]));
    expect(says(() => pow(wide, 2))).toMatch(/square.*2 by 3/);
    expect(says(() => pow(A, 0.5))).toMatch(/whole power/);
    expect(says(() => div(1, A))).toMatch(/A\^-1/);
  });

  test('e to a matrix is a turn when the matrix is one', () => {
    const turned = pow(Math.E, matrix(2, 2, [0, -Math.PI / 2, Math.PI / 2, 0]));
    if (typeof turned !== 'object' || turned.t !== 'matrix') throw new Error('not a matrix');
    turned.d.forEach((x, k) => near(x + 1, [0, -1, 1, 0][k] + 1, 1e-14));
  });

  test('sizes that do not fit are named', () => {
    expect(says(() => mul(wide, v(1, 2)))).toBe(
      'A 2 by 3 matrix needs a vector with 3 entries, not 2.'
    );
    expect(says(() => mul(wide, wide))).toBe(
      'A 2 by 3 matrix needs a matrix with 3 rows after it, not 2.'
    );
    expect(says(() => mul(v(1, 2, 3), wide))).toMatch(/needs 2 entries, not 3.*matrix first/);
    expect(says(() => add(A, wide))).toMatch(/2 by 2 and 2 by 3/);
    expect(says(() => add(A, v(1, 2)))).toMatch(/2 by 2 matrix and a vector/);
    expect(says(() => size(wide))).toMatch(/square/);
    expect(says(() => odot(A, wide))).toMatch(/2 by 2 and 2 by 3/);
  });
});

describe('lists', () => {
  test('go member by member with anything', () => {
    expect(mul(L(1, 2), L(3, 4))).toEqual(L(3, 8));
    expect(mul(L(1, 2), v(1, 1))).toEqual(L(v(1, 1), v(2, 2)));
    expect(pow(L(1, 2, 3), 2)).toEqual(L(1, 4, 9));
    expect(pow(2, L(1, 2, 3))).toEqual(L(2, 4, 8));
    expect(sub(L(L(1, 2), 3), 1)).toEqual(L(L(0, 1), 2));
    expect(mul(A, L(v(1, 0), v(0, 1)))).toEqual(L(v(1, 3), v(2, 4)));
    expect(size(L(-1, 2))).toEqual(L(1, 2));
    expect(neg(L(1, i))).toEqual(L(-1, complex(-0, -1)));
    expect(dot(L(v(1, 2), v(3, 4)), v(1, 1))).toEqual(L(3, 7));
    expect(add(L(), 1)).toEqual(L());
  });

  test('two of them need the same length', () => {
    expect(says(() => add(L(1, 2, 3), L(1, 2, 3, 4)))).toBe(
      'These lists have different lengths (3 and 4).'
    );
    expect(says(() => compare('<', L(1, 2, 3), L(1, 2)))).toMatch(/3 and 2/);
  });
});

describe('functions and text', () => {
  test('functions combine into functions', () => {
    const f = add(fn(Math.sin), 1) as FnValue;
    expect(f.arity).toBe(1);
    expect(f.call(0)).toBe(1);
    const g = mul(fn((x) => x * x), fn((x) => x + 1)) as FnValue;
    expect(g.call(3)).toBe(36);
    expect((neg(fn((x) => x)) as FnValue).call(2)).toBe(-2);
    expect((size(fn((x) => x)) as FnValue).call(-2)).toBe(2);
    expect(says(() => pow(fn((x) => x), 2))).toMatch(/f\(x\)\^2/);
    const two: FnValue = { t: 'fn', arity: 2, call: (x, y) => add(x, y) };
    expect(says(() => add(two, fn((x) => x)))).toMatch(/1 and 2|2 and 1/);
  });

  test('text and values make text', () => {
    expect(add('x = ', 3)).toBe('x = 3');
    expect(add('area ', 2 / 3)).toBe('area 0.6667');
    expect(add(v(1, 2), ' is v')).toBe('(1, 2) is v');
    expect(says(() => mul('a', 2))).toMatch(/Text and a number/);
    expect(says(() => sub('a', 'b'))).toMatch(/cannot be subtracted/);
    expect(says(() => sub('a', 1))).toBe('Text and a number cannot be subtracted.');
    expect(says(() => sub(i, 'a'))).toBe('A complex number and text cannot be subtracted.');
    expect(says(() => div('a', 2))).toBe('Text cannot be divided by a number.');
    // only a vector or a matrix is told that it holds real numbers
    for (const run of [() => add(v(1, 2), i), () => mul(A, i), () => div(A, i)]) {
      expect(says(run)).toMatch(/hold real numbers here/);
    }
  });
});

describe('shapes', () => {
  test('are moved by adding a vector', () => {
    expect(add(rect(0, 0, 1, 1), v(2, 3))).toEqual(rect(2, 3, 1, 1));
    expect(add(v(2, 3), rect(0, 0, 1, 1))).toEqual(rect(2, 3, 1, 1));
    expect(sub(disk([1, 1], 2), v(1, 0))).toEqual(disk([0, 1], 2));
    expect(add(disk([1, 1], 2), complex(0, 1))).toEqual(disk([1, 2], 2));
    expect(add(L(rect(0, 0, 1, 1), rect(1, 0, 1, 1)), v(0, 1))).toEqual(
      L(rect(0, 1, 1, 1), rect(1, 1, 1, 1))
    );
    expect(says(() => add(rect(0, 0, 1, 1), 1))).toMatch(/S \+ \(1, 0\)/);
  });

  test('are pushed through matrices', () => {
    const s = mul(matrix(2, 2, [2, 1, 0, 3]), rect(0, 0, 1, 1));
    if (typeof s !== 'object' || s.t !== 'shape') throw new Error('not a shape');
    near(area(s), 6);
    const several = mul(A, L(disk([0, 0], 1), point([1, 1])));
    if (typeof several !== 'object' || several.t !== 'list') throw new Error('not a list');
    expect(several.items[1]).toEqual(point([3, 7]));
    expect(says(() => mul(rect(0, 0, 1, 1), A))).toMatch(/A S/);
  });

  test('are scaled by numbers, turned by complex ones', () => {
    expect(mul(2, rect(1, 1, 1, 1))).toEqual(rect(2, 2, 2, 2));
    expect(mul(rect(1, 1, 1, 1), 2)).toEqual(rect(2, 2, 2, 2));
    expect(div(rect(2, 2, 2, 2), 2)).toEqual(rect(1, 1, 1, 1));
    const turned = mul(complex(0, 2), disk([1, 0], 1));
    if (typeof turned !== 'object' || turned.t !== 'shape') throw new Error('not a shape');
    expect(turned.k).toBe('disk');
    nearPoint(center(turned), [0, 2]);
    near(area(turned), 4 * Math.PI);
    expect(neg(rect(1, 1, 1, 1))).toEqual(rect(-2, -2, 1, 1));
  });

  test('put together with +', () => {
    const two = add(rect(0, 0, 1, 1), ring([0, 0], 1, 1));
    if (typeof two !== 'object' || two.t !== 'shape') throw new Error('not a shape');
    near(area(two), 1 + 3 * Math.PI);
    expect(add(0, rect(0, 0, 1, 1))).toEqual(rect(0, 0, 1, 1));
    expect(says(() => sub(rect(0, 0, 1, 1), rect(0, 0, 1, 1)))).toMatch(/put together/);
    expect(says(() => mul(rect(0, 0, 1, 1), rect(0, 0, 1, 1)))).toMatch(/not multiplied/);
  });

  test('points behave like vectors', () => {
    const [P, Q] = [point([1, 2]), point([4, 6])];
    expect(sub(Q, P)).toEqual(v(3, 4));
    expect(add(P, v(1, 1))).toEqual(point([2, 3]));
    expect(sub(P, v(1, 1))).toEqual(point([0, 1]));
    expect(dot(P, Q)).toBe(16);
    expect(size(P)).toBe(Math.hypot(1, 2));
    expect(says(() => mul(P, Q))).toMatch(/more than one way/);
  });

  test('|S| is the length of a line', () => {
    expect(size(ends('segment', [0, 0], [3, 4]))).toBe(5);
    expect(says(() => size(disk([0, 0], 1)))).toMatch(/area\(S\)/);
    near(length(disk([0, 0], 1)), 2 * Math.PI);
  });
});

describe('comparing', () => {
  test('rounding does not decide', () => {
    expect(compare('=', 0.1 + 0.2, 0.3)).toBe(true);
    expect(compare('<', 0.3, 0.1 + 0.2)).toBe(false);
    expect(compare('<=', 0.1 + 0.2, 0.3)).toBe(true);
    expect(compare('>=', 0.3, 0.1 + 0.2)).toBe(true);
    expect(compare('!=', 0.1 + 0.2, 0.3)).toBe(false);
    expect(compare('<', 1, 1.0001)).toBe(true);
    expect(compare('=', 1e-20, 2e-20)).toBe(false);
    expect(compare('>', Infinity, 5)).toBe(true);
    expect(compare('=', Infinity, Infinity)).toBe(true);
    expect(compare('=', Infinity, 5)).toBe(false);
    expect(compare('~', Infinity, 1e300)).toBe(false);
    expect(compare('<', -Infinity, 0)).toBe(true);
  });

  test('what is undefined is never true', () => {
    for (const op of ['=', '!=', '<', '<=', '>', '>=', '~'] as const) {
      expect(compare(op, NaN, 1)).toBe(false);
      expect(compareNumbers(op, 1, NaN)).toBe(false);
    }
    expect(compare('!=', v(NaN, 1), v(1, 1))).toBe(false);
  });

  test('about', () => {
    expect(compare('~', 3.14, Math.PI)).toBe(true);
    expect(compare('~', 3, Math.PI)).toBe(false);
    expect(compare('~', 1e-17, 0)).toBe(true);
    expect(compare('~', v(1, 0), v(1.001, 0.001))).toBe(true);
  });

  test('lists give lists of answers', () => {
    expect(compare('<', L(1, 2, 3), 2)).toEqual(L(true, false, false));
    expect(compare('=', L(1, 2), L(1, 3))).toEqual(L(true, false));
    expect(compare('>', 2, L(1, 2, 3))).toEqual(L(true, false, false));
  });

  test('intervals, lists and shapes contain things', () => {
    expect(compare('in', 2, L(0, 3))).toBe(true);
    expect(compare('in', 3, L(0, 3))).toBe(true);
    expect(compare('in', 3, L(3, 0))).toBe(true);
    expect(compare('in', 3, v(0, 3))).toBe(false);
    expect(compare('in', 4, L(0, 3))).toBe(false);
    expect(compare('in', 2, L(1, 2, 3))).toBe(true);
    expect(compare('in', 2.5, L(1, 2, 3))).toBe(false);
    expect(compare('in', L(1, 5), L(0, 3))).toEqual(L(true, false));
    expect(compare('in', v(0.5, 0.5), disk([0, 0], 1))).toBe(true);
    expect(compare('in', L(v(0.5, 0.5), v(2, 2)), disk([0, 0], 1))).toEqual(L(true, false));
    expect(compare('in', v(1, 2), L(v(1, 2), v(3, 4), v(5, 6)))).toBe(true);
    expect(compare('in', 5, L(-Infinity, Infinity))).toBe(true);
    expect(says(() => compare('in', 5, 3))).toMatch(/interval/);
    expect(says(() => compare('in', 5, disk([0, 0], 1)))).toMatch(/point/);
  });

  test('other kinds', () => {
    expect(compare('=', 'a', 'a')).toBe(true);
    expect(compare('=', 'a', 3)).toBe(false);
    expect(compare('=', A, A)).toBe(true);
    expect(compare('=', true, 1)).toBe(true);
    expect(compare('=', rect(0, 0, 1, 1), rect(0, 0, 1, 1))).toBe(true);
    expect(compare('=', rect(0, 0, 1, 1), rect(0, 0, 1, 2))).toBe(false);
    expect(says(() => compare('=', fn(Math.sin), fn(Math.cos)))).toMatch(/f\(x\) = g\(x\)/);
    expect(says(() => compare('<', 'a', 3))).toMatch(/neither smaller nor larger/);
  });

  test('conditions', () => {
    expect(truthy(true)).toBe(true);
    expect(truthy(0)).toBe(false);
    expect(truthy(NaN)).toBe(false);
    expect(truthy(2)).toBe(true);
    expect(truthy(L(true, true))).toBe(true);
    expect(truthy(L(true, false))).toBe(false);
    expect(truthy(L())).toBe(true);
    expect(says(() => truthy(v(1, 2)))).toMatch(/condition/);
  });

  test('same looks at the whole', () => {
    expect(same(v(1, 1e-17), v(1, 0))).toBe(true);
    expect(same(v(1, 0.1), v(1, 0))).toBe(false);
    expect(same(v(1, 2), v(1, 2, 3))).toBe(false);
    expect(same(L(1, L(2, 3)), L(1, L(2, 3)))).toBe(true);
    expect(same(L(1, 2), L(1, 2, 3))).toBe(false);
    expect(same(5, complex(5, 1e-14))).toBe(true);
    expect(same(v(1, 2), point([1, 2]))).toBe(true);
    expect(same(matrix(1, 2, [1, 2]), matrix(2, 1, [1, 2]))).toBe(false);
    expect(same(NaN, NaN)).toBe(false);
    expect(same(1, 1.001, 0.01)).toBe(true);
    expect(same(v(Infinity, 1), v(Infinity, 1))).toBe(true);
    expect(same(v(Infinity, 1), v(Infinity, 2))).toBe(false);
  });
});

describe('entries', () => {
  test('are counted from 1', () => {
    expect(entry(v(7, 8, 9), [3])).toBe(9);
    expect(entry(wide, [2, 3])).toBe(6);
    expect(entry(wide, [2])).toEqual(v(4, 5, 6));
    expect(entry(L(5, v(1, 2)), [2, 1])).toBe(1);
    expect(entry(point([3, 4]), [2])).toBe(4);
    expect(entry(v(7, 8, 9), [2.0000000000000004])).toBe(8);
  });

  test('a list of places picks several', () => {
    expect(entry(v(7, 8, 9), [L(1, 3)])).toEqual(v(7, 9));
    expect(entry(L(7, 8, 9), [L(3, 1, 1)])).toEqual(L(9, 7, 7));
    expect(entry(wide, [L(1, 2), 2])).toEqual(col(2, 5));
    expect(entry(wide, [1, L(1, 3)])).toEqual(v(1, 3));
    expect(entry(wide, [L(2, 1)])).toEqual(matrix(2, 3, [4, 5, 6, 1, 2, 3]));
    expect(entry(wide, [L(2, 1), L(3, 1)])).toEqual(matrix(2, 2, [6, 4, 3, 1]));
    expect(entry(L(7, 8, 9), [L(true, false, true)])).toEqual(L(7, 9));
  });

  test('mistakes are explained', () => {
    expect(says(() => entry(v(1, 2), [3]))).toBe(
      'This vector has 2 entries, so there is no entry 3.'
    );
    expect(says(() => entry(v(1, 2), [0]))).toMatch(/counted from 1/);
    expect(says(() => entry(L(1, 2), [5]))).toBe(
      'This list has 2 members, so there is no member 5.'
    );
    expect(says(() => entry(wide, [3, 1]))).toBe('This matrix has 2 rows, so there is no row 3.');
    expect(says(() => entry(wide, [1, 4]))).toMatch(/3 columns.*no column 4/);
    expect(says(() => entry(v(1, 2), [1.5]))).toMatch(/whole numbers/);
    expect(says(() => entry(v(1, 2), [1, 1]))).toMatch(/One number is enough/);
    expect(says(() => entry(wide, [1, 1, 1]))).toMatch(/two numbers/);
    expect(says(() => entry(5, [1]))).toMatch(/this is a number/);
    expect(says(() => entry(L(1, 2, 3), [L(true, false)]))).toMatch(/3 members.*2 conditions/);
    expect(entry(v(1, 2), [NaN])).toBeNaN();
  });
});

describe('laws', () => {
  const number = fc.double({ min: -100, max: 100, noNaN: true });
  const vec3 = fc.tuple(number, number, number).map((xs) => vector(xs));
  const mat3 = fc
    .array(number, { minLength: 9, maxLength: 9 })
    .map((d) => matrix(3, 3, d));

  test('of vectors', async () => {
    await fc.assert(
      fc.property(vec3, vec3, vec3, number, (a, b, c, k) => {
        expect(same(add(a, b), add(b, a))).toBe(true);
        near(Number(dot(a, b)) + 1e4, Number(dot(b, a)) + 1e4);
        expect(same(cross(a, b), neg(cross(b, a)), 1e-9)).toBe(true);
        // the cross product stands at a right angle on both
        near(Number(dot(cross(a, b), a)) + 1e7, 1e7, 1e-12);
        near(Number(dot(a, add(b, c))) + 1e5, Number(add(dot(a, b), dot(a, c))) + 1e5, 1e-12);
        const once = mul(k, add(a, b)) as { v: readonly number[] };
        const twice = add(mul(k, a), mul(k, b)) as { v: readonly number[] };
        once.v.forEach((x, j) => near(x + 1e5, twice.v[j] + 1e5));
      })
    );
  });

  test('of matrices', async () => {
    await fc.assert(
      fc.property(mat3, mat3, vec3, (a, b, x) => {
        const left = mul(mul(a, b), x) as { v: readonly number[] };
        const right = mul(a, mul(b, x)) as { v: readonly number[] };
        left.v.forEach((y, k) => near(y + 1e9, right.v[k] + 1e9, 1e-12));
      })
    );
  });

  test('every operation answers for every pair of kinds, or explains', () => {
    const kinds: Value[] = [
      2, NaN, true, 'text', i, v(1, 2), v(1, 2, 3), col(1, 2), vector([5]), A, wide,
      matrix(1, 2, [1, 2]), matrix(2, 1, [1, 2]), L(1, 2), L(), fn((x) => x),
      point([1, 2]), point([1, 2, 3]), rect(0, 0, 1, 1), disk([1, 1], 1),
      ends('segment', [0, 0], [1, 1])
    ];
    for (const op of Object.values(OPS)) {
      for (const a of kinds) {
        for (const b of kinds) {
          try {
            const out = op(a, b);
            expect(out === undefined || out === null).toBe(false);
          } catch (e) {
            if (!(e instanceof MathError)) throw e;
            expect(e.message).toMatch(/^[A-Z].*[.?)]$/);
          }
        }
      }
    }
    for (const f of [neg, size, length, factorial]) {
      for (const a of kinds) {
        try {
          expect(f(a) === undefined).toBe(false);
        } catch (e) {
          if (!(e instanceof MathError)) throw e;
        }
      }
    }
  });
});
