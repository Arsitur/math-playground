import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { isList } from '../../../src/lib/math/value';
import { Sheet } from './sheet';

const terms = (sheet: Sheet, name: string, to: number): number[] =>
  Array.from({ length: to + 1 }, (_, n) => sheet.number(`${name}_{${n}}`));

/** The same steps, in a few lines that anybody can check. */
function steps(count: number, start: number[], next: (now: number[]) => number[]): number[][] {
  const all = [start];
  while (all.length <= count) all.push(next(all.at(-1)!));
  return all;
}

describe('two that are built from each other', () => {
  test('a pendulum, from its place and its speed', () => {
    const lines = ['x_0 = 1', 'v_0 = 0', 'dt = 0.1', 'x_{n+1} = x_n + v_n dt', 'v_{n+1} = v_n - sin(x_n) dt'];
    const all = steps(50, [1, 0], ([x, v]) => [x + v * 0.1, v - Math.sin(x) * 0.1]);
    // in whatever order they are written
    for (const written of [lines, [...lines].reverse()]) {
      const sheet = new Sheet(...written);
      expect(terms(sheet, 'x', 50)).toEqual(all.map(([x]) => x));
      expect(terms(sheet, 'v', 50)).toEqual(all.map(([, v]) => v));
    }
  });

  test('one uses what the other has just become', () => {
    const sheet = new Sheet('x_0 = 1', 'v_0 = 0', 'x_{n+1} = x_n + v_{n+1}/10', 'v_{n+1} = v_n - x_n/10');
    const all = steps(30, [1, 0], ([x, v]) => {
      const faster = v - x / 10;
      return [x + faster / 10, faster];
    });
    expect(terms(sheet, 'x', 30)).toEqual(all.map(([x]) => x));
  });

  test('a formula in between begins where the others do', () => {
    const sheet = new Sheet('x_0 = 1', 'v_0 = 0', 'x_{n+1} = x_n + v_n', 'v_{n+1} = v_n + a_n', 'a_n = -x_n/4');
    const all = steps(12, [1, 0], ([x, v]) => [x + v, v - x / 4]);
    expect(terms(sheet, 'a', 12)).toEqual(all.map(([x]) => -x / 4));
    expect(sheet.part('b_n = a_n + 1').value).toMatchObject({ items: { 0: 0.75 } });
  });

  test('vectors: momentum on the way down', () => {
    const sheet = new Sheet(
      'L(x, y) = x^2 + 3y^2',
      'w_0 = (3, 2)',
      'm_0 = (0, 0)',
      'm_{n+1} = 0.9 m_n + grad L(w_n)',
      'w_{n+1} = w_n - 0.02 m_{n+1}'
    );
    const all = steps(40, [3, 2, 0, 0], ([x, y, a, b]) => {
      const [p, q] = [0.9 * a + 2 * x, 0.9 * b + 6 * y];
      return [x - 0.02 * p, y - 0.02 * q, p, q];
    });
    const [x, y] = sheet.value('w_40') as number[];
    expect(x).toBeCloseTo(all[40][0], 12);
    expect(y).toBeCloseTo(all[40][1], 12);
    expect(sheet.number('(w_40)_1')).toBe(x);
    expect(sheet.number('w_{40,2}')).toBe(y);
  });

  test('far away, without going too deep', () => {
    const sheet = new Sheet('x_0 = 1', 'v_0 = 2', 'x_{n+1} = v_n', 'v_{n+1} = -x_n');
    expect(sheet.number('x_{100000}')).toBe(1);
    expect(sheet.number('v_{100001}')).toBe(-1);
  });

  test('a family over the steps, and what stays the same along it', () => {
    const sheet = new Sheet('x_0 = 1', 'y_0 = 0', 'h = 0.1', 'x_{n+1} = x_n - h y_n', 'y_{n+1} = y_n + h x_n');
    sheet.write('n = 0 -> 60');
    expect(sheet.value('(x_n, y_n)')).toHaveLength(61);
    expect(sheet.part('x_n^2 + y_n^2 = 1.01^n').verdict).toMatchObject({ is: 'true' });
    // and another step gives another way
    const before = sheet.number('x_{60}');
    sheet.write('h = 0.2', { id: 'line2' });
    expect(sheet.number('x_{60}')).not.toBe(before);
  });

  test('any two, however they lean on each other', async () => {
    const one = fc.integer({ min: -3, max: 3 });
    await fc.assert(
      fc.property(fc.tuple(one, one, one, one, one, one), ([a, b, c, d, x, y]) => {
        const sheet = new Sheet(
          `x_0 = ${x}`,
          `y_0 = ${y}`,
          `x_{n+1} = (${a}) x_n/4 + (${b}) y_n/4`,
          `y_{n+1} = (${c}) x_n/4 + (${d}) y_n/4`
        );
        const all = steps(15, [x, y], ([p, q]) => [(a * p + b * q) / 4, (c * p + d * q) / 4]);
        const close = (n: number, name: string, k: number) =>
          expect(sheet.number(`${name}_{${n}}`)).toBeCloseTo(all[n][k], 9);
        for (const n of [0, 1, 7, 15, 3]) {
          close(n, 'x', 0);
          close(n, 'y', 1);
        }
      }),
      { numRuns: 60 }
    );
  });
});

