import {
  behind,
  callBelow,
  children,
  COUNTING,
  flatName,
  isSum,
  rehung,
  type Bin,
  type Bound,
  type Call,
  type Hanging,
  type Node,
  type Span
} from '../ast';
import { builtin, isNudge } from '../names';
import { bars, braces, bracesHold, interval, round, square, table } from './brackets';
import {
  atPlace,
  big,
  flatDerivative,
  fraction,
  gradient,
  integral,
  isOperator,
  limit,
  partial
} from './calculus';
import { labelOf, unwrapped } from './naming';
import { MARKS } from './spelling';
import { isProduct } from './printing';
import { cover, Problem, split, type Bracket, type Name, type Tok } from './token';
import type { Reading, Vocabulary } from './vocabulary';

/** Deeper than anybody writes by hand, and shallow enough for everything that walks the tree. */
const DEEPEST = 100;
const LONGEST = 400;
/** Trying twice inside of trying twice adds up: |||||||||x has very many readings. */
const ATTEMPTS = 40;

/** `sin^{-1}` is the function that undoes it, not 1/sin. */
const INVERSE: ReadonlyMap<string, string> = new Map([
  ['sin', 'arcsin'],
  ['cos', 'arccos'],
  ['tan', 'arctan'],
  ['sinh', 'arcsinh'],
  ['cosh', 'arccosh'],
  ['tanh', 'arctanh'],
  ['arcsin', 'sin'],
  ['arccos', 'cos'],
  ['arctan', 'tan'],
  ['arcsinh', 'sinh'],
  ['arccosh', 'cosh'],
  ['arctanh', 'tanh']
]);

/** These never stand for a function, so a bracket after them is a factor. */
const FIXED = new Set(['pi', 'infinity']);

/** Names people give to functions. */
export const soundsLikeFunction = (name: string): boolean =>
  name.length > 1 ? !FIXED.has(name) : /^[fghFGHN]$/.test(name);

const isWhole = (node: Node): boolean => node.k === 'num' && Number.isInteger(node.v);

/** Reads one list of signs as an expression, by precedence climbing. */
export class Grammar {
  toks: Tok[] = [];
  i = 0;
  end = 0;
  /** The kind of | that would close the bars we are in, at this level of brackets. */
  bars: '' | '|' | '||' = '';
  /** The last `|_{x=2}` at this level and what it belongs to, unless brackets already show it. */
  private reach: { body: Node; bar: number } | null = null;
  /** Names that signs bring along. */
  readonly bound: Bound[] = [];
  private depth = 0;
  private failures = 0;
  /** After `sin' = …` a function may stand for itself: `sin' = cos`. */
  private isAboutFunctions = false;

  constructor(
    readonly src: string,
    readonly words: Vocabulary,
    readonly text: boolean
  ) {}

  get tok(): Tok | undefined {
    return this.i < this.end ? this.toks[this.i] : undefined;
  }

  // ---------------------------------------------------------------- lists and places

  /** Reads all of a list: a numerator, an exponent, a cell. */
  read(list: readonly Tok[], reading?: Reading): Node {
    return this.within(list, () => this.all(), reading);
  }

  /** Runs `read` with `list` in place of what is being read now. */
  within<T>(list: readonly Tok[], read: () => T, reading?: Reading): T {
    const { toks, i, end } = this;
    const nudges = reading?.nudges || list.some((tok) => tok.t === 'int');
    this.toks = this.words.read(list, { ...reading, nudges });
    this.i = 0;
    this.end = this.toks.length;
    const result = this.inside(read);
    this.toks = toks;
    this.i = i;
    this.end = end;
    return result;
  }

  /** Runs `read` where bars that are open outside cannot close. */
  inside<T>(read: () => T): T {
    const { bars, reach } = this;
    if (++this.depth > DEEPEST) {
      throw new Problem('syntax', 'Too many brackets inside each other. Split this into steps.');
    }
    this.bars = '';
    const result = read();
    this.bars = bars;
    this.reach = reach;
    this.depth--;
    return result;
  }

  /** Runs `read` as if the list ended at `end`. */
  until<T>(end: number, read: () => T): T {
    const { end: outer, reach } = this;
    this.end = end;
    const result = read();
    this.end = outer;
    this.reach = reach;
    return result;
  }

  /** Steps over a separator if there is one here. */
  skip(mark: ',' | ';' | ':'): boolean {
    const { tok } = this;
    if (tok?.t !== 'sep' || tok.mark !== mark) return false;
    this.i++;
    return true;
  }

  /** Runs `read` and gives up quietly if it fails. */
  attempt<T>(read: () => T): T | null {
    if (this.failures > ATTEMPTS) return null;
    const { toks, i, end, bars, depth, bound } = this;
    const { length } = bound;
    try {
      return read();
    } catch (problem) {
      if (!(problem instanceof Problem)) throw problem;
      Object.assign(this, { toks, i, end, bars, depth });
      bound.length = length;
      this.failures++;
      return null;
    }
  }

