import {
  add,
  asProduct,
  bin,
  call,
  callBelow,
  children,
  flatName,
  isAtPlace,
  mapChildren,
  mul,
  onTheWhole,
  pow,
  sub,
  sym,
  walk,
  type Bin,
  type Call,
  type Deriv,
  type Fun,
  type Hanging,
  type Integral,
  type Node
} from '../ast';
import { antiderivative, differentiate, freeNames, substitute } from '../cas';
import { builtin, CONSTANTS, isNudge, soundsLikeFunction } from '../names';
import { MathError } from '../value';
import type { Line } from '../world-types';
import type { Entry } from './entry';

/** What unfolding needs to know about the board. */
export interface Names {
  /** Who defines `name`, as seen from a line. */
  lookup(name: string, from: Line): Entry | undefined;
}

/** Not a mistake: this expression simply has no formula of its own. */
export class NoFormula extends Error {}

/** Whether a name in front of brackets is a function here: `sin(x)`, but not `x(6 - x)`. */
export function isCalled(
  f: Node,
  args: number,
  isLocal: (name: string) => boolean,
  known: (name: string) => Entry | undefined
): boolean {
  const name = flatName(f);
  if (name === null || isLocal(name)) return false;
  const entry = known(name);
  if (entry) return entry.role === 'function';
  if (builtin(name) || known(`${name}_`)) return true;
  // df(x) is what f(x) changes by, and dx(3 + x) a product
  const of = isNudge(name) ? known(name.slice(1)) : undefined;
  return of ? of.role === 'function' : soundsLikeFunction(name, args);
}

/** `f` where a quantity is expected means `f(x)`, at whatever `x` is. */
export function applied(node: Node, line: Line, names: Names): Node {
  const name = flatName(node);
  const entry = name === null ? undefined : names.lookup(name, line);
  return entry?.role === 'function' ? call(node, ...entry.params.map(sym)) : node;
}

interface Scope {
  /** Names are looked up from here. */
  line: Line;
  /**
   * Parameters and what they stand for. A variable of the expression stands for itself. They reach
   * into the definitions that are used: with `q = x^2` and `f(x) = x + q`, `f(3)` is 3 + 9.
   */
  bound: ReadonlyMap<string, Node>;
  /**
   * The `x` of `∂s/∂x` does not reach any further: all other quantities are held fixed. They see
   * what it stood for before, if it did.
   */
  held?: ReadonlyMap<string, Node | undefined>;
}

/** Stands for something that is known here, but has no name to write it with. */
const UNSAID: Node = { k: 'hole' };

/** What still counts inside a definition that is used here. */
function reaching({ bound, held }: Scope): Map<string, Node> {
  const inside = new Map(bound);
  for (const [name, before] of held ?? []) {
    if (before) inside.set(name, before);
    else inside.delete(name);
  }
  return inside;
}

const standsForItself = (name: string, tree: Node): boolean => tree.k === 'sym' && tree.name === name;

export interface How {
  /** Put the value of every number in place of its name. Without it, names stay names. */
  numbers?: boolean;
  /** Names that vary, whatever they are defined as: the `x` of `d/dx`, a parameter. */
  free?: Iterable<string>;
  /** Those of them that do not reach into definitions. */
  held?: Iterable<string>;
  /** Names that a nudge moves. Without them `df` has no formula. */
  moving?: ReadonlySet<string>;
}

/** What `df/dx`, `d^2 f/dx^2` and `d(x^2)/dx` are made of, going by their looks alone. */
export function ratioIn({ a, b }: Bin): { of: Node; top?: string; below: string; order: number } | undefined {
  const under = b.k === 'bin' && b.op === '^' ? b.a : b;
  const order = b.k !== 'bin' ? 1 : b.b.k === 'num' ? b.b.v : 0;
  if (under.k !== 'sym' || !isNudge(under.name) || order < 1) return undefined;
  const below = under.name;
  if (order === 1 && isChangeOf(a)) return { of: a.args[0], below, order };
  if (a.k !== 'sym' || !a.name.startsWith('d'.repeat(order))) return undefined;
  const name = a.name.slice(order);
  return name ? { of: sym(name), top: a.name, below, order } : undefined;
}