describe('what is missing is said', () => {
  const message = (...lines: string[]) => new Sheet(...lines.slice(0, -1)).problem(lines.at(-1)!);
  test.each([
    [['x_{n+1} = x_n + 1'], 'Each x is built from the one before, so it needs a first one. Add a line like x_0 = 1.'],
    [['F_0 = 0', 'F_{n+1} = F_n + F_{n-1}'], 'F_1 is built from F_{-1}, which nobody has given. Add a line like F_1 = 1.'],
    [['x_0 = 1', 'v_{n+1} = -x_n', 'x_{n+1} = v_n'], 'x_1 is built from v_0, which nobody has given. Add a line like v_0 = 1.'],
    [['b_n = a_n - 1', 'a_n = b_n + 1'], 'a and b are built from each other, so they need something to begin with. Add a line like a_0 = 1.'],
    [['x_0 = 1', 'x_{n+1} = x_{n+2}'], 'x_2 is not known yet at that point. Use only earlier terms.'],
    [['x_0 = 1', 'a_n = -x_n', 'x_{n+1} = x_n + a_{n+1}'], 'x_1 is not known yet at that point. Use only earlier terms.'],
    [['x_0 = 1', 'v_{n+1} = v_n - x_n', 'x_{n+1} = x_n + v_n'], 'v does not work yet.']
  ])('%s', (lines, expected) => {
    expect(message(...lines)).toBe(expected);
  });
});

test('a sequence that ends says where', () => {
  const sheet = new Sheet('x_1 = 4', 'x_2 = 6', 'P = (4, 5, 6, 7)');
  const ends = (rule: string) => {
    const { value, notes } = sheet.part(rule);
    return [isList(value!) && value.items.length, notes];
  };
  expect(ends('a_n = P_n')).toEqual([4, ['undefined after a₄']]);
  expect(ends('b_n = x_n^2')).toEqual([2, ['undefined after b₂']]);
  expect(ends('c_n = sqrt(9 - n)')).toEqual([8, ['undefined after c₉']]);
  expect(ends('h_n = 1/n')).toEqual([8, undefined]);
  sheet.write('n = 1 -> 4');
  expect(ends('d_n = P_n')).toEqual([4, undefined]);
  expect(ends('f_n = x_n')).toEqual([2, ['undefined after f₂']]);
  // half a pair of sequences goes on as soon as the other half is there
  const pair = new Sheet('v_0 = 0', 'u_0 = 1', 'v_{n+1} = 0.9 v_n + u_n');
  expect(pair.read('line2').parts[0].notes).toEqual(['undefined after v₁']);
  pair.write('u_{n+1} = u_n - 0.1 v_{n+1}');
  expect(pair.read('line2').parts[0].notes).toBeUndefined();
});

describe('a rule that says itself how it begins', () => {
  test('Fibonacci', () => {
    const sheet = new Sheet('F_n = {n < 2: n, F_{n-1} + F_{n-2}}');
    expect(terms(sheet, 'F', 10)).toEqual([0, 1, 1, 2, 3, 5, 8, 13, 21, 34, 55]);
  });

  test('from 1 on', () => {
    const sheet = new Sheet('a_n = {n = 1: 3, 2 a_{n-1}}');
    expect(sheet.number('a_5')).toBe(48);
    expect(sheet.part('b_n = {n = 1: 3, 2 b_{n-1}}').value).toMatchObject({ items: { 0: 3, 1: 6 } });
  });
});

describe('the numbers in a term that is a vector', () => {
  test('all ways to write them', () => {
    const sheet = new Sheet('p_0 = (2, 0)', 'p_{n+1} = p_n + 0.1 (1, 2)', 'n = 0 -> 3');
    expect(sheet.number('(p_10)_1')).toBeCloseTo(3, 12);
    for (const written of ['(p_n)_2', 'p_{n,2}', 'p_{n2}', 'p_n . (0, 1)']) {
      const all = sheet.value(written) as number[];
      expect(all.map((x) => Number(x.toFixed(12)))).toEqual([0, 0.2, 0.4, 0.6]);
    }
  });

  test('also in the rule itself', () => {
    const sheet = new Sheet('p_0 = (2, 0)', 'p_{n+1} = p_n + 0.1 (p_{n,2}, -(p_n)_1)');
    const all = steps(8, [2, 0], ([x, y]) => [x + 0.1 * y, y - 0.1 * x]);
    const [x, y] = sheet.value('p_8') as number[];
    expect(x).toBeCloseTo(all[8][0], 12);
    expect(y).toBeCloseTo(all[8][1], 12);
  });
});