  /** The source from the sign at `start` to the last one that was read. */
  span(start: number, last = this.i - 1): Span {
    const { a, b } = cover(this.toks[start], this.toks[Math.max(start, last)]);
    return [a, b];
  }

  place<T extends Node>(node: T, start: number): T {
    node.at = this.span(start);
    return node;
  }

  /** Remembers where a name stands that has no node of its own. */
  bind(name: string, first: Tok, last = first): void {
    const { a, b } = cover(first, last);
    this.bound.push({ name, at: [a, b] });
  }

  // ---------------------------------------------------------------- what is wrong

  /** There should be a value here. */
  missing(): never {
    const { tok } = this;
    const before = this.i > 0 ? this.toks[this.i - 1] : undefined;
    const open = before?.t === 'open' || before?.t === 'bar';
    if (!tok || tok.t === 'close' || tok.t === 'sep' || (tok.t === 'bar' && this.bars !== '')) {
      const message =
        !before || open ? 'Something is missing here.' : `Something is missing after ${shown(before)}.`;
      throw new Problem('incomplete', message, before && [before.a, before.b]);
    }
    const at: Span = [tok.a, tok.b];
    if (tok.t === 'dots') {
      const message = 'I cannot guess what … stands for. A sum over k = 1 … n is written with Σ.';
      throw new Problem('syntax', message, at);
    }
    const message = before && !open
      ? `Something is missing between ${shown(before)} and ${shown(tok)}.`
      : `There is nothing before ${shown(tok)}.`;
    throw new Problem('syntax', message, at);
  }

  /** The expression is over and something is left. */
  leftover(): never {
    const tok = this.tok!;
    const at: Span = [tok.a, tok.b];
    const what = shown(tok);
    let message = `I did not expect ${what} here.`;
    if (tok.t === 'close') message = `This ${what} closes nothing.`;
    if (tok.t === 'bar') message = 'This | has no partner.';
    if (tok.t === 'to') message = 'One arrow is enough here.';
    if (tok.t === 'dots') message = 'Put a list that counts in square brackets: [1 … 5].';
    if (tok.t === 'maps') message = 'On the left of ↦ goes a name: x ↦ x^2, or (x, y) ↦ x y.';
    if (tok.t === 'ring') message = 'Write a function of a function as f(g(x)).';
    throw new Problem('syntax', message, at);
  }

  finish(): void {
    if (this.tok) this.leftover();
  }

  close(kind: Bracket, start: number): void {
    const { tok } = this;
    const open = this.toks[start];
    if (!tok) {
      const message = `The ${shown(open)} is not closed yet.`;
      throw new Problem('incomplete', message, [open.a, open.b]);
    }
    if (tok.t !== 'close') this.leftover();
    if (tok.kind !== kind && tok.kind !== '.' && kind !== '.') {
      const message = `This ${shown(open)} is closed by ${shown(tok)}. Use a pair of the same kind.`;
      throw new Problem('syntax', message, [tok.a, tok.b]);
    }
    this.i++;
  }

  // ---------------------------------------------------------------- from loose to tight

  /** An expression and nothing after it. */
  all(): Node {
    const node = this.whole();
    this.finish();
    return node;
  }

  /** An expression, and maybe where it holds: `x^2 if x > 0`. */
  whole(): Node {
    const start = this.i;
    const body = this.full();
    if (this.tok?.t !== 'logic' || this.tok.op !== 'if') return body;
    this.i++;
    return this.place({ k: 'when', body, cond: this.full() }, start);
  }

  full(): Node {
    const start = this.i;
    const params = this.params();
    if (params) return this.place({ k: 'fun', params, body: this.full() }, start);
    return this.joined('or', () => this.joined('and', () => this.negated()));
  }

  /** The names before `↦`, if that is what this is. */
  private params(): string[] | null {
    const start = this.i;
    const wrapped = this.tok?.t === 'open' && this.tok.kind === '(';
    if (wrapped) this.i++;
    const names: Parameters<Grammar['bind']>[] = [];
    while (this.tok?.t === 'name' && !this.tok.fn) {
      const { tok } = this;
      this.i++;
      const sub = this.tok as Tok | undefined;
      const label = sub?.t === 'script' && !sub.up ? labelOf(sub.list, this.words) : '';
      if (label === null) break;
      if (label) this.i++;
      names.push(label ? [`${tok.name}_${label}`, tok, sub] : [tok.name, tok]);
      if (!wrapped || !this.skip(',')) break;
    }
    // (x ↦ x^2)(3) has its brackets around all of it
    const isWhole = !wrapped || this.tok?.t === 'close';
    if (wrapped) this.i++;
    if (isWhole && names.length > 0 && this.tok?.t === 'maps') {
      this.i++;
      for (const name of names) this.bind(...name);
      return names.map(([name]) => name);
    }
    this.i = start;
    return null;
  }

  private joined(op: 'and' | 'or', next: () => Node): Node {
    const start = this.i;
    const items = [next()];
    while (this.tok?.t === 'logic' && this.tok.op === op) {
      this.i++;
      items.push(next());
    }
    return items.length === 1 ? items[0] : this.place({ k: 'logic', op, items }, start);
  }

