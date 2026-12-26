import type { Bin, Cases, Cmp, Logic, Node } from '../ast';
import { call as callBuiltin } from '../num/builtins';
import { chose, choseWhole } from '../num/choices';
import { compare as compareValues, dot, neg, OPS, truthy } from '../num/ops';
import { minus, plus } from '../num/total';
import { isList, isMatrix, isVector, list, MathError, matrix, vector, type Value } from '../value';
import { flowOf } from './calculus';
import { mix, type Code, type Js } from './code';
import { ratio } from './change';
import type { Compiler } from './compile';
import type { Locals, Run } from './entry';
import type { Env } from './frame';
import { withoutI } from './identity';
import { reread } from './reread';
import { both, looseVector, plainNumber, tidy } from './values';

export function negative(c: Compiler, a: Code): Code {
  if (a.known !== undefined) return c.number(-a.known);
  return c.each1(a, neg, (x) => -x, (x) => `(-${x})`);
}

export function binary(c: Compiler, node: Bin, env: Env): Code {
  if (node.op === '/') {
    const exact = ratio(c, node, env);
    if (exact) return exact;
  }
  if (node.op === '^' && node.b.k === 'sym' && node.b.name === 'T' && !env.names.has('T')) {
    return transpose(c, c.code(node.a, env), node.b, env);
  }
  if (node.a.k === 'sym' && node.a.name === 'nabla' && (node.op === 'dot' || node.op === 'cross')) {
    return flowOf(c, node.b, node.op, env);
  }
  const kind = (n: Node) => c.kind(n, env);
  const meant = reread(node, { kind, inputs: (n) => c.inputs(n, env) });
  if (meant !== node) return c.code(meant, env);
  if (!env.names.has('I') && !c.host.lookup('I', env.line)) {
    const plain = withoutI(node, (n) => c.likely(n, env));
    if (plain !== node) return c.code(plain, env);
  }
  const a = c.code(node.a, env);
  const b = c.code(node.b, env);
  // v^T w is a number, not a 1 by 1 matrix
  if (node.op === '*' && node.a.k === 'bin' && node.a.op === '^' && node.a.b.k === 'sym' && node.a.b.name === 'T') {
    const left = c.code(node.a.a, env);
    const plain = arithmetic(c, '*', a, b);
    return {
      ...plain,
      run: (v) => {
        const y = b.run(v);
        const x = isVector(y) ? left.run(v) : undefined;
        return x !== undefined && isVector(x) ? dot(x, y) : plain.run(v);
      }
    };
  }
  return arithmetic(c, node.op, a, b);
}

export function arithmetic(c: Compiler, op: Bin['op'], a: Code, b: Code): Code {
  const slow = OPS[op];
  if (a.known !== undefined && b.known !== undefined) {
    const known = slow(a.known, b.known);
    if (typeof known === 'number') return c.number(known);
  }
  const ra = a.run;
  const rb = b.run;
  let run: Run;
  switch (op) {
    case '+':
      run = (v) => {
        const x = ra(v);
        const y = rb(v);
        return typeof x === 'number' && typeof y === 'number' ? plus(x, y) : slow(x, y);
      };
      break;
    case '-':
      run = (v) => {
        const x = ra(v);
        const y = rb(v);
        return typeof x === 'number' && typeof y === 'number' ? minus(x, y) : slow(x, y);
      };
      break;
    case '*':
    case 'dot':
    case 'cross':
    case 'odot':
      run = (v) => {
        const x = ra(v);
        const y = rb(v);
        return typeof x === 'number' && typeof y === 'number' ? x * y : slow(x, y);
      };
      break;
    case '/':
      run = (v) => {
        const x = ra(v);
        const y = rb(v);
        return typeof x === 'number' && typeof y === 'number' ? x / y : slow(x, y);
      };
      break;
    default:
      run = (v) => slow(ra(v), rb(v));
  }
  return mix([a, b], run, arithmeticText(c, op, a, b));
}

