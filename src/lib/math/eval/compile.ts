import { children, flatName, sym, type Bin, type CmpOp, type Node } from '../ast';
import { builtin, isNudge } from '../names';
import type { Ctx } from '../num/builtins';
import { factorial, length, size } from '../num/ops';
import { complex, list, MathError, type FnValue, type Value } from '../value';
import { arithmetic, binary, cases, compare, dots, logic, mat, negative, side, vec } from './arithmetic';
import { everyMember, isBorrowed, pinned, placeIn } from './axis';
import { derivative, integral, limit, prime, quantityPrime } from './calculus';
import { builtinValue, call, lambda } from './calls';
import { constant, mix, speed, spread, Writer, type Code, type Js } from './code';
import type { Bound, Entry, Kept, Locals, Proc, Run } from './entry';
import {
  atRest,
  Frame,
  throughName,
  Trouble,
  withName,
  type Env,
  type Host,
  type Local
} from './frame';
import { fold } from './gather';
import { overAxes } from './place';
import { series } from './series';
import { index, terms } from './terms';
import { applied } from './unfold';
import { howManyInputs, numberAt, spreadOut, textOf } from './values';

type Filler = (out: Float64Array) => void;

/** A value (or a family) that no local can change. */
class KeptValue implements Kept {
  private value: Value | undefined;
  private data: Float64Array | Value[] | undefined;
  /** The value at the member being looked at. */
  readonly read: () => Value;

  constructor({ axes, run }: Code, frame: Frame, filler: () => Filler | undefined) {
    if (!axes.length) {
      this.read = () => (this.value ??= run(new Array(frame.size)));
      return;
    }
    const place = placeIn(axes);
    this.read = () => {
      this.data ??= spread(axes, run, new Array(frame.size), filler(), everyMember);
      return this.data[place()];
    };
  }

  clear(): () => void {
    const { value, data } = this;
    this.value = undefined;
    this.data = undefined;
    return () => {
      this.value = value;
      this.data = data;
    };
  }
}

const EMPTY: ReadonlyMap<string, Entry | null> = new Map();
const NEVER_NUMBERS = new Set(['vec', 'mat', 'list', 'dots', 'str', 'fun', 'cmp', 'logic']);

/**
 * Turns the tree of one statement into code.
 *
 * Three ideas do most of the work:
 *
 * - **Running quantities are loops waiting to happen.** `x` compiles to "the member being looked
 *   at"; `axes` remembers that somebody has to go through them. `Σ` does, and so does showing a
 *   family.
 * - **A name means one thing.** Binding `x` (as a parameter, in `∫ … dx`, `d/dx`) binds it in
 *   every quantity that depends on `x` too. Such a quantity is compiled again as a function of
 *   `x` (`variant`).
 * - **`df` is arithmetic.** It is the same expression compiled one level up, where every name
 *   that has a nudge is nudged, minus the original.
 *
 * The kinds of expressions live in files of their own; what is here is how names get a meaning.
 */
export class Compiler {
  readonly w = new Writer();
  readonly kept: Kept[] = [];
  ctx: Ctx;
  /** Something in here is random. */
  chancy = false;

  private readonly nudges = new Map<string, () => number>();
  private readonly procs = new Map<string, Proc>();
  private readonly guards: (() => boolean)[] = [];
  private itself: Proc | undefined;

  constructor(
    readonly host: Host,
    readonly entry: Entry
  ) {
    this.ctx = this.contextOf(entry);
  }

  // ---------------------------------------------------------------- statements

