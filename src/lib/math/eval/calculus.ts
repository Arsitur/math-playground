import {
  children,
  flatName,
  sym,
  type Deriv,
  type Fun,
  type Integral,
  type Limit,
  type Node
} from '../ast';
import { builtin } from '../names';
import { integral as area, limit as limitAt } from '../num/calculus';
import { entry as entryOf } from '../num/ops';
import { MathError, vector } from '../value';
import { arithmetic } from './arithmetic';
import { apply } from './calls';
import { mix, type Code, type Js } from './code';
import type { Compiler } from './compile';
import type { Bound, Entry, Proc, Run } from './entry';
import { Frame, withName, type Env, type Local } from './frame';
import { limitOfTerms } from './series';
import {
  applied,
  functionIn,
  isUnrelated,
  mentions,
  NoFormula,
  slopeAtPlace,
  unfold
} from './unfold';
import { integralOf, numberAt, plainNumber, slopeOf } from './values';

/**
 * Calculus on the board is always the exact thing: what the ratio or the sum approaches. A formula
 * is used whenever there is one, because it is both faster and more accurate, and careful
 * numerical work otherwise.
 */

const formula = (c: Compiler, node: Node, env: Env): Node | null => {
  try {
    const held = [...env.names].filter(([, local]) => local.shallow).map(([name]) => name);
    return unfold(node, env.line, c.host, { free: env.names.keys(), held });
  } catch (e) {
    if (e instanceof NoFormula) return null;
    throw e;
  }
};

/** `d/dx (…)`, `∂f/∂x`, at the current value of `x`. */
export function derivative(c: Compiler, node: Deriv, env: Env): Code {
  const { v, n, partial } = node;
  const there = slopeAtPlace(node, seenFrom(c, env));
  if (there) return c.code(there, env);
  related(c, node, env);
  const tree = formula(c, node, env);
  if (tree) return c.code(tree, env);

  const at = c.name(v, env);
  const slot = env.frame.slot();
  const inside = withName(env, v, slot, partial);
  const name = flatName(node.body);
  const whole = name === null || env.names.has(name) ? undefined : c.host.lookup(name, env.line);
  const body =
    partial && whole?.role === 'value'
      ? c.invoke(c.variant(whole, c.use(whole), inside, true), [], inside)
      : c.code(applied(node.body, env.line, c.host), inside);
  const run: Run = (w) =>
    slopeOf(
      (u) => {
        w[slot] = u;
        return body.run(w);
      },
      at.run(w),
      n
    );
  return c.keep(mix([c.without([slot], body), at], run), env.frame);
}

/** `dg/dx` for a `g(t)` that has nothing to do with `x` is zero, but nobody means that. */
function related(c: Compiler, { v, partial, body }: Deriv, env: Env): void {
  if (body.k === 'deriv') return related(c, { ...body, v }, env);
  const entry = functionIn(body, seenFrom(c, env));
  if (!entry || !isUnrelated(entry, v, env.line, c.host)) return;
  const { name, params } = entry;
  const d = partial ? '∂' : 'd';
  throw new MathError(`${name} takes ${params.join(', ')}, and no ${v}. Write ${d}${name}/${d}${params[0]}.`);
}

/** A small function made on the spot, which sees the names around it. */
function nested(
  c: Compiler,
  env: Env,
  inputs: readonly string[]
): { inside: Env; done: (code: Code) => Proc } {
  const frame = new Frame();
  const names = new Map<string, Local>();
  for (const p of inputs) names.set(p, { slot: frame.slot(), base: env.level });
  const around = new Map<string, number>();
  for (const [name, local] of env.names) {
    if (names.has(name)) continue;
    const slot = frame.slot();
    around.set(name, slot);
    names.set(name, { ...local, slot });
  }
  return {
    inside: { ...env, frame, names },
    done: (code) => {
      const given = new Map([...around].filter(([, slot]) => code.reads.includes(slot)));
      return c.proc(frame, inputs.length, code, given);
    }
  };
}

/** What names mean here, for whoever only cares about those of the board. */
export const seenFrom =
  (c: Compiler, env: Env) =>
  (name: string): Entry | undefined =>
    env.names.has(name) ? undefined : c.host.lookup(name, env.line);

/** `x ↦ x²` when it is only used here, with the names around it. */
export function onTheSpot(c: Compiler, { params, body }: Fun, env: Env): Proc {
  const { inside, done } = nested(c, env, params);
  return done(c.code(body, inside));
}