function arithmeticText(c: Compiler, op: Bin['op'], a: Code, b: Code): Js | undefined {
  if (!a.js || !b.js || a.js.bool || b.js.bool) return undefined;
  const x = a.js;
  const y = b.js;
  const pre = x.pre + y.pre;
  switch (op) {
    case '+':
    case '-':
      return { pre, out: `${c.w.hold(op === '+' ? plus : minus)}(${x.out},${y.out})` };
    case '/':
      return { pre, out: `(${x.out}/${y.out})` };
    case '*':
    case 'dot':
    case 'cross':
    case 'odot':
      return { pre, out: `(${x.out}*${y.out})` };
    case '^':
      if (b.known === 2) {
        const once = c.w.once(x);
        return { pre: once.pre, out: `(${once.out}*${once.out})` };
      }
      break;
    case 'mod':
      break;
  }
  return { pre, out: `${c.w.hold(OPS[op])}(${x.out},${y.out})` };
}

/** `A^T`. A number called T is still an exponent for numbers: `2^T`. */
function transpose(c: Compiler, a: Code, T: Node, env: Env): Code {
  const known = c.host.lookup('T', env.line);
  const exponent = known && c.code(T, env);
  const power = exponent && arithmetic(c, '^', a, exponent);
  return mix(power ? [a, power] : [a], (v) => {
    const x = a.run(v);
    if (isMatrix(x) || isVector(x)) return callBuiltin('transpose', [x], c.ctx);
    if (power) return power.run(v);
    throw new MathError('T has no value. (After a matrix, ^T turns rows into columns.)');
  });
}

export function vec(c: Compiler, nodes: readonly Node[], col: boolean, env: Env): Code {
  const items = nodes.map((n) => c.code(n, env));
  const runs = items.map((c) => c.run);
  return mix(items, (v) => {
    const xs = new Array<number>(runs.length);
    for (let k = 0; k < runs.length; k++) {
      const x = runs[k](v);
      if (typeof x !== 'number') return looseVector(runs.map((r) => r(v)), col);
      xs[k] = x;
    }
    return vector(xs, col);
  });
}

export function mat(c: Compiler, rows: readonly (readonly Node[])[], env: Env): Code {
  const wide = rows[0].length;
  if (rows.some((r) => r.length !== wide)) {
    throw new MathError('Every row of a matrix needs the same number of entries.');
  }
  const items = rows.flat().map((n) => c.code(n, env));
  const runs = items.map((c) => c.run);
  return mix(items, (v) =>
    matrix(
      rows.length,
      wide,
      runs.map((r) => {
        const x = r(v);
        if (typeof x !== 'number') throw new MathError('The entries of a matrix have to be numbers.');
        return x;
      })
    )
  );
}

export function dots(c: Compiler, node: Extract<Node, { k: 'dots' }>, env: Env): Code {
  const from = c.code(node.from, env);
  const next = node.next && c.code(node.next, env);
  const to = c.code(node.to, env);
  return mix(next ? [from, next, to] : [from, to], (v) => {
    const a = plainNumber(from.run(v));
    const b = plainNumber(to.run(v));
    const step = next ? plainNumber(next.run(v)) - a : b < a ? -1 : 1;
    if (step === 0 || !Number.isFinite((b - a) / step)) {
      throw new MathError('This list never gets to its end.');
    }
    const count = choseWhole((b - a) / step + 1e-9) + 1;
    if (count < 1) throw new MathError('This list counts away from its end.');
    if (count > 1e6) throw new MathError('That list is too long. Try a larger step.');
    return list(Array.from({ length: count }, (_, k) => tidy(a + k * step)));
  });
}

/** One side of a comparison. `[0, 3]` on the right of ∈ is an interval. */
export function side(c: Compiler, node: Node, env: Env): Code {
  if (node.k !== 'run') return c.code(node, env);
  const from = c.code(node.from, env);
  const to = c.code(node.to, env);
  return mix([from, to], (v) => list([from.run(v), to.run(v)]));
}