  private negated(): Node {
    const start = this.i;
    if (this.tok?.t !== 'logic' || this.tok.op !== 'not') return this.relation();
    this.i++;
    return this.place({ k: 'logic', op: 'not', items: [this.negated()] }, start);
  }

  relation(): Node {
    const start = this.i;
    const items = [this.arrow()];
    const ops: Extract<Node, { k: 'cmp' }>['ops'] = [];
    while (this.tok?.t === 'rel') {
      const { op } = this.tok;
      this.i++;
      ops.push(op);
      items.push((op === 'in' && interval(this)) || this.arrow());
    }
    return ops.length ? this.place({ k: 'cmp', ops, items }, start) : items[0];
  }

  arrow(): Node {
    const start = this.i;
    const from = this.sum();
    if (this.tok?.t !== 'to') return from;
    this.i++;
    return this.place({ k: 'run', from, to: this.sum() }, start);
  }

  sum(): Node {
    const start = this.i;
    let left = this.term();
    for (let count = 0; ; count++) {
      const { tok } = this;
      if (count > LONGEST) this.tooLong();
      if (tok?.t === 'op' && (tok.op === '+' || tok.op === '-')) {
        if (count === 0 && isSum(left)) left = this.apart(left, start);
        this.i++;
        this.reach = null;
        const b = this.term();
        const last = this.reach as Grammar['reach'];
        if (last && sharesNames(left, last.body)) this.unclear(last.bar);
        left = this.place({ k: 'bin', op: tok.op, a: left, b }, start);
      } else if (tok?.t === 'open' && tok.kind === '{' && bracesHold(this) === 'condition') {
        left = this.place({ k: 'when', body: left, cond: braces(this) }, start);
      } else {
        return left;
      }
    }
  }

  /** `x^3/3 + x|_0^3`: all of it, or only the last part? */
  private unclear(bar: number): never {
    const message = 'Put brackets around everything this bar belongs to, like (x^2 + x)|.';
    throw new Problem('syntax', message, this.span(bar));
  }

  /**
   * A product with its sign: -2x is -(2x), and -x^2 is -(x^2). With `isBody` it is what a sign like
   * d/dx works on.
   */
  term(isBody = false): Node {
    const start = this.i;
    const { tok } = this;
    if (tok?.t !== 'op' || (tok.op !== '-' && tok.op !== '+')) return this.product(false, -1, isBody);
    this.i++;
    const next = this.tok;
    if (tok.op === '+') return this.term(isBody);
    if (next?.t === 'op' && (next.op === '-' || next.op === '+')) {
      return this.place({ k: 'neg', a: this.term(isBody) }, start);
    }
    return this.product(false, start, isBody);
  }

  /**
   * Factors, from left to right. `bare` is for the argument of a function without brackets, which
   * ends sooner. `minus` is where a minus sign stands that belongs to all of it. `isBody` leaves a
   * `|_{x=2}` to whoever asks: in `d/dx x^2|_{x=2}` it comes after the d/dx.
   */
  product(bare = false, minus = -1, isBody = bare): Node {
    let start = this.i;
    let left = this.factor();
    const negate = (): void => {
      if (minus < 0) return;
      left = this.place({ k: 'neg', a: left }, minus);
      start = minus;
      minus = -1;
    };
    for (let count = 0; this.tok; count++) {
      const { tok } = this;
      if (count > LONGEST) this.tooLong();
      if (count === 0 && isProduct(left)) left = this.apart(left, start);
      if (this.isPlaceBar()) {
        if (isBody) break;
        this.i++;
        left = this.barred(left, start);
      } else if (tok.t === 'op') {
        if (tok.op === '+' || tok.op === '-') break;
        if (bare && this.endsArgument(this.i + 1)) break;
        // -7 mod 3 is what remains of -7
        if (tok.op === 'mod') negate();
        this.i++;
        const b = this.signed();
        const slope = tok.op === '/' ? this.slopeAt(left, b, start) : null;
        left = slope ?? this.place({ k: 'bin', op: tok.op, a: left, b }, start);
      } else {
        if (!this.startsValue() || (bare && this.endsArgument(this.i))) break;
        const before = this.toks[this.i - 1];
        if (tok.t === 'num' && before.t === 'num') this.noSign(before, tok);
        const from = this.i;
        const b = this.factor();
        const brackets = this.bracketsOf(b, from);
        const whole: Bin = { k: 'bin', op: '*', a: left, b, quiet: true, ...(brackets && { brackets }) };
        left = this.place(whole, start);
      }
    }
    negate();
    return left;
  }