type Lookup = (name: string) => Entry | undefined;

/**
 * `∂f/∂x` in `∂f/∂x (1, 2)`, `df/dx` in `df/dx (2)`: the slope of a function, as a function of the
 * same inputs. Undefined when what moves is no function: then brackets after it only mean a product.
 */
export function slopeFunction(f: Node, lookup: Lookup): Fun | undefined {
  const moving: string[] = [];
  let of = f;
  if (f.k === 'bin') {
    const found = f.op === '/' ? ratioIn(f) : undefined;
    if (!found) return undefined;
    moving.push(found.below.slice(1));
    of = found.of;
  }
  for (; of.k === 'deriv'; of = of.body) moving.push(of.v);
  const entry = moving.length ? functionIn(of, lookup) : undefined;
  if (!entry) return undefined;
  const { name, params } = entry;
  const lost = moving.find((v) => !params.includes(v));
  if (lost !== undefined) throw new MathError(`${name} takes ${params.join(', ')}, and no ${lost}.`);
  return { k: 'fun', params: [...params], body: f };
}

/**
 * `∂_x f(1, 2)`: the place where f is looked at does not move with x, so this can only mean the
 * slope of f there.
 */
export function slopeAtPlace(node: Deriv, lookup: Lookup): Call | undefined {
  if (!node.partial) return undefined;
  const moving = [node.v];
  let of = node.body;
  for (; of.k === 'deriv' && of.partial; of = of.body) moving.push(of.v);
  if (of.k !== 'call') return undefined;
  const { f, args } = of;
  const params = functionIn(f, lookup)?.params;
  if (!params || !moving.every((v) => params.includes(v))) return undefined;
  if (moving.some((v) => args.some((a) => mentions(a, v)))) return undefined;
  const slopes = (n: Node): Node => (n.k === 'deriv' ? { ...n, body: slopes(n.body) } : f);
  return { k: 'call', f: slopes(node), args };
}

export function functionIn(node: Node, lookup: Lookup): Entry | undefined {
  const name = flatName(node);
  const entry = name === null ? undefined : lookup(name);
  return entry?.role === 'function' ? entry : undefined;
}

/**
 * `x^2|_0^3`, `∂f/∂x|_{(1, 2)}` and `F|_{x=oo}` in full. When nobody says which name gets the
 * value, it is the input of a function, or the one thing that can change. And far away there is
 * nothing to look at but where it is heading.
 */
export function atBar(
  node: Call & { f: Fun },
  line: Line,
  names: Names,
  isLocal: (name: string) => boolean
): Node {
  const { f, args } = node;
  let { params } = f;
  if (!params.length) {
    const lookup: Lookup = (name) => (isLocal(name) ? undefined : names.lookup(name, line));
    const { body } = f;
    const isGradient = body.k === 'call' && flatName(body.f) === 'nabla';
    if (isGradient || body.k === 'prime' || functionIn(body, lookup)) return { ...node, f: body };
    const slope = slopeFunction(body, lookup);
    if (slope) return { ...node, f: slope };
    params = [body.k === 'deriv' ? body.v : moverOf(body, line, names, isLocal)];
  }
  const [to] = args;
  if (args.length === 1 && isEndless(to)) return { k: 'lim', v: params[0], to, body: f.body };
  return params === f.params ? node : { ...node, f: { ...f, params } };
}

const isEndless = (node: Node): boolean =>
  node.k === 'neg' ? isEndless(node.a) : node.k === 'sym' && node.name === 'infinity';

