import {
  callBelow,
  COUNTING,
  flatName,
  isAtPlace,
  type Bin,
  type Call,
  type Deriv,
  type Node,
  type Statement
} from '../ast';
import { builtin } from '../names';
import { isNameLike, soundsLikeFunction } from './grammar';
import { Printer, type Tight } from './printer';
import {
  endsInBracket,
  flatDeriv,
  hasLooseNudge,
  isCallable,
  isClosed,
  isGradient,
  isProduct,
  isTest,
  leadName,
  LEVEL,
  looksLikeOperator,
  unitOf
} from './printing';
import { atomsOf, labelLatex, nameLatex, nudgeOf } from './spelling';
import { isLabel } from './vocabulary';

/** `\sin^{2}\left(x\right)` is how people write (sin x)^2. */
const TRIG = new Set('sin cos tan cot sec csc sinh cosh tanh coth sech csch'.split(' '));

/** Puts pieces of LaTeX next to each other, with a space where a command would swallow a letter. */
export function join(...parts: string[]): string {
  let out = '';
  for (const part of parts) {
    out += /\\[a-zA-Z]+$/.test(out) && /^[a-zA-Z*]/.test(part) ? ` ${part}` : part;
  }
  return out;
}

/** What carries a script, a prime or a `!`. */
type Place = 'sub' | 'sup' | 'prime' | 'post';

export class LatexPrinter extends Printer {
  protected readonly comma = ',';
  protected readonly signs = {
    '+': '+',
    '-': '-',
    '*': '*',
    dot: '\\cdot',
    cross: '\\times',
    odot: '\\odot',
    mod: '\\bmod',
    '=': '=',
    '!=': '\\ne',
    '<': '<',
    '<=': '\\le',
    '>': '>',
    '>=': '\\ge',
    '~': '\\approx',
    in: '\\in',
    and: '\\land',
    or: '\\lor',
    not: '\\lnot',
    to: '\\to',
    maps: '\\mapsto',
    if: '\\text{ if }'
  };

  protected infix(a: string, sign: string, b: string): string {
    return join(a, sign, b);
  }

  protected prefix(sign: string, a: string): string {
    return join(sign, a);
  }

  protected round(inside: string): string {
    return join('\\left(', inside, '\\right)');
  }

  protected square(inside: string): string {
    return join('\\left\\lbrack', inside, '\\right\\rbrack');
  }

  protected where(body: string, cond: string): string {
    return join(body, '\\left\\lbrace', cond, '\\right\\rbrace');
  }

  protected name(name: string): string {
    return nameLatex(name, this.words.own);
  }

  protected tight(node: Tight, follows: boolean): string {
    switch (node.k) {
      case 'num':
        return numberLatex(node.v, node.raw);
      case 'sym':
        if (this.label) return labelLatex(node.name);
        return this.words.isFunction(node.name) ? functionLatex(node.name) : this.name(node.name);
      case 'str':
        return textLatex(node.s);
      case 'index':
        return `${this.base(node.of, 'sub', node.maybe)}_{${this.subscript(node.sub)}}`;
      case 'bin':
        return this.bin(node, follows);
      case 'call':
        return this.call(node);
      case 'prime':
        return this.base(node.a, 'prime', node.maybe) + primes(node.n, node.a);
      case 'fact':
        return `${this.base(node.a, 'post', node.maybe)}!`;
      case 'bars':
        return this.bars(node.a, node.double);
      case 'vec':
        if (!node.col && node.items.length > 1) return this.round(this.items(node.items));
        return this.table('pmatrix', node.items.map((item) => [item]));
      case 'mat':
        return this.table('bmatrix', node.rows);
      case 'list':
        return this.square(this.items(node.items));
      case 'dots': {
        const { from, next, to } = node;
        const first = this.items(next ? [from, next] : [from]);
        return this.square(join(first, '\\ldots', this.items([to])));
      }
      case 'big':
        return this.big(node, follows);
      case 'int':
        return this.integral(node);
      case 'deriv':
        return this.deriv(node, follows);
      case 'lim':
        return this.limit(node, follows);
      case 'cases':
        return this.cases(node);
      case 'hole':
        return '\\placeholder{}';
    }
  }

