import {
  children,
  COUNTING,
  flatName,
  sym,
  type Deriv,
  type Fun,
  type Integral,
  type Limit,
  type Node
} from '../ast';
import { builtin } from '../names';
import {
  Accumulated,
  integral as area,
  isClose,
  limit as limitAt,
  limitOfTerms as limitWhenCounting,
  Routine
} from '../num/calculus';
import { entry as entryOf } from '../num/ops';
import { isMatrix, isVector, MathError, vector, type Value } from '../value';
import { arithmetic } from './arithmetic';
import { apply } from './calls';
import { mix, type Code, type Js } from './code';
import type { Compiler } from './compile';
import type { Bound, Entry, Kept, Proc, Run } from './entry';
import { Frame, withName, type Env, type Local } from './frame';
import { isLikeMatrix } from './kinds';
import { limitOfTerms } from './series';
import {
  functionIn,
  isUnrelated,
  mentions,
  NoFormula,
  partialOf,
  placeNamed,
  slopeAtPlace,
  unfold,
  type Place
} from './unfold';
import { integralOf, limitOf, plainNumber, slopeOf } from './values';

/**
 * Calculus on the board is always the exact thing: what the ratio or the sum approaches. A formula
 * is used whenever there is one, because it is both faster and more accurate, and careful
 * numerical work otherwise.
 */

function formula(c: Compiler, node: Node, env: Env): { tree: Node; met: Set<string> } | null {
  const met = new Set<string>();
  const held = [...env.names].filter(([, local]) => local.shallow).map(([name]) => name);
  try {
    const tree = unfold(node, env.line, c.host, { free: env.names.keys(), held, met });
    // t A B - t B A is zero for numbers, but who knows what A and B will be
    const open = [...met].filter((name) => isLikeMatrix(name) && !env.names.has(name));
    return open.length > 1 ? null : { tree, met };
  } catch (e) {
    if (e instanceof NoFormula) return null;
    throw e;
  }
}

/**
 * The formula where there is one, and what was measured where there is none. A formula takes every
 * name for a number, so when an input turns out to be a vector, it has to be measured after all.
 */
function inFormula(c: Compiler, node: Node, env: Env, measure: () => Code): Code {
  const found = formula(c, node, env);
  if (!found) return measure();
  const exact = c.code(found.tree, env);
  const inputs = [...found.met]
    .map((name) => env.names.get(name))
    .filter((local) => local?.any)
    .map((local) => local!.slot);
  if (!inputs.length) return exact;
  let other: Code;
  try {
    other = measure();
  } catch (e) {
    if (e instanceof MathError) return exact;
    throw e;
  }
  const run: Run = (w) =>
    inputs.every((slot) => typeof w[slot] === 'number') ? exact.run(w) : other.run(w);
  return mix([exact, other], run, exact.js);
}

/** `d/dx (…)`, `∂f/∂x`, at the current value of `x`. */
export function derivative(c: Compiler, node: Deriv, env: Env): Code {
  const { v, n, partial } = node;
  const there = slopeAtPlace(node, seenFrom(c, env));
  if (there) return c.code(there, env);
  const near = partial && partialOf(node, env.line, c.host, (name) => env.names.has(name));
  if (partial && !near) return derivative(c, { ...node, partial: false }, env);
  if (near) for (const name of near.held) c.held.add(name);
  const place = placeNamed(v, seenFrom(c, env));
  if (!place) related(c, node, env);
  return inFormula(c, node, env, () => measured(c, node, env, place, near ? near.entry : undefined));
}

