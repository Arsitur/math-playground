import { afterEach, describe, expect, test, vi } from 'vitest';
import type { CmpOp, Node } from '../../../src/lib/math/ast';
import { freeNames } from '../../../src/lib/math/cas';
import { judge } from '../../../src/lib/math/discover';
import { approaching } from '../../../src/lib/math/num/calculus/accuracy';
import { list, matrix, MathError, vector, type Value } from '../../../src/lib/math/value';
import type { Verdict } from '../../../src/lib/math/world-types';
import { p } from '../cas/text';
import { valueAt } from '../cas/value';

const WHOLE = ['i', 'j', 'k', 'm', 'n'];

/** While something is dragged there is no time for proofs: then the claim comes without trees. */
interface How {
  dragging?: boolean;
}

function verdict(claim: string, { dragging = false }: How = {}): Verdict {
  const n = p(claim);
  if (n.k !== 'cmp') throw new Error(`"${claim}" compares nothing`);
  const [left, right] = n.items;
  const names = [...new Set([...freeNames(left), ...freeNames(right)])];
  const side = (tree: Node) => (at: readonly number[]) =>
    valueAt(tree, Object.fromEntries(names.map((name, i) => [name, at[i]])));
  // 85.33 was typed with two decimals; 0 and 5 were not typed with any
  const typed = right.k === 'num' ? (right.raw?.split('.')[1]?.length ?? 0) : 0;
  return judge({
    op: n.ops[0],
    left: side(left),
    right: side(right),
    names,
    trees: dragging ? undefined : { left, right },
    whole: names.filter((name) => WHOLE.includes(name)),
    digits: typed || undefined
  });
}

const closed = (left: Value, op: CmpOp, right: Value): Verdict =>
  judge({ op, left: () => left, right: () => right, names: [] });

describe('with nothing open', () => {
  test.each([
    ['2 + 2 = 4', 'true', 'value', 'true'],
    ['0.1 + 0.2 = 0.3', 'true', 'value', 'true'],
    ['sin(pi) = 0', 'true', 'value', 'true'],
    ['2 + 2 = 5', 'false', 'value', 'false: 4 and 5, off by 1'],
    ['3 <= 3', 'true', 'value', 'true'],
    ['3 < 2', 'false', 'value', 'false: 3 is larger than 2'],
    ['4 > 5', 'false', 'value', 'false: 4 is smaller than 5'],
    ['3 < 3', 'false', 'value', 'false: both are 3'],
    ['4 != 4', 'false', 'value', 'false: both are 4'],
    ['1/0 = 5', 'false', 'value', 'false: ∞ and 5'],
    ['1 = 1.0000000001', 'false', 'value', 'false: 1 and 1.0000000001, off by 10⁻¹⁰']
  ])('%s', (claim, is, by, say) => expect(verdict(claim)).toMatchObject({ is, by, say }));

  test('a decimal on the right stands for what rounds to it', () => {
    expect(verdict('256/3 = 85.33')).toMatchObject({
      is: 'true',
      by: 'rounding',
      say: 'true, rounded to 2 decimals'
    });
    expect(verdict('pi = 3.14').by).toBe('rounding');
    expect(verdict('256/3 = 85.34').say).toBe('false: 85.33333 and 85.34, off by 0.006667');
    // 6.01 is not a rounded 6.0: that a nudge is still in there is worth knowing
    expect(verdict('6.01 = 6.0')).toMatchObject({ is: 'false', say: 'false: 6.01 and 6, off by 0.01' });
  });

  test('a side without a value is named', () => {
    expect(verdict('0/0 = 1')).toMatchObject({ is: 'unknown', say: 'the left side is not defined' });
    expect(verdict('1 = ln(0 - 1)')).toMatchObject({ is: 'unknown', say: 'the right side is not defined' });
  });

  test('very long lists are compared as well', () => {
    const long = Array.from({ length: 300_000 }, (_, i) => i);
    expect(closed(list(long), '=', list([...long])).is).toBe('true');
    expect(closed(list(long), '=', list([...long.slice(1), 0])).is).toBe('false');
  });

  test('vectors, matrices and lists compare entry by entry', () => {
    expect(closed(vector([1, 2]), '=', vector([1, 2]))).toMatchObject({ is: 'true', by: 'value' });
    expect(closed(vector([1, 2]), '=', vector([1, 3])).say).toBe('false: (1, 2) and (1, 3), off by 1');
    // a point and a number are no distance apart
    expect(closed(vector([1, 2]), '=', 3).say).toBe('false: (1, 2) and 3');
    expect(closed(matrix(2, 2, [1, 0, 0, 1]), '=', matrix(2, 2, [1, 0, 0, 1])).is).toBe('true');
    expect(closed(3, 'in', list([1, 2, 3])).is).toBe('true');
    expect(closed(4, 'in', list([1, 2, 3])).is).toBe('false');
  });

  test('a mistake in the formula is passed on in its own words', () => {
    const broken = judge({
      op: '=',
      left: () => {
        throw new MathError('a vector and a number cannot be added');
      },
      right: () => 1,
      names: []
    });
    expect(broken.is).toBe('unknown');
    expect(broken.say).toContain('a vector and a number cannot be added');
  });
});

