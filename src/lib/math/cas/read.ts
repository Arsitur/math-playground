/** From the tree of a line to algebra. */

import {
  asProduct,
  bin,
  callBelow,
  children,
  flatName,
  mapChildren,
  num,
  walk,
  type Call,
  type Node,
  type Num
} from '../ast';
import { builtin, CONSTANTS, soundsLikeFunction } from '../names';
import {
  crossOf,
  detOf,
  diagonalOf,
  dotOf,
  identityOf,
  inverseOf,
  isMat,
  isVec,
  lengthOf,
  mat,
  matrixPower,
  sizeOf,
  timesOf,
  traceOf,
  transposeOf
} from './arrays';
import { div, mul, negate, pow, prodOf, scale, sumOf } from './algebra';
import {
  E,
  HALF,
  INF,
  MINUS,
  ONE,
  PI,
  TWO,
  box,
  equal,
  isScalar,
  isWhole,
  ofRat,
  power,
  q,
  s,
  small,
  type Ex
} from './ex';
import { differentiateTimes } from './diff';
import { Undefined } from './fuel';
import { fn, own } from './fns';
import * as R from './rat';
import { boundName, constant, freshName, replace } from './tree';

type Scope = ReadonlyMap<string, string>;

/** The exact fraction somebody typed. */
export function fromNum(n: Num): Ex {
  if (Number.isNaN(n.v)) throw new Undefined();
  if (!Number.isFinite(n.v)) return n.v > 0 ? INF : negate(INF);
  const typed = n.raw === undefined ? null : R.parseDecimal(n.raw);
  // `raw` is only trusted when it says the same as the number itself
  const trust = typed && Math.abs(R.toNumber(typed) - n.v) <= 1e-12 * Math.abs(n.v);
  const text = trust ? n.raw! : String(n.v);
  const value = trust ? typed : R.parseDecimal(text)!;
  return ofRat(value, value.d !== 1n || text.includes('.'));
}

/** Functions of vectors and matrices that come back with a single number. */
const TO_NUMBER = new Set([
  'dot', 'norm', 'det', 'trace', 'rank', 'zeta', 'area', 'length', 'argmax', 'argmin', 'entropy',
  'crossentropy', 'similarity', 'mse'
]);

export class Reader {
  /** How each name with a subscript was written, to write it back the same way. */
  readonly looks = new Map<string, Node>();
  /** Names used as quantities somewhere. `x(8 - x)` is a product because `x` is one of them. */
  private readonly plain = new Set<string>();
  /** Names with a prime: `f'` says that `f(x)` is no product either. */
  private readonly functions = new Set<string>();

  /** `trees`: everything that will be read, so that a name means the same in all of it. */
  constructor(trees: readonly Node[], variable?: string) {
    if (variable !== undefined) this.plain.add(variable);
    trees.forEach((t) => this.collect(t));
  }

  private collect(tree: Node): void {
    walk(tree, (n) => {
      const name = flatName(n);
      if (name !== null) {
        this.plain.add(name);
        return false;
      }
      if (isTurned(n)) {
        this.collect(n.a);
        return false;
      }
      if (n.k === 'prime' && flatName(n.a) !== null) {
        this.functions.add(flatName(n.a)!);
        return false;
      }
      if (n.k !== 'call' || calledIn(n) === null) return true;
      n.args.forEach((a) => this.collect(a));
      if (n.f.k === 'bin') this.collect(n.f.b);
      return false;
    });
  }

  /** The same tree with every product that looks like a call, `a(b + c)`, written as a product. */
  settle(n: Node, scope: Scope = new Map()): Node {
    const factors = this.factorsOf(n, scope);
    if (factors) {
      const [a, b] = factors.map((m) => this.settle(m, scope));
      return { k: 'bin', op: '*', a, b, quiet: true };
    }
    const names = n.k === 'fun' ? n.params : bindsLetter(n) ? [n.v!] : [];
    const inside = names.length ? new Map([...scope, ...names.map((m) => [m, m] as const)]) : scope;
    return mapChildren(n, (c) => this.settle(c, inside));
  }

  /** The two factors of a product that looks like a call: `a(b + c)`, `a^2(b + c)`, `a(b + c)^2`. */
  private factorsOf(n: Node, scope: Scope): [Node, Node] | null {
    const call = callBelow(n);
    const name = call && calledIn(call);
    if (!call || name === null || !this.isProduct(call, name, scope)) return null;
    const { a, b } = asProduct(n);
    return [a, b];
  }

