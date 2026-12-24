import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { bin, call, neg, num, sym, type Node } from '../../../src/lib/math/ast';
import { antiderivative, differentiate, expand, same, simplify } from '../../../src/lib/math/cas';
import { points } from './check';
import { show } from './text';
import { valueAt, type Env } from './value';

/** The same trees every time, so that a failure can be looked at again. */
const RUNS = { seed: 20261223 };

const leaf: fc.Arbitrary<Node> = fc.oneof(
  { arbitrary: fc.constantFrom('x', 'x', 'x', 'a', 'b').map(sym), weight: 5 },
  { arbitrary: fc.integer({ min: 0, max: 9 }).map((n) => num(n)), weight: 4 },
  { arbitrary: fc.constantFrom(0.5, 0.1, 2.5).map((x) => num(x)), weight: 1 },
  { arbitrary: fc.constantFrom('pi', 'e').map(sym), weight: 1 }
);

const { tree } = fc.letrec<{ tree: Node }>((tie) => ({
  tree: fc.oneof(
    { maxDepth: 5, depthSize: 'large' },
    { arbitrary: leaf, weight: 1 },
    {
      arbitrary: fc
        .tuple(fc.constantFrom('+', '-', '*', '/'), tie('tree'), tie('tree'))
        .map(([op, a, b]) => bin(op as '+', a, b)),
      weight: 6
    },
    {
      arbitrary: fc
        .tuple(tie('tree'), fc.constantFrom(2, 3, 4, -1, -2))
        .map(([a, n]) => bin('^', a, num(n))),
      weight: 2
    },
    { arbitrary: tie('tree').map(neg), weight: 1 },
    {
      arbitrary: fc
        .tuple(
          fc.constantFrom('sqrt', 'sin', 'cos', 'tan', 'exp', 'ln', 'abs', 'arctan', 'tanh'),
          tie('tree')
        )
        .map(([f, a]) => call(f, a)),
      weight: 2
    }
  )
}));

/** The tree with every number and name in it moved by a hair, whole exponents aside. */
function shaken(n: Node, env: Env, next: () => number): Node {
  const go = (k: Node): Node => shaken(k, env, next);
  switch (n.k) {
    case 'num':
    case 'sym':
      return num(valueAt(n, env) * (1 + 1e-10 * (next() - 0.5)));
    case 'neg':
      return neg(go(n.a));
    case 'bin':
      return bin(n.op, go(n.a), n.op === '^' ? n.b : go(n.b));
    case 'call':
      return { ...n, args: n.args.map(go) };
    default:
      return n;
  }
}

/** Every step on the way has an ordinary value: no 1/0 that is divided away again, no e^(-9999). */
function isOrdinary(n: Node, env: Env): boolean {
  const x = valueAt(n, env);
  if (!Number.isFinite(x) || Math.abs(x) > 1e12 || (x !== 0 && Math.abs(x) < 1e-100)) return false;
  if (x === 0 && n.k === 'call' && n.f.k === 'sym' && n.f.name === 'exp') return false;
  if (n.k === 'bin') return isOrdinary(n.a, env) && isOrdinary(n.b, env);
  if (n.k === 'neg') return isOrdinary(n.a, env);
  return n.k !== 'call' || n.args.every((a) => isOrdinary(a, env));
}

/** Whether the value hangs on the last digits, the way that of `1/(sin^2 x + cos^2 x - 1)` does. */
function isShaky(n: Node, env: Env): boolean {
  const x = valueAt(n, env);
  let k = 0.3;
  const next = (): number => (k = (k * 7.13 + 0.37) % 1);
  return [1, 2, 3, 4].some(() => {
    const off = Math.abs(valueAt(shaken(n, env, next), env) - x);
    return !(off <= 1e-7 * Math.max(1, Math.abs(x)));
  });
}

/** The value, or nothing where rounding decides it: no simplification has to reproduce that. */
const steady = (n: Node, env: Env): number | null =>
  isOrdinary(n, env) && !isShaky(n, env) ? valueAt(n, env) : null;

const PLACES = points(['a', 'b', 'x'], false, 8);