  /**
   * `open` are names to leave open even though the board gives them a value: "what if dx were
   * something else". Whoever runs the result supplies them, like any name without a value.
   */
  bind(open: readonly string[] = []): Bound {
    const { entry, host } = this;
    const { st, line } = entry;
    const frame = new Frame();
    let env: Env = { line, frame, names: new Map(), level: 0, folded: new Map() };
    for (const name of open) env = withName(env, name, frame.need(name));

    switch (entry.role) {
      case 'number': {
        const own = open.includes(entry.name!) ? this.name(entry.name!, env) : undefined;
        return this.done(frame, 0, own ?? { ...constant(NaN), run: () => entry.num });
      }

      case 'running': {
        const run = entry.body as Extract<Node, { k: 'run' }>;
        const name = entry.name!;
        const from = this.end(run.from, env, name);
        const to = this.end(run.to, env, name);
        const nudge = `d${name}`;
        const step = host.lookup(nudge, line) && this.end(sym(nudge), env, name);
        const ends = mix(step ? [from, to, step] : [from, to], () => NaN);
        // whoever puts a value in place of dx cuts it differently, even if there is no dx now
        if (!step) ends.on = new Map(ends.on).set(nudge, null);
        return this.done(frame, 0, ends, {
          interval: { from: from.run, to: to.run, step: step?.run }
        });
      }

      case 'function': {
        let inside = env;
        for (const p of entry.params) inside = withName(inside, p, frame.slot());
        return this.done(frame, entry.params.length, this.code(entry.body!, inside));
      }

      case 'sequence':
        return this.done(frame, 1, terms(this, entry, env, frame.slot()));

      case 'claim':
      case 'relation':
        return this.equation(env);

      case 'drive':
        return this.done(frame, 0, this.code((st as Extract<typeof st, { k: 'drive' }>).to, env));

      case 'value':
      case 'show': {
        const body = entry.body!;
        const coords = entry.role === 'show' ? line.coords : undefined;
        const over = coords && overAxes(body, coords, line, host);
        if (!over) return this.done(frame, 0, this.code(body, env));
        let inside = env;
        for (const name of coords) inside = withName(inside, name, frame.slot());
        return this.done(frame, coords.length, this.code(over, inside));
      }
    }
  }

  private done(frame: Frame, arity: number, code: Code, more: Partial<Bound> = {}): Bound {
    const { w, itself } = this;
    const { js, axes } = code;
    let fill: Filler | undefined;
    // the very object that `proc` made: its `go` replaces itself once it is compiled
    const bound: Bound = Object.assign(
      this.proc(frame, arity, code),
      {
        fill:
          js && !js.bool && axes.length
            ? (out: Float64Array) => (fill ??= w.filler(axes, js))(out)
            : undefined,
        kept: this.kept,
        nudges: this.nudges,
        chancy: this.chancy,
        check: () => {
          w.numeric.ok = speed.on && this.guards.every((ok) => ok());
        }
      },
      more
    );
    if (itself) finish(itself, bound);
    return bound;
  }

  /** `a = b`, `y = x^2`, `x^2 + y^2 < 4`: both sides, and how far apart they are. */
  private equation(env: Env): Bound {
    const { entry } = this;
    const { st } = entry;
    const { frame } = env;
    let inside = env;
    let ops: readonly CmpOp[] = ['='];
    let items: readonly Node[] = [];
    if (st.k === 'define' && st.body.k === 'run') {
      throw new MathError(
        `${st.name} already has a value in this note. Use another name, or change the first one.`
      );
    }
    if (st.k === 'relate') ({ ops, items } = st.cmp);
    else if (st.k === 'define' || st.k === 'recur') items = [st.lhs, st.body];

    const coords = entry.role === 'relation' ? (entry.coords ?? []) : [];
    for (const name of coords) inside = withName(inside, name, frame.slot());
    // f(x) = … said twice: the two formulas have to agree for every x
    for (const name of entry.forAll) inside = withName(inside, name, frame.need(name));

    const slope = coords.length === 2 && slopeSide(items, ops, coords);
    if (slope) {
      const code = this.code(slope, inside);
      return this.done(frame, 2, code, { slope: this.proc(frame, 2, code) });
    }

    const sides = items.map((item) => side(this, item, inside));
    const gap = this.gap(ops, sides);
    const more: Partial<Bound> = { sides: { ops, items: sides } };
    if (coords.length && ops.length === 1 && ops[0] === '=') {
      // `y = x^2` gives y for every x. For `y = x` both would do, and the last axis is the answer
      search: for (const name of [...coords].reverse()) {
        for (const k of [0, 1]) {
          const other = sides[1 - k];
          if (flatName(items[k]) !== name) continue;
          if (other.reads.includes(inside.names.get(name)!.slot)) continue;
          more.graph = { of: name, proc: this.proc(frame, coords.length, other) };
          break search;
        }
      }
    }
    return this.done(frame, coords.length, gap, more);
  }

