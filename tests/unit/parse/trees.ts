import * as fc from 'fast-check';
import { behind, walk, type CmpOp, type Node } from '../../../src/lib/math/ast';
import { builtin } from '../../../src/lib/math/names';

/** Words that are known on the board the trees belong to. */
export const WORDS = new Set(['loss', 'weight']);

const letters = fc.constantFrom(...'xyzabcrtnkABST');
const functions = fc.constantFrom(...'fgFN');
const others = fc.constantFrom(
  'pi', 'e', 'i', 'infinity', 'alpha', 'theta', 'phi', 'epsilon', 'gamma', 'Delta', 'ell',
  'dx', 'dy', 'dtheta', 'ddf', 'dloss', 'loss', 'weight', 'x_hat', 'v_bar', 'dx_hat', 'dv_bar'
);
/** What Σ, ∫, lim, d/dx and ↦ can bind. */
const variables = fc.constantFrom('x', 'y', 't', 'n', 'theta', 'loss', 'x_hat');
const numbers = fc.oneof(
  { weight: 4, arbitrary: fc.nat(12) },
  { weight: 1, arbitrary: fc.constantFrom(0.5, 1.25, 100, 180, 0.001, 3.75, 1024) },
  // written with an e
  { weight: 1, arbitrary: fc.constantFrom(1e21, 1e-7, 2e-7, 1.5e-9, 6.02e23) }
);
const signs = fc.constantFrom<CmpOp>('=', '!=', '<', '<=', '>', '>=', '~');
const sides = fc.constantFrom<1 | -1 | undefined>(undefined, 1, -1);

const sym = (name: string): Node => ({ k: 'sym', name });
const num = (v: number): Node => ({ k: 'num', v });

/** Built-in functions with as many arguments as they take. */
const BUILTINS: readonly (readonly [name: string, count: number])[] = [
  ['sin', 1], ['cos', 1], ['ln', 1], ['exp', 1], ['arctan', 1], ['log', 1], ['log', 2],
  ['sqrt', 1], ['root', 2], ['cbrt', 1], ['floor', 1], ['ceil', 1], ['choose', 2],
  ['max', 2], ['gcd', 2], ['mean', 1], ['sum', 2], ['det', 1], ['rect', 4], ['norm', 1],
  ['random', 0], ['gamma', 1]
];

/** Under a bar `x = 2` says whose value it is, and `1, 2` are two values. */
const isPlace = (node: Node): boolean => node.k !== 'cmp' && node.k !== 'vec';

const list = (arb: fc.Arbitrary<Node>, min: number, max: number): fc.Arbitrary<Node[]> =>
  fc.array(arb, { minLength: min, maxLength: max });

/**
 * Trees the way the parser builds them. Left out is what nobody can write: a vector with one entry,
 * a list with none, and a call of what is not a function.
 */
