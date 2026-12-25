import * as fc from 'fast-check';
import { expect, test } from 'vitest';
import { Sheet } from './sheet';

/**
 * A second opinion on calculus. Boards are made up: a quantity `q`, functions `f` and `g` that use
 * it, and a question about them. Here everything is worked out by definition only: slopes by going
 * a little to both sides, areas by adding many pieces. What the board says must agree, and so must
 * the formula it gives while nobody has said what `x` is.
 *
 * Names mean on the inside what they mean outside: with `q = x^2` and `f(x) = x + q`, `f(3)` is
 * 3 + 9. Only what `∂/∂x` moves does not reach any further, unless it finds no `x` at all where it
 * looks: then it is `d/dx`.
 */

type E =
  | { k: 'num'; v: number }
  | { k: 'name'; name: string }
  | { k: 'op'; op: '+' | '-' | '*' | '/'; a: E; b: E }
  | { k: 'fn'; fn: 'sin' | 'cos' | 'square'; a: E }
  /** `x^2 (3 - x)`: a name and brackets side by side, either of them squared. */
  | { k: 'beside'; name: string; twice: boolean; a: E; again: boolean }
  | { k: 'call'; f: 'f' | 'g'; a: E }
  | { k: 'prime'; f: 'f' | 'g'; a: E }
  | { k: 'ratio'; f: 'f' | 'g'; a: E }
  | { k: 'deriv'; v: string; partial: boolean; body: E; at: E }
  | { k: 'here'; body: E }
  | { k: 'int'; v: string; to: E; body: E }
  | { k: 'grow'; v: string; body: E; to: E }
  | { k: 'at'; v: string; body: E; to: E }
  | { k: 'sum'; body: E };

interface Board {
  q: E;
  f: E;
  g: E;
}

const INPUT = { f: 'x', g: 't' } as const;

// ---------------------------------------------------------------- how it is written

function written(e: E): string {
  switch (e.k) {
    case 'num':
      return String(e.v);
    case 'name':
      return e.name;
    case 'op': {
      const [a, b] = [written(e.a), written(e.b)];
      if (e.op === '*') return `(${a})*(${b})`;
      if (e.op === '/') return `(${a})/((${b})^2 + 1)`;
      return `(${a} ${e.op} (${b}))`;
    }
    case 'fn':
      if (e.fn !== 'square') return `${e.fn}(${written(e.a)})`;
      return e.a.k === 'call' ? `(${written(e.a)}^2)` : `(${written(e.a)})^2`;
    case 'beside':
      return `(${e.name}${e.twice ? '^2' : ''} (${written(e.a)})${e.again ? '^2' : ''})`;
    case 'call':
      return `${e.f}(${written(e.a)})`;
    case 'prime':
      return `${e.f}'(${written(e.a)})`;
    case 'ratio':
      return `(d${e.f}/d${INPUT[e.f]}(${written(e.a)}))`;
    case 'deriv': {
      const d = e.partial ? '∂' : 'd';
      return `(${d}/${d}${e.v} (${written(e.body)}))|_{${e.v}=${written(e.at)}}`;
    }
    case 'here':
      return `(d/dx (${written(e.body)}))`;
    case 'int':
      return `(int_{0}^{${written(e.to)}} (${written(e.body)}) d${e.v})`;
    case 'grow':
      return `((${written(e.body)})|_{${e.v}=0}^{${written(e.to)}})`;
    case 'at':
      return `((${written(e.body)})|_{${e.v}=${written(e.to)}})`;
    case 'sum':
      return `(sum_{n=1}^{3} (${written(e.body)}))`;
  }
}

// ---------------------------------------------------------------- what it means

class Opinion {
  constructor(private readonly board: Board) {}