function fail(before: Node, x: number, after: Node, y: number, env: Env): never {
  return expect.fail(`${show(before)} is ${x}, but ${show(after)} is ${y} at ${JSON.stringify(env)}`);
}

/** Where the first has a steady value, the second has the same. Says at how many places it has. */
function agree(before: Node, after: Node): number {
  let count = 0;
  for (const env of PLACES) {
    const x = steady(before, env);
    if (x === null) continue;
    const y = valueAt(after, env);
    const fits = Math.abs(x - y) <= 1e-6 * Math.max(1, Math.abs(x));
    // multiplied out, (a + x)^8 can be all rounding where a is close to -x
    if (!fits && (!Number.isFinite(y) || !isShaky(after, env))) fail(before, x, after, y, env);
    if (fits) count++;
  }
  return count;
}

/** The slope in x as it is measured, where the curve is tame enough all around to measure one. */
function measured(n: Node, env: Env): number | null {
  for (const h of [-0.02, 0, 0.02]) {
    const y = steady(n, { ...env, x: env.x + h });
    if (y === null || Math.abs(y) > 1e4) return null;
  }
  const slope = valueAt({ k: 'deriv', v: 'x', n: 1, body: n }, env);
  return Number.isNaN(slope) ? null : slope;
}

describe('for formulas nobody would think of', () => {
  test('simplify keeps the value, is done after one go, and never makes it longer', async () => {
    let compared = 0;
    const isRight = (n: Node): void => {
      const once = simplify(n);
      compared += agree(n, once);
      expect(show(simplify(once))).toBe(show(once));
      // counted in letters: what reads shorter may take a sign or two more
      expect(show(once).length).toBeLessThanOrEqual(1.1 * show(n).length + 4);
    };
    await fc.assert(fc.property(tree, isRight), { ...RUNS, numRuns: 800 });
    expect(compared).toBeGreaterThan(3000);
  }, 60_000);

  test('expand keeps the value', async () => {
    const isRight = (n: Node): void => void agree(n, expand(n));
    await fc.assert(fc.property(tree, isRight), { ...RUNS, numRuns: 500 });
  }, 60_000);

  test('the derivative is the slope', async () => {
    let compared = 0;
    const isSlope = (n: Node): void => {
      const slope = differentiate(n, 'x');
      for (const env of PLACES) {
        const x = measured(n, env);
        if (x === null) continue;
        const y = valueAt(slope, env);
        const size = Math.max(1, Math.abs(x), Math.abs(valueAt(n, env)));
        if (!(Math.abs(x - y) <= 1e-4 * size)) fail(n, x, slope, y, env);
        compared++;
      }
    };
    await fc.assert(fc.property(tree, isSlope), { ...RUNS, numRuns: 500 });
    expect(compared).toBeGreaterThan(1500);
  }, 60_000);

  test('an antiderivative has the slope it was asked for', async () => {
    const small = PLACES.filter((env) => Object.values(env).every((x) => Math.abs(x) < 2.5));
    let found = 0;
    const comesBack = (n: Node): void => {
      const area = antiderivative(n, 'x');
      if (!area) return;
      found++;
      for (const env of small) {
        const x = steady(n, env);
        const y = valueAt({ k: 'deriv', v: 'x', n: 1, body: area }, env);
        if (x === null || Number.isNaN(y)) continue;
        if (!(Math.abs(x - y) <= 1e-3 * Math.max(1, Math.abs(x)))) fail(n, x, area, y, env);
      }
    };
    await fc.assert(fc.property(tree, comesBack), { ...RUNS, numRuns: 300 });
    expect(found).toBeGreaterThan(150);
  }, 60_000);

  test('formulas called the same are the same, and simplifying never hides that', async () => {
    const isHonest = (a: Node, b: Node): void => {
      if (same(a, b)) agree(a, b);
      if (PLACES.some((env) => steady(a, env) !== null)) expect(same(a, simplify(a)), show(a)).toBe(true);
    };
    await fc.assert(fc.property(tree, tree, isHonest), { ...RUNS, numRuns: 300 });
  }, 60_000);
});