/** `f′` as a function of the input of `f`. */
export function prime(c: Compiler, f: Node, order: number, env: Env): Proc {
  const u = 'u′';
  const { inside, done } = nested(c, env, [u]);
  const at: Node = { k: 'call', f, args: [sym(u)] };
  const name = flatName(f);
  if (name !== null && !env.names.has(name)) {
    const entry = c.host.lookup(name, env.line);
    if (entry?.role === 'function' && entry.params.length !== 1) {
      throw new MathError(
        `${name} has several inputs. Write ∂${name}/∂${entry.params[0]} to say which one moves.`
      );
    }
    if (entry?.role === 'number' || entry?.role === 'running') {
      throw new MathError(`${name} is a number. ′ needs a function in front of it.`);
    }
    if (entry?.role === 'value' && !isFunctionValue(entry)) {
      // y′(3), where y is a quantity: its slope when what it depends on is 3
      const x = variableOf(entry, c.use(entry));
      const own = nested(c, env, [x]);
      return own.done(derivative(c, { k: 'deriv', v: x, n: order, body: f }, own.inside));
    }
    if (!entry && !builtin(name)) return done(c.open(name, inside));
    if (!entry || entry.role === 'function') {
      const tree = formula(c, { ...at, f: { k: 'prime', a: f, n: order } }, inside);
      if (tree) return done(c.code(tree, inside));
    }
  }
  const body = c.code(at, inside);
  const run: Run = (w) =>
    slopeOf(
      (x) => {
        w[0] = x;
        return body.run(w);
      },
      w[0],
      order
    );
  return done(mix([body], run));
}

const isFunctionValue = (entry: Entry): boolean => entry.body?.k === 'prime';

/** `y′` for a quantity: the slope in the one thing it depends on, where that is now. */
export function quantityPrime(c: Compiler, f: Node, order: number, env: Env): Code | undefined {
  const name = flatName(f);
  const entry = name === null || env.names.has(name) ? undefined : c.host.lookup(name, env.line);
  if (entry?.role !== 'value' || isFunctionValue(entry)) return undefined;
  const v = variableOf(entry, c.use(entry));
  return derivative(c, { k: 'deriv', v, n: order, body: f }, env);
}

/** What a quantity depends on and can change by itself. A step does not count. */
const variablesOf = (bound: Bound): string[] =>
  [...bound.on]
    .filter(([name, e]) => (e ? e.role === 'number' || e.role === 'running' : bound.needs.has(name)))
    .map(([name]) => name);

/** The name a quantity is a function of, when there is only one candidate. */
function variableOf(entry: Entry, bound: Bound): string {
  const names = variablesOf(bound);
  if (names.length === 1) return names[0];
  const { name } = entry;
  throw new MathError(
    names.length === 0
      ? `${name} does not depend on anything that can change.`
      : `${name} depends on ${names.join(', ')}. Write d/d${names[0]} ${name} to say which one moves.`
  );
}

/** `∇f` as a function of the same inputs. */
export function gradient(c: Compiler, f: Node, env: Env): Proc {
  const name = flatName(f);
  const entry = name === null ? undefined : c.host.lookup(name, env.line);
  if (entry?.role !== 'function') {
    throw new MathError('∇ needs a function, like ∇f(1, 2) for f(x, y) = x²y.');
  }
  const { inside, done } = nested(c, env, entry.params);
  const body = applied(f, env.line, c.host);
  return done(columnOf(entry.params.map((v) => partial(c, body, v, inside))));
}

const partial = (c: Compiler, body: Node, v: string, env: Env): Code =>
  derivative(c, { k: 'deriv', v, n: 1, body, partial: true }, env);

function columnOf(parts: readonly Code[]): Code {
  const runs = parts.map((p) => p.run);
  return mix(parts, (v) => vector(runs.map((r) => plainNumber(r(v))), true));
}

/** `∇f` with nothing after it: at the current values of its inputs. */
export function gradientHere(c: Compiler, f: Node, env: Env): Code {
  if (f.k === 'call') return apply(c, gradient(c, f.f, env), '∇', f.args, env);
  const name = flatName(f);
  const entry = name === null ? undefined : c.host.lookup(name, env.line);
  if (entry?.role === 'function') {
    return apply(c, gradient(c, f, env), '∇', entry.params.map(sym), env);
  }
  if (entry?.role === 'value') {
    const names = variablesOf(c.use(entry));
    return columnOf(names.map((v) => derivative(c, { k: 'deriv', v, n: 1, body: f }, env)));
  }
  throw new MathError('∇ needs a function after it, like ∇f.');
}