function measured(
  c: Compiler,
  { v, n, partial, body: of }: Deriv,
  env: Env,
  place: Place | undefined,
  whole: Entry | undefined
): Code {
  const at = place ? c.code(place.node, env) : c.name(v, env);
  // to move w_1 is to move all of w, except that the other entries stay where they are
  const all = place && c.defined(place.entry, env);
  const slot = env.frame.slot();
  const inside = withName(env, place?.base ?? v, slot, partial);
  const body = whole
    ? c.invoke(
        c.variant(whole, c.use(whole), inside, true),
        whole.params.map((p) => c.code(sym(p), inside)),
        inside
      )
    : c.code(c.applied(of, env), inside);
  const run: Run = (w) =>
    slopeOf(
      (u) => {
        w[slot] = all ? withEntry(all.run(w), place.k, plainNumber(u)) : u;
        return body.run(w);
      },
      at.run(w),
      n
    );
  const parts = [c.without([slot], body), at, ...(all ? [all] : [])];
  return c.keep(mix(parts, run), env.frame);
}

function withEntry(of: Value, k: number, x: number): Value {
  if (!isVector(of)) throw new MathError('Only the entries of a vector can move one by one.');
  return vector(of.v.map((was, i) => (i === k - 1 ? x : was)), of.col);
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
  inputs: readonly string[],
  /** Whether these can be handed something else than a number. */
  any = true
): { inside: Env; done: (code: Code) => Proc } {
  const frame = new Frame();
  const names = new Map<string, Local>();
  for (const p of inputs) names.set(p, { slot: frame.slot(), base: env.level, any });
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
  const { inside, done } = nested(c, env, [u], false);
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
    if (!entry && !builtin(name)) {
      c.unwritten.add(name);
      return done(c.open(name, inside));
    }
    if (entry && entry.role !== 'function') return done(measuredPrime(c, at, order, inside));
  }
  const whole: Node = { ...at, f: { k: 'prime', a: f, n: order } };
  return done(inFormula(c, whole, inside, () => measuredPrime(c, at, order, inside)));
}

/** The slope of `f(u′)`, with `u′` in the first slot. */
function measuredPrime(c: Compiler, at: Node, order: number, inside: Env): Code {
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
  return mix([body], run);
}

/** What a quantity depends on and can change by itself. A step does not count. */
const variablesOf = (bound: Bound): string[] =>
  [...bound.on]
    .filter(([name, e]) => (e ? e.role === 'number' || e.role === 'running' : bound.needs.has(name)))
    .map(([name]) => name);

/** `∇f` as a function of the same inputs. */
export function gradient(c: Compiler, f: Node, env: Env): Proc {
  const name = flatName(f);
  const entry = name === null ? undefined : c.host.lookup(name, env.line);
  if (entry?.role !== 'function') {
    throw new MathError('∇ needs a function, like ∇f(1, 2) for f(x, y) = x²y.');
  }
  const { params } = entry;
  const { inside, done } = nested(c, env, params);
  const body = c.applied(f, env);
  const slopes = params.map((v) => partial(c, body, v, inside));
  const runs = slopes.map((p) => p.run);
  // the inputs are in the first slots
  return done(mix(slopes, (w) => together(runs.map((r) => r(w)), w, name!, params)));
}

