import {
  bin,
  call,
  children,
  flatName,
  mapChildren,
  mul,
  pow,
  sub,
  sym,
  walk,
  type Call,
  type Deriv,
  type Integral,
  type Node
} from '../ast';
import { antiderivative, differentiate, substitute } from '../cas';
import { builtin, CONSTANTS } from '../names';
import type { Line } from '../world-types';
import type { Entry } from './entry';

/** What unfolding needs to know about the board. */
export interface Names {
  /** Who defines `name`, as seen from a line. */
  lookup(name: string, from: Line): Entry | undefined;
}

/** Not a mistake: this expression simply has no formula of its own. */
export class NoFormula extends Error {}

/**
 * An unknown name followed by parentheses: `f(x)` is most likely a function nobody has written
 * yet, `a(b + c)` a product.
 */
export const soundsLikeFunction = (name: string, args: number): boolean =>
  args !== 1 || name.length > 1 || /^[fghFGHN]$/.test(name);

/** `f` where a quantity is expected means `f(x)`, at whatever `x` is. */
export function applied(node: Node, line: Line, names: Names): Node {
  const name = flatName(node);
  const entry = name === null ? undefined : names.lookup(name, line);
  return entry?.role === 'function' ? call(node, ...entry.params.map(sym)) : node;
}

/** The product or the point that `a(b)` or `a(1, 2)` turns out to be when `a` is no function. */
export const asProduct = (node: Call): Node =>
  mul(node.f, node.args.length === 1 ? node.args[0] : { k: 'vec', items: node.args });

interface Scope {
  /** Names are looked up from here. */
  line: Line;
  /** Parameters and what they stand for. A variable of the expression stands for itself. */
  bound: ReadonlyMap<string, Node>;
  /** Named quantities are left alone: they are held fixed in `∂s/∂x`. */
  fixed?: boolean;
}

export interface How {
  /** Put the value of every number in place of its name. Without it, names stay names. */
  numbers?: boolean;
  /** Names that vary, whatever they are defined as: the `x` of `d/dx`, a parameter. */
  free?: Iterable<string>;
}

const MOST_NODES = 1500;

/**
 * Writes an expression out in full, with the functions and quantities it uses replaced by their
 * formulas, so that the exact-math layer can work on it without knowing the board. Throws
 * `NoFormula` when that is impossible: something runs, is random, or has no formula.
 */
export function unfold(node: Node, from: Line, names: Names, how: How = {}): Node {
  return new Unfolder(from, names, how).run(node, { line: from, bound: new Map() });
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
    if (local) return local;
    if (name === 'pi' || name === 'infinity') return node;
    if (this.free.has(name)) return sym(name);
    const entry = this.names.lookup(name, s.line);
    if (!entry) {
      if (CONSTANTS.has(name)) return node;
      if (builtin(name) || (name.length > 1 && name.startsWith('d'))) throw new NoFormula(name);
      return node;
    }
    if (entry.role === 'number' && this.how.numbers) return entry.body!;
    if (entry.role === 'number' || entry.role === 'running') return this.stay(node, name, entry);
    if (entry.role === 'value' && entry.body) {
      if (s.fixed) return this.stay(node, name, entry);
      return this.run(entry.body, { line: entry.line, bound: new Map() });
    }
    throw new NoFormula(name);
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
      return this.run(body, { line: sequence.line, bound: new Map([[index, n]]) });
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
    if (f.k === 'bin' && f.op === '^' && f.b.k === 'num' && f.b.v > 0) {
      return pow(this.call({ ...node, f: f.a }, s), f.b);
    }
    const name = flatName(f);
    if (name === null) throw new NoFormula('call');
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
        if (!node.maybe || soundsLikeFunction(name, args.length)) {
          return { ...node, args: args.map((a) => this.run(a, s)) };
        }
      }
    }
    if (!node.maybe) throw new NoFormula('call');
    return this.run(asProduct(node), s);
  }

  /** The body of a function with its inputs in place. */
  private enter(entry: Entry, args: readonly Node[], s: Scope): Node {
    if (!entry.body) throw new NoFormula('no formula');
    const { params } = entry;
    const given =
      args.length === 1 && params.length > 1 && args[0].k === 'vec' ? args[0].items : args;
    if (given.length !== params.length) throw new NoFormula('inputs');
    const inputs = given.map((a) => this.run(a, s));
    return this.run(entry.body, {
      line: entry.line,
      bound: new Map(params.map((p, i) => [p, inputs[i]]))
    });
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
      body = this.enter(entry, [sym(u)], { line: s.line, bound: new Map([[u, sym(u)]]) });
    } else if (builtin(name)) {
      body = call(name, sym(u));
    } else {
      return { k: 'call', f: { k: 'prime', a: f, n: order }, args: [at] };
    }
    return replace(slope(body, u, order), u, at);
  }

  private derivative(node: Deriv, s: Scope): Node {
    const inner = this.under(node.v, s, true);
    let body = applied(node.body, s.line, this.names);
    let scope: Scope = inner.s;
    if (node.partial) {
      const name = flatName(node.body);
      const entry = name === null ? undefined : this.names.lookup(name, s.line);
      scope = { ...inner.s, fixed: true };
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
    const at = s.bound.get(name);
    if (at) return replace(tree, used, at);
    if (used !== name) return replace(tree, used, sym(name));
    if (!this.free.has(name) && this.known(name, s)) {
      const entry = this.names.lookup(name, s.line)!;
      if (this.how.numbers || entry.role === 'value') {
        return replace(tree, name, this.name(sym(name), name, s));
      }
      this.stay(sym(name), name, entry);
    }
    return tree;
  }

  /**
   * Steps inside something with a variable of its own. The variable gets another letter when what
   * stands for a parameter already uses this one.
   */
  private under(v: string, s: Scope, variable = false): { v: string; s: Scope } {
    let name = v;
    for (const [param, tree] of s.bound) {
      if (param === v && tree.k === 'sym' && tree.name === v) continue;
      if (param === v && variable) continue;
      while (mentions(tree, name)) name += '′';
    }
    return { v: name, s: { ...s, bound: new Map(s.bound).set(v, sym(name)) } };
  }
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
