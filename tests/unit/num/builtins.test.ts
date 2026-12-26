import * as fc from 'fast-check';
import { describe as suite, expect, test } from 'vitest';
import { NAMES } from '../../../src/lib/math/names';
import { call, implemented, real, seeded, type Ctx } from '../../../src/lib/math/num/builtins';
import { add } from '../../../src/lib/math/num/ops';
import * as make from '../../../src/lib/math/num/shapes';
import {
  complex,
  isVector,
  list,
  MathError,
  matrix,
  vector,
  type FnValue,
  type ListValue,
  type Matrix,
  type P,
  type Value
} from '../../../src/lib/math/value';
import { dice, off, show } from './helpers';

const { PI, E, SQRT1_2: HALF } = Math;
const oo = Infinity;

const v = (...x: number[]): Value => vector(x);
const col = (...x: number[]): Value => vector(x, true);
const L = (...items: Value[]): Value => list(items);
const z = (re: number, im: number): Value => complex(re, im);
/** Rows with numbers in them. */
const M = (...rows: number[][]): Matrix => matrix(rows.length, rows[0].length, rows.flat());
const fn = (call: (...x: Value[]) => Value, arity = 1): FnValue => ({ t: 'fn', arity, call });
const square = fn((x) => (x as number) ** 2);

const O: P = [0, 0];
const disk = make.disk(O, 1);
const tall = make.rect(0, 0, 2, 4);

const ctx = (complex = false): Ctx => ({ complex, random: seeded('test') });
const run = (name: string, ...args: Value[]): Value => call(name, args, ctx());
const withI = (name: string, ...args: Value[]): Value => call(name, args, ctx(true));

/** The same up to rounding, in every part. */
function same(got: unknown, want: unknown): boolean {
  if (typeof want === 'number' && typeof got === 'number') {
    if (want !== want) return got !== got;
    return got === want || (off(got, want) <= 1e-12 && Math.abs(want) < oo);
  }
  if (typeof want !== 'object' || typeof got !== 'object' || !want || !got) return got === want;
  const [a, b] = [Object.entries(got), new Map(Object.entries(want))];
  return a.length === b.size && a.every(([key, part]) => b.has(key) && same(part, b.get(key)));
}

function expectSame(got: Value, want: Value, what: string): void {
  if (!same(got, want)) throw new Error(`${what}: got ${show(got)}, expected ${show(want)}`);
}

type Check = (got: Value) => boolean;
type Example = readonly [want: Value | Check, ...args: Value[]];

