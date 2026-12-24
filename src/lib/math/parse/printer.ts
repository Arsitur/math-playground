import {
  isAtPlace,
  type Bin,
  type BinOp,
  type Call,
  type CmpOp,
  type Fun,
  type Node
} from '../ast';
import { BRACKETS, isOpen, isTest, isUnclear, LEVEL, levelOf, levelOfFirst } from './printing';
import type { Vocabulary } from './vocabulary';

type Sign = Exclude<BinOp, '^' | '/'> | CmpOp | 'and' | 'or' | 'not' | 'to' | 'maps' | 'if';
/** Looser than a product, whatever is inside. */
type Loose = Extract<Node, { k: 'neg' | 'run' | 'when' | 'cmp' | 'logic' | 'fun' }>;
export type Tight = Exclude<Node, Loose>;
type AtPlace = Call & { f: Fun };

/**
 * Writes a tree with as few brackets as possible, so that it reads back as the same tree.
 *
 * Where brackets go is the same in LaTeX and in typed text, and so is everything looser than a
 * product. How things look, and what holds together by itself, is up to the two printers.
 */
export abstract class Printer {
  /** Inside a subscript, where letters next to each other are one label. */
  protected label = false;

  constructor(protected readonly words: Vocabulary) {}

  protected abstract readonly signs: Readonly<Record<Sign, string>>;
  protected abstract readonly comma: string;
  /** `a + b`: a sign between two things. */
  protected abstract infix(a: string, sign: string, b: string): string;
  /** `-a`, or `not a`. */
  protected abstract prefix(sign: string, a: string): string;
  protected abstract round(inside: string): string;
  protected abstract square(inside: string): string;
  /** `f(x) {0 < x < 3}` */
  protected abstract where(body: string, cond: string): string;
  protected abstract name(name: string): string;
  /** `x^2|_{x=3}`, and with something above how much it grows from one to the other. */
  protected abstract barred(body: Node, below: string, above?: string): string;
  /** A power whose base is written already. */
  protected abstract raised(base: string, exponent: Node): string;
  /** Products, and everything that holds together by itself. */
  protected abstract tight(node: Tight, follows: boolean): string;

  /**
   * The node, in brackets if it is looser than `level`. `follows` says that more of the same
   * product comes after it, which an open Σ would swallow.
   */
  put(node: Node, level: number, follows = false): string {
    const fits = this.levelOf(node) >= level && !(follows && isOpen(node));
    return fits ? this.print(node, follows) : this.round(this.print(node, false));
  }

  protected levelOf(node: Node): number {
    return this.label && node.k === 'sym' ? LEVEL.factor : levelOf(node, this.words);
  }

  /**
   * A numerator, an exponent, a cell: a place of its own, where letters are read as usual again.
   * Brackets are not: in `x_{f(ab)}` all of it is below.
   */
  protected inside(node: Node): string {
    return this.fresh(() => this.put(node, LEVEL.whole));
  }

  protected items(items: readonly Node[]): string {
    return items.map((item) => this.put(item, LEVEL.argument)).join(this.comma);
  }

  /** Runs `print` for the inside of a subscript, or for a place in it that is not one itself. */
  protected fresh<T>(print: () => T, label = false): T {
    const outer = this.label;
    this.label = label;
    const result = print();
    this.label = outer;
    return result;
  }