  /** Left minus right. For a chain of inequalities: negative exactly where all of them hold. */
  private gap(ops: readonly CmpOp[], sides: readonly Code[]): Code {
    const less = (a: Code, b: Code) => arithmetic(this, '-', a, b);
    if (ops.length === 1) return less(sides[0], sides[1]);
    if (this.entry.role === 'relation' && ops.some((op) => !/^[<>]=?$/.test(op))) {
      throw new MathError('Only inequalities can be chained in a drawing. Use one line for each =.');
    }
    return ops
      .map((op, k) => (op[0] === '>' ? less(sides[k + 1], sides[k]) : less(sides[k], sides[k + 1])))
      .reduce((a, b) => {
        const js = a.js && b.js && { a: a.js, b: b.js };
        return mix(
          [a, b],
          (v) => Math.max(numberAt(a.run(v), 0), numberAt(b.run(v), 0)),
          js && { pre: js.a.pre + js.b.pre, out: `Math.max(${js.a.out},${js.b.out})` }
        );
      });
  }

  /** One end of an interval, or its step. */
  private end(node: Node, env: Env, name: string): Code {
    const code = this.code(node, env);
    if (!code.axes.length) return code;
    const other = code.axes[0].name;
    throw new Trouble(
      `The interval of ${name} depends on ${other}, which runs too. ` +
        `Use fixed ends, and a condition in the sum: Σ with ${name} < ${other} under it.`,
      node.at
    );
  }

  /** Functions answer with complex numbers only when somebody brought up `i`. */
  private contextOf(entry: Entry): Ctx {
    let found = false;
    const look = (node: Node, hidden: readonly string[]): void => {
      if (node.k === 'sym' && node.name === 'i') {
        found ||= !hidden.includes('i') && !this.host.lookup('i', entry.line);
      }
      if (found) return;
      if (node.k === 'index') return look(node.of, hidden);
      let own: readonly string[] = [];
      if (node.k === 'fun') own = node.params;
      else if (node.k === 'big') own = [node.v ?? '', ...(node.over ?? []).map((n) => flatName(n) ?? '')];
      else if (node.k === 'int' || node.k === 'lim' || node.k === 'deriv') own = [node.v];
      for (const child of children(node)) look(child, [...hidden, ...own]);
    };
    const { st } = entry;
    const outer = st.k === 'recur' ? [st.index] : entry.params;
    const whole = st.k === 'relate' ? st.cmp : st.k === 'drive' ? st.to : st.body;
    look(whole, outer);
    return { complex: found, random: () => this.host.random() };
  }

  // ---------------------------------------------------------------- expressions

  code(node: Node, env: Env): Code {
    try {
      return this.translate(node, env);
    } catch (e) {
      if (e instanceof MathError && !(e instanceof Trouble) && env.line === this.entry.line) {
        throw new Trouble(e.message, node.at);
      }
      throw e;
    }
  }

  private translate(node: Node, env: Env): Code {
    switch (node.k) {
      case 'num':
        return this.number(node.v);
      case 'str':
        return constant(node.s);
      case 'sym':
        return this.name(node.name, env);
      case 'index':
        return index(this, node, env);
      case 'neg':
        return negative(this, this.code(node.a, env));
      case 'bin':
        return binary(this, node, env);
      case 'call':
        return call(this, node, env);
      case 'prime':
        return (
          quantityPrime(this, node.a, node.n, env) ??
          this.asValue(prime(this, node.a, node.n, env), textOf(node), env)
        );
      case 'fact':
        return this.each1(this.code(node.a, env), factorial, factorial as (x: number) => number);
      case 'bars':
        return this.each1(
          this.code(node.a, env),
          node.double ? length : size,
          Math.abs,
          (x) => `Math.abs(${x})`
        );
      case 'vec':
        return vec(this, node.items, node.col === true, env);
      case 'mat':
        return mat(this, node.rows, env);
      case 'list': {
        const items = node.items.map((n) => this.code(n, env));
        const runs = items.map((c) => c.run);
        return mix(items, (v) => list(runs.map((r) => r(v))));
      }
      case 'dots':
        return dots(this, node, env);
      case 'run':
        throw new MathError('An interval needs a name in front of it, like x = 0 → 3.');
      case 'big':
        return node.v !== undefined && node.from && node.to
          ? series(this, node.op, node.v, node.from, node.to, node.body, env)
          : fold(this, node.op, node.body, node.over, env);
      case 'int':
        return integral(this, node, env);
      case 'deriv':
        return derivative(this, node, env);
      case 'lim':
        return limit(this, node, env);
      case 'cases':
        return cases(this, node, env);
      case 'when':
        return cases(this, { k: 'cases', rows: [{ value: node.body, when: node.cond }] }, env);
      case 'cmp':
        return compare(this, node, env);
      case 'logic':
        return logic(this, node, env);
      case 'fun':
        return lambda(this, node, env);
      case 'hole':
        throw new MathError('Something is still missing here.');
    }
  }

