import {
  asProduct,
  flatName,
  isAtPlace,
  num,
  onTheWhole,
  sym,
  type Bin,
  type Call,
  type Fun,
  type Hanging,
  type Node
} from '../ast';
import { builtin, isNudge, type Name } from '../names';
import { call as callBuiltin, ofHalfTurns, real } from '../num/builtins';
import { OPS } from '../num/ops';
import { isFn, MathError, type FnValue, type Value } from '../value';
import { arithmetic } from './arithmetic';
import { gradient, gradientHere, onTheSpot, prime, seenFrom } from './calculus';
import { pinned } from './axis';
import { mix, type Code } from './code';
import { changedBy, changeOf } from './change';
import type { Compiler } from './compile';
import type { Proc, Run } from './entry';
import { withInput, type Env } from './frame';
import { fold } from './gather';
import { kindOf } from './kinds';
import { scan } from './scan';
import { atBar, isCalled, slopeFunction, slopeOfAll, wordBehind } from './unfold';
import { howManyInputs, looseVector, plainNumber, spreadOut, textOf, undo } from './values';

/** What `a(b)` is: a call, a product, or something that shows only when it is run. */
function natureOf(c: Compiler, { f, args }: Call, env: Env): 'call' | 'product' | 'later' {
  const isLocal = (name: string) => env.names.has(name);
  const known = (name: string) => c.host.lookup(name, env.line);
  if (f.k === 'bin' && f.op === '^') return isCalled(f.a, args.length, isLocal, known) ? 'call' : 'product';
  if (f.k === 'deriv' || (f.k === 'bin' && f.op === '/')) {
    return slopeFunction(f, seenFrom(c, env)) ? 'call' : 'product';
  }
  if (f.k !== 'sym' && f.k !== 'index') return 'call';
  const name = flatName(f);
  if (name === null || isLocal(name)) return 'later';
  const entry = known(name);
  if (entry?.role === 'value' && !wordBehind(name, entry)) return 'later';
  if (name === 'nabla' || changedBy(c, { k: 'call', f, args }, env)) return 'call';
  return isCalled(f, args.length, isLocal, known) ? 'call' : 'product';
}

/** `x(8 - x)^2`: the square of the brackets when `x` is a number, and of all of it when it is a function. */
export function hanging(c: Compiler, node: Hanging, below: Call, env: Env): Code {
  const nature = natureOf(c, below, env);
  if (nature === 'call') return c.code(onTheWhole(node), env);
  const product = c.code(asProduct(node), env);
  if (nature === 'product') return product;
  const f = c.code(below.f, env);
  const whole = c.code(onTheWhole(node), env);
  const run: Run = (v) => (isFn(f.run(v)) ? whole : product).run(v);
  return mix([f, whole, product], run, f.js && product.js);
}