/** For every name at least one input with its answer. */
const EXAMPLES: Record<string, readonly Example[]> = {
  sqrt: [[3, 9], [NaN, -4], [v(2, 3), v(4, 9)], [z(1, 1), z(0, 2)]],
  cbrt: [[-2, -8]],
  root: [[3, 27, 3], [-2, -8, 3], [NaN, -4, 2]],
  exp: [[E, 1], [-1, z(0, PI)]],
  ln: [[1, E], [NaN, -1], [-oo, 0]],
  log: [[2, 100], [3, 8, 2], [5, 243, 3], [L(0, 1), L(1, 10)]],
  abs: [[2, -2], [5, z(3, 4)], [v(1, 2), v(-1, 2)]],
  sign: [[-1, -3], [0, -0], [z(0.6, 0.8), z(3, 4)]],
  floor: [[-3, -2.5], [29, 0.29 * 100]],
  ceil: [[-2, -2.5], [3, 2.1]],
  round: [[3, 2.5], [-3, -2.5], [2.68, 2.675, 2], [1200, 1234, -2]],
  gcd: [[6, 12, 18], [v(6, 4), 12, v(18, 8)]],
  lcm: [[36, 12, 18]],
  clamp: [[1, 5, 0, 1], [L(0, 0.5, 1), L(-1, 0.5, 2), 0, 1]],
  isprime: [[1, 97], [0, 91], [0, 1], [L(1, 1, 0), L(2, 3, 4)]],
  gamma: [[24, 5], [Math.sqrt(PI), 0.5]],
  erf: [[0.8427007929497149, 1]],
  zeta: [[PI ** 2 / 6, 2], [-0.5, 0], [L(PI ** 2 / 6, PI ** 4 / 90), L(2, 4)]],
  iterate: [
    [256, square, 2, 3],
    [2, square, 2, 0],
    [L(2, 4, 16), square, 2, L(0, 1, 2)],
    [v(8, 5), M([1, 1], [1, 0]), v(1, 0), 5]
  ],

  sin: [[1, PI / 2], [0, PI], [v(0, 1), v(0, PI / 2)]],
  cos: [[-1, PI], [0, PI / 2]],
  tan: [[1, PI / 4], [oo, PI / 2]],
  cot: [[1, PI / 4], [0, PI / 2]],
  sec: [[2, PI / 3]],
  csc: [[1, PI / 2]],
  arcsin: [[PI / 2, 1], [NaN, 2]],
  arccos: [[PI, -1], [0, 1.0000000000000002]],
  arctan: [[PI / 4, 1], [0.75 * PI, 1, -1]],
  sinh: [[(E - 1 / E) / 2, 1]],
  cosh: [[(E + 1 / E) / 2, 1]],
  tanh: [[1, 100]],
  coth: [[2, Math.atanh(0.5)], [oo, 0]],
  sech: [[1, 0], [0, 1000]],
  csch: [[0.5, Math.asinh(2)], [oo, 0]],
  arcsinh: [[1, Math.sinh(1)]],
  arccosh: [[1, Math.cosh(1)], [NaN, 0]],
  arctanh: [[0.5, Math.tanh(0.5)]],

  sum: [
    [6, 1, 2, 3],
    [0.3, L(0.1, 0.1, 0.1)],
    [0, L()],
    [v(4, 6), L(v(1, 2), v(3, 4))],
    [10, M([1, 2], [3, 4])],
    [2, L(true, false, true)],
    [make.group([disk, tall]), L(disk, tall)],
    ['3 apples', L(1, 2, ' apples')],
    ['x = 2', 'x = ', 2]
  ],
  mean: [
    [3, 1, 2, 6],
    [NaN, L()],
    [v(1, 2), L(v(0, 0), v(2, 4))],
    [v(1, 1), L(make.point(O), make.point([2, 2]))]
  ],
  max: [[5, 1, 5, 2], [v(0, 2), 0, v(-1, 2)], [3, L(3, NaN, 1)], [NaN, L()]],
  min: [[1, 5, 1, 2], [1, L(3, NaN, 1)]],
  count: [[3, L(1, 2, 3)], [1, L(true, false)], [2, 5, 5]],
  median: [[2, 3, 1, 2], [2.5, L(4, 1, 3, 2)]],
  std: [[2, L(2, 4, 4, 4, 5, 5, 7, 9)]],
  var: [[1.25, L(1, 2, 3, 4)], [v(1, 4), L(v(0, 0), v(2, 4))]],
  cumsum: [
    [L(1, 3, 6), L(1, 2, 3)],
    [v(1, 3), v(1, 2)],
    [L(v(1, 0), v(1, 1)), L(v(1, 0), v(0, 1))]
  ],
  diff: [[L(3, 5), L(1, 4, 9)], [L(), L(5)]],
  sort: [[L(1, 2, 3), L(3, 1, 2)], [v(1, 2, 3), v(3, 1, 2)], [L(1, NaN), L(NaN, 1)]],
  reverse: [[L('b', 1), L(1, 'b')], [v(2, 1), v(1, 2)]],
  hist: [[L(1, 3), L(1, 2, 2, 3), 2], [L(0, 2, 0), L(1, 1), 3], [L(0, 0), L(), 2]],

  dot: [[11, v(1, 2), v(3, 4)], [11, L(1, 2), L(3, 4)]],
  cross: [[v(0, 0, 1), v(1, 0, 0), v(0, 1, 0)], [1, v(1, 0), v(0, 1)]],
  norm: [[5, v(3, 4)], [L(5, 13), L(v(3, 4), v(5, 12))]],
  unit: [[v(0.6, 0.8), v(3, 4)], [v(NaN, NaN), v(0, 0)], [z(0, 1), z(0, 5)]],
  proj: [[v(2, 0), v(2, 3), v(5, 0)], [v(NaN, NaN), v(1, 2), v(0, 0)]],
  det: [
    [-2, M([1, 2], [3, 4])],
    [5, 5],
    [L(1, 4), L(M([1, 0], [0, 1]), M([2, 0], [0, 2]))]
  ],
  inv: [
    [M([-2, 1], [1.5, -0.5]), M([1, 2], [3, 4])],
    [M([NaN, NaN], [NaN, NaN]), M([1, 2], [2, 4])]
  ],
  transpose: [
    [M([1, 4], [2, 5], [3, 6]), M([1, 2, 3], [4, 5, 6])],
    [M([1, 2]), v(1, 2)],
    [col(1, 2), M([1, 2])]
  ],
  trace: [[5, M([1, 2], [3, 4])]],
  rank: [[1, M([1, 2], [2, 4])], [2, L(v(1, 0), v(0, 1))]],
  rref: [[M([1, 0, -1], [0, 1, 2]), M([1, 2, 3], [4, 5, 6])]],
  kernel: [[L(), M([1, 0], [0, 1])], [L(col(-2, 1)), M([1, 2], [2, 4])]],
  eigenvalues: [[L(3, 2), M([2, 0], [0, 3])], [L(z(0, 1), z(0, -1)), M([0, -1], [1, 0])]],
  eigenvectors: [
    [L(col(0, 1), col(1, 0)), M([2, 0], [0, 3])],
    [L(L(HALF, z(0, -HALF)), L(HALF, z(0, HALF))), M([0, -1], [1, 0])]
  ],
  svd: [[L(M([0, 1], [1, 0]), M([3, 0], [0, 2]), M([0, 1], [1, 0])), M([2, 0], [0, 3])]],
  identity: [[M([1, 0], [0, 1]), 2]],
  diag: [[M([1, 0], [0, 2]), 1, 2], [M([1, 0], [0, 2]), v(1, 2)], [v(1, 4), M([1, 2], [3, 4])]],
  rotation: [
    [M([0, -1], [1, 0]), PI / 2],
    [M([0, -1, 0], [1, 0, 0], [0, 0, 1]), PI / 2, v(0, 0, 3)],
    [L(M([1, 0], [0, 1]), M([-1, 0], [0, -1])), L(0, PI)]
  ],
  row: [[v(3, 4), M([1, 2], [3, 4]), 2]],
  column: [[col(2, 4), M([1, 2], [3, 4]), 2]],
  solve: [
    [v(-4, 4.5), M([1, 2], [3, 4]), v(5, 6)],
    [v(NaN, NaN), M([1, 2], [2, 4]), v(5, 6)],
    [v(1, 2), M([1, 0], [0, 1], [1, 1]), v(1, 2, 3)],
    [M([0.5, 1], [1.5, 2]), M([2, 0], [0, 2]), M([1, 2], [3, 4])]
  ],
  zeros: [[v(0, 0, 0), 3], [M([0, 0, 0], [0, 0, 0]), 2, 3]],
  ones: [[v(1, 1), 2], [M([1], [1]), 2, 1]],
  outer: [[M([3, 4], [6, 8]), v(1, 2), v(3, 4)]],
  reshape: [
    [M([1, 2, 3], [4, 5, 6]), v(1, 2, 3, 4, 5, 6), 2],
    [M([1, 2], [3, 4], [5, 6]), M([1, 2, 3], [4, 5, 6]), 3, 2],
    [M([1, 2], [3, 4]), L(L(1, 2), L(3, 4)), 2, 2]
  ],

  point: [[make.point([1, 2]), 1, 2], [make.point([1, 2, 3]), 1, 2, 3]],
  segment: [[make.ends('segment', O, [1, 2]), v(0, 0), v(1, 2)]],
  line: [[make.ends('line', O, [1, 2]), v(0, 0), v(1, 2)]],
  ray: [[make.ends('ray', O, [1, 2]), v(0, 0), make.point([1, 2])]],
  arrow: [
    [make.ends('arrow', O, [1, 2]), v(1, 2)],
    [make.ends('arrow', [0, 0, 0], [1, 2, 3]), v(1, 2, 3)],
    [make.ends('arrow', [1, 1], [1, 2]), v(1, 1), z(1, 2)]
  ],
  rect: [[tall, 0, 0, 2, 4], [L(make.rect(0, 0, 1, 1), make.rect(1, 0, 1, 1)), L(0, 1), 0, 1, 1]],
  square: [[make.rect(1, 1, 2, 2), v(1, 1), 2]],
  polygon: [
    [make.polygon([O, [1, 0], [0, 1]]), v(0, 0), v(1, 0), v(0, 1)],
    [make.polygon([O, [1, 0], [0, 1]]), L(v(0, 0), v(1, 0), v(0, 1))]
  ],
  path: [[make.path([O, [1, 0]]), v(0, 0), v(1, 0)]],
  circle: [
    [make.circle(O, 1), v(0, 0), 1],
    [L(make.circle(O, 1), make.circle(O, 2)), v(0, 0), L(1, 2)]
  ],
  disk: [[disk, v(0, 0), 1]],
  ring: [[make.ring(O, 1, 0.5), v(0, 0), 1, 0.5]],
  arc: [[make.arc(O, 1, 0, PI), v(0, 0), 1, 0, PI]],
  sector: [[make.sector(O, 1, 0, PI), v(0, 0), 1, 0, PI]],
  angle: [[make.angle([1, 0], O, [0, 1]), v(1, 0), v(0, 0), v(0, 1)]],
  label: [[make.label('here', [1, 2]), 'here', v(1, 2)], [make.label('2.5', [1, 2]), 2.5, v(1, 2)]],
  brace: [
    [make.brace(O, [1, 0], ''), v(0, 0), v(1, 0)],
    [make.brace(O, [1, 0], 'w'), v(0, 0), v(1, 0), 'w']
  ],
  box: [[make.box([0, 0, 0], 1, 2, 3), v(0, 0, 0), 1, 2, 3]],
  ball: [[make.ball([0, 0, 0], 2), v(0, 0, 0), 2]],

  area: [
    [PI, disk],
    [L(PI, 8), L(disk, tall)],
    [PI + 8, make.group([disk, tall])],
    [6, make.box([0, 0, 0], 1, 2, 3)]
  ],
  length: [
    [2 * PI, make.circle(O, 1)],
    [3, L(1, 2, 3)],
    [5, v(3, 4)],
    [5, make.ends('segment', O, [3, 4])]
  ],
  center: [[v(1, 2), tall]],
  move: [
    [make.disk([1, 2], 1), disk, v(1, 2)],
    [v(2, 3), v(1, 1), v(1, 2)],
    [z(2, 1), z(1, 1), v(1, 0)]
  ],
  rotate: [
    [v(0, 1), v(1, 0), PI / 2],
    [v(1, 2), v(1, 0), PI, v(1, 1)],
    [make.rect(-4, 0, 4, 2), tall, PI / 2]
  ],
  scale: [
    [make.disk(O, 2), disk, 2],
    [make.rect(-2, -4, 4, 8), tall, 2, v(2, 4)],
    [v(3, 6), v(1, 2), 3]
  ],
  mirror: [
    [v(1, -2), v(1, 2), v(0, 0), v(1, 0)],
    [make.disk([4, 0], 1), disk, v(2, 0), v(2, 1)]
  ],
  apply: [
    [make.rect(-4, 0, 4, 2), M([0, -1], [1, 0]), tall],
    [v(0, 1), M([0, -1], [1, 0]), v(1, 0)],
    [z(0, 1), M([0, -1], [1, 0]), z(1, 0)],
    [L(1, 4), square, L(1, 2)]
  ],
  morph: [
    [disk, disk, tall, 0],
    [tall, disk, tall, 1],
    [make.disk([2, 0], 2), disk, make.disk([4, 0], 3), 0.5],
    [v(0.5, 1), v(0, 0), v(2, 4), 0.25],
    [L(2, 3), L(1, 2), L(3, 4), 0.5]
  ],

  random: [[(x) => typeof x === 'number' && x >= 0 && x < 1], [L(), 0]],
  normal: [[(x) => typeof x === 'number' && Math.abs(x) < 9], [L(), 0]],
  shuffle: [[L(7), L(7)]],
  choose: [[10, 5, 2], [L(1, 2, 1), 2, L(0, 1, 2)]],
  gauss: [[1 / Math.sqrt(2 * PI), 0], [1 / Math.sqrt(8 * PI), 3, 3, 2]],
  gausscdf: [[0.5, 0], [0.9750021048517795, 1.96], [0.5, 3, 3, 2]],
  binom: [[0.375, 2, 4, 0.5]],
  poisson: [[Math.exp(-2), 0, 2]],

  relu: [[v(0, 2), v(-1, 2)]],
  sigmoid: [[0.5, 0], [0, -800], [1, 800]],
  softplus: [[Math.LN2, 0], [800, 800], [0, -800]],
  gelu: [[0, 0], [0.8413447460685429, 1]],
  step: [[0, -1], [1, 0]],
  softmax: [
    [v(0.5, 0.5), v(3, 3)],
    [v(0, 1), v(0, 1e4)],
    [v(0, 0.5, 0.5), v(1, 3, 3), 0],
    [M([0.5, 0.5], [0, 1]), M([1, 1], [0, 1e4])],
    [L(v(0.5, 0.5), v(0, 1)), v(2, 2 + 1e-3), L(1e300, 0)]
  ],
  argmax: [[2, v(1, 5, 2)], [L(2, 1), M([1, 2], [4, 3])]],
  argmin: [[1, v(1, 5, 2)], [L(1, 2), M([1, 2], [4, 3])]],
  onehot: [[v(0, 1, 0, 0), 2, 4]],
  entropy: [[1, v(0.5, 0.5)], [2, L(0.25, 0.25, 0.25, 0.25)], [0, v(1, 0)], [1, 0.5]],
  crossentropy: [[1, v(1, 0), v(0.5, 0.5)], [oo, v(1, 0), v(0, 1)], [2, 1, 0.25]],
  similarity: [[HALF, v(1, 0), v(1, 1)], [1, v(1, 2), v(2, 4)], [NaN, v(0, 0), v(1, 1)]],
  mse: [[2, v(1, 2), v(1, 4)], [4, 1, 3]],

  re: [[1, z(1, 2)], [3, 3], [3, v(3, 4)]],
  im: [[2, z(1, 2)], [0, 3]],
  conj: [[z(1, -2), z(1, 2)], [3, 3]],
  arg: [[PI / 2, z(0, 1)], [PI, -1], [PI / 2, v(0, 1)]]
};