  /** `held`: names that count only where they are written, not inside `q`, `f` and `g`. */
  of(e: E, env: ReadonlyMap<string, number>, held: ReadonlyMap<string, number> = new Map()): number {
    const go = (e: E): number => this.of(e, env, held);
    const with1 = (name: string, x: number): [Map<string, number>, Map<string, number>] => {
      const free = new Map(held);
      free.delete(name);
      return [new Map(env).set(name, x), free];
    };
    switch (e.k) {
      case 'num':
        return e.v;
      case 'name': {
        const own = held.get(e.name) ?? env.get(e.name);
        if (own !== undefined) return own;
        if (e.name === 'q') return this.of(this.board.q, env);
        throw new Error(e.name);
      }
      case 'op': {
        const [a, b] = [go(e.a), go(e.b)];
        if (e.op === '+') return a + b;
        if (e.op === '-') return a - b;
        return e.op === '*' ? a * b : a / (b * b + 1);
      }
      case 'fn': {
        const x = go(e.a);
        if (e.fn === 'square') return x * x;
        // a slope is only known to so many digits, and the sine of a large one needs all of them
        return Math.abs(x) < 1e4 ? Math[e.fn](x) : NaN;
      }
      case 'beside': {
        const [x, y] = [go({ k: 'name', name: e.name }), go(e.a)];
        return (e.twice ? x * x : x) * (e.again ? y * y : y);
      }
      case 'call':
        return this.at(e.f, go(e.a), env);
      case 'prime':
      case 'ratio':
        return slope((x) => this.at(e.f, x, env), go(e.a));
      case 'here':
      case 'deriv': {
        const v = e.k === 'here' ? 'x' : e.v;
        const at = e.k === 'here' ? (held.get(v) ?? env.get(v)!) : go(e.at);
        const [inside, free] = with1(v, at);
        if (e.k === 'deriv' && e.partial) {
          // ∂/∂x f(3) can only mean the slope of f at 3
          if (e.body.k === 'call' && INPUT[e.body.f] === v && !mentions(e.body.a, v)) {
            const { f, a } = e.body;
            return slope((x) => this.at(f, x, inside), this.of(a, inside, free));
          }
          // ∂q/∂x is about what q itself is made of
          const body = e.body.k === 'name' && e.body.name === 'q' ? this.board.q : e.body;
          if (mentions(body, v)) return slope((x) => this.of(body, inside, new Map(free).set(v, x)), at);
        }
        return slope((x) => this.of(e.body, new Map(env).set(v, x), free), at);
      }
      case 'int':
        return area((x) => this.of(e.body, ...with1(e.v, x)), go(e.to));
      case 'grow':
        return this.of(e.body, ...with1(e.v, go(e.to))) - this.of(e.body, ...with1(e.v, 0));
      case 'at':
        return this.of(e.body, ...with1(e.v, go(e.to)));
      case 'sum':
        return [1, 2, 3].reduce((sum, n) => sum + this.of(e.body, ...with1('n', n)), 0);
    }
  }

  private at(f: 'f' | 'g', x: number, env: ReadonlyMap<string, number>): number {
    return this.of(this.board[f], new Map(env).set(INPUT[f], x));
  }
}

/** Whether `name` stands in there and means the one outside. */
function mentions(e: E, name: string): boolean {
  switch (e.k) {
    case 'num':
      return false;
    case 'name':
      return e.name === name;
    case 'op':
      return mentions(e.a, name) || mentions(e.b, name);
    case 'beside':
      return e.name === name || mentions(e.a, name);
    case 'here':
      return name === 'x' || mentions(e.body, name);
    case 'sum':
      return name !== 'n' && mentions(e.body, name);
    case 'deriv':
      return mentions(e.at, name) || (e.v !== name && mentions(e.body, name));
    case 'int':
    case 'grow':
    case 'at':
      return mentions(e.to, name) || (e.v !== name && mentions(e.body, name));
    default:
      return mentions(e.a, name);
  }
}

let inside = 0;

/**
 * A slope, or nothing when smaller steps give another answer. A slope of a slope of a slope is
 * mostly noise when it is worked out like this.
 */
function slope(f: (x: number) => number, x: number): number {
  if (inside === 2) return NaN;
  inside++;
  const by = (h: number) => (f(x + h) - f(x - h)) / (2 * h);
  const [far, near, nearest] = [by(4e-3), by(2e-3), by(1e-3)];
  inside--;
  const [rough, fine] = [(4 * near - far) / 3, (4 * nearest - near) / 3];
  return Math.abs(rough - fine) < 1e-4 * Math.max(1, Math.abs(fine)) ? fine : NaN;
}

/** The area, or nothing when finer pieces give another answer. */
function area(f: (x: number) => number, to: number): number {
  if (!(Math.abs(to) < 100)) return NaN;
  const n = Math.max(8, Math.ceil(Math.abs(to) * 2));
  const [rough, fine] = [pieces(f, to, n), pieces(f, to, 2 * n)];
  return Math.abs(rough - fine) < 1e-5 * Math.max(1, Math.abs(fine)) ? fine : NaN;
}

/** Gauss: three places in every piece. */
function pieces(f: (x: number) => number, to: number, n: number): number {
  const h = to / n;
  const off = (h / 2) * Math.sqrt(3 / 5);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const mid = (i + 0.5) * h;
    sum += 5 * f(mid - off) + 8 * f(mid) + 5 * f(mid + off);
  }
  return (sum * h) / 18;
}

// ---------------------------------------------------------------- made up boards

const num = fc.integer({ min: 0, max: 3 }).map((v): E => ({ k: 'num', v }));

/** What goes into a function, or where to look: `x`, `2`, `x + 1`. */
function simple(names: readonly string[]): fc.Arbitrary<E> {
  const name = fc.constantFrom(...names).map((name): E => ({ k: 'name', name }));
  const both = fc.tuple(fc.constantFrom('+', '-', '*'), name, num);
  return fc.oneof(
    { withCrossShrink: true },
    name,
    num,
    both.map(([op, a, b]) => ({ k: 'op', op, a, b }) as E)
  );
}