/** The one name in an expression that can change: `x` in `a x^2` when `a` has a value. */
function moverOf(node: Node, line: Line, names: Names, isLocal: (name: string) => boolean): string {
  const free = new Set<string>();
  const inputs = new Set<string>();
  const numbers = new Set<string>();
  const seen = new Set<Entry>();
  const look = (tree: Node, from: Line, params: readonly string[]): void => {
    for (const name of freeNames(tree, { calls: false })) follow(name, from, params);
    walk(tree, (n) => {
      const entry = n.k === 'call' ? names.lookup(flatName(n.f) ?? '', from) : undefined;
      if (entry?.role === 'function') enter(entry);
    });
  };
  const enter = (entry: Entry): void => {
    if (seen.has(entry) || !entry.body) return;
    seen.add(entry);
    look(entry.body, entry.line, entry.params);
  };
  const follow = (name: string, from: Line, params: readonly string[]): void => {
    if (params.includes(name)) return;
    if (isLocal(name)) return void inputs.add(name);
    const entry = names.lookup(name, from);
    if (entry?.role === 'running') free.add(name);
    else if (entry?.role === 'number') numbers.add(name);
    else if (entry) enter(entry);
    else if (isNudge(name)) follow(name.slice(1), from, params);
    else if (!builtin(name)) free.add(name);
  };
  look(node, line, []);
  const [found] = [free, inputs, numbers].filter((some) => some.size > 0);
  if (!found) throw new MathError('Nothing in front of this bar can change.');
  const [name, other] = found;
  if (other === undefined) return name;
  throw new MathError(`${name} and ${other} can both change here. Say which one: |_{${name}=…}.`);
}

/** `d(x^2)`, unless `d` turns out to be something else. */
export const isChangeOf = (node: Node): node is Call =>
  node.k === 'call' && node.args.length === 1 && flatName(node.f) === 'd';

const MOST_NODES = 1500;

/**
 * Writes an expression out in full, with the functions and quantities it uses replaced by their
 * formulas, so that the exact-math layer can work on it without knowing the board. Throws
 * `NoFormula` when that is impossible: something runs, is random, or has no formula.
 */
export function unfold(node: Node, from: Line, names: Names, how: How = {}): Node {
  const held = new Map([...(how.held ?? [])].map((name) => [name, UNSAID] as const));
  const scope: Scope = { line: from, bound: new Map(), ...(held.size && { held }) };
  return new Unfolder(from, names, how).run(node, scope);
}

class Unfolder {
  private readonly free: Set<string>;
  private left = MOST_NODES;

  constructor(
    private readonly root: Line,
    private readonly names: Names,
    private readonly how: How
  ) {
    this.free = new Set(how.free);
  }

  run(node: Node, s: Scope): Node {
    if (--this.left < 0) throw new NoFormula('too long');
    const call = callBelow(node);
    if (call) {
      if (this.isProduct(call, s)) return this.run(asProduct(node), s);
      if (node !== call) return this.run(onTheWhole(node as Hanging), s);
    }
    switch (node.k) {
      case 'num':
        return node;
      case 'sym':
        return this.name(node, node.name, s);
      case 'index':
        return this.index(node, s);
      case 'call':
        return this.call(node, s);
      case 'deriv':
        return this.derivative(node, s);
      case 'int':
        return this.integral(node, s);
      case 'lim': {
        const inner = this.under(node.v, s);
        return { ...node, v: inner.v, to: this.run(node.to, s), body: this.run(node.body, inner.s) };
      }
      case 'big': {
        if (node.v === undefined || !node.from || !node.to) throw new NoFormula('adds over pieces');
        const inner = this.under(node.v, s);
        return {
          ...node,
          v: inner.v,
          from: this.run(node.from, s),
          to: this.run(node.to, s),
          body: this.run(node.body, inner.s)
        };
      }
      case 'bin': {
        const slope = node.op === '/' ? this.slopeIn(node, s) : undefined;
        return slope ? this.derivative(slope, s) : mapChildren(node, (n) => this.run(n, s));
      }
      case 'prime':
      case 'fun':
      case 'str':
      case 'dots':
      case 'run':
      case 'hole':
        throw new NoFormula(node.k);
      default:
        return mapChildren(node, (n) => this.run(n, s));
    }
  }