  protected print(node: Node, follows: boolean): string {
    const { signs } = this;
    switch (node.k) {
      case 'neg': {
        const level = this.hasMod(node.a) ? LEVEL.factor : LEVEL.product;
        return this.prefix(signs['-'], this.put(node.a, level, follows));
      }
      case 'bin': {
        const { op, a, b } = node;
        if (op !== '+' && op !== '-') return this.tight(node, follows);
        if (op === '-' && this.isGrowth(a, b)) {
          return this.barred(a.f.body, this.place(b), this.place(a));
        }
        const level = isUnclear(a, b) ? BRACKETS : LEVEL.product;
        const first = this.put(a, levelOfFirst(a, LEVEL.sum));
        return this.infix(first, signs[op], this.put(b, level, follows));
      }
      case 'run':
        return this.infix(this.put(node.from, LEVEL.sum), signs.to, this.put(node.to, LEVEL.sum));
      case 'when': {
        const cond = this.put(node.cond, LEVEL.full);
        if (isTest(node.cond)) return this.where(this.put(node.body, LEVEL.sum), cond);
        return this.infix(this.put(node.body, LEVEL.full), signs.if, cond);
      }
      case 'cmp': {
        const [first, ...rest] = node.items;
        return rest.reduce(
          (out, item, i) => this.infix(out, signs[node.ops[i]], this.side(item, node.ops[i])),
          this.put(first, LEVEL.arrow)
        );
      }
      case 'logic': {
        const { op } = node;
        if (op === 'not') return this.prefix(signs.not, this.put(node.items[0], LEVEL.not));
        const items = node.items.map((item) => this.put(item, LEVEL[op] + 1));
        return items.reduce((out, item) => this.infix(out, signs[op], item));
      }
      case 'fun': {
        const names = node.params.map((p) => this.name(p));
        const left = names.length === 1 ? names[0] : this.round(names.join(this.comma));
        return this.infix(left, signs.maps, this.put(node.body, LEVEL.full));
      }
      default:
        return this.tight(node, follows);
    }
  }

  /** The second factor of a product, in the brackets that it was written in: `(f + g)(2)`. */
  protected second({ b, brackets }: Bin, follows: boolean): string {
    const isBare = this.levelOf(b) >= LEVEL.factor;
    if (brackets === 'all' && isBare && b.k !== 'vec') return this.round(this.print(b, false));
    if (brackets === 'base' && b.k === 'bin' && this.levelOf(b.a) >= LEVEL.factor) {
      return this.raised(this.round(this.print(b.a, false)), b.b);
    }
    return this.put(b, LEVEL.factor, follows);
  }

  /** Whether `a - b` was written as one bar with two ends: `x^2|_0^3`. */
  private isGrowth(a: Node, b: Node): a is AtPlace {
    if (!isAtPlace(a) || !isAtPlace(b)) return false;
    if (a.f.params.join() !== b.f.params.join()) return false;
    return this.put(a.f.body, LEVEL.whole) === this.put(b.f.body, LEVEL.whole);
  }

  /** What stands under a bar: `x=2`, or only the value when nobody said whose it is. */
  protected place(node: Node): string {
    const { f, args } = node as AtPlace;
    return this.fresh(() =>
      args
        .map((arg, i) => {
          const value = this.put(arg, LEVEL.arrow);
          if (f.params.length) return `${this.name(f.params[i])}=${value}`;
          // (1, 2) would be one value for each of two names
          return arg.k === 'vec' ? this.round(value) : value;
        })
        .join(this.comma)
    );
  }

  /** -a mod b is (-a) mod b. */
  private hasMod(node: Node): boolean {
    if (this.levelOf(node) !== LEVEL.product) return false;
    if (isAtPlace(node)) return this.hasMod(node.f.body);
    return node.k === 'bin' && (node.op === 'mod' || this.hasMod(node.a));
  }

  /** The right side of a relation. */
  private side(node: Node, op: CmpOp): string {
    if (op !== 'in') return this.put(node, LEVEL.arrow);
    if (node.k === 'run') {
      const ends = [node.from, node.to].map((end) => this.put(end, LEVEL.sum));
      return this.square(ends.join(this.comma));
    }
    // [1, 2] after ∈ is everything between them
    const isPair = (node.k === 'list' || node.k === 'vec') && node.items.length === 2;
    return isPair ? this.round(this.print(node, false)) : this.put(node, LEVEL.arrow);
  }
}