  number(x: number): Code {
    return { ...constant(x), js: this.w.number(x), known: x };
  }

  local(slot: number, on: ReadonlyMap<string, Entry | null> = EMPTY): Code {
    return { run: (v) => v[slot], axes: [], reads: [slot], on, js: { pre: '', out: `v${slot}` } };
  }

  /** The same, for whoever does not know about these slots. */
  without(slots: readonly number[], code: Code): Code {
    return { ...code, reads: code.reads.filter((slot) => !slots.includes(slot)) };
  }

  /** Work that no local can change is done once and remembered. */
  keep(code: Code, frame: Frame): Code {
    if (code.reads.length || code.known !== undefined || code.axes.some(isBorrowed)) return code;
    const js = code.js && !code.js.bool ? code.js : undefined;
    let filler: Filler | undefined;
    const kept = new KeptValue(code, frame, () =>
      js && this.w.numeric.ok ? (filler ??= this.w.filler(code.axes, js)) : undefined
    );
    this.kept.push(kept);
    return {
      ...code,
      run: kept.read,
      js: js && { pre: '', out: `${this.w.hold(kept)}.read()` }
    };
  }

  /** The compiled text only holds while `ok` does. */
  guard(ok: () => boolean): void {
    this.guards.push(ok);
  }

  /** A function of one value, with a short cut for numbers. */
  each1(
    a: Code,
    slow: (x: Value) => Value,
    fast: (x: number) => number,
    text?: (x: string) => string
  ): Code {
    const { run } = a;
    const js = a.js && !a.js.bool ? a.js : undefined;
    return mix(
      [a],
      (v) => {
        const x = run(v);
        return typeof x === 'number' ? fast(x) : slow(x);
      },
      js && { pre: js.pre, out: text ? text(js.out) : `${this.w.hold(fast)}(${js.out})` }
    );
  }

  // ---------------------------------------------------------------- names

  name(name: string, env: Env): Code {
    const local = env.names.get(name);
    if (local) return this.shifted(this.local(local.slot), name, env.level - local.base, env);
    if (name === 'pi') return this.number(Math.PI);
    if (name === 'infinity') return this.number(Infinity);

    const entry = this.host.lookup(name, env.line);
    if (entry) return this.defined(entry, env);
    if (name === 'e') return this.number(Math.E);
    if (name === 'tau') return this.number(2 * Math.PI);
    if (name === 'i') return constant(complex(0, 1));

    const sequence = this.host.lookup(`${name}_`, env.line);
    if (sequence) return this.asValue(this.procOf(sequence, env), name, env);
    const known = builtin(name);
    if (known) return constant(builtinValue(this, known));
    if (name === 'nabla') throw new MathError('∇ needs a function after it, like ∇f.');
    if (isNudge(name)) {
      const change = this.change(name.slice(1), env);
      if (change) return change;
    }
    return this.open(name, env);
  }

  /** A name nobody has given a value yet. Whoever runs this has to supply it. */
  open(name: string, env: Env): Code {
    const code = this.local(env.frame.need(name), new Map([[name, null]]));
    return this.shifted(code, name, env.level, env);
  }

  defined(entry: Entry, env: Env): Code {
    const name = entry.name!;
    if (entry.role === 'running') return this.running(entry, env);
    if (entry.role === 'function' || entry.role === 'sequence') {
      return this.asValue(this.procOf(entry, env), name, env);
    }
    const bound = this.use(entry);
    if (env.level > 0) {
      const nudge = this.nudge(name, env);
      if (nudge) return this.plus(this.defined(entry, atRest(env)), nudge, env.level);
    }
    return this.follows(bound.on, env)
      ? this.invoke(this.variant(entry, bound, env), [], env)
      : this.plain(entry, bound, env);
  }