  private name(node: Node, name: string, s: Scope): Node {
    const local = s.bound.get(name);
    if (local === UNSAID) throw new NoFormula('held');
    if (local) return local;
    if (name === 'pi' || name === 'infinity') return node;
    if (this.free.has(name)) return sym(name);
    const entry = this.names.lookup(name, s.line);
    if (!entry) {
      if (CONSTANTS.has(name)) return node;
      if (isNudge(name)) return this.nudge(node, name.slice(1), s);
      if (builtin(name)) throw new NoFormula(name);
      return node;
    }
    if (entry.role === 'number' && this.how.numbers) return entry.body!;
    if (entry.role === 'number' || entry.role === 'running') return this.stay(node, name, entry);
    if (entry.role === 'value' && entry.body) {
      const bound = reaching(s);
      // in ∂s/∂x it is a number like any other and keeps its name, unless something here changes it
      const isPlain = s.held && !reads(entry, new Set(bound.keys()), this.names);
      return isPlain ? this.stay(node, name, entry) : this.run(entry.body, { line: entry.line, bound });
    }
    throw new NoFormula(name);
  }

  /** `dx` stays what it is when `x` is free to move. `df` is what `f` changes by. */
  private nudge(node: Node, of: string, s: Scope): Node {
    if (s.bound.has(of)) {
      if (this.free.has(of)) return node;
      throw new NoFormula('the step of an input');
    }
    const entry = this.names.lookup(of, s.line);
    if (!entry && isNudge(of) && this.names.lookup(of.slice(1), s.line)) {
      return this.change(sym(of), s);
    }
    if (!entry || entry.role === 'number' || entry.role === 'running') {
      return entry ? this.stay(node, of, entry) : node;
    }
    return this.change(applied(sym(of), s.line, this.names), s);
  }

  /** `(x + dx)^2 - x^2` */
  private change(body: Node, s: Scope): Node {
    const { moving, numbers } = this.how;
    if (!moving || numbers) throw new NoFormula('change');
    // an input does not say how much it moves, so nothing here may depend on one
    const inputs = new Set<string>();
    const bound = new Map(s.bound);
    for (const [name, tree] of s.bound) {
      if (standsForItself(name, tree)) continue;
      inputs.add(`${name}″`);
      bound.set(name, sym(`${name}″`));
    }
    const before = this.run(body, { ...s, bound });
    if ([...freeNames(before)].some((name) => inputs.has(name))) {
      throw new NoFormula('change of an input');
    }
    let after = before;
    for (const v of freeNames(before)) {
      if (moving.has(v)) after = replace(after, v, add(sym(v), sym(`d${v}`)));
    }
    return sub(after, before);
  }

  /** `df/dx` without a `dx` is a derivative. With one it is a division like any other. */
  private slopeIn(node: Bin, s: Scope): Deriv | undefined {
    const found = ratioIn(node);
    if (!found) return undefined;
    const { of, top, below, order } = found;
    const v = below.slice(1);
    const known = (name: string) => s.bound.has(name) || this.known(name, s);
    if (known(below) || this.names.lookup(v, s.line)?.role === 'running') return undefined;
    const { moving } = this.how;
    if (moving?.size && !s.bound.has(v) && this.isDerived(v, s)) {
      // dy is not given but follows from dx
      const names = freeNames(this.run(applied(sym(v), s.line, this.names), s));
      if ([...names].some((name) => moving.has(name))) return undefined;
    }
    const name = top === undefined ? undefined : top.slice(order);
    if (top === undefined ? known('d') : known(top) || !known(name!)) return undefined;
    return { k: 'deriv', v, n: order, body: of, at: node.at };
  }

