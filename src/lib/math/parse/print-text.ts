import {
  callBelow,
  COUNTING,
  flatName,
  isAtPlace,
  mapChildren,
  type Bin,
  type Call,
  type Deriv,
  type Node
} from '../ast';
import { spelled } from '../names';
import { isLateSlope, isNameLike, soundsLikeFunction, splitsSlope } from './grammar';
import { Printer, type Tight } from './printer';
import {
  BRACKETS,
  flatDeriv,
  hasLooseNudge,
  isCallable,
  isClosed,
  isGradient,
  isProduct,
  LEVEL,
  levelOfFirst,
  looksLikeOperator,
  unitOf
} from './printing';
import { isLabel, type Vocabulary } from './vocabulary';

/** Names that are not typed the way they are called. */
const SPELLED: ReadonlyMap<string, string> = new Map([
  ['infinity', 'oo'],
  ['ell', '\u2113'],
  ['hbar', '\u210f']
]);

/**
 * Typed products have no sign, so all of them are `quiet` when they are read. A tree that some code
 * has built may not say so, and then `x_{2n}` would not look like a name here, but like one there.
 */
const unsigned = (node: Node): Node =>
  mapChildren(
    node.k === 'bin' && node.op === '*' && !unitOf(node) ? { ...node, quiet: true } : node,
    unsigned
  );

/** Writes a tree the way somebody would type it: `sum_{n=1}^{10} n^2`, `x^(1/2)`, `0 -> 3`. */
export const printText = (node: Node, words: Vocabulary): string =>
  new TextPrinter(words).put(unsigned(node), LEVEL.whole);

class TextPrinter extends Printer {
  protected readonly comma = ', ';
  protected readonly signs = {
    '+': '+',
    '-': '-',
    '*': '',
    dot: '*',
    cross: 'xx',
    odot: 'odot',
    mod: 'mod',
    '=': '=',
    '!=': '!=',
    '<': '<',
    '<=': '<=',
    '>': '>',
    '>=': '>=',
    '~': '~',
    in: 'in',
    and: 'and',
    or: 'or',
    not: 'not',
    to: '->',
    maps: '|->',
    if: 'if'
  };

  protected infix(a: string, sign: string, b: string): string {
    return `${a} ${sign} ${b}`;
  }

  protected prefix(sign: string, a: string): string {
    return sign === '-' ? `-${a}` : `${sign} ${a}`;
  }

  protected round(inside: string): string {
    return `(${inside})`;
  }

  protected square(inside: string): string {
    return `[${inside}]`;
  }

  protected where(body: string, cond: string): string {
    return `${body} {${cond}}`;
  }

  protected name(name: string): string {
    return SPELLED.get(name) ?? spelled(name);
  }

  /** On one line a fraction is a product like any other, and a bar belongs to all of one. */
  protected override levelOf(node: Node): number {
    const isLoose = isDivision(node) || isAtPlace(node) || isSlopeAt(callBelow(node) ?? node);
    return isLoose ? LEVEL.product : super.levelOf(node);
  }

  protected tight(node: Tight, follows: boolean): string {
    switch (node.k) {
      case 'num':
        return numberText(node.v, node.raw);
      case 'sym':
        return this.name(node.name);
      case 'str':
        return `"${node.s.replace(/["\u201c\u201d\u201e]/g, "'")}"`;
      case 'index':
        return `${this.base(node.of, 'sub', node.maybe)}_${this.subscript(node.sub)}`;
      case 'bin':
        return this.bin(node, follows);
      case 'call':
        return this.call(node);
      case 'prime':
        return this.base(node.a, 'prime', node.maybe) + primes(node.n, node.a);
      case 'fact':
        return `${this.base(node.a, 'post', node.maybe)}!`;
      case 'bars':
        return this.bars(node.a, node.double ? '||' : '|');
      case 'vec':
        if (!node.col && node.items.length > 1) return this.round(this.items(node.items));
        return this.table(node.items.map((item) => [item]));
      case 'mat':
        return this.table(node.rows);
      case 'list':
        return this.square(this.items(node.items));
      case 'dots': {
        const { from, next, to } = node;
        return this.square(`${this.items(next ? [from, next] : [from])} ... ${this.items([to])}`);
      }
      case 'big':
        return this.big(node, follows);
      case 'int':
        return this.integral(node);
      case 'deriv':
        return this.deriv(node, follows);
      case 'lim': {
        const { v, to, side, body } = node;
        const end = this.fresh(() =>
          side ? `${this.base(to, 'sup')}^${side > 0 ? '+' : '-'}` : this.put(to, LEVEL.sum)
        );
        return this.on(`lim_{${this.name(v)} -> ${end}}`, body, follows);
      }
      case 'cases':
        return this.cases(node);
      case 'hole':
        return '?';
    }
  }