  /** Another entry's value, already worked out by the world. */
  private plain(entry: Entry, bound: Bound, env: Env): Code {
    if (bound.needs.size) return this.invoke(bound, [], env);
    const on = new Map(bound.on).set(entry.name!, entry);
    const held = this.w.hold(entry);
    if (entry.role === 'number') {
      return { run: () => entry.num, axes: [], reads: [], on, js: { pre: '', out: `${held}.num` } };
    }
    const mayBeNumber = !NEVER_NUMBERS.has(entry.body?.k ?? '');
    const { axes } = bound;
    if (!axes.length) {
      if (mayBeNumber) this.guard(() => typeof entry.value === 'number');
      return {
        run: () => entry.value,
        axes,
        reads: [],
        on,
        js: mayBeNumber ? { pre: '', out: `${held}.num` } : undefined
      };
    }
    const place = placeIn(axes);
    if (mayBeNumber) this.guard(() => entry.data instanceof Float64Array);
    return {
      run: () => entry.data![place()],
      axes,
      reads: [],
      on,
      js: mayBeNumber ? { pre: '', out: `${held}.data[${this.w.place(axes)}]` } : undefined
    };
  }

  private running(entry: Entry, env: Env): Code {
    const name = entry.name!;
    const bound = this.use(entry);
    const over = env.folded.get(entry);
    const ax = over?.axis ?? entry.axis!;
    const here: Code = {
      run: () => ax.values[ax.i],
      axes: [ax],
      reads: [],
      on: new Map([[name, entry]]),
      js: { pre: '', out: this.w.at(ax) }
    };
    // an interval with an end nobody knows yet keeps everything built on it waiting
    const waiting = over ? [] : [...bound.needs.keys()].map((n) => this.open(n, env));
    const code = waiting.length ? mix([here, ...waiting], () => NaN) : here;
    return this.shifted(code, name, env.level - (over?.base ?? 0), env);
  }

  /** Remembers that this entry reads another one, and says what the other one means. */
  use(entry: Entry): Bound {
    this.entry.deps.add(entry);
    entry.users.add(this.entry);
    const bound = this.host.bind(entry);
    this.chancy ||= bound.chancy;
    return bound;
  }

  // ---------------------------------------------------------------- nudges

  private shifted(code: Code, name: string, times: number, env: Env): Code {
    if (times === 0) return code;
    const nudge = this.nudge(name, env);
    return nudge ? this.plus(code, nudge, times) : code;
  }

  private plus(code: Code, nudge: Code, times: number): Code {
    const total = times === 1 ? nudge : arithmetic(this, '*', this.number(times), nudge);
    return arithmetic(this, '+', code, total);
  }

  /** How far one nudge moves `name`: its `dx`, or the step when it runs. */
  private nudge(name: string, env: Env): Code | undefined {
    if (!env.only) {
      const own = env.names.get(`d${name}`);
      if (own) return this.local(own.slot);
      const given = this.givenNudge(name, env);
      if (given) return this.defined(given, atRest(env));
    }
    const entry = this.host.lookup(name, env.line);
    if (entry?.role !== 'running' || (env.only && env.only !== entry)) return undefined;
    return this.stride(entry, env);
  }

  private givenNudge(name: string, env: Env): Entry | undefined {
    const wanted = `d${name}`;
    return this.host.lookup(wanted, this.entry.line) ?? this.host.lookup(wanted, env.line);
  }

  hasNudge(name: string, entry: Entry | null | undefined, env: Env): boolean {
    if (env.only) return env.only === entry;
    return (
      env.names.has(`d${name}`) || entry?.role === 'running' || !!this.givenNudge(name, env)
    );
  }

  private stride(entry: Entry, env: Env): Code {
    const bound = this.use(entry);
    const ax = env.folded.get(entry)?.axis ?? entry.axis!;
    return {
      run: () => ax.stride,
      axes: [],
      reads: [],
      // not a family over x, but it does follow how x is cut
      on: new Map(bound.on).set(entry.name!, entry),
      js: { pre: '', out: `${this.w.hold(ax)}.stride` }
    };
  }