  /**
   * `x df/dx` and `dg/dh dh/dx` typed on one line: what stands before a slope is another factor.
   * In `df/dx(2)` the brackets are those of the whole slope, and not of `dx`.
   */
  private slopeAt(a: Node, b: Node, start: number): Node | null {
    // not in (x df)/dx, where the source of the product starts after its bracket
    if (isLateSlope(a, b) && a.at![0] === this.toks[start].a) {
      const { b: above } = a as Bin;
      const end = b.at![1];
      const slope: Bin = { k: 'bin', op: '/', a: above, b, at: [above.at![0], end] };
      return { ...(a as Bin), b: slope, at: [a.at![0], end] };
    }
    if (!splitsSlope(a, b)) return null;
    const call = callBelow(b)!;
    const above = lastFactor(a);
    const from = above.at![0];
    const reaching = ({ at }: Node): Span => [from, at![1]];
    const f: Bin = { k: 'bin', op: '/', a: above, b: call.f, at: reaching(call.f) };
    // df/dx(2)^2
    const slope = rehung(b, call, { ...call, f, at: reaching(call) }, (n) => ({ ...n, at: reaching(n) }));
    return above === a ? slope : { ...(a as Bin), b: slope, at: [a.at![0], b.at![1]] };
  }

  /** The bar of `x^2|_{x=3}`, which looks back: nothing starts with a script. */
  private isPlaceBar(): boolean {
    const { tok } = this;
    const next = this.i + 1 < this.end ? this.toks[this.i + 1] : undefined;
    return tok?.t === 'bar' && !tok.double && next?.t === 'script' && !this.closesBar();
  }

  /** `x^2|_{x=3}`, right after the bar. */
  barred(body: Node, start: number): Node {
    const bar = this.i - 1;
    const node = atPlace(this, body, start);
    // a slope and where it is belong together: x + dy/dx|_{x=3}
    const isClear = this.isWrapped(start) || (node.k === 'call' && isSlopeLike(body));
    this.reach = isClear ? null : { body, bar };
    return node;
  }

  /** Whether one pair of brackets starts here and ends right before the bar. */
  private isWrapped(start: number): boolean {
    const end = this.endOfBrackets(start);
    return end >= 0 && this.toks[end + 1].t === 'bar';
  }

  /** The first part of a sum or a product, which may have brackets of its own. */
  private apart(node: Bin, start: number): Node {
    return this.endOfBrackets(start) === this.i - 1 ? { ...node, apart: true } : node;
  }

  /** Where the brackets close that open here. */
  private endOfBrackets(start: number): number {
    const first = this.toks[start];
    if (first.t !== 'open' || first.kind === '.') return -1;
    let depth = 0;
    for (let i = start; i < this.i; i++) {
      const { t } = this.toks[i];
      if (t === 'open') depth++;
      else if (t === 'close' && --depth === 0) return i;
    }
    return -1;
  }

  /** Whether the factor that was just read could be what a function in front of it works on. */
  private bracketsOf(b: Node, from: number): Bin['brackets'] {
    const tok = this.toks[from];
    if (tok.t !== 'open' || tok.kind !== '(' || (tok.gap && !this.text)) return undefined;
    if (this.endOfBrackets(from) === this.i - 1) return 'all';
    return b.k === 'bin' && b.op === '^' ? 'base' : undefined;
  }

  /** One factor after `·` or `/`, which may have a sign of its own. */
  signed(): Node {
    const start = this.i;
    const { tok } = this;
    if (tok?.t !== 'op' || (tok.op !== '-' && tok.op !== '+')) return this.factor();
    this.i++;
    const a = this.signed();
    return tok.op === '-' ? this.place({ k: 'neg', a }, start) : a;
  }

  private noSign(before: Tok, tok: Tok): never {
    const [x, y] = [shown(before), shown(tok)];
    throw new Problem('syntax', `Put a sign between ${x} and ${y}: ${x} · ${y}.`, [before.a, tok.b]);
  }

  private tooLong(): never {
    throw new Problem('syntax', 'This line is too long for me. Give parts of it a name.');
  }

  /** Whether the next sign starts another factor. */
  private startsValue(): boolean {
    const tok = this.tok!;
    switch (tok.t) {
      case 'num':
      case 'name':
      case 'accent':
      case 'frac':
      case 'root':
      case 'table':
      case 'big':
      case 'int':
      case 'nabla':
      case 'partial':
      case 'str':
      case 'hole':
      case 'bad':
        return true;
      case 'open':
        return tok.kind !== '{' || bracesHold(this) !== 'condition';
      case 'bar':
        return !this.closesBar();
      default:
        return false;
    }
  }

  /** Whether the | here is the end of the bars we are in. */
  closesBar(): boolean {
    const tok = this.tok as Extract<Tok, { t: 'bar' }>;
    if (this.bars === '|') return !tok.double;
    if (this.bars === '') return false;
    const next = this.i + 1 < this.end ? this.toks[this.i + 1] : undefined;
    return tok.double || (next?.t === 'bar' && !next.double && !next.gap);
  }

  /** In `sin 2x cos x` the argument of sin stops before cos, in `sin x dx` before dx. */
  private endsArgument(i: number): boolean {
    const tok = i < this.end ? this.toks[i] : undefined;
    switch (tok?.t) {
      case 'name': {
        // sin 2 sqrt(x)
        if (tok.name === 'sqrt' && this.toks[i - 1].t === 'num') return false;
        const next = i + 1 < this.end ? this.toks[i + 1] : undefined;
        const called = next?.t === 'open' && next.kind === '(';
        // with a hat, f is still one and x is not
        const [letter] = tok.name.split('_', 1);
        return tok.fn || tok.nudge > 0 || (called && soundsLikeFunction(letter));
      }
      case 'big':
      case 'int':
      case 'nabla':
      case 'partial':
        return true;
      case 'frac':
        return isOperator(tok);
      default:
        return false;
    }
  }