suite('every name', () => {
  test('is implemented, and nothing else is', () => {
    const names = NAMES.map((n) => n.name).sort();
    expect([...implemented].sort()).toEqual(names);
    expect(Object.keys(EXAMPLES).sort()).toEqual(names);
  });

  test('has a version for plain numbers when it is one for numbers', () => {
    const each = NAMES.filter((n) => n.how === 'each').map((n) => n.name);
    expect(Object.keys(real).sort()).toEqual(each.sort());
  });

  test.each(NAMES)('$sig', ({ name, args: [least, most] }) => {
    for (const [want, ...args] of EXAMPLES[name]) {
      expect(args.length).toBeGreaterThanOrEqual(least);
      expect(args.length).toBeLessThanOrEqual(most);
      const got = run(name, ...args);
      const what = `${name}(${args.map(show).join(', ')})`;
      if (typeof want === 'function') expect(want(got), `${what} = ${show(got)}`).toBe(true);
      else expectSame(got, want, what);
    }
  });

  test('gives numbers to the engine the same way', () => {
    for (const { name, how } of NAMES) {
      if (how !== 'each') continue;
      for (const [, ...args] of EXAMPLES[name]) {
        if (!args.every((x) => typeof x === 'number')) continue;
        expectSame(real[name](...args), run(name, ...args), name);
      }
    }
  });
});

