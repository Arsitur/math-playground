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
  num,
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
  type Index,
  type Integral,
  type Node,
  type Prime
} from '../ast';
import { antiderivative, certain, differentiate, freeNames, simplify, solve, substitute } from '../cas';
import { nameOf } from '../format';
import { builtin, CONSTANTS, GREEK, isNudge, soundsLikeFunction, type Name } from '../names';
import { MathError } from '../value';
import type { Line } from '../world-types';
import { inCapitals, itemOf, pairOf } from './entries';
import type { Entry } from './entry';
import { applied, asFunction, combined } from './functions';
import { withoutI } from './identity';
import { guessing, inputsOf, kindOf, type Inputs, type Kind } from './kinds';
import { isChangeOf, reread, undoneIn } from './reread';
import { literal } from './roles';
import { circleOf } from './sequence';

/** What unfolding needs to know about the board. */
export interface Names {
  /** Who defines `name`, as seen from a line. */
  lookup(name: string, from: Line): Entry | undefined;
}

/** Not a mistake: this expression simply has no formula of its own. */
export class NoFormula extends Error {}

/**
 * The function that a word with brackets behind it stands for although the word itself means
 * something else on the board: `area = 12` does not take `area(S)` away.
 */
export function wordBehind(name: string, entry: Entry): Name | undefined {
  const isQuantity = entry.role === 'number' || entry.role === 'running' || entry.role === 'value';
  if (!isQuantity || entry.body?.k === 'fun' || entry.body?.k === 'prime') return undefined;
  return GREEK.has(name) ? undefined : builtin(name);
}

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
  if (entry) return entry.role === 'function' || !!wordBehind(name, entry);
  if (builtin(name) || known(`${name}_`)) return true;
  // df(x) is what f(x) changes by, and dx(3 + x) a product
  const of = isNudge(name) ? known(name.slice(1)) : undefined;
  return of ? of.role === 'function' : soundsLikeFunction(name, args);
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
  /** Told about every free name on the way, also when nothing is left of it in the end. */
  met?: Set<string>;
  /** Names that a nudge moves. Without them `df` has no formula. */
  moving?: ReadonlySet<string>;
}

interface Ratio {
  of: Node;
  /** `dy`, when it is a change of something with a name. */
  top?: string;
  /** `dx` */
  below: string;
  order: number;
}

/** What `df/dx`, `d^2 f/dx^2` and `d(x^2)/dx` are made of, going by their looks alone. */
export function ratioIn({ a, b }: Bin): Ratio | undefined {
  const under = b.k === 'bin' && b.op === '^' ? b.a : b;
  const order = b.k !== 'bin' ? 1 : b.b.k === 'num' ? b.b.v : 0;
  const below = flatName(under);
  if (below === null || !isNudge(below) || order < 1) return undefined;
  if (order === 1 && isChangeOf(a)) return { of: a.args[0], below, order };
  const top = flatName(a);
  const of = top === null ? undefined : withoutNudges(a, order);
  return of && { of, top: top!, below, order };
}

/** The `y` of `dy` and the `y_1` of `dy_1`. */
function withoutNudges(node: Node, order: number): Node | undefined {
  if (node.k === 'index') {
    const of = withoutNudges(node.of, order);
    return of && { ...node, of };
  }
  if (node.k !== 'sym' || !node.name.startsWith('d'.repeat(order))) return undefined;
  const name = node.name.slice(order);
  return name ? sym(name) : undefined;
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
  return { k: 'fun', params: [...entry.params], body: f };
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

/** `w_1` where `w` is a vector and nothing goes by the name `w_1` itself. */
export interface Place {
  /** The vector. */
  base: string;
  entry: Entry;
  /** Counted from 1. */
  k: number;
  node: Index;
}

export function placeNamed(name: string, lookup: Lookup): Place | undefined {
  const [, base, digits] = /^(.+)_(\d+)$/.exec(name) ?? [];
  const entry = base && !lookup(name) ? lookup(base) : undefined;
  if (entry?.role !== 'value') return undefined;
  const k = Number(digits);
  return { base, entry, k, node: { k: 'index', of: sym(base), sub: [{ k: 'num', v: k }] } };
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
  isLocal: (name: string) => boolean,
  still?: Set<string>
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
    params = [body.k === 'deriv' ? body.v : moverOf(body, line, names, isLocal, BAR, still)];
  }
  const [to] = args;
  if (args.length === 1 && isEndless(to)) return { k: 'lim', v: params[0], to, body: f.body };
  return params === f.params ? node : { ...node, f: { ...f, params } };
}