export const { tree: trees } = fc.letrec<{
  tree: Node;
  leaf: Node;
  name: Node;
  func: Node;
  label: Node;
  test: Node;
}>((tie) => ({
  leaf: fc.oneof(
    { weight: 5, arbitrary: letters.map(sym) },
    { weight: 2, arbitrary: functions.map(sym) },
    { weight: 3, arbitrary: others.map(sym) },
    { weight: 5, arbitrary: numbers.map(num) }
  ),

  /** `v_1`, `A_{1,2}`, `x_{n+1}`, `v_{max}` */
  name: fc
    .tuple(letters, list(tie('label'), 1, 2))
    .map(([name, sub]): Node => ({ k: 'index', of: sym(name), sub })),
  label: fc.oneof(
    fc.nat(12).map(num),
    fc.constantFrom('n', 'k', 'x', 'max', 'theta').map(sym),
    fc
      .tuple(fc.constantFrom('n', 'k'), fc.constantFrom('+' as const, '-' as const), fc.nat(5))
      .map(([name, op, v]): Node => ({ k: 'bin', op, a: sym(name), b: num(v) })),
    fc
      .tuple(fc.integer({ min: 2, max: 9 }), fc.constantFrom('n', 'k'))
      .map(([v, name]): Node => ({ k: 'bin', op: '*', a: num(v), b: sym(name) }))
  ),

  /** What brackets can follow as in a call. */
  func: fc.oneof(
    { weight: 4, arbitrary: functions.map(sym) },
    { weight: 1, arbitrary: letters.map(sym) },
    { weight: 1, arbitrary: fc.constantFrom('loss', 'alpha', 'x_hat').map(sym) },
    {
      weight: 1,
      arbitrary: fc
        .tuple(functions, fc.nat(3))
        .map(([f, v]): Node => ({ k: 'index', of: sym(f), sub: [num(v)] }))
    },
    {
      weight: 2,
      arbitrary: fc
        .tuple(functions, fc.integer({ min: 1, max: 5 }))
        .map(([f, n]): Node => ({ k: 'prime', a: sym(f), n }))
    },
    {
      weight: 1,
      arbitrary: fc
        .tuple(functions, fc.constantFrom<Node>(num(2), { k: 'neg', a: num(1) }, sym('n')))
        .map(([f, b]): Node => ({ k: 'bin', op: '^', a: sym(f), b }))
    },
    {
      weight: 1,
      arbitrary: fc
        .tuple(fc.constantFrom('df', 'dF', 'dx', 'dloss'), fc.constantFrom('dx', 'dt', 'dtheta'))
        .map(([a, b]): Node => ({ k: 'bin', op: '/', a: sym(a), b: sym(b) }))
    }
  ),

  /** Something that is true or not. */
  test: fc.oneof(
    { maxDepth: 4, depthSize: 'small' },
    fc
      .tuple(fc.array(signs, { minLength: 1, maxLength: 2 }), list(tie('tree'), 3, 3))
      .map(([ops, items]): Node => ({ k: 'cmp', ops, items: items.slice(0, ops.length + 1) })),
    fc
      .tuple(tie('tree'), tie('tree'), tie('tree'))
      .map(([x, from, to]): Node => ({ k: 'cmp', ops: ['in'], items: [x, { k: 'run', from, to }] })),
    fc
      .tuple(fc.constantFrom('and' as const, 'or' as const), list(tie('test'), 2, 3))
      .map(([op, items]): Node => ({ k: 'logic', op, items })),
    tie('test').map((item): Node => ({ k: 'logic', op: 'not', items: [item] }))
  ),

  tree: fc.oneof(
    { maxDepth: 5, depthSize: 'small', withCrossShrink: true },
    { weight: 6, arbitrary: tie('leaf') },
    { weight: 2, arbitrary: tie('name') },
    { weight: 3, arbitrary: tie('tree').map((a): Node => ({ k: 'neg', a })) },
    {
      weight: 12,
      arbitrary: fc
        .tuple(
          fc.constantFrom('+', '-', '*', '*', '/', '/', '^', '^', 'dot', 'cross', 'odot', 'mod'),
          tie('tree'),
          tie('tree')
        )
        .map(([op, a, b]) => ({ k: 'bin', op, a, b }) as Node)
    },
    {
      // f(x)^2, x(8 - x)^2, n(n - 1)!
      weight: 2,
      arbitrary: fc
        .tuple(tie('func'), list(tie('tree'), 1, 2), fc.constantFrom('^', '!', '_', '^^'), tie('leaf'))
        .map(([f, args, mark, b]): Node => {
          const made: Node = { k: 'call', f, args, maybe: true };
          if (mark === '!') return behind({ k: 'fact', a: made });
          if (mark === '_') return behind({ k: 'index', of: made, sub: [num(1)] });
          const once: Node = behind({ k: 'bin', op: '^', a: made, b });
          return mark === '^' ? once : behind({ k: 'fact', a: once });
        })
    },
    {
      weight: 4,
      arbitrary: fc
        .tuple(fc.constantFrom(...BUILTINS), list(tie('tree'), 4, 4))
        .map(([[name, count], all]): Node => {
          return { k: 'call', f: sym(name), args: all.slice(0, count) };
        })
    },
    {
      weight: 4,
      arbitrary: fc
        .tuple(tie('func'), list(tie('tree'), 1, 3))
        .map(([f, args]): Node => ({ k: 'call', f, args, maybe: true }))
    },
    {
      weight: 1,
      arbitrary: fc
        .tuple(tie('tree'), fc.integer({ min: 1, max: 3 }))
        .map(([a, n]): Node => ({ k: 'prime', a, n }))
    },
    { weight: 1, arbitrary: tie('tree').map((a): Node => ({ k: 'fact', a })) },
    {
      weight: 1,
      arbitrary: fc
        .tuple(fc.boolean(), tie('tree'))
        .map(([double, a]): Node => ({ k: 'bars', double, a }))
    },
    {
      weight: 1,
      arbitrary: fc
        // ‖v‖_2 is ‖v‖
        .tuple(tie('tree').filter((n) => n.k !== 'bars'), list(tie('label'), 1, 2))
        .map(([of, sub]): Node => ({ k: 'index', of, sub }))
    },
    { weight: 2, arbitrary: list(tie('tree'), 2, 3).map((items): Node => ({ k: 'vec', items })) },
    {
      weight: 1,
      arbitrary: list(tie('tree'), 1, 3).map((items): Node => ({ k: 'vec', items, col: true }))
    },
    {
      weight: 1,
      arbitrary: fc
        .integer({ min: 2, max: 3 })
        .chain((n) => fc.array(list(tie('tree'), n, n), { minLength: 1, maxLength: 2 }))
        .map((rows): Node => ({ k: 'mat', rows }))
    },
    { weight: 1, arbitrary: list(tie('tree'), 1, 3).map((items): Node => ({ k: 'list', items })) },
    {
      weight: 1,
      arbitrary: fc
        .tuple(tie('tree'), fc.option(tie('tree'), { nil: undefined }), tie('tree'))
        .map(([from, next, to]): Node => ({ k: 'dots', from, ...(next && { next }), to }))
    },
    {
      weight: 1,
      arbitrary: fc
        .tuple(tie('tree'), tie('tree'))
        .map(([from, to]): Node => ({ k: 'run', from, to }))
    },
    {
      weight: 3,
      arbitrary: fc
        .tuple(
          fc.constantFrom('sum' as const, 'prod' as const),
          fc.oneof(
            fc.constant({}),
            fc.record({
              v: variables,
              // n = 1 → 10 says both ends at once
              from: tie('tree').filter((n) => n.k !== 'run'),
              to: tie('tree')
            }),
            fc.record({
              over: fc.oneof(
                list(variables.map(sym), 1, 2),
                // Σ with x = 1 under it counts from 1
                list(tie('test').filter((n) => n.k !== 'cmp' || n.ops[0] !== '='), 1, 2)
              )
            })
          ),
          tie('tree')
        )
        .map(([op, range, body]): Node => ({ k: 'big', op, ...range, body }))
    },
    {
      weight: 2,
      arbitrary: fc
        .tuple(
          variables,
          fc.option(fc.record({ from: tie('tree'), to: tie('tree') }), { nil: {} }),
          tie('tree')
        )
        .map(([v, ends, body]): Node => ({ k: 'int', v, ...ends, body }))
    },
    {
      weight: 2,
      arbitrary: fc
        .tuple(variables, fc.integer({ min: 1, max: 3 }), tie('tree'), fc.boolean())
        .map(([v, n, body, partial]): Node => {
          return { k: 'deriv', v, n, body, ...(partial && { partial }) };
        })
    },
    {
      weight: 1,
      arbitrary: fc
        .tuple(variables, tie('tree'), sides, tie('tree'))
        .map(([v, to, side, body]): Node => ({ k: 'lim', v, to, ...(side && { side }), body }))
    },
    {
      weight: 1,
      arbitrary: fc
        .tuple(
          fc.array(fc.record({ value: tie('tree'), when: tie('test') }), {
            minLength: 1,
            maxLength: 2
          }),
          fc.option(tie('tree').map((value) => ({ value })), { nil: undefined })
        )
        .map(([rows, last]): Node => ({ k: 'cases', rows: last ? [...rows, last] : rows }))
    },
    {
      weight: 1,
      arbitrary: fc
        .tuple(tie('tree'), tie('test'))
        .map(([body, cond]): Node => ({ k: 'when', body, cond }))
    },
    { weight: 1, arbitrary: tie('test') },
    {
      weight: 1,
      arbitrary: fc
        .tuple(fc.uniqueArray(variables, { minLength: 1, maxLength: 2 }), tie('tree'))
        .map(([params, body]): Node => ({ k: 'fun', params, body }))
    },
    {
      weight: 1,
      arbitrary: fc
        .tuple(
          fc.constantFrom('f', 'F', 'loss'),
          fc.option(list(tie('tree'), 1, 2), { nil: undefined })
        )
        .map(([f, at]): Node => {
          const slopes: Node = { k: 'call', f: sym('nabla'), args: [sym(f)] };
          return at ? { k: 'call', f: slopes, args: at } : slopes;
        })
    },
    {
      weight: 3,
      arbitrary: fc
        .tuple(
          fc.uniqueArray(variables, { minLength: 0, maxLength: 2 }),
          tie('tree'),
          list(tie('tree').filter(isPlace), 4, 4),
          fc.boolean()
        )
        .map(([params, body, values, isRange]): Node => {
          const count = params.length || 1;
          const at = (args: Node[]): Node => {
            return { k: 'call', f: { k: 'fun', params, body, bar: true }, args };
          };
          const from = at(values.slice(0, count));
          return isRange ? { k: 'bin', op: '-', a: at(values.slice(2, 2 + count)), b: from } : from;
        })
    }
  )
}));

/**
 * Trees that can be typed. In typed text `(x ↦ x^2) (3)` is always a call, so a function without a
 * name cannot be multiplied by what is in brackets.
 */
export const typedTrees = trees.filter((tree) => {
  let isTyped = true;
  walk(tree, (n) => {
    if (n.k === 'bin' && n.op === '*' && lastFactor(n.a).k === 'fun') isTyped = false;
    return isTyped;
  });
  return isTyped;
});

const lastFactor = (node: Node): Node => (node.k === 'bin' ? lastFactor(node.b) : node);

for (const [name] of BUILTINS) if (!builtin(name)) throw new Error(`${name} is not built in`);