/** `f(x)`, whatever `f` turns out to be. */
export function call(c: Compiler, node: Call, env: Env): Code {
  const { f, args } = node;
  if (node.maybe && natureOf(c, node, env) === 'product') return c.code(asProduct(node), env);
  const whole = c.combined(f, env);
  if (whole) return apply(c, onTheSpot(c, whole, env), textOf(f), args, env);
  if (f.k === 'prime') {
    const slope = slopeOfAll(f, env.line, c.host, (name) => env.names.has(name), c.held);
    if (!slope) return apply(c, prime(c, f.a, f.n, env), textOf(f), args, env);
    const there: Fun = { k: 'fun', params: [slope.v], body: slope };
    return apply(c, onTheSpot(c, there, env), 'This slope', args, env);
  }
  if (f.k === 'call' && f.f.k === 'sym' && f.f.name === 'nabla') {
    return apply(c, gradient(c, f.args[0], env), '∇', args, env);
  }
  if (f.k === 'sym' && f.name === 'nabla') return gradientHere(c, args[0], env);
  if (f.k === 'bin' && f.op === '^') return powered(c, node, f, env);
  if (isAtPlace(node)) {
    const plain = atBar(node, env.line, c.host, (name) => env.names.has(name), c.held);
    if (plain !== node) return c.code(plain, env);
  }
  if (f.k === 'fun') return apply(c, onTheSpot(c, f, env), 'This function', args, env);
  if (f.k === 'deriv' || (f.k === 'bin' && f.op === '/')) {
    const slope = slopeFunction(f, seenFrom(c, env));
    if (slope) return apply(c, onTheSpot(c, slope, env), 'This slope', args, env);
    throw new MathError('Say which name gets which value: |_{x=1, y=2}.');
  }

  const name = flatName(f);
  if (name === null) return dynamic(c, c.code(f, env), node, env);
  if (env.names.has(name)) return dynamic(c, c.name(name, env), node, env);

  const entry = c.host.lookup(name, env.line);
  if (entry && !wordBehind(name, entry)) {
    if (entry.role === 'function') return apply(c, c.procOf(entry, env), name, args, env);
    if (entry.role === 'number' || entry.role === 'running') {
      throw new MathError(`${name} is a number, not a function.`);
    }
    return dynamic(c, c.defined(entry, env), node, env);
  }
  const known = builtin(name);
  if (known) return applyBuiltin(c, known, args, env);
  const terms = c.host.lookup(`${name}_`, env.line);
  if (terms) return apply(c, c.procOf(terms, env), name, args, env);

  const inside = changedBy(c, node, env);
  if (inside) return changeOf(c, inside, env);
  if (isNudge(name)) {
    // df(x): what f(x) changes by
    const inner = c.host.lookup(name.slice(1), env.line);
    if (inner?.role === 'function' && inner.params.length === args.length) {
      const whole: Call = { k: 'call', f: sym(name.slice(1)), args };
      const after = c.code(whole, { ...env, level: env.level + 1 });
      return arithmetic(c, '-', after, c.code(whole, env));
    }
  }
  c.unwritten.add(name);
  return mix([c.open(name, env), ...args.map((a) => c.code(a, env))], () => NaN);
}

export function apply(c: Compiler, proc: Proc, name: string, args: readonly Node[], env: Env): Code {
  const codes = args.map((a) => c.code(a, env));
  if (codes.length === proc.arity) return c.invoke(proc, codes, env);
  // L(w) for L(x, y): the entries of w are the inputs
  if (codes.length === 1 && proc.arity > 1) {
    const fn = c.asValue(proc, name, env);
    return mix([fn, codes[0]], (v) => (fn.run(v) as FnValue).call(codes[0].run(v)));
  }
  throw new MathError(howManyInputs(name, proc.arity));
}

/** Something that may turn out to be a function, a number, a matrix … only when it is run. */
function dynamic(c: Compiler, f: Code, node: Call, env: Env): Code {
  const args = node.args.map((a) => c.code(a, env));
  const runs = args.map((a) => a.run);
  // what is known to be a number cannot be called
  const product = node.maybe && f.js && args.length === 1 ? arithmetic(c, '*', f, args[0]).js : undefined;
  return mix(
    [f, ...args],
    (v) => {
      const g = f.run(v);
      const inputs = runs.map((r) => r(v));
      if (isFn(g)) return g.call(...inputs);
      if (!node.maybe) throw new MathError(`${textOf(node.f)} is not a function.`);
      return OPS['*'](g, inputs.length === 1 ? inputs[0] : looseVector(inputs, false));
    },
    product
  );
}

/** Whether something is a list by itself already. When something runs in it, there is one for each. */
function isMany(c: Compiler, node: Node, env: Env): boolean {
  const kind = kindOf(node, env.line, c.host, { has: (name) => env.names.has(name) });
  return kind === 'list' || kind === 'vector' || kind === 'matrix';
}

/** `2 k x` for the angle `2 π k x`. Undefined when it is not π times something. */
function inHalfTurns(angle: Node, env: Env): Node | undefined {
  if (angle.k === 'sym') return angle.name === 'pi' && !env.names.has('pi') ? num(1) : undefined;
  if (angle.k !== 'neg' && !(angle.k === 'bin' && (angle.op === '*' || angle.op === '/'))) return undefined;
  const a = inHalfTurns(angle.a, env);
  if (a) return { ...angle, a };
  const b = angle.k === 'bin' && angle.op === '*' ? inHalfTurns(angle.b, env) : undefined;
  return b && ({ ...angle, b } as Node);
}