/** An expression that may use these names, functions and ways to work something out. */
function expressions(names: readonly string[], fns: readonly ('f' | 'g')[], calculus: boolean, depth: number): fc.Arbitrary<E> {
  const name = fc.constantFrom(...names).map((name): E => ({ k: 'name', name }));
  if (depth === 0) return fc.oneof({ weight: 3, arbitrary: name }, { weight: 1, arbitrary: num });
  const next = expressions(names, fns, calculus && depth > 1, depth - 1);
  const small = simple(names);
  const choices: fc.WeightedArbitrary<E>[] = [
    { weight: 2, arbitrary: name },
    {
      weight: 3,
      arbitrary: fc
        .tuple(fc.constantFrom('+', '-', '*', '/'), next, next)
        .map(([op, a, b]) => ({ k: 'op', op, a, b }) as E)
    },
    {
      weight: 2,
      arbitrary: fc
        .tuple(fc.constantFrom('sin', 'cos', 'square'), next)
        .map(([fn, a]) => ({ k: 'fn', fn, a }) as E)
    },
    {
      weight: 2,
      arbitrary: fc
        .tuple(fc.constantFrom(...names), fc.boolean(), next, fc.boolean())
        .map(([name, twice, a, again]): E => ({ k: 'beside', name, twice, a, again }))
    }
  ];
  if (fns.length) {
    choices.push({
      weight: 4,
      arbitrary: fc
        .tuple(fc.constantFrom('call', 'call', 'prime', 'ratio'), fc.constantFrom(...fns), small)
        .map(([k, f, a]) => ({ k, f, a }) as E)
    });
  }
  if (calculus) {
    const v = fc.constantFrom('x', 't', 'u');
    const inside = v.chain((v) =>
      fc.tuple(fc.constant(v), expressions([...new Set([...names, v])], fns, false, 1), small)
    );
    choices.push(
      { weight: 2, arbitrary: inside.map(([v, body, to]): E => ({ k: 'int', v, body, to })) },
      { weight: 2, arbitrary: inside.map(([v, body, to]): E => ({ k: 'grow', v, body, to })) },
      { weight: 2, arbitrary: inside.map(([v, body, to]): E => ({ k: 'at', v, body, to })) },
      {
        weight: 3,
        arbitrary: fc
          .tuple(inside, fc.boolean())
          .map(([[v, body, at], partial]): E => ({ k: 'deriv', v, partial, body, at }))
      },
      { weight: 1, arbitrary: next.map((body): E => ({ k: 'here', body })) },
      {
        weight: 1,
        arbitrary: expressions([...names, 'n'], fns, false, 1).map((body): E => ({ k: 'sum', body }))
      }
    );
  }
  return fc.oneof({ withCrossShrink: true }, ...choices);
}

const boards = fc.record({
  q: expressions(['x', 'a'], [], false, 1),
  f: expressions(['x', 'a', 'q'], [], true, 2),
  g: expressions(['t', 'x', 'q'], ['f'], false, 2),
  ask: expressions(['x', 'a', 'q'], ['f', 'g'], true, 2)
});

const A = 2;
const X = 1.3;
/** `RUNS=5000` looks for what happens once in a blue moon. */
const RUNS = Number(process.env.RUNS ?? 300);

/** Only what the board and the second opinion can both work out well. */
const isTame = (x: number): boolean => Number.isFinite(x) && Math.abs(x) < 1e6;

function agree(x: unknown, y: number, about: string): void {
  expect(typeof x, about).toBe('number');
  const off = Math.abs((x as number) - y) / Math.max(1, Math.abs(y));
  expect(off, `${about}: the board says ${x}, by hand it is ${y}`).toBeLessThan(2e-4);
}

test('the board, its formulas and the definitions agree', async () => {
  await fc.assert(
    fc.property(boards, (board) => {
      const y = new Opinion(board).of(board.ask, new Map([['x', X], ['a', A]]));
      fc.pre(isTame(y));
      const given = [
        `q = ${written(board.q)}`,
        `f(x) = ${written(board.f)}`,
        `g(t) = ${written(board.g)}`,
        `a = ${A}`
      ];
      const ask = written(board.ask);
      const about = [...given, ask].join('   ');
      const known = new Sheet(...given, `x = ${X}`);
      agree(known.value(ask), y, about);

      const open = new Sheet(...given);
      const { formula, exact, value } = open.ask(ask).parts[0] ?? {};
      if (typeof value === 'number') agree(value, y, `without x: ${about}`);
      const tree = formula ?? exact;
      if (!tree) return;
      // the formula has to stand on its own, without f and g. ∂ leaves q as it is
      const alone = new Sheet(given[0], `a = ${A}`, `x = ${X}`);
      const { parts, problem } = alone.read(alone.tex(tree));
      expect(problem, `${tree}: ${about}`).toBeUndefined();
      agree(parts[0].value, y, `the formula ${tree}: ${about}`);
    }),
    { numRuns: RUNS }
  );
}, 200 * RUNS);
