/** Checking algebra with numbers: two formulas are equal when they agree wherever they are tried. */

import { expect } from 'vitest';
import type { Node } from '../../../src/lib/math/ast';
import { freeNames } from '../../../src/lib/math/cas';
import { randomFrom } from '../../../src/lib/math/cas/sample';
import { show } from './text';
import { valueAt, type Env } from './value';

/**
 * Points for all these names: some small, some larger, of either sign. Now and then a whole number,
 * unless those are where a slope jumps.
 */
export function points(names: Iterable<string>, whole = true, count = 24): Env[] {
  const next = randomFrom('points');
  const all = [...names];
  return Array.from({ length: count }, (_, i) =>
    Object.fromEntries(
      all.map((name) => {
        const x = (0.1 + 2.4 * next()) * (next() < 0.4 ? -1 : 1) * (i % 4 === 3 ? 3 : 1);
        return [name, whole && i % 5 === 4 ? Math.round(x) : x];
      })
    )
  );
}

interface How {
  /** How far apart the two may be, relative to their size. */
  within?: number;
  /** Where to look; by default random points for every name there is. */
  at?: readonly Env[];
  /** At least this many of the points have to say something. */
  least?: number;
}

/** `after` is the slope of `before`. */
export function expectSlope(before: Node, after: Node, v: string, how: How = {}): void {
  const names = new Set([...freeNames(before), v]);
  const slope: Node = { k: 'deriv', v, n: 1, body: before };
  expectSame(slope, after, { within: 1e-7, at: points(names, false), ...how });
}

/** Wherever `before` has a value, `after` has the same. */
export function expectSame(before: Node, after: Node, { within = 1e-9, at, least = 2 }: How = {}): void {
  const names = new Set([...freeNames(before), ...freeNames(after)]);
  let compared = 0;
  for (const env of at ?? points(names)) {
    const a = valueAt(before, env);
    if (!Number.isFinite(a)) continue;
    const b = valueAt(after, env);
    const off = Math.abs(a - b) / Math.max(1, Math.abs(a));
    if (!(off <= within)) {
      const where = Object.entries(env).map(([name, x]) => `${name} = ${x}`);
      expect.fail(`${show(before)} is ${a}, but ${show(after)} is ${b} for ${where.join(', ')}`);
    }
    compared++;
  }
  expect(compared, `points where ${show(before)} has a value`).toBeGreaterThanOrEqual(least);
}