function applyBuiltin(c: Compiler, info: Name, args: readonly Node[], env: Env): Code {
  const { name, how, group } = info;
  if (how === 'fold' && args.length === 1) return fold(c, name, args[0], undefined, env);
  const [least, most] = info.args;
  if (args.length < least || args.length > most) {
    throw new MathError(`Write it as ${info.sig}: ${info.about}.`);
  }
  if (how === 'scan') return scan(c, name, args[0], env);

  const gathers = how === 'gather' && !isMany(c, args[0], env);
  const codes = args.map((a, k) => (gathers && !k ? fold(c, 'list', a, undefined, env) : c.code(a, env)));
  const runs = codes.map((a) => a.run);
  const { ctx } = c;
  if (group === 'chance' && how !== 'each') c.chancy = true;
  if (how !== 'each' || ctx.complex) {
    return mix(codes, (v) => {
      const xs = runs.map((r) => r(v));
      return callBuiltin(name, xs, ctx);
    });
  }

  // only for a single angle: a wave has to go on up and down where all numbers are whole
  const isSingle = name in ofHalfTurns && !codes[0].reads.length && !codes[0].axes.length;
  const turns = isSingle ? inHalfTurns(args[0], env) : undefined;
  if (turns) {
    const slow = (r: Value) => callBuiltin(name, [OPS['*'](Math.PI, r)], ctx);
    return c.each1(c.code(turns, env), slow, ofHalfTurns[name]);
  }
  const fast = real[name];
  if (runs.length === 1) return c.each1(codes[0], (x) => callBuiltin(name, [x], ctx), fast);
  const plain = codes.every((a) => a.js && !a.js.bool);
  return mix(
    codes,
    (v) => {
      const xs = runs.map((r) => r(v));
      return xs.every((x) => typeof x === 'number') ? fast(...xs) : callBuiltin(name, xs, ctx);
    },
    plain
      ? {
          pre: codes.map((a) => a.js!.pre).join(''),
          out: `${c.w.hold(fast)}(${codes.map((a) => a.js!.out).join()})`
        }
      : undefined
  );
}

/** `sin` on its own, handed to something that wants a function. */
export function builtinValue(c: Compiler, { name, args }: Name): FnValue {
  const { ctx } = c;
  return {
    t: 'fn',
    name,
    arity: args[0],
    call: (...inputs) => callBuiltin(name, inputs, ctx)
  };
}

/** `f^{-1}(x)` undoes `f`; `f^2(x)` is `f(x)` squared, the way `sin²x` is. */
function powered(c: Compiler, node: Call, f: Bin, env: Env): Code {
  const inverse =
    (f.b.k === 'num' && f.b.v === -1) || (f.b.k === 'neg' && f.b.a.k === 'num' && f.b.a.v === 1);
  if (!inverse) return arithmetic(c, '^', c.code({ ...node, f: f.a }, env), c.code(f.b, env));

  if (node.args.length !== 1) throw new MathError(howManyInputs(`${textOf(f.a)}⁻¹`, 1));
  const fn = c.code(f.a, env);
  const x = c.code(node.args[0], env);
  return c.keep(
    mix([fn, x], (v) => {
      const g = fn.run(v);
      if (!isFn(g)) throw new MathError(`${textOf(f.a)} is not a function.`);
      return undo(g, plainNumber(x.run(v)));
    }),
    env.frame
  );
}

/** `x ↦ x²`. It may outlive the line it was made in, so it takes its surroundings along. */
export function lambda(c: Compiler, node: Fun, env: Env): Code {
  let inside = env;
  const slots = node.params.map((p) => {
    const slot = env.frame.slot();
    inside = withInput(inside, p, slot);
    return slot;
  });
  const body = c.without(slots, c.code(node.body, inside));
  const arity = slots.length;
  return {
    ...body,
    js: undefined,
    run: (v) => {
      const outer = v.slice();
      return {
        t: 'fn',
        arity,
        call: pinned(body.axes, (...inputs: Value[]) => {
          const args = spreadOut(inputs, arity);
          if (args.length !== arity) throw new MathError(howManyInputs('This function', arity));
          const w = outer.slice();
          slots.forEach((slot, k) => (w[slot] = args[k]));
          return body.run(w);
        })
      };
    }
  };
}