describe('one unknown', () => {
  test.each([
    ['x^2 = 4', 'true for x = −2, x = 2', [-2, 2], ['-2', '2']],
    ['x^2 = 2', 'true for x = −√2, x = √2', [-Math.SQRT2, Math.SQRT2], ['-\\sqrt{2}', '\\sqrt{2}']],
    ['(x - 1)^2 = 0', 'true for x = 1', [1], ['1']],
    [
      'x^5 - 5x^3 + 4x = 0',
      'true for x = −2, x = −1, x = 0, x = 1, x = 2',
      [-2, -1, 0, 1, 2],
      ['-2', '-1', '0', '1', '2']
    ],
    [
      'x^7 - 14x^5 + 49x^3 - 36x = 0',
      'true for x = −1, x = 0, x = 1 and 4 more',
      [-3, -2, -1, 0, 1, 2, 3],
      ['-3', '-2', '-1', '0', '1', '2', '3']
    ],
    ['3*2dx + 4*2*(0 - 0.01) = 0', 'true for dx ≈ 0.01333333', [1 / 75], ['\\frac{1}{75}']],
    ['theta^2 = 2theta', 'true for θ = 0, θ = 2', [0, 2], ['0', '2']]
  ])('%s is solved', (claim, say, at, exact) => {
    const found = verdict(claim);
    expect(found).toMatchObject({ is: 'sometimes', by: 'proof', say });
    expect(found.solutions?.at.map((x) => Number(x.toFixed(9)))).toEqual(
      at.map((x) => Number(x.toFixed(9)))
    );
    expect(found.solutions?.exact).toEqual(exact);
  });

  test.each([
    ['x = cos(x)', 'true for x ≈ 0.7390851 (there may be more)'],
    ['2^x = x^2', 'true for x ≈ −0.7666647, x = 2, x = 4 (there may be more)'],
    ['x e^x = 1', 'true for x ≈ 0.5671433 (there may be more)'],
    ['sin(x) = 0', 'true for x = −π, x = 0, x = π and more'],
    ['sin(x) = 1/2', 'true for x = −7π/6, x = π/6, x = 5π/6 and more']
  ])('%s is solved by looking', (claim, say) => {
    expect(verdict(claim)).toMatchObject({ is: 'sometimes', by: 'test', say });
  });

  test('the places where a wave only touches are found as well', () => {
    const at = verdict('cos(x) = 1').solutions?.at ?? [];
    expect(at.map((x) => Math.round(x / Math.PI))).toEqual([-4, -2, 0, 2, 4]);
  });

  test.each([
    ['x^2 > 4', 'true for x < −2 or x > 2'],
    ['x^2 < 4', 'true for −2 < x < 2'],
    ['x^2 <= 2', 'true for −√2 ≤ x ≤ √2'],
    ['x^2 > 0', 'true except for x = 0'],
    ['x^2 != 4', 'true except for x = −2, x = 2'],
    ['x^3 > x', 'true for −1 < x < 0 or x > 1'],
    ['1/x > 0', 'true for x > 0'],
    ['1/(x - 1) < 2', 'true for x < 1 or x > 3/2'],
    ['ln(x^2 - 2) < 0', 'true for −√3 < x < −1.414214 or 1.414214 < x < √3'],
    ['|x| = x', 'true for x ≥ 0'],
    ['sqrt(x^2) = x', 'true for x ≥ 0'],
    ['|x - 1| + |x + 1| = 2', 'true for −1 ≤ x ≤ 1'],
    ['floor(x) = 2', 'true for 2 ≤ x < 3']
  ])('%s holds on a stretch', (claim, say) => {
    expect(verdict(claim)).toMatchObject({ is: 'sometimes', say });
  });

  test.each([
    ['sin(x)^2 + cos(x)^2 = 1', 'always true'],
    ['x^2 >= 0', 'always true'],
    ['x < x + 1', 'always true'],
    ['x/x = 1', 'true wherever both sides are defined'],
    ['sqrt(x) >= 0', 'true wherever both sides are defined'],
    ['ln(x^2) = 2ln(x)', 'true wherever both sides are defined']
  ])('%s holds always', (claim, say) => {
    expect(verdict(claim)).toMatchObject({ is: 'always', by: 'proof', say });
  });

  test.each(['x^2 = -1', 'x^2 < 0', 'x + 1 = x', 'e^x = -1', '1/x = 0', 'tanh(x) = 1', 'e^(0-x) = 0'])(
    '%s holds never, however close it comes',
    (claim) => {
      expect(verdict(claim)).toMatchObject({ is: 'never', by: 'proof', say: 'never true for real x' });
    }
  );

  test('what was only tried is not called proven', () => {
    const found = verdict('e^x > x');
    expect(found).toMatchObject({ is: 'always', by: 'test' });
    expect(found.say).toMatch(/^true for all \d+ values tried$/);
  });
});