  /** Whether anything in `on` is nudged at this level. */
  private moves(on: ReadonlyMap<string, Entry | null>, env: Env): boolean {
    for (const [name, entry] of on) {
      const base = env.names.get(name)?.base ?? (entry && env.folded.get(entry)?.base) ?? 0;
      if (env.level > base && this.hasNudge(name, entry, env)) return true;
    }
    return false;
  }

  /** `df`: what `f` changes by when everything that has a nudge is nudged. */
  change(name: string, env: Env): Code | undefined {
    if (env.names.has(name)) {
      // dx where x is an input: the step of x, if x also runs on the board
      const outside = this.host.lookup(name, env.line);
      return outside?.role === 'running' ? this.stride(outside, env) : undefined;
    }
    const entry = this.host.lookup(name, env.line);
    if (!entry && !(isNudge(name) && this.canChange(name.slice(1), env))) return undefined;
    if (entry?.role === 'running') return this.stride(entry, env);
    const above: Env = { ...env, level: env.level + 1 };
    if (entry) {
      const bound = this.use(entry);
      const inputs = entry.params.map((p) => [p, this.host.lookup(p, env.line) ?? null] as const);
      if (!this.moves(new Map([...inputs, ...bound.on]), above)) {
        return this.waitForNudge(entry, bound, env);
      }
    }
    return arithmetic(this, '-', this.quantity(name, above), this.quantity(name, env));
  }

  private canChange(name: string, env: Env): boolean {
    if (env.names.has(name) || this.host.lookup(name, env.line)) return true;
    return isNudge(name) && this.canChange(name.slice(1), env);
  }

  /** `df` when nothing in `f` has a nudge: point at the one that is missing. */
  private waitForNudge(entry: Entry, bound: Bound, env: Env): Code {
    if (entry.role === 'number') return this.open(`d${entry.name}`, env);
    const [input] = entry.params;
    if (input) return this.open(`d${input}`, env);
    for (const [name, source] of bound.on) {
      if (isNudge(name) && this.canChange(name.slice(1), env)) continue;
      if (!source || source.role === 'number') return this.open(`d${name}`, env);
    }
    return this.number(0);
  }

  /** The value a name stands for. The name of a function stands for `f(x)` at the current `x`. */
  private quantity(name: string, env: Env): Code {
    return this.code(applied(sym(name), env.line, this.host), env);
  }

  /**
   * `df/dx`. With a concrete `dx` it is the ratio of two small numbers. When there is no `dx`
   * anywhere, it can only mean the derivative.
   */
  ratio(node: Bin, env: Env): Code | undefined {
    const { a, b } = node;
    const below = b.k === 'bin' && b.op === '^' ? b.a : b;
    const order = b.k !== 'bin' ? 1 : b.b.k === 'num' ? b.b.v : 0;
    if (a.k !== 'sym' || below.k !== 'sym' || !isNudge(below.name) || order < 1) return undefined;
    if (!a.name.startsWith('d'.repeat(order)) || a.name.length === order) return undefined;

    const v = below.name.slice(1);
    const concrete =
      env.names.has(below.name) ||
      this.host.lookup(below.name, env.line) ||
      this.host.lookup(v, env.line)?.role === 'running';
    if (concrete) {
      const nudge = this.name(below.name, atRest(env));
      if (!nudge.reads.length && !nudge.axes.length) {
        this.nudges.set(below.name, () => numberAt(nudge.run([]), 0));
      }
      return undefined;
    }
    if (env.names.has(a.name) || this.host.lookup(a.name, env.line)) return undefined;
    const top = a.name.slice(order);
    if (!env.names.has(top) && !this.host.lookup(top, env.line)) return undefined;
    return derivative(this, { k: 'deriv', v, n: order, body: sym(top), at: node.at }, env);
  }

  // ---------------------------------------------------------------- one quantity inside another

