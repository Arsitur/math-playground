import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { eigen } from '../../../src/lib/math/num/eigen';
import {
  det,
  dotOf,
  expm,
  identity,
  inverse,
  kernel,
  mapMatrix,
  matMul,
  matPow,
  matVec,
  rank,
  rref,
  solveMany,
  transpose
} from '../../../src/lib/math/num/linalg';
import { svd } from '../../../src/lib/math/num/svd';
import { matrix, type Matrix } from '../../../src/lib/math/value';
import { dice, near, nearPoint } from './helpers';

const M = (...rows: number[][]): Matrix => matrix(rows.length, rows[0].length, rows.flat());
const column = (...v: number[]): Matrix => matrix(v.length, 1, v);

function closeTo(a: Matrix, b: Matrix, tolerance = 1e-10): void {
  expect([a.rows, a.cols]).toEqual([b.rows, b.cols]);
  const size = Math.max(1, ...b.d.map(Math.abs));
  const worst = Math.max(...a.d.map((x, i) => Math.abs(x - b.d[i])));
  if (!(worst <= tolerance * size)) {
    throw new Error(`matrices differ by ${worst}\n${a.d.join(' ')}\n${b.d.join(' ')}`);
  }
}

function randomMatrix(rows: number, cols: number, roll: () => number): Matrix {
  return matrix(rows, cols, Array.from({ length: rows * cols }, () => roll() * 2 - 1));
}

const wholeEntries = (n: number, m = n) =>
  fc
    .array(fc.integer({ min: -9, max: 9 }), { minLength: n * m, maxLength: n * m })
    .map((d) => matrix(n, m, d));

describe('determinant', () => {
  it('known values', () => {
    expect(det(M([1, 2], [3, 4]))).toBe(-2);
    expect(det(M([2, 0, 1], [1, 3, 2], [1, 1, 1]))).toBe(0);
    expect(det(M([6, 1, 1], [4, -2, 5], [2, 8, 7]))).toBe(-306);
    expect(det(M([2, 0, 0, 0], [0, 3, 0, 0], [0, 0, 4, 0], [1, 1, 1, 5]))).toBe(120);
    expect(det(identity(5))).toBe(1);
    expect(det(M([5]))).toBe(5);
  });

  it('is exactly zero when it should be, also for decimals', () => {
    expect(det(M([0.1, 0.7], [0.3, 2.1]))).toBe(0);
    expect(det(M([0.1, 0.2, 0.3], [0.4, 0.5, 0.6], [0.7, 0.8, 0.9]))).toBe(0);
    expect(det(M([1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16]))).toBe(0);
    const third = mapMatrix(M([1, 2, 3, 4], [2, 4, 6, 8], [1, 0, 0, 1], [0, 1, 5, 1]), (x) => x / 3);
    expect(det(third)).toBe(0);
  });

  it('does not mistake a small matrix for a flat one', () => {
    expect(det(M([1e-20, 0], [0, 1]))).toBe(1e-20);
    expect(det(M([1e-9, 0, 0, 0], [0, 1e-9, 0, 0], [0, 0, 1e-9, 0], [0, 0, 0, 1e-9]))).toBeCloseTo(
      1e-36,
      45
    );
    near(det(mapMatrix(identity(4), (x) => x * 1e-7 * Math.PI)), (1e-7 * Math.PI) ** 4, 1e-13);
  });

  it('det(AB) = det A det B', async () => {
    for (const n of [2, 3, 4, 5]) {
      await fc.assert(
        fc.property(wholeEntries(n), wholeEntries(n), (a, b) => {
          expect(det(matMul(a, b))).toBe(det(a) * det(b) || 0);
        }),
        { numRuns: 60 }
      );
    }
    const roll = dice(3);
    for (const n of [4, 9, 30]) {
      const a = randomMatrix(n, n, roll);
      const b = randomMatrix(n, n, roll);
      near(det(matMul(a, b)), det(a) * det(b), 1e-9);
    }
  });

  it('is the same for the transpose', async () => {
    await fc.assert(
      fc.property(wholeEntries(4), (a) => {
        expect(det(transpose(a))).toBe(det(a));
      })
    );
  });
});