  private subscript(sub: readonly Node[]): string {
    return this.fresh(() => sub.map((item) => this.put(item, LEVEL.whole)).join(','), true);
  }

  /** `loose`: what stands behind it may belong to the last brackets only. */
  private base(node: Node, place: Place, loose = false): string {
    const isBare = callBelow(node) ? loose : this.carries(node, place);
    return isBare ? this.print(node, true) : this.round(this.print(node, false));
  }

  private carries(node: Node, place: Place): boolean {
    switch (node.k) {
      case 'sym':
        return this.label || !this.words.isFunction(node.name);
      case 'num':
        return place !== 'sub' && node.v >= 0 && !/e/i.test(numberLatex(node.v, node.raw));
      case 'index':
        return place !== 'sub';
      case 'call':
        return place !== 'prime' && endsInBracket(node);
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

  // ---------------------------------------------------------------- products and powers

  private bin(node: Bin, follows: boolean): string {
    const { op, a, b } = node;
    const unit = unitOf(node);
    if (unit === '°') return `${this.base(a, 'sup')}^{\\circ}`;
    if (unit === '%') return `${this.base(a, 'post')}\\%`;
    if (op === '/') return this.fraction(a, b);
    if (op === '^') return this.power(node);
    return this.product(node, follows);
  }

  private fraction(a: Node, b: Node): string {
    const over = this.inside(a);
    const isSafe = !looksLikeOperator(a, b, this.words);
    return `\\frac{${isSafe ? over : this.round(over)}}{${this.inside(b)}}`;
  }

  private power({ a, b, maybe }: Bin): string {
    const to = `^{${this.inside(b)}}`;
    const isTrig = a.k === 'call' && a.f.k === 'sym' && TRIG.has(a.f.name) && !a.maybe;
    if (isTrig && b.k === 'num' && Number.isInteger(b.v) && b.v > 1) {
      return `${this.func(a.f)}${to}${this.round(this.items(a.args))}`;
    }
    return this.base(a, 'sup', maybe) + to;
  }

  protected raised(base: string, exponent: Node): string {
    return `${base}^{${this.inside(exponent)}}`;
  }

  /** Factors from left to right. */
  private product(node: Bin, follows: boolean): string {
    const rest: Bin[] = [];
    let last: Node = node;
    for (; isProduct(last) && !(rest.length && last.apart); last = last.a) rest.unshift(last);
    let out = this.put(last, LEVEL.factor, true);
    // names in a row, which are only letters next to each other
    let run = last.k === 'sym' ? [last.name] : [];
    rest.forEach((factor, i) => {
      const { op, quiet, b } = factor;
      const next = this.second(factor, follows || i < rest.length - 1);
      const isQuiet = op === '*' && quiet;
      const sign = isQuiet
        ? this.between(last, b, out, next, run)
        : this.signs[op as Exclude<Bin['op'], '^' | '/'>];
      out = join(out, sign, next);
      if (b.k === 'sym') run = sign === '' ? [...run, b.name] : [b.name];
      else run = [];
      last = b;
    });
    return out;
  }

  /** What goes between two factors that are written next to each other. */
  private between(a: Node, b: Node, left: string, right: string, run: readonly string[]): string {
    // a digit never stands right behind something else: 2π · 3t
    if (/^[\d.]/.test(right)) return '\\cdot';
    const isBracketed = left.endsWith('\\right)');
    if (right.startsWith('\\left(')) return isBracketed || !isCallable(a) ? '' : '\\,';
    const name = right.startsWith('\\left') ? null : leadName(b);
    if (name === null) return '';
    if (nudgeOf(name, this.words.own) || (a.k === 'call' && !endsInBracket(a))) return '\\,';
    // 1e-3 would be a number
    if (a.k === 'num') return name === 'e' && /(^|[^\d.])(1|\d*\.\d+)$/.test(left) ? '\\,' : '';
    if (a.k !== 'sym' || isBracketed) return '';
    return this.isSameRun([...run, name], b) ? '' : '\\,';
  }

  /** Whether letters are still these names when they stand next to each other. */
  private isSameRun(names: readonly string[], last: Node): boolean {
    if (this.label) return names.every((name) => COUNTING.has(name)) && !isLabel(names.join(''));
    // a hat belongs to one letter
    if (names.some((name) => name.includes('_'))) return names[names.length - 2] !== 'd';
    const next = last.k === 'call' ? '(' : last.k === 'index' ? '_' : '';
    const pieces = this.words.cut(names.flatMap((name) => atomsOf(name, this.words.own)), next);
    return (
      pieces.length === names.length &&
      pieces.every((piece, i) => piece.t === 'name' && piece.name === names[i] && !piece.fn)
    );
  }

  // ---------------------------------------------------------------- functions and brackets

  protected barred(body: Node, below: string, above?: string): string {
    const inside = this.fresh(() => this.put(body, LEVEL.whole));
    return `${join('\\left.', inside, '\\right|')}_{${below}}${above === undefined ? '' : `^{${above}}`}`;
  }

  private call(node: Call): string {
    if (isAtPlace(node)) return this.barred(node.f.body, this.place(node));
    const { f, args } = node;
    const name = f.k === 'sym' && !node.maybe ? f.name : '';
    const [x, y] = args;
    if (isGradient(node)) {
      const isName = flatName(x) !== null;
      const of = isName ? this.put(x, LEVEL.factor) : this.round(this.put(x, LEVEL.whole));
      return join('\\nabla', of);
    }
    if (name && this.words.isFunction(name)) {
      if (args.length === 1) {
        if (name === 'sqrt') return `\\sqrt{${this.inside(x)}}`;
        if (name === 'floor' || name === 'ceil') {
          return join(`\\left\\l${name}`, this.put(x, LEVEL.whole), `\\right\\r${name}`);
        }
      }
      if (args.length === 2) {
        if (name === 'root') return `\\sqrt[${this.inside(y)}]{${this.inside(x)}}`;
        if (name === 'choose') return `\\binom{${this.inside(x)}}{${this.inside(y)}}`;
        if (name === 'log') return `\\log_{${this.inside(y)}}${this.round(this.items([x]))}`;
      }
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

  private bars(a: Node, double: boolean): string {
    if (a.k === 'mat') return this.table(double ? 'Vmatrix' : 'vmatrix', a.rows);
    const bar = double ? '\\Vert' : '|';
    return join(`\\left${bar}`, this.put(a, LEVEL.whole), `\\right${bar}`);
  }

  private table(name: string, rows: readonly (readonly Node[])[]): string {
    const lines = rows.map((row) => row.map((cell) => this.inside(cell)).join('&'));
    return `\\begin{${name}}${lines.join('\\\\')}\\end{${name}}`;
  }

  private cases({ rows }: Extract<Node, { k: 'cases' }>): string {
    const lines = rows.map(({ value, when }) => {
      const test = when ? this.inside(when) : '\\text{otherwise}';
      return `${this.inside(value)}&${test}`;
    });
    return `\\begin{cases}${lines.join('\\\\')}\\end{cases}`;
  }

  // ---------------------------------------------------------------- calculus

  /** What a sign like Σ works on: the product after it. */
  private on(sign: string, body: Node, follows: boolean): string {
    return join(sign, this.put(body, LEVEL.product, follows));
  }

  private big(node: Extract<Node, { k: 'big' }>, follows: boolean): string {
    const { op, v, from, to, over, body } = node;
    let sign = `\\${op}`;
    if (v !== undefined && from) {
      sign += `_{${this.name(v)}=${this.fresh(() => this.put(from, LEVEL.sum))}}`;
      if (to) sign += `^{${this.inside(to)}}`;
    } else if (over?.length) {
      sign += `_{${over.map((n) => this.inside(n)).join(',')}}`;
    }
    return this.on(sign, body, follows);
  }

  private limit({ v, to, side, body }: Extract<Node, { k: 'lim' }>, follows: boolean): string {
    const end = this.fresh(() =>
      side ? `${this.base(to, 'sup')}^{${side > 0 ? '+' : '-'}}` : this.put(to, LEVEL.sum)
    );
    return this.on(`\\lim_{${join(this.name(v), '\\to', end)}}`, body, follows);
  }

  private integral({ v, from, to, body }: Extract<Node, { k: 'int' }>): string {
    const sign = from && to ? `\\int_{${this.inside(from)}}^{${this.inside(to)}}` : '\\int';
    const end = `d${this.name(v)}`;
    // nobody wrote this 1
    if (body.k === 'num' && body.v === 1 && body.raw === undefined) return join(sign, end);
    const inner = hasLooseNudge(body, this.words)
      ? this.round(this.print(body, false))
      : this.put(body, LEVEL.product);
    return join(sign, inner, '\\,', end);
  }

  private deriv(node: Deriv, follows: boolean): string {
    const { by, n, body } = flatDeriv(node);
    const d = node.partial ? '\\partial' : 'd';
    const power = (k: number): string => (k > 1 ? `^{${k}}` : '');
    const under = by.map((x) => join(d, this.name(x.v)) + power(x.n)).join('\\,');
    if (!isClosed(node)) return this.on(`\\frac{${d}${power(n)}}{${under}}`, body, follows);
    const what = this.fresh(() => this.put(body, LEVEL.factor));
    return `\\frac{${join(d + power(n), what)}}{${under}}`;
  }
}

// -------------------------------------------------------------------- small things

function primes(n: number, of: Node): string {
  const name = flatName(of);
  if (n > 3 && name !== null && soundsLikeFunction(name)) return `^{\\left(${n}\\right)}`;
  return `^{${'\\prime'.repeat(n)}}`;
}

function functionLatex(name: string): string {
  const tex = builtin(name)?.tex;
  return tex && tex !== '\\sqrt' ? tex : `\\operatorname{${name}}`;
}

/** A number the way it was typed. In LaTeX 2e-7 means 2e - 7, but 2.0e-7 is a number. */
export function numberLatex(v: number, raw?: string): string {
  if (raw === undefined && !Number.isFinite(v)) {
    if (Number.isNaN(v)) return '\\mathrm{NaN}';
    return v > 0 ? '\\infty' : '-\\infty';
  }
  const text = raw ?? (Object.is(v, -0) ? '-0' : String(v));
  return text.replace(/^(-?)(\d+)(?=e)/i, (all, sign: string, digits: string) =>
    digits === '1' && sign === '' ? all : `${sign}${digits}.0`
  );
}

const ESCAPES: Readonly<Record<string, string>> = {
  '\\': '\\textbackslash ',
  '~': '\\textasciitilde ',
  '^': '\\textasciicircum '
};

function textLatex(s: string): string {
  if (s.trim() === '') return `"${s}"`;
  return `\\text{${s.replace(/[\\~^{}$%#&_]/g, (c) => ESCAPES[c] ?? `\\${c}`)}}`;
}

// -------------------------------------------------------------------- statements

export function printStatement(s: Statement, printer: LatexPrinter): string {
  const side = (node: Node): string =>
    // a = (b < c), because a = b < c is a chain of claims
    printer.put(node, isTest(node) ? LEVEL.arrow : LEVEL.whole);
  switch (s.k) {
    case 'define':
      return [s.lhs, s.body, ...(s.also ?? [])].map(side).reduce((a, b) => join(a, '=', b));
    case 'recur':
      return join(side(s.lhs), '=', side(s.body));
    case 'drive':
      return join(nameLatex(s.name), '\\to', printer.put(s.to, LEVEL.sum));
    case 'relate':
      return printer.put(s.cmp, LEVEL.whole);
    case 'show':
      // x → 3 on a line of its own would move x
      return printer.put(s.body, s.body.k === 'run' ? LEVEL.sum : LEVEL.whole);
  }
}