const isEndless = (node: Node): boolean =>
  node.k === 'neg' ? isEndless(node.a) : node.k === 'sym' && node.name === 'infinity';

/**
 * `(x^2)′`, or `y′` for a quantity, is the slope in the one thing that can change in it. Undefined
 * when it is about functions: `f′` and `(fg)′` are functions again. `still` collects what could
 * change as well.
 */
export function slopeOfAll(
  { a: body, n, at }: Prime,
  line: Line,
  names: Names,
  isLocal: (name: string) => boolean,
  still?: Set<string>
): Deriv | undefined {
  const y = flatName(body);
  if (y !== null && (isLocal(y) || names.lookup(y, line)?.role !== 'value')) return undefined;
  if (kindOf(body, line, names, { has: isLocal }) === 'function') return undefined;
  const say = y === null ? PRIME : primeOf(nameOf(y).text);
  return { k: 'deriv', v: moverOf(body, line, names, isLocal, say, still), n, body, at };
}

/** What to say when nothing can move, or too much. */
interface Say {
  none: string;
  several(names: readonly string[]): string;
}
const both = ([a, b]: readonly string[]): string => `${a} and ${b} can both change here.`;
const BAR: Say = {
  none: 'Nothing in front of this bar can change.',
  several: (names) => `${both(names)} Say which one: |_{${names[0]}=…}.`
};
const PRIME: Say = {
  none: 'Nothing in front of this ′ can change.',
  several: (names) => `${both(names)} Say which one: d/d${names[0]}.`
};
const primeOf = (y: string): Say => ({
  none: `${y} does not depend on anything that can change.`,
  several: (names) =>
    `${y} depends on ${names.join(', ')}. Write d/d${names[0]} ${y} to say which one moves.`
});

/**
 * The one of these that somebody has in mind who does not say so: in `a x^2` it is the `x`, whatever
 * `a` may be. Undefined when it could be more than one of them.
 */
export function usualMover(names: readonly string[]): string | undefined {
  const usual = names.length === 1 ? names : names.filter((name) => MOVERS.has(name));
  return usual.length === 1 ? usual[0] : undefined;
}
const MOVERS = new Set(['x', 'y', 'z', 't', 'theta']);

/** The one name in an expression that can change: `x` in `a x^2` when `a` has a value. */
function moverOf(
  node: Node,
  line: Line,
  names: Names,
  isLocal: (name: string) => boolean,
  say: Say,
  still?: Set<string>
): string {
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
  if (!found) throw new MathError(say.none);
  const mover = usualMover([...found]);
  if (mover !== undefined) {
    for (const name of found) if (name !== mover) still?.add(name);
    return mover;
  }
  throw new MathError(say.several([...found].map((name) => nameOf(name).text)));
}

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