export function compare(c: Compiler, node: Cmp, env: Env): Code {
  const items = node.items.map((n) => side(c, n, env));
  const { ops } = node;
  const runs = items.map((c) => c.run);
  const run: Run =
    ops.length === 1
      ? (v) => compareValues(ops[0], runs[0](v), runs[1](v))
      : (v) => {
          const xs = runs.map((r) => r(v));
          return ops
            .map((op, k) => compareValues(op, xs[k], xs[k + 1]))
            .reduce((a, b) => both(a, b, (p, q) => p && q));
        };
  return mix(items, run, compareText(c, ops, items));
}

function compareText(c: Compiler, ops: Cmp['ops'], items: readonly Code[]): Js | undefined {
  if (!items.every((c) => c.js && !c.js.bool)) return undefined;
  if (!ops.every((op) => op === '<' || op === '<=' || op === '>' || op === '>=')) return undefined;
  const xs = items.map((item) => c.w.once(item.js!));
  const say = c.w.hold(chose);
  const pair = (op: string, a: string, b: string) => `${say}(${a}${op}${b},${a}-${b})`;
  return {
    pre: xs.map((x) => x.pre).join(''),
    out: `(${ops.map((op, k) => pair(op, xs[k].out, xs[k + 1].out)).join('&&')})`,
    bool: true
  };
}

export function logic(c: Compiler, node: Logic, env: Env): Code {
  const items = node.items.map((n) => c.code(n, env));
  const runs = items.map((c) => c.run);
  const text = items.every((c) => c.js?.bool);
  const pre = text ? items.map((c) => c.js!.pre).join('') : '';
  if (node.op === 'not') {
    return mix(
      items,
      (v) => both(runs[0](v), true, (p) => !p),
      text ? { pre, out: `!${items[0].js!.out}`, bool: true } : undefined
    );
  }
  const and = node.op === 'and';
  return mix(
    items,
    (v) => runs.map((r) => r(v)).reduce((a, b) => both(a, b, and ? (p, q) => p && q : (p, q) => p || q)),
    text
      ? { pre, out: `(${items.map((c) => c.js!.out).join(and ? '&&' : '||')})`, bool: true }
      : undefined
  );
}

export function cases(c: Compiler, node: Cases, env: Env): Code {
  const rows = node.rows.map((r) => ({
    value: c.code(r.value, env),
    when: r.when && c.code(r.when, env)
  }));
  const parts = rows.flatMap((r) => (r.when ? [r.value, r.when] : [r.value]));
  const run: Run = (v) => {
    for (let k = 0; k < rows.length; k++) {
      const { value, when } = rows[k];
      if (!when) return value.run(v);
      const yes = when.run(v);
      if (isList(yes)) return casesOfList(c, rows, k, v, yes.items.length);
      if (truthy(yes)) return value.run(v);
    }
    return NaN;
  };
  return mix(parts, run, casesText(c, rows));
}

/** `{x < 0: 0, x}` where `x` is a list: decided member by member. */
function casesOfList(c: Compiler, rows: { value: Code; when?: Code }[], from: number, v: Locals, n: number): Value {
  const at = (x: Value, j: number) => (isList(x) ? (x.items[j] ?? NaN) : x);
  const left = rows.slice(from).map((r) => ({ when: r.when?.run(v), value: r.value.run(v) }));
  return list(
    Array.from({ length: n }, (_, j) => {
      const row = left.find((r) => r.when === undefined || truthy(at(r.when, j)));
      return row ? at(row.value, j) : NaN;
    })
  );
}

function casesText(c: Compiler, rows: readonly { value: Code; when?: Code }[]): Js | undefined {
  if (!rows.every((r) => r.value.js && !r.value.js.bool && (!r.when || r.when.js?.bool))) {
    return undefined;
  }
  const t = c.w.temp();
  let text = `${t}=NaN;`;
  for (const { value, when } of [...rows].reverse()) {
    const then = `${value.js!.pre}${t}=${value.js!.out};`;
    text = when ? `${when.js!.pre}if(${when.js!.out}){${then}}else{${text}}` : then;
  }
  return { pre: `let ${t};{${text}}`, out: t };
}