  /**
   * Whether a quantity has to be worked out anew here instead of read: a name it depends on has
   * been taken over, or is being nudged.
   */
  follows(on: ReadonlyMap<string, Entry | null>, env: Env): boolean {
    for (const [name, entry] of on) {
      const local = env.names.get(name);
      if (local && !local.shallow) return true;
      const over = entry && env.folded.get(entry);
      if (over && over.axis !== entry.axis) return true;
    }
    return env.level > 0 && this.moves(on, env);
  }

  procOf(entry: Entry, env: Env): Proc {
    if (entry === this.entry && entry.binding && entry.role === 'function') {
      return (this.itself ??= this.unfinished(entry.params.length));
    }
    const bound = this.use(entry);
    return this.follows(bound.on, env) ? this.variant(entry, bound, env) : bound;
  }

  /** `f(n) = {n < 2: 1, n f(n - 1)}`: a call to something that is still being written. */
  private unfinished(arity: number): Proc {
    return {
      run: () => NaN,
      size: arity,
      arity,
      needs: new Map(),
      reads: [],
      axes: [],
      on: EMPTY,
      numeric: this.w.numeric,
      again: []
    };
  }

  /** The same definition, as a function of the names that have been taken over. */
  variant(entry: Entry, bound: Bound, env: Env, shallow = false): Proc {
    const given: string[] = [];
    const take = (name: string) => {
      const local = env.names.get(name);
      if (!local || (local.shallow && !shallow)) return;
      if (!entry.params.includes(name) && !given.includes(name)) given.push(name);
    };
    for (const name of bound.on.keys()) {
      take(name);
      if (env.level > 0) take(`d${name}`);
    }
    const folds = [...env.folded].filter(([e]) => bound.on.get(e.name!) === e);
    const key = [
      entry.id,
      env.level,
      env.only?.id,
      shallow,
      ...given.map((n) => `${n}:${env.names.get(n)!.base}`),
      ...folds.map(([e, f]) => `${e.id}@${f.axis.tag}:${f.base}`)
    ].join('|');
    const had = this.procs.get(key);
    if (had) return had;

    const sequence = entry.role === 'sequence';
    const arity = sequence ? 1 : entry.params.length;
    const unfinished = this.unfinished(arity);
    this.procs.set(key, unfinished);
    const frame = new Frame();
    const names = new Map<string, Local>();
    for (const p of entry.params) names.set(p, { slot: frame.slot(), base: env.level });
    if (sequence) frame.slot();
    const passed = new Map<string, number>();
    for (const n of given) {
      const slot = frame.slot();
      passed.set(n, slot);
      names.set(n, { slot, base: env.names.get(n)!.base, shallow });
    }
    const { level, folded, only } = env;
    const inside: Env = { line: entry.line, frame, names, level, folded, only };
    const context = this.ctx;
    this.ctx = this.contextOf(entry);
    try {
      const code = sequence ? terms(this, entry, inside, 0) : this.code(entry.body!, inside);
      const proc = this.proc(frame, arity, code, passed);
      finish(unfinished, proc);
      this.procs.set(key, proc);
      return proc;
    } catch (e) {
      this.procs.delete(key);
      throw e;
    } finally {
      this.ctx = context;
    }
  }

  proc(frame: Frame, arity: number, code: Code, given?: ReadonlyMap<string, number>): Proc {
    const { js, axes } = code;
    const proc: Proc = {
      run: code.run,
      size: frame.size,
      arity,
      needs: frame.needs,
      given,
      reads: code.reads,
      axes,
      on: code.on,
      numeric: this.w.numeric
    };
    if (js && !js.bool) {
      // compiled to JavaScript the first time it is needed
      proc.go = (...numbers) => {
        const slots = Array.from({ length: arity }, (_, i) => i);
        slots.push(...(given?.values() ?? []), ...proc.needs.values());
        proc.go = this.w.build(slots, axes, js);
        return proc.go(...numbers);
      };
    }
    return proc;
  }

  /** What a definition takes from the place where it is used, besides its inputs. */
  private taken(proc: Proc, env: Env): [slot: number, code: Code][] {
    const all: [number, Code][] = [];
    for (const [name, slot] of proc.given ?? []) {
      all.push([slot, this.local(env.names.get(name)!.slot)]);
    }
    // names nobody defines where the definition is, but somebody might here
    const here = proc.needs.size ? throughName(atRest(env), env.line) : env;
    for (const [name, slot] of proc.needs) all.push([slot, this.name(name, here)]);
    return all;
  }