describe('inverse and equations', () => {
  it('known values', () => {
    expect(inverse(M([1, 2], [3, 4])).d).toEqual([-2, 1, 1.5, -0.5]);
    expect(inverse(M([2, 0, 0], [0, 4, 0], [0, 0, 5])).d).toEqual([0.5, 0, 0, 0, 0.25, 0, 0, 0, 0.2]);
    expect(matPow(M([1, 1], [0, 1]), 5).d).toEqual([1, 5, 0, 1]);
    expect(matPow(M([1, 1], [0, 1]), -3).d).toEqual([1, -3, 0, 1]);
    expect(matPow(M([7, 1], [2, 1]), 0)).toEqual(identity(2));
    expect(matPow(M([1, 1], [1, 0]), 30).d[1]).toBe(832040);
  });

  it('A A⁻¹ is exactly the identity for whole entries', async () => {
    for (const n of [2, 3, 4, 6]) {
      await fc.assert(
        fc.property(wholeEntries(n), (a) => {
          fc.pre(det(a) !== 0);
          closeTo(matMul(a, inverse(a)), identity(n), 1e-9);
        }),
        { numRuns: 60 }
      );
    }
  });

  it('a flat matrix has no inverse', () => {
    for (const a of [M([1, 2], [2, 4]), M([0]), M([1, 2, 3], [4, 5, 6], [7, 8, 9])]) {
      expect(inverse(a).d.every(Number.isNaN)).toBe(true);
    }
  });

  it('large random ones', () => {
    const roll = dice(11);
    for (const n of [20, 200]) {
      const a = randomMatrix(n, n, roll);
      closeTo(matMul(a, inverse(a)), identity(n), 1e-9);
      const x = Array.from({ length: n }, () => roll());
      const found = solveMany(a, column(...matVec(a, x)))!;
      closeTo(found, column(...x), 1e-8);
    }
  });

  it('solves what has exactly one solution', () => {
    expect(solveMany(M([1, 2], [3, 4]), column(5, 11))!.d).toEqual([1, 2]);
    expect(solveMany(M([1, 1], [2, 2]), column(2, 4))).toBeNull();
    expect(solveMany(M([1, 1], [2, 2]), column(2, 5))).toBeNull();
    // more equations than unknowns: fine when they agree
    expect(solveMany(M([1, 0], [0, 1], [1, 1]), column(2, 3, 5))!.d).toEqual([2, 3]);
    expect(solveMany(M([1, 0], [0, 1], [1, 1]), column(2, 3, 6))).toBeNull();
    const s = Math.SQRT2;
    closeTo(solveMany(M([s, 0], [0, s], [s, s]), column(2 * s, 3 * s, 5 * s))!, column(2, 3));
    expect(solveMany(M([s, 0], [0, s], [s, s]), column(2 * s, 3 * s, 5.001 * s))).toBeNull();
    expect(solveMany(M([1, 2, 3]), column(6))).toBeNull();
  });
});

