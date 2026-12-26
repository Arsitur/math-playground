import type { Node } from '../ast';
import { tick } from '../clock';
import { alone, series as endless } from '../num/calculus';
import { choseWhole } from '../num/choices';
import { Total } from '../num/total';
import { TooMany, type Value } from '../value';
import { MOST_PIECES } from './axis';
import { mix, type Code } from './code';
import type { Compiler } from './compile';
import type { Kept, Locals } from './entry';
import { withName, type Env, type Frame } from './frame';
import { newPile, type Pile } from './pile';
import { numberAt, plainNumber } from './values';

/** Adding and multiplying over whole numbers, up to infinity if need be. */

const isPlain = (code: Code): boolean => code.js !== undefined && !code.js.bool;

/** `Σ_{n=1}^{10}`, `∏_{k=1}^{5}`, `Σ_{n=0}^{∞}` */
export function series(
  c: Compiler,
  op: 'sum' | 'prod',
  v: string,
  from: Node,
  to: Node,
  body: Node,
  env: Env
): Code {
  const start = c.code(from, env);
  const end = c.code(to, env);
  const slot = env.frame.slot();
  const inside = withName(env, v, slot);
  const term = c.code(c.applied(body, inside), inside);
  const free = c.without([slot], term);
  const parts = [start, end, free];
  const plain = isPlain(start) && isPlain(end) && isPlain(term);

  // partial sums for many ends, as in a graph of S(N): each one continues the one before
  if (start.known !== undefined && end.known === undefined && !free.reads.length && !free.axes.length) {
    const kept = new KeptPartial(c, op, start.known, term, slot, env.frame);
    c.kept.push(kept);
    const js = plain
      ? { pre: end.js!.pre, out: `${c.w.hold(kept)}.numberUpTo(${end.js!.out})` }
      : undefined;
    return mix(parts, (w) => kept.upTo(plainNumber(end.run(w))), js);
  }

  const run = (w: Locals): Value => {
    const a = plainNumber(start.run(w));
    const b = plainNumber(end.run(w));
    const at = (n: number) => {
      w[slot] = n;
      return term.run(w);
    };
    const n = howMany(a, b);
    if (n === Infinity) return toInfinity(op, (k) => numberAt(at(k), 0), a, b);
    if (Number.isNaN(n)) return NaN;
    c.host.spend(n);
    const pile = newPile(op);
    for (let k = 0; k < n; k++) {
      tick();
      pile.add(at(a + k));
    }
    return pile.total;
  };
  const js = plain
    ? {
        pre: start.js!.pre + end.js!.pre,
        out:
          `${c.w.hold(adderOf(c, op))}((v${slot})=>{${term.js!.pre}return ${term.js!.out}},` +
          `${start.js!.out},${end.js!.out})`
      }
    : undefined;
  return c.keep(mix(parts, run, js), env.frame);
}

/** Terms from `a` to `b`, both included. */
function howMany(a: number, b: number): number {
  if (a === b && !Number.isFinite(a)) return 0;
  const n = Math.max(0, choseWhole(b - a + 1e-9) + 1);
  if (Number.isFinite(n) && n > MOST_PIECES) {
    throw new TooMany(`That is ${n} terms, which is too many to add one by one.`);
  }
  return n;
}

const adders = { sum: new WeakMap<Compiler, NumberSeries>(), prod: new WeakMap<Compiler, NumberSeries>() };
type NumberSeries = (term: (n: number) => number, a: number, b: number) => number;

/** The loop of a Σ over plain numbers. One per compiler, so that it keeps count of the work. */
function adderOf(c: Compiler, op: 'sum' | 'prod'): NumberSeries {
  let add = adders[op].get(c);
  if (add) return add;
  add = (term, a, b) => {
    const n = howMany(a, b);
    if (n === Infinity) return toInfinity(op, term, a, b);
    if (Number.isNaN(n)) return NaN;
    c.host.spend(n);
    if (op === 'prod') {
      let p = 1;
      for (let k = 0; k < n; k++) {
        tick();
        p *= term(a + k);
      }
      return p;
    }
    const sum = new Total();
    for (let k = 0; k < n; k++) {
      tick();
      sum.add(term(a + k));
    }
    return sum.value;
  };
  adders[op].set(c, add);
  return add;
}

function toInfinity(op: 'sum' | 'prod', term: (n: number) => number, a: number, b: number): number {
  const up = op === 'sum' ? endless : endlessProduct;
  const join = (x: number, y: number) => (op === 'sum' ? x + y : x * y);
  if (a !== -Infinity) return up(term, a, Infinity);
  if (b !== Infinity) return up((k) => term(b - k), 0, Infinity);
  return join(up(term, 0, Infinity), up((k) => term(-k), 1, Infinity));
}

/** The product so far changes by less and less: that is a sum again. */
function endlessProduct(term: (n: number) => number, a: number): number {
  const known: number[] = [];
  const upTo = (n: number): number => {
    for (let k = known.length; k <= n - a; k++) known.push((k ? known[k - 1] : 1) * term(a + k));
    return known[n - a];
  };
  const first = upTo(a);
  return first + endless((n) => upTo(n) - upTo(n - 1), a + 1, Infinity);
}

class KeptPartial implements Kept {
  private totals: Value[] = [];
  private pile: Pile;
  private frame: Locals | undefined;

  constructor(
    private readonly c: Compiler,
    private readonly op: 'sum' | 'prod',
    private readonly from: number,
    private readonly term: Code,
    private readonly slot: number,
    private readonly shape: Frame
  ) {
    this.pile = newPile(op);
  }

  upTo(to: number): Value {
    const n = howMany(this.from, to);
    if (Number.isNaN(n)) return NaN;
    if (n === 0) return this.op === 'sum' ? 0 : 1;
    if (n === Infinity) return toInfinity(this.op, (k) => numberAt(this.at(k), 0), this.from, to);
    if (this.totals.length < n) alone(() => this.addUpTo(n));
    return this.totals[n - 1];
  }

  private addUpTo(n: number): void {
    const { totals, pile } = this;
    this.c.host.spend(n - totals.length);
    while (totals.length < n) {
      tick();
      pile.add(this.at(this.from + totals.length));
      totals.push(pile.total);
    }
  }

  numberUpTo(to: number): number {
    return numberAt(this.upTo(to), 0);
  }

  private at(n: number): Value {
    const frame = (this.frame ??= new Array<Value>(this.shape.size));
    frame[this.slot] = n;
    return this.term.run(frame);
  }

  clear(): () => void {
    const { totals, pile } = this;
    this.totals = [];
    this.pile = newPile(this.op);
    return () => {
      this.totals = totals;
      this.pile = pile;
    };
  }
}

/**
 * Where `f(0), f(1), f(2) …` goes. The steps between them are a sum without an end, and for those
 * there are good ways of seeing ahead.
 */
export function limitOfTerms(f: (n: number) => number): number {
  let start = 0;
  while (start < 50 && !Number.isFinite(f(start))) start++;
  if (start === 50) return NaN;
  return f(start) + endless((n) => f(n) - f(n - 1), start + 1, Infinity);
}