  read(n: Node, scope: Scope = new Map()): Ex {
    const factors = n.k === 'call' ? null : this.factorsOf(n, scope);
    if (factors) return mul(this.read(factors[0], scope), this.read(factors[1], scope));
    switch (n.k) {
      case 'num':
        return fromNum(n);
      case 'sym':
        return this.name(n.name, n, scope);
      case 'index':
        return this.index(n, scope);
      case 'neg':
        return negate(this.read(n.a, scope));
      case 'bin':
        return this.binary(n, scope);
      case 'call':
        return this.call(n, scope);
      case 'fact':
        return fn('fact', this.read(n.a, scope));
      case 'bars':
        return this.bars(n, scope);
      case 'int':
        if (!n.from || !n.to) return this.inPlace(n, scope);
        return this.binder(n, n.v, scope);
      case 'big':
        return n.v === undefined ? this.shape(n, scope) : this.binder(n, n.v, scope);
      case 'lim':
        return this.binder(n, n.v, scope);
      case 'deriv':
        return this.inPlace(n, scope);
      case 'fun': {
        const { inside, bound } = this.enter(n.params, scope);
        return box(n, [this.read(n.body, inside)], true, bound);
      }
      default:
        return this.shape(n, scope);
    }
  }

  /** Something with a letter of its own, which means nothing outside. */
  private binder(n: Node, v: string, scope: Scope): Ex {
    const { inside, bound } = this.enter([v], scope);
    const parts = children(n);
    const kids = parts.map((k, i) => this.read(k, i === parts.length - 1 ? inside : scope));
    return box(n, kids, isScalar(kids[kids.length - 1]), bound);
  }

  /** `d/dx f` and `int f dx` are functions of x again, so x keeps its meaning. */
  private inPlace(n: Extract<Node, { k: 'deriv' | 'int' }>, scope: Scope): Ex {
    const body = this.read(n.body, scope);
    const v = scope.get(n.v) ?? n.v;
    return box(v === n.v ? n : { ...n, v }, [body], isScalar(body));
  }

  private enter(names: readonly string[], scope: Scope): { inside: Scope; bound: string[] } {
    const bound = names.map((_, i) => boundName(scope.size + 1 + i));
    const inside = new Map(scope);
    names.forEach((name, i) => inside.set(name, bound[i]));
    return { inside, bound };
  }

  /** Keeps the node as it is and reads what is inside. */
  private shape(n: Node, scope: Scope): Ex {
    const kids = children(n).map((k) => this.read(k, scope));
    const list = n.k === 'vec' || n.k === 'mat' || n.k === 'list' || n.k === 'dots' || n.k === 'run';
    return box(n, kids, !list && kids.every(isScalar));
  }

  private name(name: string, n: Node, scope: Scope): Ex {
    const bound = scope.get(name);
    if (bound) return s(bound);
    if (name === 'tau') return scale(TWO, PI);
    if ((n.k === 'index' || name.includes('_')) && !this.looks.has(name)) this.looks.set(name, n);
    return s(name);
  }

  private index(n: Extract<Node, { k: 'index' }>, scope: Scope): Ex {
    const label = flatName(n);
    // in a sum over k, a_k is the k-th entry of a, not a quantity called a_k
    let entry = label === null;
    if (scope.size) {
      n.sub.forEach((k) => walk(k, (m) => void (entry ||= m.k === 'sym' && scope.has(m.name))));
    }
    if (!entry) return this.name(label!, n, scope);
    return box(n, children(n).map((k) => this.read(k, scope)), true);
  }

  private binary(n: Extract<Node, { k: 'bin' }>, scope: Scope): Ex {
    switch (n.op) {
      case '+':
      case '-':
        return sumOf(this.terms(n, scope));
      case '*':
        return this.times(n, scope);
      case '/': {
        const [a, b] = [this.read(n.a, scope), this.read(n.b, scope)];
        return isScalar(b) ? div(a, b) : box(n, [a, b], false);
      }
      case '^':
        return this.raised(n, scope);
      case 'mod':
        return fn('mod', this.read(n.a, scope), this.read(n.b, scope));
      default: {
        const [a, b] = [this.read(n.a, scope), this.read(n.b, scope)];
        return this.vectorProduct(n.op, a, b, n);
      }
    }
  }

  /** `a + b - c` in one go: long sums would otherwise be collected again at every plus. */
  private terms(n: Node, scope: Scope): Ex[] {
    const out: Ex[] = [];
    let at = n;
    while (at.k === 'bin' && (at.op === '+' || at.op === '-')) {
      const right = this.read(at.b, scope);
      out.push(at.op === '+' ? right : negate(right));
      at = at.a;
    }
    out.push(this.read(at, scope));
    return out.reverse();
  }