  // ---------------------------------------------------------------- one factor

  factor(): Node {
    const start = this.i;
    const { tok } = this;
    switch (tok?.t) {
      case 'num':
        this.i++;
        return this.postfix(tok.made ? { k: 'num', v: tok.v } : numeral(tok), start);
      case 'name': {
        if (tok.fn) return this.applied(tok);
        const slope = tok.name === 'd' ? flatDerivative(this) : null;
        if (slope) return slope;
        this.i++;
        return this.postfix(symbol(tok), start, true);
      }
      case 'accent':
        this.i++;
        return this.postfix(this.accented(tok), start, true);
      case 'open':
        if (tok.kind === '(') return round(this);
        if (tok.kind === '[') return this.postfix(square(this), start);
        if (tok.kind === '{') return this.postfix(braces(this), start);
        return this.postfix(bars(this), start);
      case 'bar':
        return this.postfix(bars(this), start);
      case 'frac':
        return fraction(this, tok);
      case 'root': {
        this.i++;
        const args = [this.read(tok.list)];
        if (tok.degree) args.push(this.read(tok.degree));
        const f: Node = { k: 'sym', name: tok.degree ? 'root' : 'sqrt' };
        return this.postfix(this.place({ k: 'call', f, args }, start), start);
      }
      case 'table':
        this.i++;
        return this.postfix(this.place(table(this, tok), start), start);
      case 'big':
        return tok.op === 'lim' ? limit(this) : big(this, tok.op);
      case 'int':
        return integral(this, tok.times);
      case 'nabla':
        return gradient(this);
      case 'partial':
        return partial(this);
      case 'str':
        this.i++;
        return this.place({ k: 'str', s: tok.s }, start);
      case 'logic': {
        // just a word, as in label("if", P)
        const next = this.i + 1 < this.end ? this.toks[this.i + 1].t : 'close';
        if (tok.s === undefined || (next !== 'sep' && next !== 'close')) break;
        this.i++;
        return this.place({ k: 'str', s: tok.s }, start);
      }
      case 'op': {
        // `mod(a, b)`, as most programs write `a mod b`
        const next = this.i + 1 < this.end ? this.toks[this.i + 1] : undefined;
        if (tok.op !== 'mod' || next?.t !== 'open' || next.kind !== '(') break;
        this.i++;
        const [a, b, ...rest] = this.args();
        if (!b || rest.length) {
          throw new Problem('syntax', 'mod needs two numbers: 7 mod 3, or mod(7, 3).', [tok.a, tok.b]);
        }
        return this.postfix(this.place({ k: 'bin', op: 'mod', a, b }, start), start);
      }
      case 'hole':
        throw new Problem('incomplete', 'Fill in the empty place.', [tok.a, tok.b]);
      case 'bad':
        throw new Problem(tok.why, tok.message, [tok.a, tok.b]);
    }
    this.missing();
  }

  /** `\hat{x}` is the name `x_hat`. */
  private accented(tok: Extract<Tok, { t: 'accent' }>): Node {
    const name = labelOf(tok.list, this.words);
    const at: Span = [tok.a, tok.b];
    if (name === null) {
      throw new Problem('syntax', 'Only a single name can have a mark on top.', at);
    }
    if (name === '') throw new Problem('incomplete', 'Fill in the empty place.', at);
    return { k: 'sym', name: `${name}_${tok.mark}`, at };
  }

  /**
   * Everything that hangs on a value: scripts, primes, `!`, and the brackets of a call if the
   * value can be a function.
   */
  postfix(node: Node, start: number, callable = false): Node {
    for (;;) {
      const { tok } = this;
      switch (tok?.t) {
        case 'script':
          this.i++;
          node = tok.up ? this.raised(node, tok.list, start) : this.lowered(node, tok.list, start);
          break;
        case 'prime':
          this.i++;
          node = this.primed(node, tok.n, start);
          callable = true;
          break;
        case 'post':
          this.i++;
          node = this.marked(node, tok.mark, start);
          callable = false;
          break;
        case 'num':
          // x2 is what x_2 looks like when typed in a hurry, but n2^n is n times 2^n
          if (node.k !== 'sym' || !callable || tok.gap || !/^\d+$/.test(tok.raw)) return node;
          if (FIXED.has(node.name) || this.toks[this.i - 1].t !== 'name') return node;
          if (isPowerOfName(this.toks[this.i + 1])) return node;
          this.i++;
          node = this.place({ k: 'index', of: node, sub: [numeral(tok)] }, start);
          break;
        case 'open':
          if (callable && tok.kind === '[' && !tok.gap && this.isPlace()) {
            node = this.entry(node, start);
            break;
          }
          if (!callable || tok.kind !== '(' || !isNameLike(node)) return node;
          // f\,(x) is a product, but whoever types `f (x)` means a call
          if (tok.gap && !this.text) return node;
          node = this.place({ k: 'call', f: node, args: this.args(), maybe: true }, start);
          callable = false;
          break;
        case 'str':
          this.skipUnit();
          break;
        default:
          return node;
      }
    }
  }