  /** Runs a definition with its inputs in place. */
  invoke(proc: Proc, args: readonly Code[], env: Env): Code {
    const taken = this.taken(proc, env);
    const a = args.map((c) => c.run);
    let result: Run;
    if (taken.length === 0 && a.length === 1) {
      const [input] = a;
      result = (v) => {
        const x = input(v);
        if (typeof x === 'number' && proc.go && proc.numeric.ok) return proc.go(x);
        const w: Locals = new Array(proc.size);
        w[0] = x;
        if (proc.again) this.handOn(proc.again, v, w);
        return proc.run(w);
      };
    } else {
      const more = taken.map(([slot, c]) => [slot, c.run] as const);
      result = (v) => {
        const w: Locals = new Array(proc.size);
        for (let k = 0; k < a.length; k++) w[k] = a[k](v);
        for (const [slot, supply] of more) w[slot] = supply(v);
        if (proc.again) this.handOn(proc.again, v, w);
        return proc.run(w);
      };
    }

    const on = new Map(proc.on);
    for (const name of proc.needs.keys()) on.delete(name);
    const inputs = [...args, ...taken.map(([, c]) => c)];
    const self: Code = { run: result, axes: proc.axes, reads: [], on };
    return mix([self, ...inputs], result, this.goText(proc, inputs));
  }

  /** From one call of a function to the call it makes to itself. */
  private handOn(slots: readonly number[], from: Locals, to: Locals): void {
    for (const slot of slots) to[slot] = from[slot];
    this.host.spend(1);
  }

  private goText(proc: Proc, inputs: readonly Code[]): Js | undefined {
    if (!proc.go || !inputs.every((c) => c.js && !c.js.bool)) return undefined;
    if (proc.numeric !== this.w.numeric) this.guard(() => proc.numeric.ok);
    return {
      pre: inputs.map((c) => c.js!.pre).join(''),
      out: `${this.w.hold(proc)}.go(${inputs.map((c) => c.js!.out).join()})`
    };
  }

  /** A function handed over as a value: `apply(f, S)`, `iterate(f, x, 10)`. */
  asValue(proc: Proc, name: string, env: Env): Code {
    const taken = this.taken(proc, env);
    const { arity, axes } = proc;
    const on = new Map(proc.on);
    for (const open of proc.needs.keys()) on.delete(open);
    const self: Code = { run: () => NaN, axes, reads: [], on };
    return mix([self, ...taken.map(([, c]) => c)], (v) => {
      const given = taken.map(([slot, supply]) => [slot, supply.run(v)] as const);
      const fn: FnValue = {
        t: 'fn',
        name,
        arity,
        call: pinned(axes, (...inputs: Value[]) => {
          const args = spreadOut(inputs, arity);
          if (args.length !== arity) throw new MathError(howManyInputs(name, arity));
          const w: Locals = new Array(proc.size);
          for (let k = 0; k < arity; k++) w[k] = args[k];
          for (const [slot, x] of given) w[slot] = x;
          return proc.run(w);
        })
      };
      return fn;
    });
  }
}

/** Now that the definition is complete, the calls it makes to itself know where to go. */
function finish(unfinished: Proc, { run, size, given, needs }: Proc): void {
  const again = [...(given?.values() ?? []), ...needs.values()];
  Object.assign(unfinished, { run, size, again });
}

/** The `F` of `dy/dx = F` and `y′ = F`. */
function slopeSide(
  items: readonly Node[],
  ops: readonly CmpOp[],
  [x, y]: readonly string[]
): Node | undefined {
  if (items.length !== 2 || ops[0] !== '=') return undefined;
  const isSlope = (n: Node): boolean =>
    (n.k === 'bin' &&
      n.op === '/' &&
      flatName(n.a) === `d${y}` &&
      flatName(n.b) === `d${x}`) ||
    (n.k === 'deriv' && n.n === 1 && n.v === x && flatName(n.body) === y) ||
    (n.k === 'prime' && n.n === 1 && flatName(n.a) === y);
  if (isSlope(items[0])) return items[1];
  return isSlope(items[1]) ? items[0] : undefined;
}