  private times(n: Node, scope: Scope): Ex {
    const out: Ex[] = [];
    let at = n;
    while (at.k === 'bin' && at.op === '*') {
      out.push(this.read(at.b, scope));
      at = at.a;
    }
    out.push(this.read(at, scope));
    out.reverse();
    if (out.every(isScalar)) return prodOf(out);
    return out.reduce((a, b) => (isScalar(a) || isScalar(b) ? mul(a, b) : (timesOf(a, b) ?? mul(a, b))));
  }

  private vectorProduct(op: 'dot' | 'cross' | 'odot', a: Ex, b: Ex, n: Node): Ex {
    if (isScalar(a) || isScalar(b)) return mul(a, b);
    if (isVec(a) && isVec(b)) {
      const done = op === 'dot' ? dotOf(a, b) : op === 'cross' ? crossOf(a, b) : null;
      if (done) return done;
      if (op === 'odot' && a.kids.length === b.kids.length) {
        return box(a.node, a.kids.map((x, i) => mul(x, b.kids[i])), false);
      }
    }
    return box(n, [a, b], op === 'dot');
  }

  private raised(n: Extract<Node, { k: 'bin' }>, scope: Scope): Ex {
    const b = this.read(n.a, scope);
    // unless T is a quantity in this line as well, A^T is A turned over
    if (isTurned(n) && !this.plain.has('T') && !scope.has('T') && b.t !== 'q' && !equal(b, E)) {
      const isArray = isMat(b) || (isVec(b) && b.node.k === 'vec');
      return isArray ? transposeOf(b) : box(n, [b, label('T')], false);
    }
    const e = this.read(n.b, scope);
    if (isScalar(b)) return pow(b, e);
    const times = isMat(b) ? small(e, 1000) : null;
    return (times !== null && isMat(b) && matrixPower(b, times)) || power(b, e);
  }

  private bars(n: Extract<Node, { k: 'bars' }>, scope: Scope): Ex {
    const a = this.read(n.a, scope);
    if (isScalar(a)) return fn('abs', a);
    if (isVec(a)) return lengthOf(a);
    return (!n.double && isMat(a) && detOf(a)) || box(n, [a], true);
  }

  private call(n: Call, scope: Scope): Ex {
    const { f } = n;
    if (f.k === 'fun' && f.params.length === n.args.length) {
      const { inside, bound } = this.enter(f.params, scope);
      const args = n.args.map((a) => this.read(a, scope));
      return bound.reduce((body, name, i) => replace(body, s(name), args[i]), this.read(f.body, inside));
    }
    const args = n.args.map((a) => this.read(a, scope));
    if (f.k === 'prime') {
      const name = flatName(f.a);
      if (name === null || args.length !== 1) return box(n, [this.read(f, scope), ...args], true);
      if (!builtin(name) || scope.has(name)) return this.unknown(name, f.a, args, f.n);
      const u = freshName();
      return replace(differentiateTimes(this.builtIn(name, [s(u)], n), u, f.n), s(u), args[0]);
    }
    const name = calledIn(n);
    if (name === null) return box(n, [this.read(f, scope), ...args], false);
    // sin²(x) is the square of a call, and x²(6 - x) a product
    const raised = f.k === 'bin' ? f : undefined;
    const isKnown = !scope.has(name) && builtin(name) !== undefined;
    if (isKnown || (!scope.has(name) && !this.factorsOf(n, scope))) {
      const one = isKnown ? this.builtIn(name, args, n) : this.unknown(name, raised ? raised.a : f, args, 0);
      if (!raised) return one;
      if (raised.b.k === 'num' && raised.b.v > 0) return pow(one, fromNum(raised.b));
      return box(n, [this.read(f, scope), ...args], false);
    }
    const inside = args.length === 1 ? args[0] : box({ k: 'vec', items: n.args }, args, false);
    return mul(this.read(f, scope), inside);
  }

  private unknown(name: string, f: Node, args: readonly Ex[], primes: number): Ex {
    if ((f.k === 'index' || name.includes('_')) && !this.looks.has(name)) this.looks.set(name, f);
    return own(name, args, primes);
  }

  /** `a(b + c)` is a product and `f(x + 1)` is not; when `a` is used on its own it is a number. */
  private isProduct(n: Call, name: string, scope: Scope): boolean {
    if (scope.has(name)) return true;
    if (!n.maybe) return false;
    if (this.plain.has(name) || CONSTANTS.has(name)) return true;
    if (this.functions.has(name)) return false;
    return flatName(n.args[0]) === null && !soundsLikeFunction(name, n.args.length);
  }