  private isDerived(name: string, s: Scope): boolean {
    const role = this.names.lookup(name, s.line)?.role;
    return role === 'value' || role === 'function';
  }

  /** A name may only stay a name if it means the same thing where the result will be read. */
  private stay(node: Node, name: string, entry: Entry): Node {
    if (this.names.lookup(name, this.root) !== entry) throw new NoFormula('two meanings');
    return node;
  }

  private index(node: Extract<Node, { k: 'index' }>, s: Scope): Node {
    const label = flatName(node);
    if (label !== null && (s.bound.has(label) || this.free.has(label) || this.known(label, s))) {
      return this.name(node, label, s);
    }
    const base = flatName(node.of);
    if (base === null || node.sub.length !== 1) throw new NoFormula('entry');
    const sequence = this.names.lookup(`${base}_`, s.line);
    if (sequence?.st.k === 'recur') {
      const { index, shift, body } = sequence.st;
      if (looksBack(body, base)) throw new NoFormula('step by step');
      const at = this.run(node.sub[0], s);
      const n = shift ? sub(at, { k: 'num', v: shift }) : at;
      return this.run(body, { line: sequence.line, bound: new Map(reaching(s)).set(index, n) });
    }
    if (this.known(base, s) || s.bound.has(base) || label === null) throw new NoFormula('entry');
    return node;
  }

  private known(name: string, s: Scope): boolean {
    return this.names.lookup(name, s.line) !== undefined;
  }

  private call(node: Call, s: Scope): Node {
    const { f, args } = node;
    if (f.k === 'prime') return this.primed(f.a, f.n, args, s);
    if (isAtPlace(node)) {
      const plain = atBar(node, s.line, this.names, (name) => s.bound.has(name));
      if (plain !== node) return this.run(plain, s);
    }
    if (f.k === 'fun') return this.within(f, args, s);
    if (f.k === 'deriv' || (f.k === 'bin' && f.op === '/')) {
      const slope = slopeFunction(f, this.seenFrom(s));
      if (!slope) throw new NoFormula('call');
      return this.within(slope, args, s);
    }
    if (f.k === 'bin' && f.op === '^') {
      if (f.b.k !== 'num' || f.b.v <= 0) throw new NoFormula('inverse');
      return pow(this.call({ ...node, f: f.a }, s), f.b);
    }
    const name = flatName(f);
    if (name === null) throw new NoFormula('call');
    if (isChangeOf(node) && !s.bound.has('d') && !this.known('d', s)) return this.change(args[0], s);
    if (!s.bound.has(name) && !this.free.has(name)) {
      const entry = this.names.lookup(name, s.line);
      if (entry?.role === 'function') return this.enter(entry, args, s);
      if (!entry) {
        const known = builtin(name);
        if (known) {
          if (known.group === 'chance' && known.how === 'whole') throw new NoFormula('random');
          if ((known.how === 'fold' && args.length === 1) || known.how === 'scan') {
            throw new NoFormula('adds over pieces');
          }
          return { ...node, args: args.map((a) => this.run(a, s)) };
        }
        if (this.known(`${name}_`, s)) throw new NoFormula('sequence');
        return { ...node, args: args.map((a) => this.run(a, s)) };
      }
    }
    throw new NoFormula('call');
  }

  /** Whether `a(b)` is a product here. */
  private isProduct(node: Call, s: Scope): boolean {
    const { f, args } = node;
    if (f.k === 'prime' || f.k === 'fun' || isAtPlace(node)) return false;
    if (f.k === 'deriv' || (f.k === 'bin' && f.op === '/')) return !slopeFunction(f, this.seenFrom(s));
    const isLocal = (name: string) => s.bound.has(name) || this.free.has(name);
    const known = (name: string) => this.names.lookup(name, s.line);
    // sin²(x) is a call, and x²(6 - x) is a product
    if (f.k === 'bin' && f.op === '^') return !isCalled(f.a, args.length, isLocal, known);
    if (flatName(f) === null || (isChangeOf(node) && !s.bound.has('d') && !this.known('d', s))) return false;
    return !isCalled(f, args.length, isLocal, known);
  }