  /** `9.8 "m/s"^2`: a unit is a remark somebody wrote for themselves. */
  private skipUnit(): void {
    const { a, b } = this.toks[this.i++];
    while (this.tok?.t === 'script') this.i++;
    if (this.tok && this.startsValue()) {
      throw new Problem('syntax', 'Words can only stand after a value, not between two.', [a, b]);
    }
  }

  private primed(a: Node, n: number, start: number): Node {
    if (a.k === 'prime' && this.toks[this.i - 2].t !== 'close') {
      return this.hung({ k: 'prime', a: a.a, n: a.n + n }, start);
    }
    return this.hung({ k: 'prime', a, n }, start);
  }

  /** Something behind brackets, which may be those of a product: `x(8 - x)^2`, not `(x(8 - x))^2`. */
  private hung(node: Hanging, start: number): Node {
    const { at } = this.place(node, start);
    const below = node.k === 'index' ? node.of : node.a;
    return below.at && below.at[0] === at![0] ? behind(node) : node;
  }

  private marked(a: Node, mark: '!' | '%' | 'deg', start: number): Node {
    if (mark === '!') {
      if (a.k === 'fact' && this.toks[this.i - 2].t === 'post') {
        const message = 'I only know one !. Write (n!)! with brackets.';
        throw new Problem('syntax', message, this.span(this.i - 1));
      }
      return this.hung({ k: 'fact', a }, start);
    }
    if (mark === '%') {
      return this.place({ k: 'bin', op: '/', a, b: { k: 'num', v: 100 } }, start);
    }
    const b: Node = {
      k: 'bin',
      op: '/',
      a: { k: 'sym', name: 'pi' },
      b: { k: 'num', v: 180 }
    };
    return this.place({ k: 'bin', op: '*', a, b }, start);
  }

  private raised(a: Node, list: Tok[], start: number): Node {
    const primes = primesIn(list);
    if (primes) return this.primed(a, primes, start);
    const [first] = list;
    if (list.length === 1 && (first.t === 'ring' || (first.t === 'post' && first.mark === 'deg'))) {
      return this.marked(a, 'deg', start);
    }
    const before = this.toks[this.i - 2];
    if (before?.t === 'script' && before.up && !primesIn(before.list) && a.k === 'bin') this.twice();
    const order = orderOf(list);
    const name = a.k === 'prime' ? null : flatName(a);
    if (order && name !== null && soundsLikeFunction(name)) return this.primed(a, order, start);
    return this.hung({ k: 'bin', op: '^', a, b: this.read(list) }, start);
  }

  private twice(): never {
    const message = 'There are two exponents here. Put brackets around the first power: (x^2)^3.';
    throw new Problem('syntax', message, this.span(this.i - 1));
  }

  private lowered(of: Node, list: Tok[], start: number): Node {
    const sub = this.labels(list);
    // the length of a vector is its 2-norm
    if (of.k === 'bars' && of.double && sub.length === 1 && sub[0].k === 'num' && sub[0].v === 2) {
      return this.place(of, start);
    }
    const [label] = sub;
    if (sub.length === 1 && label.k === 'sym' && MARKS.has(label.name)) {
      // y_i_hat is an entry of y_hat
      const [base, below] = of.k === 'index' ? [of.of, of.sub] : [of, null];
      const name = flatName(base);
      if (name !== null) {
        const marked = this.place({ k: 'sym', name: `${name}_${label.name}` }, start);
        return below ? this.place({ k: 'index', of: marked, sub: below }, start) : marked;
      }
    }
    return this.hung({ k: 'index', of, sub }, start);
  }

  /** What stands in a subscript: labels, or places in a table. */
  labels(list: Tok[]): Node[] {
    return split(unwrapped(list), ',').map((part) => this.read(part, { label: true }));
  }

  /** `v[1]`: a place, the way it is written in code. `x[y + 1]` is still a product. */
  private isPlace(): boolean {
    const [open, what, close] = this.toks.slice(this.i, Math.min(this.i + 3, this.end));
    if (open.t !== 'open' || close?.t !== 'close' || close.kind !== '[') return false;
    return what.t === 'name' ? COUNTING.has(what.name) : what.t === 'num' && /^\d+$/.test(what.raw);
  }

  private entry(of: Node, start: number): Node {
    this.i++;
    const sub = [this.factor()];
    this.i++;
    return this.place({ k: 'index', of, sub }, start);
  }

  // ---------------------------------------------------------------- functions

  /** The values between the brackets of a call. */
  args(none = false): Node[] {
    const start = this.i++;
    return this.inside(() => {
      const args: Node[] = [];
      if (this.tok?.t === 'close' && none) {
        this.close('(', start);
        return args;
      }
      do args.push(this.whole());
      while (this.comma());
      this.close('(', start);
      return args;
    });
  }