  private builtIn(name: string, args: readonly Ex[], n: Node): Ex {
    const about = builtin(name)!;
    const as = (scalar: boolean): Ex =>
      box(asCall(n, name, args.length), [label(name), ...args], scalar);
    if (args.length < about.args[0] || args.length > about.args[1]) return as(true);
    const [x, y] = args;
    switch (name) {
      case 'sqrt':
        return pow(x, HALF);
      case 'cbrt':
        return pow(x, q(1, 3));
      case 'root':
        return isWhole(y) ? pow(x, pow(y, MINUS)) : pow(x, div(ONE, y));
      case 'exp':
        return pow(E, x);
      case 'sum':
      case 'mean':
      case 'count':
      case 'max':
      case 'min': {
        const all = args.length > 1 ? args : isVec(x) || isMat(x) ? x.kids : null;
        if (!all || all.length === 0 || !all.every(isScalar)) return as(true);
        if (name === 'count') return q(all.length);
        if (name === 'max' || name === 'min') return all.length > 1 ? fn(name, ...all) : all[0];
        return name === 'sum' ? sumOf(all) : scale(q(1, all.length), sumOf(all));
      }
      case 'dot':
      case 'cross': {
        // `cross(u, v)` with nothing but letters is about vectors, and u v is something else
        const isOpen = [x, y].some((arg) => isScalar(arg) && !constant(arg));
        return isOpen ? as(name === 'dot') : this.vectorProduct(name, x, y, bin(name, num(0), num(0)));
      }
      case 'norm':
        return isScalar(x) ? fn('abs', x) : isVec(x) ? lengthOf(x) : as(true);
      case 'det':
        return (isMat(x) && detOf(x)) || as(true);
      case 'trace':
        return (isMat(x) && traceOf(x)) || as(true);
      case 'transpose':
        return isMat(x) || (isVec(x) && x.node.k === 'vec') ? transposeOf(x) : as(false);
      case 'inv':
        return (isMat(x) && inverseOf(x)) || as(false);
      case 'identity': {
        const size = isMat(x) ? sizeOf(x) : isVec(x) ? x.kids.length : small(x, 6);
        return size !== null && size > 1 ? identityOf(size) : as(false);
      }
      case 'diag': {
        const items = args.length === 1 && isVec(x) ? x.kids : args;
        return items.length > 1 && items.every(isScalar) ? diagonalOf(items) : as(false);
      }
      case 'rotation': {
        if (args.length > 1 || !isScalar(x)) return as(false);
        const [c, h] = [fn('cos', x), fn('sin', x)];
        return mat([[c, negate(h)], [h, c]]);
      }
      case 'unit':
        return isVec(x) && x.kids.every(isScalar) ? div(x, lengthOf(x)) : as(false);
      case 'proj': {
        if (!isVec(x) || !isVec(y)) return as(false);
        const [along, whole] = [dotOf(x, y), dotOf(y, y)];
        return along && whole ? mul(div(along, whole), y) : as(false);
      }
      case 'random':
      case 'normal':
        // two throws of the dice never cancel out
        return box(asCall(n, name, args.length), [label(name), ...args], !args.length, [freshName()]);
      default:
        if (about.how === 'each') return fn(name, ...args);
        return as(about.how === 'fold' || about.how === 'scan' || TO_NUMBER.has(name));
    }
  }
}

/** Sums, integrals and limits have a letter of their own. */
const bindsLetter = (n: Node): n is Extract<Node, { k: 'big' | 'int' | 'lim' }> =>
  (n.k === 'big' && n.v !== undefined) || (n.k === 'int' && !!n.from) || n.k === 'lim';

const isTurned = (n: Node): n is Extract<Node, { k: 'bin' }> =>
  n.k === 'bin' && n.op === '^' && n.b.k === 'sym' && n.b.name === 'T';

/** A word that is not a quantity: the name of a function kept as it is, the T of A^T. */
const label = (name: string): Ex => box({ k: 'sym', name }, [], true);

/** A call node with the right number of places, whatever `n` was. */
const asCall = (n: Node, name: string, count: number): Node =>
  n.k === 'call' && n.args.length === count && n.f.k === 'sym'
    ? n
    : { k: 'call', f: { k: 'sym', name }, args: Array.from({ length: count }, () => num(0)) };

/** The name in front of the brackets: `f` in `f(x)`, and in `f^2(x)`. */
const calledIn = ({ f }: Call): string | null => flatName(f.k === 'bin' && f.op === '^' ? f.a : f);
