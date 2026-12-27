import {
  callBelow,
  children,
  flatName,
  sym,
  walk,
  type CmpOp,
  type Fun,
  type Hanging,
  type Node
} from '../ast';
import { builtin, isNudge } from '../names';
import { real, type Ctx } from '../num/builtins';
import { alone } from '../num/calculus';
import { factorial, length, size } from '../num/ops';
import { complex, list, MathError, vector, type FnValue, type Value } from '../value';
import { arithmetic, binary, cases, compare, dots, logic, mat, negative, side, vec } from './arithmetic';
import { everyMember, isBorrowed, pinned, placeIn } from './axis';
import { derivative, integral, limit, prime } from './calculus';
import { change } from './change';
import { builtinValue, call, hanging, lambda } from './calls';
import { constant, mix, speed, spread, Writer, type Code, type Js, type NumberFn } from './code';
import type { Bound, Entry, Kept, Locals, Proc, Run } from './entry';
import {
  atRest,
  behind,
  Frame,
  reaching,
  throughName,
  Trouble,
  withInput,
  withName,
  type Env,
  type Host,
  type Local
} from './frame';
import { fold } from './gather';
import { guessing, inputsOf, kindOf, type Inputs, type Kind } from './kinds';
import { beside, overAxes } from './place';
import { applied, combined } from './functions';
import { series } from './series';
import { meant } from './sides';
import { terms } from './sequence';
import { index } from './terms';
import { slopeOfAll } from './unfold';
import { howManyInputs, numberAt, plainNumber, spreadOut, textOf } from './values';

type Filler = (out: Float64Array) => void;

/** A value (or a family) that no local can change. */
class KeptValue implements Kept {
  private value: Value | undefined;
  private data: Float64Array | Value[] | undefined;
  /** The value at the member being looked at. */
  readonly read: () => Value;