  /**
   * Something that carries a script, a prime or a `!`. `loose`: that may belong to the last
   * brackets only.
   */
  private base(node: Node, place: 'sub' | 'sup' | 'prime' | 'post', loose = false): string {
    const isBare = callBelow(node) ? loose : this.carries(node, place);
    if (!isBare) return this.round(this.print(node, false));
    // f(x)^2! would be f(x)^(2!)
    if (node.k === 'bin') return `${this.base(node.a, 'sup', node.maybe)}^{${this.inside(node.b)}}`;
    return this.print(node, true);
  }

  private carries(node: Node, place: 'sub' | 'sup' | 'prime' | 'post'): boolean {
    switch (node.k) {
      case 'sym':
        return this.label || !this.words.isFunction(node.name);
      case 'num':
        return place !== 'sub' && /^[\d.]+$/.test(numberText(node.v, node.raw));
      case 'index':
        return place !== 'sub';
      case 'call':
        return place !== 'prime' && !isGradient(node) && !isAtPlace(node) && !isSlopeAt(node);
      case 'vec':
      case 'mat':
      case 'bars':
        return true;
      case 'list':
        return node.items.length > 1;
      default:
        return false;
    }
  }

  private subscript(sub: readonly Node[]): string {
    const text = this.fresh(
      () => sub.map((item) => this.put(item, LEVEL.whole)).join(this.comma),
      true
    );
    return /^(\d+|\p{L}+)$/u.test(text) ? text : `{${text}}`;
  }

  /** An end of a sum or an integral. */
  private end(node: Node): string {
    const text = this.inside(node);
    return /^(\d+|\p{L}+)$/u.test(text) ? text : `{${text}}`;
  }

  // ---------------------------------------------------------------- products and powers

  private bin(node: Bin, follows: boolean): string {
    const { op, a, b } = node;
    const unit = unitOf(node);
    if (unit) return this.base(a, 'post') + unit;
    if (op === '^') return `${this.base(a, 'sup', node.maybe)}^${this.exponent(b)}`;

    const over = this.put(a, levelOfFirst(a, LEVEL.product), true);
    const right = this.second(node, follows);
    if (op === '/') {
      // x df/dx is x times a slope
      const isSafe = !looksLikeOperator(a, b, this.words) && !isLateSlope(a, b);
      // df/dx(2) is a slope at a place
      const under = splitsSlope(a, b) ? this.round(right) : right;
      return `${isSafe ? over : this.round(over)}/${under}`;
    }
    if (op !== '*') return this.infix(over, this.signs[op as 'dot'], right);
    return this.beside(a, over, right);
  }

  protected raised(base: string, exponent: Node): string {
    return `${base}^${this.exponent(exponent)}`;
  }