describe('rows, rank and kernel', () => {
  it('known values', () => {
    expect(rref(M([1, 2, 3], [4, 5, 6], [7, 8, 9])).d).toEqual([1, 0, -1, 0, 1, 2, 0, 0, 0]);
    expect(rref(M([2, 4], [1, 2])).d).toEqual([1, 2, 0, 0]);
    expect(rank(M([1, 2, 3], [4, 5, 6], [7, 8, 9]))).toBe(2);
    expect(rank(M([0, 0], [0, 0]))).toBe(0);
    expect(rank(M([1e-20, 0], [0, 1]))).toBe(2);
    expect(kernel(M([1, 2], [2, 4]))).toEqual([[-2, 1]]);
    expect(kernel(identity(3))).toEqual([]);
    expect(kernel(M([0, 0], [0, 0]))).toEqual([
      [1, 0],
      [0, 1]
    ]);
    expect(kernel(M([0.1, 0.2], [0.3, 0.6]))).toEqual([[-2, 1]]);
  });

  it('rank + dimension of the kernel = columns, and the kernel goes to zero', async () => {
    const { PI } = Math;
    await fc.assert(
      fc.property(wholeEntries(3, 4), fc.boolean(), (a, messy) => {
        // times π: no longer short decimals, so this goes through floating point
        const b = messy ? mapMatrix(a, (x) => x * PI) : a;
        const basis = kernel(b);
        expect(rank(b) + basis.length).toBe(4);
        expect(rank(b)).toBe(rank(transpose(b)));
        for (const v of basis) nearPoint(matVec(b, v), [0, 0, 0], 1e-11);
      })
    );
  });

  it('finds the rank of a large product', () => {
    const roll = dice(5);
    for (const [n, r] of [
      [10, 3],
      [60, 20],
      [200, 100]
    ]) {
      const a = matMul(randomMatrix(n, r, roll), randomMatrix(r, n, roll));
      expect(rank(a)).toBe(r);
      expect(rank(randomMatrix(n, n, roll))).toBe(n);
    }
  });
});

describe('cancellation leaves nothing behind', () => {
  it('in sums of products', () => {
    expect(dotOf([0.1, 0.7], [2.1, -0.3])).toBe(0);
    expect(dotOf([1e-9, 0], [1e-9, 5])).toBe(1e-18);
    const a = M([1.1, 2.3], [0.7, 3.9]);
    expect(matMul(a, inverse(a)).d.filter((_, i) => i === 1 || i === 2)).toEqual([0, 0]);
  });
});

describe('e^A', () => {
  it('turns, shears and stretches', () => {
    expect(expm(M([0, -Math.PI], [Math.PI, 0])).d.map((x) => x.toFixed(13))).toEqual(
      ['-1.0000000000000', '0.0000000000000', '0.0000000000000', '-1.0000000000000']
    );
    expect(expm(M([0, 1], [0, 0])).d).toEqual([1, 1, 0, 1]);
    expect(expm(M([0, 0], [0, 0])).d).toEqual([1, 0, 0, 1]);
    closeTo(expm(M([1, 0], [0, -2])), M([Math.E, 0], [0, Math.exp(-2)]), 1e-15);
    const c = Math.cos(20);
    const s = Math.sin(20);
    closeTo(expm(M([0, -20], [20, 0])), M([c, -s], [s, c]), 1e-13);
  });

  it('det e^A = e^(trace A)', () => {
    const roll = dice(8);
    for (let k = 0; k < 20; k++) {
      const a = randomMatrix(3, 3, roll);
      near(det(expm(a)), Math.exp(a.d[0] + a.d[4] + a.d[8]), 1e-13);
    }
  });
});

// ---------------------------------------------------------------------------------------------

/** How far A v is from λ v, for the worst pair. */
function residual(a: Matrix): number {
  const { values, vectors } = eigen(a);
  const n = a.rows;
  let worst = 0;
  values.forEach((z, k) => {
    const v = vectors[k];
    near(Math.hypot(...v.flatMap((w) => [w.re, w.im])), 1, 1e-12, 'length of eigenvector');
    for (let i = 0; i < n; i++) {
      let re = -(z.re * v[i].re - z.im * v[i].im);
      let im = -(z.re * v[i].im + z.im * v[i].re);
      for (let j = 0; j < n; j++) {
        re += a.d[i * n + j] * v[j].re;
        im += a.d[i * n + j] * v[j].im;
      }
      worst = Math.max(worst, Math.hypot(re, im));
    }
  });
  return worst;
}

const values = (a: Matrix) => eigen(a).values.map((z) => (z.im === 0 ? z.re : [z.re, z.im]));
const vectors = (a: Matrix) =>
  eigen(a).vectors.map((v) => v.map((z) => Number(z.re.toFixed(12)) + 0));