  constructor({ axes, run }: Code, frame: Frame, filler: () => Filler | undefined) {
    if (!axes.length) {
      this.read = () => (this.value ??= alone(() => run(new Array(frame.size))));
      return;
    }
    const place = placeIn(axes);
    this.read = () => {
      this.data ??= alone(() => spread(axes, run, new Array(frame.size), filler(), everyMember));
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

const localsOf = (env: Env): Inputs => ({ has: (name) => env.names.has(name) });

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

  readonly nudges = new Map<string, () => number>();
  readonly still = new Set<string>();
  readonly held = new Set<string>();
  readonly unwritten = new Set<string>();
  private readonly moving = new Set<string>();
  private readonly procs = new Map<string, Proc>();
  private readonly guards: (() => boolean)[] = [];
  private itself: Proc | undefined;
  private mentioned: Set<string> | undefined;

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
        const { params } = entry;
        const slots = params.map(() => frame.slot());
        const inside = params.reduce((all, p, k) => withInput(all, p, slots[k]), env);
        const body = line.fn ? this.machine(slots) : this.code(entry.body!, inside);
        return this.done(frame, params.length, body);
      }

      case 'sequence': {
        const { code, begins } = terms(this, entry, env, frame.slot());
        return this.done(frame, 1, code, { begins });
      }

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
        const axes = beside(coords, line, host);
        let inside = env;
        for (const name of axes.names) inside = withName(inside, name, frame.slot());
        const code = this.code(axes.read(over), inside);
        // t² dt has nothing to do with these axes when t runs on the board: it stands on its own
        if (code.axes.length && !code.reads.length) return this.done(frame, 0, this.code(body, env));
        return this.done(frame, coords.length, code);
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
            ? (out: Float64Array) => {
                if (w.numeric.ok && !fill) fill = w.filler(axes, js);
                if (fill && w.numeric.ok) {
                  fill(out);
                  return;
                }
                const locals = new Array(frame.size);
                everyMember(axes, (at) => {
                  out[at] = code.run(locals) as number;
                });
              }
            : undefined,
        kept: this.kept,
        nudges: this.nudges,
        moving: this.moving,
        still: this.still,
        held: this.held,
        unwritten: this.unwritten,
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

  /** What no formula describes is looked up every time: it may be learning. */
  private machine(slots: readonly number[]): Code {
    const { entry } = this;
    this.guard(() => entry.line.fn!.outputs === 1);
    return {
      run: (v) => {
        const out = entry.line.fn!.run(...slots.map((slot) => plainNumber(v[slot])));
        return typeof out === 'number' ? out : vector(out);
      },
      axes: [],
      reads: slots,
      on: EMPTY,
      js: { pre: '', out: `${this.w.hold(entry)}.line.fn.run(${slots.map((slot) => `v${slot}`)})` }
    };
  }

  /** `a = b`, `y = x^2`, `x^2 + y^2 < 4`: both sides, and how far apart they are. */
  private equation(env: Env): Bound {
    const { entry, host } = this;
    const { st, line } = entry;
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
    const axes = beside(coords, line, host);
    for (const name of axes.names) inside = withName(inside, name, frame.slot());
    // f(x) = … said twice: the two formulas have to agree for every x
    for (const name of entry.forAll) inside = withName(inside, name, frame.need(name));

    const slope = coords.length === 2 && slopeSide(items, ops, coords);
    if (slope) {
      const code = this.code(axes.read(slope), inside);
      return this.done(frame, 2, code, { slope: this.proc(frame, 2, code) });
    }

    const names = (name: string) => inside.names.has(name);
    const { nodes, forAll } = coords.length ? { nodes: items, forAll: [] } : meant(items, line, host, names);
    for (const name of forAll) inside = withName(inside, name, frame.need(name));
    const sides = nodes.map((node) => side(this, axes.read(node), inside));
    const gap = this.gap(ops, sides);
    const more: Partial<Bound> = {
      sides: { ops, items: sides, nodes, forAll: [...entry.forAll, ...forAll] }
    };
    if (coords.length && ops.length === 1 && ops[0] === '=') {
      // `y = x^2` gives y for every x. For `y = x` both would do, and the last axis is the answer
      search: for (let at = coords.length - 1; at >= 0; at--) {
        for (const k of [0, 1]) {
          const other = sides[1 - k];
          if (flatName(items[k]) !== coords[at]) continue;
          if (other.reads.includes(inside.names.get(axes.names[at])!.slot)) continue;
          more.graph = { of: coords[at], proc: this.proc(frame, coords.length, other) };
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
    const below = node.k === 'call' ? null : callBelow(node);
    if (below) return hanging(this, node as Hanging, below, env);
    const whole = this.combined(node, env);
    if (whole) return lambda(this, whole, env);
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
      case 'prime': {
        const slope = slopeOfAll(node, env.line, this.host, (name) => env.names.has(name), this.held);
        if (slope) return derivative(this, slope, env);
        return this.asValue(prime(this, node.a, node.n, env), textOf(node), env);
      }
      case 'fact':
        return this.each1(this.code(node.a, env), factorial, factorial as (x: number) => number);
      case 'bars':
        return this.each1(this.code(node.a, env), node.double ? length : size, real.abs);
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

  /** What something will come to, going by how it is written. */
  kind(node: Node, env: Env): Kind | undefined {
    return kindOf(node, env.line, this.host, localsOf(env));
  }

  /** The same, when inputs with small letters are numbers. */
  likely(node: Node, env: Env): Kind | undefined {
    return kindOf(node, env.line, this.host, guessing(localsOf(env)));
  }

  /** What the inputs of a function that is written without them are called. */
  inputs(node: Node, env: Env): readonly string[] {
    return inputsOf(node, env.line, this.host, localsOf(env));
  }

  /** `(fg)′`, `f(g)`: a function made of others. */
  combined(node: Node, env: Env): Fun | undefined {
    return combined(node, env.line, this.host, localsOf(env));
  }

  /** `f` where only a quantity makes sense. */
  applied(node: Node, env: Env): Node {
    return applied(node, env.line, this.host, localsOf(env));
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
    const kept = new KeptValue(code, frame, () => {
      if (!js || !this.w.numeric.ok) return undefined;
      return (filler ??= this.w.filler(code.axes, js));
    });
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

  /**
   * The same as a compiled function of what is in `slot`, for whoever asks for it thousands of times.
   * Undefined where something in it is not a plain number.
   */
  along(code: Code, slot: number): (w: Locals) => ((x: number) => number) | undefined {
    const { js } = code;
    if (!js || js.bool) return () => undefined;
    const others = code.reads.filter((other) => other !== slot);
    let go: NumberFn | undefined;
    return (w) => {
      const given = others.map((other) => w[other]);
      if (!this.w.numeric.ok || !given.every((x) => typeof x === 'number')) return undefined;
      const f = (go ??= this.w.build([slot, ...others], code.axes, js));
      if (!f) return undefined;
      return given.length ? (x) => f(x, ...given) : f;
    };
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

    // on an axis called x, an x of its own is that axis, also when there is an x_n
    const sequence = env.line.coords?.includes(name) ? undefined : this.host.lookup(`${name}_`, env.line);
    if (sequence) return this.asValue(this.procOf(sequence, env), name, env);
    const known = builtin(name);
    if (known) return constant(builtinValue(this, known));
    if (name === 'nabla') throw new MathError('∇ needs a function after it, like ∇f.');
    if (isNudge(name)) {
      const moved = change(this, name.slice(1), env);
      if (moved) return moved;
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
      if (nudge) this.moving.add(name);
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
    if (nudge) this.moving.add(name);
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
      if (env.opened?.has(name)) return this.open(`d${name}`, atRest(env));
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
    if (env.names.has(`d${name}`) || env.opened?.has(name)) return true;
    return entry?.role === 'running' || !!this.givenNudge(name, env);
  }

  stride(entry: Entry, env: Env): Code {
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

  /** Whether the line itself brings up this name. */
  mentions(name: string): boolean {
    if (!this.mentioned) {
      const all = (this.mentioned = new Set());
      const { st } = this.entry;
      const parts = st.k === 'relate' ? st.cmp.items : st.k === 'define' ? [st.lhs, st.body] : [];
      for (const part of parts) {
        walk(part, (n) => {
          if (n.k === 'sym') all.add(n.name);
        });
      }
    }
    return this.mentioned.has(name);
  }

  /** Whether anything in `on` is nudged at this level. */
  moves(on: ReadonlyMap<string, Entry | null>, env: Env): boolean {
    for (const [name, entry] of on) {
      const base = reaching(env, name)?.base ?? (entry && env.folded.get(entry)?.base) ?? 0;
      if (env.level > base && this.hasNudge(name, entry, env)) return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- one quantity inside another

  /**
   * Whether a quantity has to be worked out anew here instead of read: a name it depends on has
   * been taken over, or is being nudged.
   */
  follows(on: ReadonlyMap<string, Entry | null>, env: Env): boolean {
    for (const [name, entry] of on) {
      if (reaching(env, name)) return true;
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
    // what it is called here, and what inside
    const given = new Map<string, string>();
    const take = (name: string) => {
      if (entry.params.includes(name)) return;
      const isHeld = env.names.get(name)?.shallow === true;
      if (env.names.has(name) && (shallow || !isHeld)) given.set(name, name);
      const before = behind(name);
      if (isHeld && env.names.has(before)) given.set(before, shallow ? before : name);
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
      env.opened && [...env.opened].join(),
      shallow,
      ...[...given.keys()].map((n) => `${n}:${env.names.get(n)!.base}`),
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
    for (const p of entry.params) names.set(p, { slot: frame.slot(), base: env.level, any: true });
    if (sequence) frame.slot();
    const passed = new Map<string, number>();
    for (const [here, there] of given) {
      const slot = frame.slot();
      passed.set(here, slot);
      const { base, shallow, any } = env.names.get(here)!;
      names.set(there, { slot, base, shallow, any });
    }
    const { level, folded, only, opened } = env;
    const inside: Env = { line: entry.line, frame, names, level, folded, only, opened };
    try {
      const code = this.within(entry, () =>
        sequence ? terms(this, entry, inside, 0).code : this.code(entry.body!, inside)
      );
      const proc = this.proc(frame, arity, code, passed);
      finish(unfinished, proc);
      this.procs.set(key, proc);
      return proc;
    } catch (e) {
      this.procs.delete(key);
      throw e;
    }
  }

  /** Reads something that was written as part of another definition. */
  within<T>(entry: Entry, read: () => T): T {
    const before = this.ctx;
    this.ctx = this.contextOf(entry);
    try {
      return read();
    } finally {
      this.ctx = before;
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
        const compiled = this.w.build(slots, axes, js);
        if (compiled) {
          proc.go = compiled;
          return compiled(...numbers);
        }
        proc.go = undefined;
        const locals = new Array(frame.size);
        for (let i = 0; i < slots.length; i++) locals[slots[i]] = numbers[i];
        return code.run(locals) as number;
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
