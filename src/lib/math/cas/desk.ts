/** Everything that belongs to working on one line: how to read it, simplify it and write it back. */

import type { Node } from '../ast';
import { mul, pow } from './algebra';
import { cost } from './cost';
import { q, s, type Ex } from './ex';
import { withFuel } from './fuel';
import { Order } from './order';
import { Reader } from './read';
import { Simplifier } from './simplify';
import { carryOut } from './work';
import { bare, Writer } from './write';

/** Enough for anything a person types; what needs more is given back the way it came. */
const BUDGET = 3_000_000;

export class Desk {
  private readonly reader: Reader;
  private readonly simplifier: Simplifier;

  /** `trees`: everything that will be read. `v`: the name it is all about, when there is one. */
  constructor(
    private readonly trees: readonly Node[],
    private readonly v?: string
  ) {
    this.reader = new Reader(trees, v);
    this.simplifier = new Simplifier(this.write, carryOut);
  }

  readonly read = (n: Node): Ex => this.reader.read(n);
  readonly simplify = (x: Ex): Ex => this.simplifier.run(x);
  readonly write = (x: Ex): Node =>
    new Writer(new Order(x, this.trees, this.v), this.reader.looks).write(x);

  /** c times the k-th power of a name. */
  writePower(c: Ex, name: string, k: number): Node {
    return this.write(mul(c, pow(s(name), q(k))));
  }

  /** The shortest of several ways to write the same thing. */
  readonly shortest = (xs: readonly Ex[]): Ex => this.simplifier.cheapest(xs);
}

/** Runs something that may run out of fuel or meet 1/0, with an answer for when it does. */
export const carefully = <T>(run: () => T, otherwise: () => T): T => withFuel(BUDGET, run, otherwise);

/** `a`, unless it came out longer than `b`, which means the same. */
export const notLonger = (a: Node, b: Node): Node => {
  const plain = bare(b);
  // 1024 is an answer and 2^10 is a question
  const answer = isNumeral(a) && !isNumeral(plain) ? 4 : 0;
  return cost(a) > cost(plain) + answer ? plain : a;
};

const isNumeral = (n: Node): boolean =>
  n.k === 'num' ||
  (n.k === 'neg' && isNumeral(n.a)) ||
  (n.k === 'bin' && n.op === '/' && n.a.k === 'num' && n.b.k === 'num');