  /** Steps over the comma between two things in round brackets. */
  comma(): boolean {
    if (this.tok?.t === 'sep' && this.tok.mark === ';') {
      const message = 'Use commas inside round brackets: (1, 2).';
      throw new Problem('syntax', message, this.span(this.i, this.i));
    }
    return this.skip(',');
  }

  /** A built-in function with what it works on: `\sin x`, `\sin^2 x`, `\log_2 8`, `max(a, b)`. */
  private applied(tok: Name & Tok): Node {
    const start = this.i++;
    let f: Node = symbol(tok);
    let base: Node | undefined;
    let power: Node | undefined;
    for (let next = this.tok; next?.t === 'script' || next?.t === 'prime'; next = this.tok) {
      this.i++;
      if (next.t === 'prime') {
        f = this.primed(f, next.n, start);
      } else if (!next.up) {
        if (tok.name !== 'log' || base) return this.labelled(tok, next.list, start);
        base = this.read(next.list);
      } else {
        const order = primesIn(next.list) || orderOf(next.list);
        if (power) this.twice();
        if (order) f = this.primed(f, order, start);
        else power = this.read(next.list);
      }
    }
    const inverse = power?.k === 'neg' && power.a.k === 'num' && power.a.v === 1 && f.k === 'sym';
    if (inverse && INVERSE.has(tok.name)) {
      f = this.place({ k: 'sym', name: INVERSE.get(tok.name)! }, start);
      power = undefined;
    }

    const isCall = this.tok?.t === 'open' && this.tok.kind === '(';
    const args = isCall ? this.args(takesNothing(tok.name)) : this.bareArgument(tok);
    if (!args) {
      this.isAboutFunctions ||= f.k === 'prime';
      if (takesNothing(tok.name)) return this.place({ k: 'call', f, args: [] }, start);
      return power ? this.place({ k: 'bin', op: '^', a: f, b: power }, start) : f;
    }
    if (base) args.push(base);
    const isUndone = inverse && power && !base;
    if (isUndone) f = this.place({ k: 'bin', op: '^', a: f, b: power! }, start);
    let node: Node = this.place<Call>({ k: 'call', f, args }, start);
    if (power && !isUndone) node = this.place({ k: 'bin', op: '^', a: node, b: power }, start);
    return isCall ? this.postfix(node, start) : node;
  }

  /**
   * What a function without brackets works on: the product after it. Null when the function stands
   * for itself, as in `iterate(cos, 1, 20)`.
   */
  private bareArgument(name: Name & Tok): Node[] | null {
    const { tok } = this;
    if (tok?.t === 'op' && tok.op === '-') return [this.product(true, this.i++)];
    if (tok && this.startsValue()) return [this.product(true)];
    if (takesNothing(name.name)) return null;
    const what = shown(name);
    const why = !tok ? 'incomplete' : tok.t === 'op' || tok.t === 'post' ? 'syntax' : null;
    if (!why || this.isAboutFunctions) return null;
    throw new Problem(why, `${what} needs something after it: ${what}(x).`, [name.a, name.b]);
  }

  /** `area_1` is a name of its own. A subscript on `\max` means something I do not know. */
  private labelled(tok: Name & Tok, list: Tok[], start: number): Node {
    if (tok.command) {
      const what = shown(tok);
      throw new Problem(
        'syntax',
        `${what} cannot have a subscript. It works on everything that runs: ${what}(f(x)).`,
        this.span(start)
      );
    }
    const of: Node = { k: 'sym', name: tok.name, at: [tok.a, tok.b] };
    return this.postfix(this.lowered(of, list, start), start, true);
  }
}

// -------------------------------------------------------------------- small things

function symbol(tok: Name & Tok): Node {
  const at: Span = [tok.a, tok.b];
  return tok.run === undefined
    ? { k: 'sym', name: tok.name, at }
    : { k: 'sym', name: tok.name, run: tok.run, at };
}

const takesNothing = (name: string): boolean => builtin(name)!.args[0] === 0;

const numeral = (tok: Extract<Tok, { t: 'num' }>): Node => ({
  k: 'num',
  v: tok.v,
  raw: tok.raw,
  at: [tok.a, tok.b]
});

/** `df/dx`. What stands in brackets after it can be where to look. */
export const isSlope = ({ op, a, b }: Bin): boolean => op === '/' && isNudged(a) && isNudged(b);

const isNudged = (node: Node): boolean => node.k === 'sym' && isNudge(node.name);

const lastFactor = (node: Node): Node => (isProduct(node) ? node.b : node);

/** Whether `a/b` on one line is a product with a slope at its end: `x df/dx`, `dg/dh dh/dx`. */
export const isLateSlope = (a: Node, b: Node): boolean =>
  isProduct(a) && isSlope({ k: 'bin', op: '/', a: a.b, b });