describe('eigenvalues', () => {
  it('two by two, exactly', () => {
    expect(values(M([3, 1], [0, 2]))).toEqual([3, 2]);
    expect(values(M([2, 1], [1, 2]))).toEqual([3, 1]);
    expect(values(M([1, 2], [2, 4]))).toEqual([5, 0]);
    expect(values(M([1, 1], [0, 1]))).toEqual([1, 1]);
    expect(values(M([0, -1], [1, 0]))).toEqual([
      [0, 1],
      [0, -1]
    ]);
    expect(values(M([-3, 0], [0, 2]))).toEqual([-3, 2]);
    expect(values(M([0, 2], [2, 0]))).toEqual([2, -2]);
    expect(values(M([0.9, 0.2], [0.1, 0.8]))).toEqual([1, 0.7]);
    expect(values(M([0, 0], [0, 0]))).toEqual([0, 0]);
    expect(values(M([0, 1], [0, 0]))).toEqual([0, 0]);
    near(values(M([1, 1], [1, 0]))[0] as number, (1 + Math.sqrt(5)) / 2, 1e-16);
  });

  it('directions as in a textbook, with a sign that does not jump around', () => {
    const r = 0.707106781187;
    expect(vectors(M([3, 1], [0, 2]))).toEqual([
      [1, 0],
      [-r, r]
    ]);
    expect(vectors(M([2, 0], [0, 2]))).toEqual([
      [1, 0],
      [0, 1]
    ]);
    // a shear has one direction, given for both values
    expect(vectors(M([1, 1], [0, 1]))).toEqual([
      [1, 0],
      [1, 0]
    ]);
    // dragging the corner of a symmetric matrix through 0
    const before = vectors(M([2, -0.001], [-0.001, 1]));
    const after = vectors(M([2, 0.001], [0.001, 1]));
    before.forEach((v, k) => nearPoint(v, after[k], 0.01));
  });

  it('whole and repeated ones are exact in any size', () => {
    expect(values(M([2, 1, 0], [0, 2, 1], [0, 0, 2]))).toEqual([2, 2, 2]);
    expect(values(M([2, 1, 1], [1, 2, 1], [1, 1, 2]))).toEqual([4, 1, 1]);
    // defective at 4, eigenvalues 4, 4, 2, 1
    const jordan = M([5, 4, 2, 1], [0, 1, -1, -1], [-1, -1, 3, 0], [1, 1, -1, 2]);
    expect(values(jordan)).toEqual([4, 4, 2, 1]);
    expect(residual(jordan)).toBeLessThan(1e-14);
    const [a, b] = vectors(jordan);
    expect(a).toEqual(b);
    // two independent directions for the repeated 2
    const full = M([2, 0, 0], [1, 2, 1], [-1, 0, 1]);
    expect(values(full)).toEqual([2, 2, 1]);
    expect(vectors(full)[0]).not.toEqual(vectors(full)[1]);
    expect(residual(full)).toBeLessThan(1e-15);
  });

  it('a rotation in space keeps its axis, listed first', () => {
    const c = Math.cos(1);
    const s = Math.sin(1);
    const turn = M([c, -s, 0], [s, c, 0], [0, 0, 1]);
    const { values: v, vectors: w } = eigen(turn);
    near(v[0].re, 1, 1e-15);
    expect(v[0].im).toBe(0);
    nearPoint(w[0].map((z) => z.re), [0, 0, 1], 1e-14);
    near(v[1].re, c, 1e-14);
    near(v[1].im, s, 1e-14);
    near(v[2].im, -s, 1e-14);
    expect(residual(turn)).toBeLessThan(1e-14);
  });

  it('A v = λ v for random matrices, symmetric or not', () => {
    const roll = dice(21);
    for (const n of [2, 3, 4, 5, 8, 15, 40]) {
      for (let k = 0; k < 6; k++) {
        const a = randomMatrix(n, n, roll);
        expect(residual(a), `${n}×${n}`).toBeLessThan(1e-11 * n);
        const s = matrix(n, n, a.d.map((x, i) => x + a.d[(i % n) * n + Math.floor(i / n)]));
        expect(residual(s), `symmetric ${n}×${n}`).toBeLessThan(1e-13 * n);
      }
    }
  });

  it('sum is the trace, product the determinant', async () => {
    await fc.assert(
      fc.property(wholeEntries(4), (a) => {
        const { values: v } = eigen(a);
        const sum = v.reduce((s, z) => s + z.re, 0);
        near(sum, a.d[0] + a.d[5] + a.d[10] + a.d[15], 1e-10);
        let re = 1;
        let im = 0;
        for (const z of v) [re, im] = [re * z.re - im * z.im, re * z.im + im * z.re];
        expect(Math.abs(re - det(a))).toBeLessThan(1e-8 * Math.max(1, Math.abs(det(a))));
        expect(residual(a)).toBeLessThan(1e-9);
      }),
      { numRuns: 300 }
    );
  });

  it('is quick enough at 200 by 200', () => {
    const roll = dice(2);
    const a = randomMatrix(200, 200, roll);
    const s = matrix(200, 200, a.d.map((x, i) => x + a.d[(i % 200) * 200 + Math.floor(i / 200)]));
    const start = performance.now();
    expect(residual(a)).toBeLessThan(1e-9);
    const middle = performance.now();
    expect(residual(s)).toBeLessThan(1e-11);
    const end = performance.now();
    expect(middle - start).toBeLessThan(3000);
    expect(end - middle).toBeLessThan(3000);
  });

  it('undefined in, undefined out', () => {
    expect(values(M([NaN, 0], [0, 1]))).toEqual([NaN, NaN]);
  });
});