describe('whole numbers', () => {
  test.each([
    ['2^n > n^2', 'true for n = 0, n = 1 or n ≥ 5 (tried up to 1000)'],
    ['2^n = n^2', 'true for n = 2, n = 4 (tried up to 1000)'],
    ['n! > 2^n', 'true for n ≥ 4 (tried up to 1000)'],
    ['2m > 5', 'true for m ≥ 3 (tried up to 1000)'],
    ['n^2 - n + 41 = 41', 'true for n = 0, n = 1'],
    // no whole number does it, but it would be mean not to say what does
    ['2m = 5', 'true for m = 5/2']
  ])('%s', (claim, say) => expect(verdict(claim)).toMatchObject({ is: 'sometimes', say }));

  test('sums up to n are proven', () => {
    expect(verdict('sum(k, 1, n, k) = n(n+1)/2')).toMatchObject({ is: 'always', by: 'proof' });
    expect(verdict('sum(k, 1, n, k^3) = sum(k, 1, n, k)^2')).toMatchObject({ is: 'always', by: 'proof' });
  });
});

describe('several unknowns', () => {
  test.each([
    ['(a + b)^2 = a^2 + 2a b + b^2', 'always true'],
    ['a^2 + b^2 >= 2a b', 'always true'],
    ['e^(a + b) = e^a e^b', 'always true'],
    ['sqrt(a b) = sqrt(a) sqrt(b)', 'true wherever both sides are defined']
  ])('%s', (claim, say) => expect(verdict(claim)).toMatchObject({ is: 'always', by: 'proof', say }));

  test('a wrong rule gets the simplest example against it', () => {
    const found = verdict('(a + b)^2 = a^2 + b^2');
    expect(found).toMatchObject({
      is: 'sometimes',
      by: 'test',
      say: 'not always: with a = 1, b = 1 it is 4 and 2'
    });
    expect(found.counter).toEqual({ at: { a: 1, b: 1 }, left: 4, right: 2 });
    expect(verdict('a/b = b/a').say).toBe('not always: with a = 2, b = 1 it is 2 and 0.5');
    expect(verdict('|a + b| = |a| + |b|').say).toBe('not always: with a = −1, b = 1 it is 0 and 2');
  });

  test('almost is not equal', () => {
    expect(verdict('a b = 1.0001a b').say).toBe('not always: with a = 1, b = 1 it is 1 and 1.0001');
    expect(verdict('a b = a b + 0.00001').is).toBe('never');
    // with one unknown: only where both are zero
    expect(verdict('x = 1.000001x').say).toBe('true for x = 0');
    expect(verdict('sin(x) = x - x^3/6').is).toBe('sometimes');
  });

  test('never, proven or only tried', () => {
    expect(verdict('a^2 + b^2 = -1')).toMatchObject({
      is: 'never',
      by: 'proof',
      say: 'never true for real a, b'
    });
    const tried = verdict('1/(a b) = 0');
    expect(tried).toMatchObject({ is: 'never', by: 'test' });
    expect(tried.say).toMatch(/^false for all \d+ values tried: with a = 1, b = 1 it is 1 and 0$/);
  });
});

describe('while something is dragged', () => {
  test.each([
    ['(a + b)^2 = a^2 + 2a b + b^2', 'always', /^true for all \d+ values tried$/],
    ['(a + b)^2 = a^2 + b^2', 'sometimes', /^not always: with a = 1, b = 1 it is 4 and 2$/],
    ['x^2 = 2', 'sometimes', /^true for x ≈ −1\.414214, x ≈ 1\.414214 \(there may be more\)$/],
    ['x^2 = -1', 'never', /^no solution found$/],
    ['x^2 > 4', 'sometimes', /^true for x < −2 or x > 2$/]
  ])('%s is tried, not proven', (claim, is, say) => {
    const found = verdict(claim, { dragging: true });
    expect(found).toMatchObject({ is, by: 'test' });
    expect(found.say).toMatch(say);
  });

  test('a slow formula does not hold up the page', () => {
    let asked = 0;
    const slow = (at: readonly number[]): number => {
      const until = performance.now() + 2;
      while (performance.now() < until);
      asked++;
      return Math.sin(at[0]);
    };
    const found = judge({ op: '=', left: slow, right: () => 0.3, names: ['x'] });
    // counted and not timed: the computer may be busy with something else
    expect(asked).toBeLessThan(60);
    expect(found.say).not.toBe('');
  });
});

