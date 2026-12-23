import {
  COUNTING,
  flatName,
  type Bin,
  type BinOp,
  type Call,
  type CmpOp,
  type Deriv,
  type Node,
  type Statement
} from '../ast';
import { builtin } from '../names';
import { isNameLike, soundsLikeFunction } from './grammar';
import {
  endsInBracket,
  flatDeriv,
  hasLooseNudge,
  hasMod,
  isCallable,
  isClosed,
  isOpen,
  isProduct,
  isTest,
  leadName,
  LEVEL,
  levelOf,
  looksLikeOperator,
  unitOf
} from './printing';
import { atomsOf, labelLatex, nameLatex, nudgeOf } from './spelling';
import type { Vocabulary } from './vocabulary';

const OPS: Readonly<Record<Exclude<BinOp, '^' | '/'>, string>> = {
  '+': '+',
  '-': '-',
  '*': '*',
  dot: '\\cdot',
  cross: '\\times',
  odot: '\\odot',
  mod: '\\bmod'
};
const RELS: Readonly<Record<CmpOp, string>> = {
  '=': '=',
  '!=': '\\ne',
  '<': '<',
  '<=': '\\le',
  '>': '>',
  '>=': '\\ge',
  '~': '\\approx',
  in: '\\in'
};
/** `\sin^{2}\left(x\right)` is how people write (sin x)^2. */
const TRIG = new Set('sin cos tan cot sec csc sinh cosh tanh'.split(' '));

/** Puts pieces of LaTeX next to each other, with a space where a command would swallow a letter. */
export function join(...parts: string[]): string {
  let out = '';
  for (const part of parts) {
    out += /\\[a-zA-Z]+$/.test(out) && /^[a-zA-Z*]/.test(part) ? ` ${part}` : part;
  }
  return out;
}

const round = (inside: string): string => join('\\left(', inside, '\\right)');
const square = (inside: string): string => join('\\left\\lbrack', inside, '\\right\\rbrack');

export class LatexPrinter {
  /** Inside a subscript letters next to each other are one label. */
  private label = false;

  constructor(private readonly words: Vocabulary) {}

  /** The node, in brackets if it is looser than `level` or if it would swallow what follows. */
  put(node: Node, level: number, follows = false): string {
    const fits = levelOf(node, this.words) >= level && !(follows && isOpen(node));
    if (fits) return this.print(node, follows);
    return round(this.print(node, false));
  }

  private print(node: Node, follows: boolean): string {
    switch (node.k) {
      case 'num':
        return numberLatex(node.v, node.raw);
      case 'sym':
        return this.label ? labelLatex(node.name) : this.name(node.name);
      case 'str':
        return textLatex(node.s);
      case 'index':
        return `${this.base(node.of, 'sub')}_{${this.subscript(node.sub)}}`;
      case 'neg':
        return join('-', this.put(node.a, hasMod(node.a) ? LEVEL.factor : LEVEL.product, follows));
      case 'bin':
        return this.bin(node, follows);
      case 'call':
        return this.call(node);
      case 'prime':
        return `${this.base(node.a, 'prime')}^{${primes(node.n, node.a)}}`;
      case 'fact':
        return `${this.base(node.a, 'post')}!`;
      case 'bars':
        return this.bars(node.a, node.double);
      case 'vec':
        if (node.col || node.items.length === 1) return this.table('pmatrix', node.items.map((n) => [n]));
        return round(this.items(node.items));
      case 'mat':
        return this.table('bmatrix', node.rows);
      case 'list':
        return square(this.items(node.items));
      case 'dots': {
        const { from, next, to } = node;
        const first = next ? this.items([from, next]) : this.items([from]);
        return square(join(first, '\\ldots', this.put(to, LEVEL.argument)));
      }
      case 'run':
        return join(this.put(node.from, LEVEL.sum), '\\to', this.put(node.to, LEVEL.sum));
      case 'big':
        return this.big(node, follows);
      case 'int':
        return this.integral(node);
      case 'deriv':
        return this.deriv(node, follows);
      case 'lim': {
        const { v, to, side, body } = node;
        const end = side
          ? `${this.base(to, 'sup')}^{${side > 0 ? '+' : '-'}}`
          : this.put(to, LEVEL.sum);
        const under = join(this.name(v), '\\to', end);
        return join(`\\lim_{${under}}`, this.following(body, follows));
      }
      case 'cases':
        return this.cases(node);
      case 'when': {
        if (!isTest(node.cond)) {
          const cond = this.put(node.cond, LEVEL.full);
          return join(this.put(node.body, LEVEL.full), '\\text{ if }', cond);
        }
        const cond = this.put(node.cond, LEVEL.full);
        return join(this.put(node.body, LEVEL.sum), '\\left\\lbrace', cond, '\\right\\rbrace');
      }
      case 'cmp':
        return this.chain(node);
      case 'logic': {
        if (node.op === 'not') return join('\\lnot', this.put(node.items[0], LEVEL.not));
        const [level, sign] = node.op === 'and' ? [LEVEL.not, '\\land'] : [LEVEL.and, '\\lor'];
        const items = node.items.map((item) => this.put(item, level));
        return items.reduce((all, item) => join(all, sign, item));
      }
      case 'fun': {
        const params = node.params.map((p) => this.name(p));
        const left = params.length === 1 ? params[0] : round(params.join(','));
        return join(left, '\\mapsto', this.put(node.body, LEVEL.full));
      }
      case 'hole':
        return '\\placeholder{}';
    }
  }