describe('singular values', () => {
  const diagonal = (s: readonly number[]): Matrix =>
    matrix(s.length, s.length, s.flatMap((x, i) => s.map((_, j) => (i === j ? x : 0))));

  function check(a: Matrix, tolerance = 1e-13): number[] {
    const { u, s, v } = svd(a);
    const k = Math.min(a.rows, a.cols);
    expect([u.rows, u.cols, s.length, v.rows, v.cols]).toEqual([a.rows, k, k, a.cols, k]);
    closeTo(matMul(transpose(u), u), identity(k), tolerance);
    closeTo(matMul(transpose(v), v), identity(k), tolerance);
    const size = Math.max(...a.d.map(Math.abs)) || 1;
    const again = matMul(matMul(u, diagonal(s)), transpose(v));
    closeTo(mapMatrix(again, (x) => x / size), mapMatrix(a, (x) => x / size), tolerance);
    expect(s).toEqual([...s].sort((p, q) => q - p));
    expect(Math.min(...s)).toBeGreaterThanOrEqual(0);
    return s;
  }

  it('turn, stretch, turn', () => {
    const s = check(M([3, 0], [4, 5]));
    near(s[0], Math.sqrt(45), 1e-15);
    near(s[1], Math.sqrt(5), 1e-15);
    expect(svd(M([0, -1], [1, 0]))).toEqual({ u: M([0, -1], [1, 0]), s: [1, 1], v: identity(2) });
  });

  it('what is flattened away is 0', () => {
    expect(check(M([1, 2], [2, 4]))[1]).toBe(0);
    expect(check(M([1, 2, 3], [4, 5, 6], [7, 8, 9]))[2]).toBe(0);
    expect(check(M([0, 0, 0], [0, 0, 0]))).toEqual([0, 0]);
  });

  it('of any shape and size', () => {
    const roll = dice(5);
    for (const [m, n] of [[1, 1], [1, 5], [5, 1], [2, 3], [3, 2], [4, 4], [6, 20], [20, 6], [30, 30]]) {
      for (const size of [1, 1e200, 1e-200]) check(mapMatrix(randomMatrix(m, n, roll), (x) => x * size));
    }
  });

  it('is quick enough at 100 by 100', () => {
    const start = performance.now();
    check(randomMatrix(100, 100, dice(8)), 1e-12);
    expect(performance.now() - start).toBeLessThan(3000);
  });

  it('undefined in, undefined out', () => {
    expect(svd(M([NaN, 0], [0, 1])).s).toEqual([NaN, NaN]);
  });
});