/** Whether `a/b` on one line, with `b` the call `dx(2)`, is the slope `df/dx` at 2. */
export function splitsSlope(a: Node, b: Node): boolean {
  const call = callBelow(b);
  return !!call && isSlope({ k: 'bin', op: '/', a: lastFactor(a), b: call.f });
}

/** `f'(x)`, `\frac{\partial f}{\partial x}`, `\nabla f` */
const isSlopeLike = (node: Node): boolean =>
  node.k === 'deriv' ||
  node.k === 'prime' ||
  (node.k === 'bin' && isSlope(node)) ||
  (node.k === 'call' && (node.f.k === 'prime' || (node.f.k === 'sym' && node.f.name === 'nabla')));

/** Whether a quantity appears in both: the `x` of `f(x)` does, the `f` does not. */
export function sharesNames(a: Node, b: Node): boolean {
  const names = quantitiesIn(a);
  return [...quantitiesIn(b)].some((name) => names.has(name));
}

function quantitiesIn(tree: Node): Set<string> {
  const found = new Set<string>();
  const look = (node: Node): void => {
    const name = flatName(node);
    if (name !== null) {
      if (!FIXED.has(name) && name !== 'e') found.add(name);
    } else if (node.k === 'call' && flatName(node.f) !== null) {
      node.args.forEach(look);
    } else {
      children(node).forEach(look);
    }
  };
  look(tree);
  return found;
}

/** `^n` and `^{-x}`, but not `^2` or the `^T` that turns a vector over. */
const isPowerOfName = (tok: Tok | undefined): boolean =>
  tok?.t === 'script' &&
  tok.up &&
  tok.list.some((t) => (t.t === 'name' || t.t === 'letter' || t.t === 'word') && t.name !== 'T');

/** Whether brackets after it could be those of a call: `f`, `f_1`, `f'`, `f^{-1}`, `f^2`, `df/dx`. */
export function isNameLike(node: Node): boolean {
  switch (node.k) {
    case 'sym':
      return !FIXED.has(node.name);
    case 'index':
      return isNameLike(node.of);
    case 'prime':
      return isNameLike(node.a) || node.a.k === 'bin';
    case 'deriv':
      return node.body.k === 'deriv' || isNameLike(node.body);
    case 'bin': {
      if (isSlope(node)) return true;
      if (node.op !== '^' || !isNameLike(node.a)) return false;
      const name = flatName(node.a);
      if (name !== null && soundsLikeFunction(name)) return true;
      const times = node.b.k === 'neg' ? node.b.a : node.b;
      return name !== 'e' && name !== 'i' && isWhole(times);
    }
    default:
      return false;
  }
}

function primesIn(list: readonly Tok[]): number {
  let n = 0;
  for (const tok of list) {
    if (tok.t !== 'prime') return 0;
    n += tok.n;
  }
  return n;
}

/** `f^{(3)}`: the third derivative. */
function orderOf(list: readonly Tok[]): number {
  const [open, n, close] = list;
  const isOrder = list.length === 3 && open.t === 'open' && open.kind === '(' && close.t === 'close';
  return isOrder && n.t === 'num' && /^\d+$/.test(n.raw) ? n.v : 0;
}

const OPS: Readonly<Record<string, string>> = {
  '-': '−',
  dot: '·',
  '*': '·',
  cross: '×',
  odot: '⊙'
};
const RELS: Readonly<Record<string, string>> = {
  '!=': '≠',
  '<=': '≤',
  '>=': '≥',
  '~': '≈',
  in: '∈'
};
const BRACKETS: Readonly<Record<Bracket, readonly [string, string]>> = {
  '(': ['(', ')'],
  '[': ['[', ']'],
  '{': ['{', '}'],
  '|': ['|', '|'],
  '||': ['‖', '‖'],
  floor: ['⌊', '⌋'],
  ceil: ['⌈', '⌉'],
  '.': ['bracket', 'bracket']
};

/** A sign the way it looks, for messages. */
export function shown(tok: Tok): string {
  switch (tok.t) {
    case 'op':
      return OPS[tok.op] ?? tok.op;
    case 'rel':
      return RELS[tok.op] ?? tok.op;
    case 'num':
      return tok.raw;
    case 'name':
    case 'letter':
    case 'word':
      return tok.name;
    case 'open':
      return BRACKETS[tok.kind][0];
    case 'close':
      return BRACKETS[tok.kind][1];
    case 'sep':
      return tok.mark;
    case 'bar':
      return tok.double ? '‖' : '|';
    case 'to':
      return '→';
    case 'maps':
      return '↦';
    case 'dots':
      return '…';
    case 'post':
      return tok.mark === 'deg' ? '°' : tok.mark;
    case 'prime':
      return "'";
    case 'ring':
      return '∘';
    case 'big':
      return { sum: 'Σ', prod: 'Π', lim: 'lim' }[tok.op];
    case 'int':
      return '∫'.repeat(tok.times);
    case 'nabla':
      return '∇';
    case 'partial':
      return '∂';
    case 'logic':
      return `"${tok.s?.trim() ?? tok.op}"`;
    case 'str':
      return `"${tok.s}"`;
    default:
      return 'this';
  }
}