suite('functions of numbers', () => {
  test('go into everything that has numbers in it', () => {
    expectSame(run('relu', L(v(-1, 2), 3)), L(v(0, 2), 3), 'a list of vectors');
    expectSame(run('sqrt', M([1, 4], [9, 16])), M([1, 2], [3, 4]), 'a matrix');
    expectSame(run('sqrt', col(4)), 2, 'one entry');
    expectSame(run('sqrt', true), 1, 'a condition');
    expectSame(run('max', L(1, 2), L(5, 0)), L(5, 2), 'several lists');
    const both = run('sqrt', square) as FnValue;
    expect(both.call(-3)).toBe(3);
  });

  test('answer with complex numbers only when somebody asked for i', () => {
    expectSame(run('sqrt', -4), NaN, 'without i');
    expectSame(withI('sqrt', -4), z(0, 2), 'with i');
    expectSame(withI('ln', -1), z(0, PI), 'ln');
    expectSame(withI('arcsin', 0.5), PI / 6, 'where a real answer exists');
    expectSame(withI('sqrt', NaN), NaN, 'undefined stays undefined');
    expectSame(run('sin', z(1, 0)), Math.sin(1), 'a complex number that is real');
  });

  test('take a point of the plane for a complex number where that is meant', () => {
    expectSame(run('arg', make.point([0, 2])), PI / 2, 'arg');
    expectSame(run('conj', M([1, 2], [3, 4])), M([1, 2], [3, 4]), 'a matrix is real');
  });
});