  /** `2x`, `x^2 dx`, `2(x + 1)`: a product without a sign. */
  private beside(a: Node, left: string, right: string): string {
    if (this.label && isPlace(left) && isPlace(right) && !isLabel(left + right)) {
      return left + right;
    }
    const last = a.k === 'bin' && this.levelOf(a) === LEVEL.product ? a.b : a;
    if (last.k === 'num') {
      if (/^[\d.]/.test(right)) return `${left} ${this.round(right)}`;
      // 1/2x would look like 1/(2x)
      const isTight = a.k === 'num' && /^(\(|\p{L}(?!\p{L}))/u.test(right);
      return isTight ? left + right : `${left} ${right}`;
    }
    if (!right.startsWith('(')) return `${left} ${right}`;
    // f(x) and x (y + 1) are both read as calls
    if (isCallable(last)) return this.round(left) + right;
    return left.endsWith(')') ? left + right : `${left} ${right}`;
  }

  private exponent(node: Node): string {
    const text = this.inside(node);
    // x^1/2 is a root, and x^f(2) has all of f(2) up there
    if (text === '1') return '{1}';
    return /^([\d.]+|oo|[^\P{L}fghFGH])$/u.test(text) ? text : this.round(text);
  }

  // ---------------------------------------------------------------- functions and brackets

  protected barred(body: Node, below: string, above?: string): string {
    const text = this.fresh(() => this.put(body, LEVEL.product));
    // |x||_{x=2} would start with a length
    const inside = text.endsWith('|') ? this.round(text) : text;
    return `${inside}|_{${below}}${above === undefined ? '' : `^{${above}}`}`;
  }

  private call(node: Call): string {
    if (isAtPlace(node)) return this.barred(node.f.body, this.place(node));
    const { f, args } = node;
    const [x, base] = args;
    if (isGradient(node)) {
      return flatName(x) === null
        ? `grad ${this.round(this.put(x, LEVEL.whole))}`
        : `grad ${this.put(x, LEVEL.factor)}`;
    }
    const isLog = f.k === 'sym' && f.name === 'log' && args.length === 2;
    if (isLog && this.words.isFunction('log')) {
      return `log_${this.end(base)}${this.round(this.items([x]))}`;
    }
    return this.func(f) + this.round(this.items(args));
  }

  /** What stands before the brackets of a call. */
  private func(f: Node): string {
    switch (f.k) {
      case 'prime':
        return this.func(f.a) + primes(f.n, f.a);
      case 'sym':
      case 'index':
      case 'call':
        return this.print(f, true);
      case 'deriv':
        return isClosed(f) ? this.print(f, true) : this.round(this.print(f, false));
      case 'bin':
        return isNameLike(f) ? this.print(f, true) : this.round(this.print(f, false));
      default:
        return this.round(this.print(f, false));
    }
  }

  /**
   * `|x|`. Bars look the same on both sides, so there are no others inside without brackets, and
   * nothing else that could seem to belong to what is around them.
   */
  private bars(a: Node, bar: string): string {
    const inside = this.put(a, LEVEL.sum);
    // |[x]| would be the size of x
    const isLoose = hasLooseBar(inside) || (a.k === 'list' && a.items.length === 1);
    return bar + (isLoose ? this.round(inside) : inside) + bar;
  }

  /** `[1, 2; 3, 4]`. With only one row it needs a `;` to be a table at all. */
  private table(rows: readonly (readonly Node[])[]): string {
    const lines = rows.map((row) => row.map((cell) => this.put(cell, LEVEL.whole)).join(this.comma));
    return this.square(lines.length === 1 ? `${lines[0]};` : lines.join('; '));
  }

  private cases({ rows }: Extract<Node, { k: 'cases' }>): string {
    const lines = rows.map(({ value, when }) => {
      const text = this.put(value, LEVEL.full);
      if (when) return `${this.put(when, LEVEL.full)}: ${text}`;
      return rows.length === 1 ? `otherwise: ${text}` : text;
    });
    return `{${lines.join(this.comma)}}`;
  }

  // ---------------------------------------------------------------- calculus

  /** What a sign like Σ works on: the product after it. */
  private on(sign: string, body: Node, follows: boolean): string {
    // the bar in d/dx x^2|_{x=3} belongs to all of it
    return `${sign} ${this.put(body, startsWithBar(body) ? BRACKETS : LEVEL.product, follows)}`;
  }

  private big(node: Extract<Node, { k: 'big' }>, follows: boolean): string {
    const { op, v, from, to, over, body } = node;
    let sign: string = op;
    if (v !== undefined && from) {
      sign += `_{${this.name(v)}=${this.fresh(() => this.put(from, LEVEL.sum))}}`;
      if (to) sign += `^{${this.inside(to)}}`;
    } else if (over?.length === 1) {
      sign += `_${this.end(over[0])}`;
    } else if (over?.length) {
      sign += `_{${over.map((n) => this.inside(n)).join(this.comma)}}`;
    }
    return this.on(sign, body, follows);
  }

  private integral({ v, from, to, body }: Extract<Node, { k: 'int' }>): string {
    const sign = from && to ? `int_${this.end(from)}^${this.end(to)}` : 'int';
    const end = `d${this.name(v)}`;
    // nobody wrote this 1
    if (body.k === 'num' && body.v === 1 && body.raw === undefined) return `${sign} ${end}`;
    const inner = hasLooseNudge(body, this.words)
      ? this.round(this.print(body, false))
      : this.put(body, LEVEL.product);
    return `${sign} ${inner} ${end}`;
  }

  private deriv(node: Deriv, follows: boolean): string {
    const { by, n, body } = flatDeriv(node);
    const d = node.partial ? '\u2202' : 'd';
    const power = (k: number): string => (k > 1 ? `^${k}` : '');
    const under = by.map((x) => d + this.name(x.v) + power(x.n)).join('');
    if (!isClosed(node)) return this.on(`${d}${power(n)}/${under}`, body, follows);
    // d^2n would be d to the power of 2n
    return `${d}${power(n)}${n > 1 ? ' ' : ''}${this.put(body, LEVEL.factor)}/${under}`;
  }
}

// -------------------------------------------------------------------- small things

const isDivision = (node: Node): boolean => node.k === 'bin' && node.op === '/' && !unitOf(node);

/** `df/dx(2)` */
const isSlopeAt = (node: Node): boolean => node.k === 'call' && isDivision(node.f);

/** Whether the first factor of a product is a value at a place. The others get brackets anyway. */
const startsWithBar = (node: Node): boolean =>
  isAtPlace(node) || ((isProduct(node) || isDivision(node)) && startsWithBar((node as Bin).a));

/** `ij` in `A_{ij}`: places in a table. */
const isPlace = (text: string): boolean => [...text].every((letter) => COUNTING.has(letter));

function primes(n: number, of: Node): string {
  const name = flatName(of);
  return n > 3 && name !== null && soundsLikeFunction(name) ? `^(${n})` : "'".repeat(n);
}

/** Whether there is a | that is not in brackets of its own. */
function hasLooseBar(text: string): boolean {
  let depth = 0;
  for (const char of text) {
    if ('([{'.includes(char)) depth++;
    else if (')]}'.includes(char)) depth--;
    else if (char === '|' && depth === 0) return true;
  }
  return false;
}

function numberText(v: number, raw?: string): string {
  if (raw !== undefined) return raw;
  if (Number.isFinite(v)) return Object.is(v, -0) ? '-0' : String(v);
  return Number.isNaN(v) ? 'NaN' : v > 0 ? 'oo' : '-oo';
}
