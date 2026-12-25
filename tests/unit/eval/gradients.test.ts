import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { isMatrix, isVector, type Value } from '../../../src/lib/math/value';
import { Sheet } from './sheet';

/** Slopes with respect to a whole arrow or a whole matrix: what learning is made of. */

const numbersIn = (value: Value | undefined): number[] =>
  value !== undefined && isVector(value) ? [...value.v] : value !== undefined && isMatrix(value) ? [...value.d] : [];

function expectNear(all: readonly number[], expected: readonly number[]): void {
  expect(all).toHaveLength(expected.length);
  all.forEach((x, k) => expect(Math.abs(x - expected[k])).toBeLessThan(1e-7 * Math.max(1, Math.abs(expected[k]))));
}

describe('a function of an arrow', () => {
  test('has as many slopes as the arrow has entries', () => {
    const sheet = new Sheet('w = (1, 2)', 'L(u) = u . u + 3 u_1', 'E = w . w + 3 w_1');
    for (const written of ['grad L(w)', '∂L/∂u(w)', '∂E/∂w', 'dE/dw']) {
      const part = sheet.part(written);
      expectNear(numbersIn(part.value), [5, 4]);
      expect(part.notes ?? []).toEqual([]);
    }
    expect(sheet.number('∂E/∂w_1')).toBe(5);
    expect(sheet.part('grad L(w) = 2w + (3, 0)').verdict?.is).toBe('true');
  });

  test('that gives an arrow has a table of them', () => {
    const sheet = new Sheet('F(v) = (v_1^2 v_2, 5 v_1 + sin(v_2), 3)', 'w = (1, 0)');
    const { value } = sheet.part('∂F/∂v(w)');
    expect(value).toMatchObject({ rows: 3, cols: 2 });
    expectNear(numbersIn(value), [0, 1, 5, 1, 0, 0]);
    expect(sheet.problem('grad F(w)')).toBe(
      'F gives a vector, and ∇ is for functions that give a number. ∂F/∂v says how it changes.'
    );
    sheet.write('G(x, y) = (x y, x + y)');
    expect(sheet.problem('grad G(1, 2)')).toBe(
      'G gives a vector, and ∇ is for functions that give a number. ∂G/∂x and ∂G/∂y say how it changes.'
    );
  });

  test('and of a number: all slopes in one arrow', () => {
    const sheet = new Sheet('N(w, b) = (w . (1, 2) + b)^2');
    expectNear(numbersIn(sheet.part('grad N((1, 1), 3)').value), [12, 24, 12]);
    // w may be an arrow, so (w, 2w) is not what the dot means
    expect(sheet.read('line0').parts[0].exact).toBeUndefined();
    expect(new Sheet('g(t) = t . (1, 2)').read('line0').parts[0].exact).toBe('\\left(t,2t\\right)');
  });

  test('how a chance of being right grows', () => {
    const sheet = new Sheet('s = (2.9, 2.1, 1.6, 0.9, -1)', 'L(u) = -ln(softmax(u)_1)');
    expect(sheet.part('grad L(s) = softmax(s) - onehot(1, 5)').verdict?.is).toBe('true');
  });
});

describe('a function of a matrix', () => {
  test('has slopes in the same shape', () => {
    const sheet = new Sheet('A = [1, 2; 3, 4]', 'g(M) = det(M)');
    expect(sheet.part('grad g(A)').value).toMatchObject({ rows: 2, cols: 2 });
    expectNear(numbersIn(sheet.part('grad g(A)').value), [4, -3, -2, 1]);
  });

  test('one layer learns: the error times what came in', async () => {
    const entry = fc.integer({ min: -9, max: 9 });
    const many = (n: number) => fc.array(entry, { minLength: n, maxLength: n });
    await fc.assert(
      fc.property(many(6), many(2), many(3), (w, x, y) => {
        const sheet = new Sheet(
          `W = [${w.slice(0, 2)}; ${w.slice(2, 4)}; ${w.slice(4)}]`,
          `x = (${x})`,
          `y = (${y})`,
          'L(M) = |M x - y|^2'
        );
        const error = y.map((goal, r) => w[2 * r] * x[0] + w[2 * r + 1] * x[1] - goal);
        expectNear(numbersIn(sheet.part('grad L(W)').value), error.flatMap((e) => x.map((input) => 2 * e * input)));
        expect(sheet.part('grad L(W) = 2 (W x - y) x^T').verdict?.is).toBe('true');
      }),
      { numRuns: 40 }
    );
  });
});

test('going downhill with a whole arrow gets to where the equations say', () => {
  const sheet = new Sheet(
    'X = [1, 2; 0, 1; 2, 2]',
    'Y = (1, 1, 2)',
    'E(w) = |X w - Y|^2',
    'w_0 = (0, 0)',
    'w_{n+1} = w_n - 0.05 grad E(w_n)'
  );
  expectNear(numbersIn(sheet.part('w_900').value), numbersIn(sheet.part('solve(X^T X, X^T Y)').value));
});