/** Divergence `∇ · F` and curl `∇ × F`. */
export function flowOf(c: Compiler, f: Node, op: 'dot' | 'cross', env: Env): Code {
  const target = f.k === 'call' ? f.f : f;
  const name = flatName(target);
  const entry = name === null ? undefined : c.host.lookup(name, env.line);
  const params = entry?.role === 'function' ? entry.params : [];
  if (params.length !== 2 && params.length !== 3) {
    const sign = op === 'dot' ? '·' : '×';
    throw new MathError(`∇ ${sign} needs a function from points to vectors, like F(x, y) = (-y, x).`);
  }
  const { inside, done } = nested(c, env, params);
  const body = applied(target, env.line, c.host);
  const slopes = params.map((v) => partial(c, body, v, inside));
  // ∂F_a / ∂x_b
  const part = (a: number, b: number) =>
    mix([slopes[b]], (v) => entryOf(slopes[b].run(v), [a + 1]));
  const less = (a: Code, b: Code) => arithmetic(c, '-', a, b);

  let code: Code;
  if (op === 'dot') {
    code = params.map((_, k) => part(k, k)).reduce((a, b) => arithmetic(c, '+', a, b));
  } else if (params.length === 2) {
    code = less(part(1, 0), part(0, 1));
  } else {
    code = columnOf([
      less(part(2, 1), part(1, 2)),
      less(part(0, 2), part(2, 0)),
      less(part(1, 0), part(0, 1))
    ]);
  }
  const args = f.k === 'call' ? f.args : params.map(sym);
  return apply(c, done(code), op === 'dot' ? '∇·' : '∇×', args, env);
}

const numeric = (...codes: Code[]): boolean => codes.every((x) => x.js && !x.js.bool);

export function integral(c: Compiler, node: Integral, env: Env): Code {
  const { v } = node;
  if (!node.from || !node.to) {
    const tree = formula(c, node, env);
    if (tree) return c.code(tree, env);
    // no formula: measure from 0, which is one antiderivative among all of them
    return integral(c, { ...node, from: { k: 'num', v: 0 }, to: sym(v) }, env);
  }
  const from = c.code(node.from, env);
  const to = c.code(node.to, env);
  const slot = env.frame.slot();
  const body = c.code(node.body, withName(env, v, slot));
  const run: Run = (w) => {
    const a = plainNumber(from.run(w));
    const b = plainNumber(to.run(w));
    const f = (u: number) => {
      w[slot] = u;
      return body.run(w);
    };
    return integralOf(f, a, b);
  };
  let js: Js | undefined;
  if (numeric(from, to, body)) {
    const f = `(v${slot})=>{${body.js!.pre}return ${body.js!.out}}`;
    js = {
      pre: from.js!.pre + to.js!.pre,
      out: `${c.w.hold(area)}(${f},${from.js!.out},${to.js!.out})`
    };
  }
  return c.keep(mix([from, to, c.without([slot], body)], run, js), env.frame);
}

export function limit(c: Compiler, node: Limit, env: Env): Code {
  const to = c.code(node.to, env);
  const slot = env.frame.slot();
  const body = c.code(node.body, withName(env, node.v, slot));
  // x_n exists only for whole n, so it has to be followed term by term
  const stepwise = usesTerms(node.body, node.v);
  const run: Run = (w) => {
    const at = plainNumber(to.run(w));
    const f = (u: number) => {
      w[slot] = u;
      return numberAt(body.run(w), 0);
    };
    return stepwise && at === Infinity ? limitOfTerms(f) : limitAt(f, at, node.side);
  };
  return c.keep(mix([to, c.without([slot], body)], run), env.frame);
}

/** Whether `v` is used to count terms: `x_v`. */
function usesTerms(node: Node, v: string): boolean {
  let found = false;
  const look = (n: Node): void => {
    if (n.k === 'index' && n.sub.some((s) => mentions(s, v))) found = true;
    if (!found) for (const child of children(n)) look(child);
  };
  look(node);
  return found;
}