describe('on a clock that is set by hand', () => {
  afterEach(() => vi.restoreAllMocks());

  /** What is said about sin(x) = right when every value takes `usual` ms, and one of them `once`. */
  function said(op: CmpOp, right: number, usual: number, once = usual, which = 30): Verdict {
    let now = 0;
    let asked = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const left = ([x]: readonly number[]): number => {
      now += ++asked === which ? once : usual;
      return Math.sin(x);
    };
    return judge({ op, left, right: () => right, names: ['x'] });
  }

  test('who had no time to look everywhere does not say that there is nothing', () => {
    expect(said('=', 7, 0.001)).toMatchObject({ is: 'never', say: 'no solution found' });
    const unsure = { is: 'unknown', say: 'no solution found yet, this takes long' };
    for (const usual of [1, 5, 50, 1000]) expect(said('=', 7, usual), `${usual} ms each`).toEqual(unsure);
    // a few dozen places are something, when they all say the same
    expect(said('>', 7, 0.1)).toMatchObject({ is: 'never', by: 'test' });
    expect(said('>', 7, 1000)).toEqual(unsure);
  });

  test('the slower a computer is the less is said, but nothing that is not so', () => {
    type F = (x: number) => number;
    const curve: F = (x) => 1 + 0.3 * Math.sin(3 * x) + x * x;
    /** What is said about left = right, for values that take from 0.02 ms to 0.4 s. */
    const all = (op: CmpOp, left: F, right: F): Set<string> => {
      const says = new Set<string>();
      for (let ms = 0.02; ms < 400; ms *= 1.1) {
        let now = 0;
        vi.spyOn(performance, 'now').mockImplementation(() => now);
        const slow = (f: F) => ([x]: readonly number[]) => {
          now += ms;
          return approaching(() => f(x));
        };
        says.add(judge({ op, left: slow(left), right: slow(right), names: ['x'] }).say);
      }
      return says;
    };
    const few = /^(true for the (only value|[2-9] values|1\d values) tried|no solution found yet, this takes long)$/;
    const claims: [name: string, op: CmpOp, left: F, right: F, says: RegExp][] = [
      ['from 0 on', '=', (x) => (x > 0 ? curve(x) : Infinity), (x) => (x > 0 ? curve(x) : -1), /^true for x > 0$|^not always: with x = −/],
      ['from 1 on', '=', (x) => (x > 1 ? curve(x) : Infinity), curve, /^true for x > 1$|^not always: with x = /],
      ['between', '=', (x) => (Math.abs(x) < 1 ? curve(x) : 0), curve, /^true for −1 < x < 1$|^not always: with x = /],
      ['above', '>', (x) => 1.2 * x + 0.4 * Math.sin(2 * x), (x) => x, /^true for x > 0$|^not always: with x = (0|−)/],
      ['zeros', '=', Math.cos, () => 0, /^true for (x ≈ −?(1\.570796|4\.712389|7\.853982)(, )?)+( and more| \(there may be more\))$/]
    ];
    for (const [name, op, left, right, usual] of claims) {
      const says = [...all(op, left, right)];
      expect(says.some((say) => usual.test(say)), name).toBe(true);
      for (const say of says) if (!few.test(say)) expect(say, name).toMatch(usual);
    }
  });

  test('a computer that is busy for a moment is not a slow formula', () => {
    for (let which = 1; which < 60; which++) {
      expect(said('=', 0.3, 0.001, 60, which), `at value ${which}`).toMatchObject({ is: 'sometimes' });
    }
  });
});

test('whatever is asked, there is an answer', () => {
  const sides = ['x', '1/x', 'x^x', 'tan(x)', 'e^(x^2)', 'ln(x)', '0/0', 'x!', 'floor(x)', '1/0'];
  for (const left of sides) {
    for (const right of sides) {
      for (const op of ['=', '<', '>=', '!=']) {
        const { is, say } = verdict(`${left} ${op} ${right}`);
        expect(say, `${left} ${op} ${right}`).not.toBe('');
        expect(is, `${left} ${op} ${right}`).toMatch(/^(true|false|always|sometimes|never|unknown)$/);
        expect(say, `${left} ${op} ${right}`).not.toMatch(/NaN|undefined,|null|Infinity|\[object/);
      }
    }
  }
});