  private seenFrom(s: Scope): Lookup {
    return (name) => (s.bound.has(name) ? undefined : this.names.lookup(name, s.line));
  }

  /** The body of a function with its inputs in place. */
  private enter(entry: Entry, args: readonly Node[], s: Scope): Node {
    if (!entry.body) throw new NoFormula('no formula');
    const bound = new Map([...reaching(s), ...this.inputs(entry.params, args, s)]);
    return this.run(entry.body, { line: entry.line, bound });
  }

  /** The same for a function made on the spot, which sees the names around it. */
  private within({ params, body }: Fun, args: readonly Node[], s: Scope): Node {
    return this.run(body, { ...s, bound: new Map([...s.bound, ...this.inputs(params, args, s)]) });
  }

  private inputs(params: readonly string[], args: readonly Node[], s: Scope): Map<string, Node> {
    const given =
      args.length === 1 && params.length > 1 && args[0].k === 'vec' ? args[0].items : args;
    if (given.length !== params.length) throw new NoFormula('inputs');
    return new Map(params.map((p, i) => [p, this.run(given[i], s)]));
  }

  private primed(f: Node, order: number, args: readonly Node[], s: Scope): Node {
    const name = flatName(f);
    if (name === null || args.length !== 1 || s.bound.has(name)) throw new NoFormula('prime');
    const at = this.run(args[0], s);
    const entry = this.names.lookup(name, s.line);
    // a letter nobody can have typed, so it cannot clash with anything in the formula
    const u = 'u′';
    let body: Node;
    if (entry) {
      if (entry.role !== 'function' || entry.params.length !== 1) throw new NoFormula('prime');
      body = this.enter(entry, [sym(u)], { ...s, bound: new Map(s.bound).set(u, sym(u)) });
    } else if (builtin(name)) {
      body = call(name, sym(u));
    } else {
      return { k: 'call', f: { k: 'prime', a: f, n: order }, args: [at] };
    }
    return replace(slope(body, u, order), u, at);
  }

  private derivative(node: Deriv, s: Scope): Node {
    const there = slopeAtPlace(node, this.seenFrom(s));
    if (there) return this.call(there, s);
    const { v, partial } = node;
    // whatever is held fixed may mention an x of its own, so the one that moves gets another letter
    const inner = this.under(v, s, true, partial);
    let body = applied(node.body, s.line, this.names);
    let scope: Scope = inner.s;
    if (partial) {
      const name = flatName(node.body);
      const entry = name === null ? undefined : this.names.lookup(name, s.line);
      const held = new Map(s.held);
      if (!held.has(v)) held.set(v, s.bound.get(v));
      scope = { ...inner.s, held };
      if (entry?.role === 'value' && entry.body) {
        body = entry.body;
        scope = { ...scope, line: entry.line };
      }
    }
    const had = this.free.has(inner.v);
    this.free.add(inner.v);
    try {
      const tree = slope(this.run(body, scope), inner.v, node.n);
      return this.outside(tree, node.v, inner.v, s);
    } finally {
      if (!had) this.free.delete(inner.v);
    }
  }

  private integral(node: Integral, s: Scope): Node {
    const inner = this.under(node.v, s, true);
    const had = this.free.has(inner.v);
    this.free.add(inner.v);
    try {
      const body = this.run(node.body, inner.s);
      if (!node.from || !node.to) {
        const whole = antiderivative(body, inner.v);
        if (!whole) throw new NoFormula('antiderivative');
        return this.outside(whole, node.v, inner.v, s);
      }
      return { ...node, v: inner.v, from: this.run(node.from, s), to: this.run(node.to, s), body };
    } finally {
      if (!had) this.free.delete(inner.v);
    }
  }