/** What a parameter is when what it stands for is in full view. */
const WRITTEN_OUT: Partial<Record<Node['k'], Kind>> = {
  num: 'number',
  vec: 'vector',
  mat: 'matrix',
  list: 'list'
};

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
        const body = this.run(this.applied(node.body, inner.s), inner.s);
        return { ...node, v: inner.v, to: this.run(node.to, s), body };
      }
      case 'big': {
        if (node.v === undefined || !node.from || !node.to) throw new NoFormula('adds over pieces');
        const inner = this.under(node.v, s);
        return {
          ...node,
          v: inner.v,
          from: this.run(node.from, s),
          to: this.run(node.to, s),
          body: this.run(this.applied(node.body, inner.s), inner.s)
        };
      }
      case 'bin': {
        const slope = node.op === '/' ? this.slopeIn(node, s) : undefined;
        if (slope) return this.derivative(slope, s);
        const kind = (n: Node) => this.kind(n, s);
        const inputs = (n: Node) => inputsOf(n, s.line, this.names, this.inputsFor(s));
        const meant = reread(node, { kind, inputs });
        if (meant !== node) return this.run(meant, s);
        const likely = (n: Node) => kindOf(n, s.line, this.names, guessing(this.inputsFor(s)));
        const plain = this.means('I', s) ? node : withoutI(node, likely);
        return plain.k === 'bin' ? mapChildren(plain, (n) => this.run(n, s)) : this.run(plain, s);
      }
      case 'prime': {
        const slope = slopeOfAll(node, s.line, this.names, (name) => s.bound.has(name));
        if (slope) return this.derivative(slope, s);
        throw new NoFormula('prime');
      }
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
    if (this.free.has(name)) {
      this.how.met?.add(name);
      return sym(name);
    }
    const entry = this.names.lookup(name, s.line);
    if (!entry) {
      if (CONSTANTS.has(name)) return node;
      if (isNudge(name)) return this.nudge(node, name.slice(1), s);
      if (builtin(name)) throw new NoFormula(name);
      this.how.met?.add(name);
      return node;
    }
    if (entry.role === 'number' && this.how.numbers) return entry.body!;
    if (entry.role === 'number' || entry.role === 'running') return this.stay(node, name, entry);
    if (entry.role === 'value' && entry.body) {
      const bound = reaching(s);
      // in ∂s/∂x it is a number like any other and keeps its name, unless something here changes it
      const isPlain =
        s.held &&
        kindOf(entry.body, entry.line, this.names) === 'number' &&
        !reads(entry, new Set(bound.keys()), this.names);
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
    return this.change(sym(of), s);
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
    const before = this.run(this.applied(body, s), { ...s, bound });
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
    const known = (name: string) =>
      s.bound.has(name) || this.known(name, s) || !!placeNamed(name, this.seenFrom(s));
    if (known(below) || this.names.lookup(v, s.line)?.role === 'running') return undefined;
    const { moving } = this.how;
    if (moving?.size && !s.bound.has(v) && this.isDerived(v, s)) {
      // dy is not given but follows from dx
      const names = freeNames(this.run(this.applied(sym(v), s), s));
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

  private index(node: Index, s: Scope): Node {
    const label = flatName(node);
    if (label !== null && (s.bound.has(label) || this.free.has(label) || this.known(label, s))) {
      return this.name(node, label, s);
    }
    const base = flatName(node.of);
    if (base === null) throw new NoFormula('entry');
    const isMatrixName = (name: string) => this.means(name, s) && this.kind(sym(name), s) === 'matrix';
    const inMatrix = this.means(base, s) ? undefined : inCapitals(node, isMatrixName);
    if (inMatrix) return this.index(inMatrix, s);
    const pair = pairOf(node);
    if (node.sub.length !== 1 || (pair && isMatrixName(base))) return this.entry(node, base, s);
    const sequence = this.names.lookup(`${base}_`, s.line);
    if (sequence?.st.k === 'recur') {
      const { index, shift, body } = sequence.st;
      if (circleOf(sequence, this.names).length) throw new NoFormula('step by step');
      const at = this.run(node.sub[0], s);
      const n = shift ? sub(at, { k: 'num', v: shift }) : at;
      return this.run(body, { line: sequence.line, bound: new Map(reaching(s)).set(index, n) });
    }
    if (label === null) throw new NoFormula('entry');
    if (this.known(base, s) || s.bound.has(base)) return this.entry(node, base, s);
    // the i of Σ_i x_i is no label
    const counts = (pair ?? node.sub).some((place) => place.k === 'sym' && s.bound.has(place.name));
    if (counts) throw new NoFormula('entry');
    return node;
  }

  /** `c_2` of `c = (1, -2)`, or of a vector that was worked out. */
  private entry(node: Index, base: string, s: Scope): Node {
    const given = s.bound.get(base);
    const entry = given ? undefined : this.names.lookup(base, s.line);
    const whole = given ?? (entry?.role === 'value' ? entry.body : undefined);
    const item = whole && itemOf(whole, node);
    if (!whole || (!item && !node.sub.every(({ k }) => k === 'num'))) throw new NoFormula('entry');
    // v = (v_1, v_2): the names of its numbers
    const own = item?.k === 'index' ? flatName(item) : null;
    if (own !== null && !given && !this.names.lookup(own, entry!.line)) {
      if (this.names.lookup(own, this.root)) throw new NoFormula('two meanings');
      return item!;
    }
    if (given) {
      if (!item) throw new NoFormula('entry');
      return item;
    }
    const bound = reaching(s);
    const { numbers, moving } = this.how;
    if (item && (numbers || literal(item) === undefined)) {
      return this.run(item, { line: entry!.line, bound });
    }
    // it keeps its name, unless something here changes it
    const changing = new Set([...bound.keys(), ...this.free, ...(moving ?? [])]);
    if (numbers || reads(entry!, changing, this.names)) throw new NoFormula('entry');
    return this.stay(node, base, entry!);
  }

  private known(name: string, s: Scope): boolean {
    return this.names.lookup(name, s.line) !== undefined;
  }

  private means(name: string, s: Scope): boolean {
    return s.bound.has(name) || this.free.has(name) || this.known(name, s);
  }

  private kind(node: Node, s: Scope): Kind | undefined {
    return kindOf(node, s.line, this.names, this.inputsFor(s));
  }

  private applied(node: Node, s: Scope): Node {
    return applied(node, s.line, this.names, this.inputsFor(s));
  }

  private inputsFor({ bound }: Scope): Inputs {
    return {
      has: (name) => bound.has(name),
      get: (name) => WRITTEN_OUT[bound.get(name)!.k]
    };
  }

  private call(node: Call, s: Scope): Node {
    const { f, args } = node;
    const forwards = undoneIn(f);
    if (forwards) return this.undone(forwards, args, s);
    const whole = combined(f, s.line, this.names, this.inputsFor(s));
    if (whole) return this.within(whole, args, s);
    if (f.k === 'prime') {
      const slope = slopeOfAll(f, s.line, this.names, (name) => s.bound.has(name));
      if (slope) return this.within({ k: 'fun', params: [slope.v], body: slope }, args, s);
      return this.primed(f.a, f.n, args, s);
    }
    if (isAtPlace(node)) {
      const plain = atBar(node, s.line, this.names, (name) => s.bound.has(name));
      if (plain !== node) return this.run(plain, s);
    }
    if (f.k === 'fun') return this.within(f, args, s);
    if (f.k === 'deriv' || (f.k === 'bin' && f.op === '/')) {
      const slope = slopeFunction(f, this.seenFrom(s));
      if (slope) return this.within(slope, args, s);
      if (f.k === 'deriv') throw new NoFormula('call');
    }
    if (f.k === 'bin' && f.op === '^') {
      if (f.b.k !== 'num' || f.b.v <= 0) throw new NoFormula('power');
      return pow(this.call({ ...node, f: f.a }, s), f.b);
    }
    const name = flatName(f);
    if (name === null) throw new NoFormula('call');
    if (isChangeOf(node) && !s.bound.has('d') && !this.known('d', s)) return this.change(args[0], s);
    if (!s.bound.has(name) && !this.free.has(name)) {
      const entry = this.names.lookup(name, s.line);
      if (entry && this.isFunction(entry)) return this.enter(entry, args, s);
      if (!entry || wordBehind(name, entry)) {
        const known = builtin(name);
        if (known) {
          if (known.group === 'chance' && known.how !== 'each') throw new NoFormula('random');
          if ((known.how === 'fold' && args.length === 1) || known.how === 'scan' || known.how === 'gather') {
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

  /** `f(x) = x^2`, and `g = f′` just as well. */
  private isFunction({ role, body, line }: Entry): boolean {
    return role === 'function' || (role === 'value' && !!body && inputsOf(body, line, this.names).length > 0);
  }

  /** The body of a function with its inputs in place. */
  private enter(entry: Entry, args: readonly Node[], s: Scope): Node {
    const { role, body, line, params } = entry;
    if (!body) throw new NoFormula('no formula');
    const rule = role === 'function' ? { params, body } : asFunction(body, line, this.names)!;
    const bound = new Map([...reaching(s), ...this.inputs(rule.params, args, s)]);
    return this.run(rule.body, { line, bound });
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

  /** `f^{-1}(x)`, when it is clear which input is meant: see `undo`. */
  private undone(f: Node, args: readonly Node[], s: Scope): Node {
    if (args.length !== 1) throw new NoFormula('inverse');
    // letters nobody can have typed
    const [u, x] = ['u′', 'x′'];
    const given = this.at(f, sym(u), { ...s, bound: new Map(s.bound).set(u, sym(u)) });
    const found = solve(given, sym(x), u) ?? [];
    const isPair = found.length === 2 && literal(simplify(add(found[0], found[1]))) === 0;
    const [one, other] = isPair ? found.filter((y) => certain('>=', y, num(0))) : found;
    if (!one || other) throw new NoFormula('inverse');
    return replace(one, x, this.run(args[0], s));
  }

  private primed(f: Node, order: number, args: readonly Node[], s: Scope): Node {
    const name = flatName(f);
    if (args.length !== 1) throw new NoFormula('prime');
    const at = this.run(args[0], s);
    if (name !== null && !s.bound.has(name) && !this.known(name, s) && !builtin(name)) {
      return { k: 'call', f: { k: 'prime', a: f, n: order }, args: [at] };
    }
    // a letter nobody can have typed, so it cannot clash with anything in the formula
    const u = 'u′';
    const body = this.at(f, sym(u), { ...s, bound: new Map(s.bound).set(u, sym(u)) });
    return replace(slope(body, u, order), u, at);
  }

  /** What a function gives for an input. */
  private at(f: Node, input: Node, s: Scope): Node {
    if (f.k === 'fun') return this.within(f, [input], s);
    const name = flatName(f);
    if (name === null || s.bound.has(name)) throw new NoFormula('prime');
    const entry = this.names.lookup(name, s.line);
    if (entry && this.isFunction(entry)) return this.enter(entry, [input], s);
    if (entry || !builtin(name)) throw new NoFormula('prime');
    return call(name, input);
  }

  private derivative(node: Deriv, s: Scope): Node {
    const there = slopeAtPlace(node, this.seenFrom(s));
    if (there) return this.call(there, s);
    const { v, partial } = node;
    const near = partial && partialOf(node, s.line, this.names, (name) => s.bound.has(name));
    if (partial && !near) return this.derivative({ ...node, partial: false }, s);
    // whatever is held fixed may mention an x of its own, so the one that moves gets another letter
    const inner = this.under(v, s, true, partial);
    const place = placeNamed(v, this.seenFrom(s));
    let body = this.applied(node.body, s);
    let scope: Scope = place ? this.moved(place, inner, s) : inner.s;
    if (near) {
      const held = new Map(s.held);
      for (const moves of place ? [v, place.base] : [v]) {
        if (!held.has(moves)) held.set(moves, s.bound.get(moves));
      }
      scope = { ...scope, held };
      const { entry } = near;
      if (entry) {
        const inputs = this.inputs(entry.params, entry.params.map(sym), scope);
        body = entry.body!;
        scope = { ...scope, line: entry.line, bound: new Map([...scope.bound, ...inputs]) };
      }
    }
    const had = this.free.has(inner.v);
    this.free.add(inner.v);
    try {
      const tree = slope(this.run(body, scope), inner.v, node.n);
      if (place) return replace(tree, inner.v, this.entry(place.node, place.base, s));
      return this.outside(tree, node.v, inner.v, s);
    } finally {
      if (!had) this.free.delete(inner.v);
    }
  }

  /** With `w_1` moving, `w` is a vector in which that entry is the letter that moves. */
  private moved({ base, entry, k }: Place, inner: { v: string; s: Scope }, s: Scope): Scope {
    const { body } = entry;
    if (body?.k !== 'vec' || !body.items[k - 1]) throw new NoFormula('entry');
    const items = body.items.map((_, i) =>
      i === k - 1
        ? sym(inner.v)
        : this.entry({ k: 'index', of: sym(base), sub: [{ k: 'num', v: i + 1 }] }, base, s)
    );
    return { ...inner.s, bound: new Map(inner.s.bound).set(base, { ...body, items }) };
  }

  private integral(node: Integral, s: Scope): Node {
    const inner = this.under(node.v, s, true);
    const had = this.free.has(inner.v);
    this.free.add(inner.v);
    try {
      const body = this.run(this.applied(node.body, inner.s), inner.s);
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

const withoutLabel = (name: string): string | undefined => /^(.+)_[^_]+$/.exec(name)?.[1];

/** The definitions behind a name: of `y`, the `v` of `v_2`, the `f` of `df`, the terms `x_n`. */
function behindName(name: string, line: Line, names: Names): Entry[] {
  const own = names.lookup(name, line);
  if (own) return [own];
  const base = withoutLabel(name) ?? name;
  const whole = names.lookup(base, line);
  if (whole) return [whole];
  const terms = ['', 0, 1].map((k) => names.lookup(`${base}_${k}`, line)).filter((e) => !!e);
  if (terms.length || !isNudge(name)) return terms;
  return behindName(name.slice(1), line, names);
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
    const behind = behindName(name, entry.line, names);
    // the u of u_1 is what u_1 is about, unless there is a u_1
    const base = behind.some((e) => e.name === name) ? '' : (withoutLabel(name) ?? '');
    if (entry.params.includes(base)) return false;
    if (wanted.has(base)) return true;
    return behind.some((next) => reads(next, wanted, names, seen));
  });
}

/** What `∂s/∂x` is about. */
interface Near {
  /** The quantity whose own definition it looks at, or the function when `x` is none of its inputs. */
  entry?: Entry;
  /** Names in there that follow `x` as well and are held still. */
  held: readonly string[];
}

/**
 * `∂s/∂x` moves the `x` written in the definition of `s` and holds everything else still. Undefined
 * when there is none: with `L = (y - 1)^2` and `y = w x`, `∂L/∂w` would always be zero, which nobody
 * means. Then it goes all the way down, like `d`.
 */
export function partialOf(
  { v, body }: Deriv,
  line: Line,
  names: Names,
  isLocal: (name: string) => boolean
): Near | undefined {
  const lookup = (name: string) => (isLocal(name) ? undefined : names.lookup(name, line));
  const moving = new Set([v]);
  const place = placeNamed(v, lookup);
  if (place) moving.add(place.base);
  let of = body;
  while (of.k === 'deriv') of = of.body;
  const name = flatName(of);
  const named = name === null ? undefined : lookup(name);
  const entry = named?.body && (named.role === 'value' || named.role === 'function') ? named : undefined;
  const isInput = !!entry?.params.includes(v);
  const mentioned = [...freeNames(entry?.body ?? of)].filter((n) => !entry?.params.includes(n));
  if (!isInput && !mentioned.some((n) => moving.has(n))) return undefined;
  const from = entry?.line ?? line;
  const held = mentioned.filter(
    (n) => !moving.has(n) && behindName(n, from, names).some((e) => reads(e, moving, names))
  );
  return { entry: isInput || of !== body ? undefined : entry, held };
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