/** All the slopes of a function in one arrow. An input that is a vector has as many as entries. */
function together(slopes: readonly Value[], w: readonly Value[], name: string, params: readonly string[]): Value {
  const isPlain = slopes.every((s, k) => (typeof w[k] === 'number' ? typeof s === 'number' : !isMatrix(s) || isMatrix(w[k])));
  if (!isPlain) {
    const all = params.map((v) => `∂${name}/∂${v}`).join(' and ');
    const say = params.length === 1 ? 'says' : 'say';
    throw new MathError(`${name} gives a vector, and ∇ is for functions that give a number. ${all} ${say} how it changes.`);
  }
  if (slopes.length === 1 && typeof slopes[0] !== 'number') return slopes[0];
  if (slopes.some(isMatrix)) {
    const v = params[slopes.findIndex(isMatrix)];
    throw new MathError(`${v} is a matrix, which has no place in an arrow. Take ∂${name}/∂${v}.`);
  }
  return vector(slopes.flatMap((s) => (isVector(s) ? [...s.v] : [plainNumber(s)])), true);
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
  const body = c.applied(target, env);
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
    // no formula: measure from 0, which is one antiderivative among all of them
    const whole: Integral = { ...node, from: { k: 'num', v: 0 }, to: sym(v) };
    return inFormula(c, node, env, () => integral(c, whole, env));
  }
  const from = c.code(node.from, env);
  const to = c.code(node.to, env);
  const slot = env.frame.slot();
  const inside = withName(env, v, slot);
  const body = c.code(c.applied(node.body, inside), inside);
  const along = c.along(body, slot);
  const routines = [new Routine()];
  const free = c.without([slot], body);
  const isFixed = [from, free].every(({ reads, axes }) => !reads.length && !axes.length);
  const kept = isFixed && to.reads.length ? new KeptAreas() : undefined;
  if (kept) c.kept.push(kept);
  const areaOf = kept?.over ?? area;
  const run: Run = (w) => {
    const a = plainNumber(from.run(w));
    const b = plainNumber(to.run(w));
    const quick = along(w);
    if (quick) return areaOf(quick, a, b, routines[0]);
    const f = (u: number) => {
      w[slot] = u;
      return body.run(w);
    };
    return integralOf(f, a, b, routines);
  };
  let js: Js | undefined;
  if (numeric(from, to, body)) {
    const f = `(v${slot})=>{${body.js!.pre}return ${body.js!.out}}`;
    js = {
      pre: from.js!.pre + to.js!.pre,
      out: `${c.w.hold(areaOf)}(${f},${from.js!.out},${to.js!.out},${c.w.hold(routines[0])})`
    };
  }
  return c.keep(mix([from, to, free], run, js), env.frame);
}

/** Areas of one function that all begin in the same place, as in `F(x) = ∫_0^x f(t) dt`. */
class KeptAreas implements Kept {
  private known: Accumulated | undefined;

  readonly over: typeof area = (f, a, b, routine) =>
    isClose() ? (this.known ??= new Accumulated(f, a)).upTo(b) : area(f, a, b, routine);

  clear(): () => void {
    const { known } = this;
    this.known = undefined;
    return () => {
      this.known = known;
    };
  }
}

/** The largest power of two that still has a reciprocal. */
const FARTHEST = 2 ** 1022;

export function limit(c: Compiler, node: Limit, env: Env): Code {
  const endless = withoutEnd(node);
  if (endless) return c.code(endless, env);
  const to = c.code(node.to, env);
  const slot = env.frame.slot();
  const inside = withName(env, node.v, slot);
  const body = c.code(c.applied(node.body, inside), inside);
  // x_n exists only for whole n, so it has to be followed term by term. A formula can jump ahead, but
  // for something that counts it does not matter either what happens in between: sin(π n) is 0
  const stepwise = usesTerms(node.body, node.v)
    ? limitOfTerms
    : COUNTING.has(node.v)
      ? (g: (n: number) => number) => limitWhenCounting(g, FARTHEST)
      : undefined;
  const run: Run = (w) => {
    const at = plainNumber(to.run(w));
    const f = (u: number) => {
      w[slot] = u;
      return body.run(w);
    };
    return limitOf(f, at, node.side ?? 1, (g) =>
      stepwise && at === Infinity ? stepwise(g) : limitAt(g, at, node.side)
    );
  };
  return c.keep(mix([to, c.without([slot], body)], run), env.frame);
}

/** The limit of the sums, or of the areas, up to ever larger `n`: that is what one without an end means. */
function withoutEnd({ v, to, body }: Limit): Node | undefined {
  if (to.k !== 'sym' || to.name !== 'infinity' || (body.k !== 'big' && body.k !== 'int')) return undefined;
  const { from, to: end } = body;
  if (!from || end?.k !== 'sym' || end.name !== v || mentions(from, v)) return undefined;
  return body.v === v || mentions(body.body, v) ? undefined : { ...body, to };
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