  private name(name: string): string {
    return nameLatex(name, this.words.own);
  }

  /** Runs `print` for a list of its own, where letters are read as usual again. */
  private fresh<T>(print: () => T, label = false): T {
    const outer = this.label;
    this.label = label;
    const result = print();
    this.label = outer;
    return result;
  }

  private inside(node: Node): string {
    return this.fresh(() => this.put(node, LEVEL.whole));
  }

  private items(items: readonly Node[]): string {
    return items.map((item) => this.put(item, LEVEL.argument)).join(',');
  }

  private subscript(sub: readonly Node[]): string {
    return this.fresh(() => sub.map((item) => this.put(item, LEVEL.whole)).join(','), true);
  }

  /** Something that carries a script, a prime or a `!`. */
  private base(node: Node, place: 'sub' | 'sup' | 'prime' | 'post'): string {
    return this.carries(node, place) ? this.print(node, true) : round(this.print(node, false));
  }

  private carries(node: Node, place: 'sub' | 'sup' | 'prime' | 'post'): boolean {
    switch (node.k) {
      case 'sym':
        return !this.words.isFunction(node.name);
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

  // ---------------------------------------------------------------- sums and products

  private bin(node: Bin, follows: boolean): string {
    const { op, a, b } = node;
    const unit = unitOf(node);
    if (unit) return this.base(a, unit === '°' ? 'sup' : 'post') + (unit === '°' ? '^{\\circ}' : '\\%');
    if (op === '/') return this.fraction(a, b);
    if (op === '^') return this.power(a, b);
    if (op === '+' || op === '-') {
      return join(this.put(a, LEVEL.sum), OPS[op], this.put(b, LEVEL.product, follows));
    }
    return this.product(node, follows);
  }

  private fraction(a: Node, b: Node): string {
    const over = this.inside(a);
    return `\\frac{${looksLikeOperator(a, b, this.words) ? round(over) : over}}{${this.inside(b)}}`;
  }

  private power(a: Node, b: Node): string {
    const to = `^{${this.inside(b)}}`;
    const isTrig = a.k === 'call' && a.f.k === 'sym' && TRIG.has(a.f.name) && !a.maybe;
    if (isTrig && b.k === 'num' && Number.isInteger(b.v) && b.v > 1) {
      return `${this.func(a.f)}${to}${round(this.items(a.args))}`;
    }
    return this.base(a, 'sup') + to;
  }

  /** Factors from left to right. */
  private product(node: Bin, follows: boolean): string {
    const rest: Bin[] = [];
    let first: Node = node;
    for (; isProduct(first); first = first.a) rest.unshift(first);
    let last = first;
    let out = this.put(first, LEVEL.factor, true);
    // names in a row, which are only letters next to each other
    let run = first.k === 'sym' ? [first.name] : [];
    rest.forEach(({ op, quiet, b }, i) => {
      const next = this.put(b, LEVEL.factor, follows || i < rest.length - 1);
      const sign = op === '*' && quiet ? this.between(last, b, out, next, run) : signOf(op);
      out = join(out, sign, next);
      if (b.k === 'sym') run = sign === '' ? [...run, b.name] : [b.name];
      else run = [];
      last = b;
    });
    return out;
  }

  /** What goes between two factors that are written next to each other. */
  private between(a: Node, b: Node, left: string, right: string, run: readonly string[]): string {
    if (/^[\d.]/.test(right)) return '*';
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
    if (this.label) {
      return names.every((name) => COUNTING.has(name)) && !['in', 'min', 'lim'].includes(names.join(''));
    }
    // a hat belongs to one letter
    if (names.some((name) => name.includes('_'))) return names[names.length - 2] !== 'd';
    const next = last.k === 'call' ? '(' : last.k === 'index' ? '_' : '';
    const atoms = names.flatMap((name) => atomsOf(name, this.words.own));
    const pieces = this.words.cut(atoms, next);
    return (
      pieces.length === names.length &&
      pieces.every((piece, i) => piece.t === 'name' && piece.name === names[i] && !piece.fn)
    );
  }

  // ---------------------------------------------------------------- functions and brackets

  private call(node: Call): string {
    const { f, args } = node;
    const name = f.k === 'sym' && !node.maybe ? f.name : '';
    const [x, y] = args;
    if (name === 'nabla' && x) {
      const isName = flatName(x) !== null;
      return join('\\nabla', isName ? this.put(x, LEVEL.factor) : round(this.put(x, LEVEL.whole)));
    }
    if (name && this.words.isFunction(name)) {
      if (name === 'sqrt' && args.length === 1) return `\\sqrt{${this.inside(x)}}`;
      if (args.length === 2) {
        if (name === 'root') return `\\sqrt[${this.inside(y)}]{${this.inside(x)}}`;
        if (name === 'choose') return `\\binom{${this.inside(x)}}{${this.inside(y)}}`;
        if (name === 'log') {
          return `\\log_{${this.inside(y)}}${round(this.put(x, LEVEL.argument))}`;
        }
      }
      if ((name === 'floor' || name === 'ceil') && args.length === 1) {
        return join(`\\left\\l${name}`, this.put(x, LEVEL.whole), `\\right\\r${name}`);
      }
    }
    return this.func(f) + round(this.items(args));
  }

  /** What stands before the brackets of a call. */
  private func(f: Node): string {
    switch (f.k) {
      case 'sym':
        return this.words.isFunction(f.name) ? functionLatex(f.name) : this.print(f, true);
      case 'prime':
        return `${this.func(f.a)}^{${primes(f.n, f.a)}}`;
      case 'index':
      case 'call':
        return this.print(f, true);
      case 'deriv':
        return isClosed(f) ? this.print(f, true) : round(this.print(f, false));
      case 'bin':
        return isNameLike(f) ? this.print(f, true) : round(this.print(f, false));
      default:
        return round(this.print(f, false));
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

  private chain({ ops, items }: Extract<Node, { k: 'cmp' }>): string {
    let out = this.put(items[0], LEVEL.arrow);
    ops.forEach((op, i) => {
      const item = items[i + 1];
      let next: string;
      if (op !== 'in') next = this.put(item, LEVEL.arrow);
      else if (item.k === 'run') next = square(this.items([item.from, item.to]));
      // [1, 2] after ∈ is everything between them
      else if ((item.k === 'list' || item.k === 'vec') && item.items.length === 2) {
        next = round(this.print(item, false));
      } else next = this.put(item, LEVEL.arrow);
      out = join(out, RELS[op], next);
    });
    return out;
  }

  // ---------------------------------------------------------------- calculus

  /** What a sign like Σ works on. */
  private following(body: Node, follows: boolean): string {
    return this.put(body, LEVEL.product, follows);
  }

  private big({ op, v, from, to, over, body }: Extract<Node, { k: 'big' }>, follows: boolean): string {
    let sign = `\\${op}`;
    if (v !== undefined && from) {
      const under = this.fresh(() => join(this.name(v), '=', this.put(from, LEVEL.sum)));
      sign += `_{${under}}`;
      if (to) sign += `^{${this.inside(to)}}`;
    } else if (over?.length) {
      sign += `_{${this.fresh(() => over.map((n) => this.put(n, LEVEL.whole)).join(','))}}`;
    }
    return join(sign, this.following(body, follows));
  }

  private integral({ v, from, to, body }: Extract<Node, { k: 'int' }>): string {
    const sign = from && to ? `\\int_{${this.inside(from)}}^{${this.inside(to)}}` : '\\int';
    const end = `d${this.name(v)}`;
    // nobody wrote this 1
    if (body.k === 'num' && body.v === 1 && body.raw === undefined) return join(sign, end);
    if (hasLooseNudge(body, this.words)) return join(sign, round(this.print(body, false)), end);
    const inner = this.put(body, LEVEL.product);
    return join(sign, inner, inner.startsWith('\\left(') && inner.endsWith('\\right)') ? '' : '\\,', end);
  }

  private deriv(node: Deriv, follows: boolean): string {
    const { by, n, body } = flatDeriv(node);
    const d = node.partial ? '\\partial' : 'd';
    const power = (k: number): string => (k > 1 ? `^{${k}}` : '');
    const under = by.map((x) => join(d, this.name(x.v)) + power(x.n)).join('\\,');
    if (isClosed(node)) {
      return `\\frac{${join(d + power(n), this.put(body, LEVEL.factor))}}{${under}}`;
    }
    return join(`\\frac{${d}${power(n)}}{${under}}`, this.following(body, follows));
  }
}

// -------------------------------------------------------------------- small things

const signOf = (op: BinOp): string => OPS[op as keyof typeof OPS];

function primes(n: number, of: Node): string {
  const name = flatName(of);
  if (n > 3 && name !== null && soundsLikeFunction(name)) return `\\left(${n}\\right)`;
  return '\\prime'.repeat(n);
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
      return [s.lhs, s.body, ...(s.also ?? [])].map((n) => side(n)).reduce((a, b) => join(a, '=', b));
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