suite('lists', () => {
  test('of numbers stand for vectors, other lists go member by member', () => {
    expectSame(run('softmax', L(0, 0)), L(0.5, 0.5), 'a list stays a list');
    expectSame(run('similarity', L(v(1, 0), v(0, 1)), v(1, 0)), L(1, 0), 'many against one');
    expectSame(run('entropy', L(v(1, 0), v(0.5, 0.5))), L(0, 1), 'many distributions');
    expectSame(run('det', L(v(1, 2), v(3, 4))), -2, 'rows');
    expectSame(run('rank', L(v(1, 2), v(1, 2, 3))), L(1, 1), 'no matrix, so one after the other');
    expectSame(run('area', run('rect', L(0, 1, 2), 0, 1, L(1, 4, 9))), L(1, 4, 9), 'bars');
    expectSame(run('onehot', L(1, 3), 3), L(v(1, 0, 0), v(0, 0, 1)), 'labels');
  });

  test('have to be equally long', () => {
    expect(() => run('segment', L(v(0, 0), v(1, 1)), L(v(0, 0)))).toThrow(
      'These lists have different lengths (2 and 1).'
    );
  });
});

suite('what goes wrong is said in plain words', () => {
  const wrong: [message: string, name: string, ...args: Value[]][] = [
    ['In sqrt(x), x has to be a number, not text.', 'sqrt', 'a'],
    ['In sqrt(x), x has to be a number, not a disk.', 'sqrt', disk],
    ['In gcd(a, b), a has to be a real number, not a complex number.', 'gcd', z(1, 1), 2],
    ['In circle(C, r), r has to be a number, not text.', 'circle', v(0, 0), 'r'],
    ['In line(P, Q), Q has to be a point, like (1, 2), not text.', 'line', v(0, 0), 'a'],
    ['In polygon(P, Q, R), P has to be a point, like (1, 2), not a number.', 'polygon', 1, 2, 3],
    ['In area(S), S has to be a shape, not a number.', 'area', 3],
    [
      'In det(A), A has to be a square matrix, and this one is 2 by 3.',
      'det',
      M([1, 2, 3], [4, 5, 6])
    ],
    [
      'In rotation(a, axis), axis has to be a direction in space, like (0, 0, 1), ' +
        'not a vector with 2 entries.',
      'rotation',
      1,
      v(0, 1)
    ],
    ['In identity(n), n has to be a whole number, 1 or more, not 2.5.', 'identity', 2.5],
    ['In zeros(n), n has to be at most 1000000, not 1×10⁹.', 'zeros', 1e9],
    ['In iterate(f, x, n), f has to be a function, not a number.', 'iterate', 3, 2, 1],
    ['In onehot(i, n), i has to be one of the places from 1 to 4, not 5.', 'onehot', 5, 4],
    ['In morph(S, T, t), S has to be a shape or a number, not text.', 'morph', 'a', 'b', 0.5],
    [
      'There are 2 unknowns but only 1 equation, so there is no single answer.',
      'solve',
      M([1, 2]),
      3
    ],
    ['This matrix has 2 rows, so there is no row 3.', 'row', M([1, 2], [3, 4]), 3],
    ['mse compares entry by entry, but these have 2 and 1 entries.', 'mse', v(1, 2), v(1)],
    ['6 numbers cannot be put into 2 by 4, which takes 8 numbers.', 'reshape', v(1, 2, 3, 4, 5, 6), 2, 4],
    ['5 numbers cannot be put into 2 rows of the same length.', 'reshape', v(1, 2, 3, 4, 5), 2],
    ['In normal(m, n), m has to be a whole number, 1 or more, not 0.', 'normal', 0, 1],
    ['Only numbers have an order, and here is text.', 'sort', L('b', 'a')],
    ['Shapes have no average. Their centers do.', 'mean', disk, tall],
    ['Only numbers and vectors have an average, and here is text.', 'mean', L(1, 'a')],
    ['Only numbers and vectors have an average, and here is text.', 'std', L('a', 1)],
    ['This needs values, not a function. Give it its input: f(x).', 'max', square],
    ['Write it as circle(C, r): outline of a circle.', 'circle', v(0, 0)],
    ['Write it as sqrt(x): square root.', 'sqrt'],
    ['There is no function called nope.', 'nope', 1]
  ];

  test.each(wrong)('%s', (message, name, ...args) => {
    expect(() => run(name, ...args)).toThrow(new MathError(message));
  });

  test('and is never anything else than a message for a person', () => {
    const things: Value[] = [
      0, -1.5, NaN, oo, true, 'text', z(1, 2), v(1, 2), v(1, 2, 3), col(1), M([1, 2], [3, 4]),
      M([1, 2, 3]), L(), L(1, 2), L('a', disk), L(v(1, 2), v(3, 4)), square, disk, tall,
      make.point([1, 2]), make.box([0, 0, 0], 1, 1, 1), make.group([])
    ];
    const roll = dice(5);
    const pick = () => things[Math.floor(roll() * things.length)];
    for (const { name, args: [least, most] } of NAMES) {
      for (let k = 0; k < 120; k++) {
        const n = least + Math.floor(roll() * (Math.min(most, 4) - least + 1));
        const args = Array.from({ length: n }, pick);
        try {
          const got = run(name, ...args);
          expect(got, name).toBeDefined();
          expect(got, name).not.toBeNull();
        } catch (e) {
          const said = `${name}(${args.map(show).join(', ')}): ${String(e)}`;
          expect(e instanceof MathError, said).toBe(true);
          expect((e as Error).message, said).toMatch(/^\S.*[.…]$/s);
          expect((e as Error).message, said).not.toMatch(/NaN|\[object|null/);
        }
      }
    }
  });
});

suite('chance', () => {
  const numbers = (value: Value): number[] => (value as ListValue).items as number[];
  const many = (seed: string, name: string, n: number) =>
    numbers(call(name, [n], { random: seeded(seed) }));

  test('is the same for the same seed, and different for another one', () => {
    expect(many('a', 'random', 5)).toEqual(many('a', 'random', 5));
    expect(many('a', 'random', 5)).not.toEqual(many('b', 'random', 5));
    const first = Array.from({ length: 200 }, (_, i) => seeded(`line:${i}`)());
    expect(new Set(first).size).toBe(200);
    // seeds that differ in one digit are not related: their first numbers spread evenly
    expect(Math.abs(first.reduce((a, b) => a + b) / 200 - 0.5)).toBeLessThan(0.07);
  });

  test('spreads evenly from 0 up to 1', () => {
    const xs = many('even', 'random', 100_000);
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
    const bins = numbers(run('hist', list(xs), 10));
    for (const n of bins) expect(Math.abs(n - 10_000)).toBeLessThan(500);
    const next = xs.slice(1).reduce((sum, x, i) => sum + (x - 0.5) * (xs[i] - 0.5), 0) / xs.length;
    expect(Math.abs(next)).toBeLessThan(0.002);
  });

  test('follows the bell curve', () => {
    const xs = list(many('bell', 'normal', 100_001));
    expect(Math.abs(run('mean', xs) as number)).toBeLessThan(0.02);
    expect(Math.abs((run('var', xs) as number) - 1)).toBeLessThan(0.02);
    const inside = numbers(xs).filter((x) => Math.abs(x) < 1.96).length / 100_001;
    expect(Math.abs(inside - 0.95)).toBeLessThan(0.005);
  });

  test('shuffling keeps everything and prefers no order', () => {
    const counts = new Map<string, number>();
    const { random } = { random: seeded('cards') };
    for (let k = 0; k < 6000; k++) {
      const order = numbers(call('shuffle', [L(1, 2, 3)], { random })).join('');
      counts.set(order, (counts.get(order) ?? 0) + 1);
    }
    expect([...counts.keys()].sort()).toEqual(['123', '132', '213', '231', '312', '321']);
    for (const n of counts.values()) expect(Math.abs(n - 1000)).toBeLessThan(150);
    expect(run('shuffle', v(4, 4))).toEqual(v(4, 4));
  });
});

suite('through a function', () => {
  const shear = fn((x, y) => v((x as number) + (y as number), y as number), 2);

  test('of the coordinates', () => {
    expectSame(run('area', run('apply', shear, tall)), 8, 'a shear keeps area');
    expectSame(run('apply', shear, make.point([1, 1])), make.point([2, 1]), 'a point');
    const up = fn((x, y, w) => v(x as number, y as number, (w as number) + 1), 3);
    expectSame(run('apply', up, make.point([1, 2])), make.point([1, 2, 1]), 'into space');
  });

  test('of a vector, or of a complex number, whichever it takes', () => {
    const twice = fn((p) => run('scale', p, 2));
    expectSame(run('apply', twice, tall), make.rect(0, 0, 4, 8), 'vectors');
    const turn = fn((w) => {
      const { t, re, im } = w as { t: string; re: number; im: number };
      if (t !== 'complex') throw new MathError('Only for complex numbers.');
      return z(-im, re);
    });
    expectSame(run('apply', turn, tall), make.rect(-4, 0, 4, 2), 'complex numbers');
  });

  test('of something that could be both, as for a drawing of f(z)', () => {
    const through = (f: (z: Value) => Value, s: Value) => run('apply', fn(f), s);
    const unit = make.rect(0, 0, 1, 1);
    expectSame(through((w) => add(w, 1), make.point([1, 2])), make.point([2, 2]), 'z + 1');
    // e^z bends a square into a piece of a ring: from radius 1 to e, one radian wide
    expect(run('area', through((w) => run('exp', w), unit))).toBeCloseTo((E ** 2 - 1) / 2, 2);
    expectSame(through((w) => run('sin', w), make.point(O)), make.point(O), 'sin z at 0');
    const mirrored = through((w) => run('conj', w), make.point([1, 2]));
    expectSame(mirrored, make.point([1, -2]), 'the other one of a pair');
    // these have nothing to do with complex numbers
    const folded = through((w) => run('abs', w), make.point([-1, -2]));
    expectSame(folded, make.point([1, 2]), 'abs of every entry');
    const cut = through((w) => run('relu', w), make.point([-1, 2]));
    expectSame(cut, make.point([0, 2]), 'relu');
    const moved = through((w) => add(w, v(1, 0)), make.point([1, 2]));
    expectSame(moved, make.point([2, 2]), 'P + (1, 0)');
    // a function that looks something up may only know whole numbers
    const table = fn((p) => {
      const [k, y] = isVector(p) ? p.v : [];
      if (!Number.isInteger(k)) throw new MathError('Entries are found by whole numbers.');
      return v([5, 7, 9][k], y);
    });
    expectSame(run('apply', table, make.point([2, 1])), make.point([9, 1]), 'a table');
    // in space there is no doubt
    expectSame(through((w) => add(w, 1), make.point([1, 2, 3])), make.point([2, 3, 4]), 'space');
  });

  test('that gives no points says so', () => {
    const words = fn(() => 'a');
    expect(() => run('apply', words, tall)).toThrow('apply needs a function that gives points');
  });
});

suite('morphing', () => {
  test('lists of shapes that are not equally long', () => {
    const half = run('morph', L(disk), L(tall, tall), 0.5) as ListValue;
    expect(half.items).toHaveLength(2);
    expectSame(run('morph', L(disk), L(tall, tall), 1), L(tall, tall), 'the end');
  });

  test('at several times at once', () => {
    expectSame(run('morph', 0, 10, L(0, 0.5, 1)), L(0, 5, 10), 'numbers');
  });
});

suite('laws', () => {
  const number = fc.integer({ min: -9, max: 9 });
  const threeByThree = fc
    .array(number, { minLength: 9, maxLength: 9 })
    .map((d) => matrix(3, 3, d));
  const scores = fc.array(fc.double({ min: -50, max: 50, noNaN: true }), {
    minLength: 1,
    maxLength: 9
  });

  test('det(A Aᵀ) is the square of det(A)', async () => {
    await fc.assert(
      fc.property(threeByThree, (a) => {
        const product = run('apply', a, run('transpose', a));
        expect(run('det', product)).toBeCloseTo((run('det', a) as number) ** 2, 5);
      })
    );
  });

  test('rank and kernel share the columns', async () => {
    await fc.assert(
      fc.property(threeByThree, (a) => {
        const kernel = run('kernel', a) as ListValue;
        expect((run('rank', a) as number) + kernel.items.length).toBe(3);
        for (const x of kernel.items) expect(run('norm', run('apply', a, x))).toBeCloseTo(0, 9);
      })
    );
  });

  test('turning keeps area and length', async () => {
    await fc.assert(
      fc.property(fc.double({ min: -9, max: 9, noNaN: true }), (a) => {
        const corner = make.polygon([O, [3, 0], [3, 1], [1, 1], [1, 4], [0, 4]]);
        const turned = run('rotate', corner, a, v(1, 1));
        expect(run('area', turned)).toBeCloseTo(6, 10);
        expect(run('length', turned)).toBeCloseTo(14, 10);
      })
    );
  });

  test('softmax gives chances, and does not mind a shift', async () => {
    await fc.assert(
      fc.property(scores, fc.integer({ min: -100, max: 100 }), (xs, by) => {
        const p = run('softmax', vector(xs));
        expect(run('sum', p)).toBeCloseTo(1, 12);
        const shifted = run('softmax', vector(xs.map((x) => x + by)));
        expect(run('norm', run('diff', run('sort', shifted)))).toBeCloseTo(
          run('norm', run('diff', run('sort', p))) as number,
          9
        );
      })
    );
  });

  test('diff undoes cumsum, and sorting changes no total', async () => {
    await fc.assert(
      fc.property(fc.array(number, { minLength: 1 }), (xs) => {
        const total = run('cumsum', list(xs));
        expect(run('diff', total)).toEqual(list(xs.slice(1)));
        expect(run('sum', run('sort', list(xs)))).toBe(run('sum', list(xs)));
        expect(run('sum', run('hist', list(xs), 4))).toBe(xs.length);
      })
    );
  });
});