  /** `d/dx x^2` is a formula in `x`; where it is used, `x` may stand for something else. */
  private outside(tree: Node, name: string, used: string, s: Scope): Node {
    const at = this.name(sym(name), name, s);
    return standsForItself(used, at) ? tree : replace(tree, used, at);
  }

  /**
   * Steps inside something with a variable of its own. The variable gets another letter when what
   * stands for a parameter already uses this one, or when it has to be a `fresh` one.
   */
  private under(v: string, s: Scope, variable = false, fresh = false): { v: string; s: Scope } {
    let name = fresh ? `${v}′` : v;
    for (const [param, tree] of s.bound) {
      if (param === v && tree.k === 'sym' && tree.name === v) continue;
      if (param === v && variable) continue;
      while (mentions(tree, name)) name += '′';
    }
    return { v: name, s: { ...s, bound: new Map(s.bound).set(v, sym(name)) } };
  }
}

/** Whether a definition uses one of these names, itself or through others. */
function reads(
  entry: Entry,
  wanted: ReadonlySet<string>,
  names: Names,
  seen = new Set<Entry>()
): boolean {
  if (!wanted.size || !entry.body || seen.has(entry)) return false;
  seen.add(entry);
  return [...freeNames(entry.body)].some((name) => {
    if (entry.params.includes(name)) return false;
    if (wanted.has(name)) return true;
    const next = names.lookup(name, entry.line);
    return !!next && reads(next, wanted, names, seen);
  });
}

/** `dg/dx` for a `g(t)` when neither `g` nor `t` has anything to do with `x`: zero, but not meant. */
export function isUnrelated(entry: Entry, v: string, line: Line, names: Names): boolean {
  if (entry.params.includes(v)) return false;
  const wanted = new Set([v]);
  if (reads(entry, wanted, names)) return false;
  return !entry.params.some((p) => {
    const input = names.lookup(p, line);
    return !!input && reads(input, wanted, names);
  });
}

/** Whether the definition of a sequence uses the sequence itself. */
export function looksBack(body: Node, name: string): boolean {
  let found = false;
  walk(body, (n) => {
    if (n.k === 'index' && flatName(n.of) === name) found = true;
    return !found;
  });
  return found;
}

export function mentions(node: Node, name: string): boolean {
  if (node.k === 'sym' && node.name === name) return true;
  if (node.k === 'index' && flatName(node) === name) return true;
  return children(node).some((n) => mentions(n, name));
}

function slope(body: Node, v: string, order: number): Node {
  let tree = body;
  for (let i = 0; i < order; i++) tree = eachEntry(tree, (n) => differentiate(n, v));
  let stuck = false;
  walk(tree, (n) => {
    if (n.k === 'deriv') stuck = true;
    return !stuck;
  });
  if (stuck) throw new NoFormula('derivative');
  return tree;
}

/** A vector changes the way its entries do. */
function eachEntry(node: Node, f: (n: Node) => Node): Node {
  if (node.k === 'vec' || node.k === 'mat' || node.k === 'list') {
    return mapChildren(node, (n) => eachEntry(n, f));
  }
  if (node.k === 'bin' && (node.op === '+' || node.op === '-') && hasEntries(node)) {
    return bin(node.op, eachEntry(node.a, f), eachEntry(node.b, f));
  }
  return f(node);
}

const hasEntries = (node: Node): boolean =>
  node.k === 'vec' ||
  node.k === 'mat' ||
  node.k === 'list' ||
  (node.k === 'bin' && (hasEntries(node.a) || hasEntries(node.b)));

function replace(tree: Node, name: string, by: Node): Node {
  // whatever is put in must not fall under a Σ or ∫ that happens to use the same letter
  walk(tree, (n) => {
    if ('v' in n && typeof n.v === 'string' && mentions(by, n.v)) throw new NoFormula('letters');
  });
  return substitute(tree, name, by);
}
