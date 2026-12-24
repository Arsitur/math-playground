import { COUNTING } from '../ast';
import { isDigit, numeralAt } from './number';
import { CHARS, fractionOf, letterOf, pairAt, smallAt, WORDS } from './signs';
import { add, type Sign, type Tok } from './token';
import type { Vocabulary } from './vocabulary';

/**
 * Reads math as somebody types it on a keyboard: `x^2 dx`, `sum_{n=1}^10 n^2`, `0 -> 3`.
 *
 * Without braces to say how far a script goes, it takes one thing: a number, a word or a bracket.
 * What is typed tightly means the same here as in the math field: `x^2y` is x²y, while `x^2n`,
 * `e^2t` and `int_0^2pi` go on.
 */
export const readText = (src: string, vocabulary: Vocabulary): Tok[] =>
  new Reader(src, vocabulary).all();

/** Words that stand between two values. */
const BETWEEN: ReadonlyMap<string, Sign> = new Map<string, Sign>([
  ['in', { t: 'rel', op: 'in' }],
  ['xx', { t: 'op', op: 'cross' }],
  ['times', { t: 'op', op: 'cross' }],
  ['cdot', { t: 'op', op: 'dot' }],
  ['odot', { t: 'op', op: 'odot' }],
  ['mod', { t: 'op', op: 'mod' }]
]);
const LOGIC = new Set(['and', 'or', 'not', 'if', 'otherwise', 'else']);
const AND: readonly [string, Sign] = ['&&', { t: 'logic', op: 'and' }];
const QUOTES = '"\u201c\u201d\u201e';
const OPENING = '([{\u230a\u2308';
const LETTER = /\p{L}/u;
/** What a value can start with. */
const VALUE = /[\p{L}\d.([{|"\u201c\u201e\u2202\u2207\u2211\u220f\u221a\u221e\u222b\u2016\\]/u;
/** After these a value is complete. */
const CLOSED = new Set<Tok['t']>(
  ['num', 'letter', 'word', 'name', 'close', 'script', 'prime', 'post']
);
/** A + or - with no value after it: 0^+ is from the right. */
const SIDE = /^[+\-\u2212](?![\p{L}\d.([{|\u221a\u221e\u2016\\+\-\u2212])/u;

class Reader {
  private i = 0;
  private gap = false;
  private out: Tok[] = [];
  /** The brackets that are open, innermost last. */
  private readonly brackets: string[] = [];

  constructor(
    private readonly src: string,
    private readonly vocabulary: Vocabulary
  ) {}

  all(): Tok[] {
    while (this.i < this.src.length) this.next();
    return this.out;
  }

  private push(sign: Sign, a: number): void {
    add(this.out, { ...sign, a, b: this.i, gap: this.gap, wrap: null });
    this.gap = false;
  }

  /** A list of its own, filled by `read`. */
  private list(read: () => void): Tok[] {
    const { out, gap } = this;
    const list: Tok[] = (this.out = []);
    this.gap = false;
    read();
    this.out = out;
    this.gap = gap;
    return list;
  }

  private get last(): Tok | undefined {
    return this.out[this.out.length - 1];
  }

  private blanks(): void {
    while (/\s/.test(this.src[this.i] ?? '')) this.i++;
  }

  // ---------------------------------------------------------------- one sign

  private next(): void {
    const { src } = this;
    const a = this.i;
    const c = src[a];
    if (/\s/.test(c)) {
      this.i++;
      this.gap = true;
      return;
    }
    // \alpha is alpha
    if (c === '\\' && LETTER.test(src[a + 1] ?? '')) this.i++;
    if (LETTER.test(src[this.i])) return this.word();
    if (isDigit(c) || (c === '.' && isDigit(src[a + 1]))) return this.number();
    if (c === '^' || c === '_' || src.startsWith('**', a)) return this.script();
    if (c === '.') {
      while (src[this.i] === '.') this.i++;
      return this.push(this.i - a > 1 ? { t: 'dots' } : { t: 'op', op: 'dot' }, a);
    }
    if (QUOTES.includes(c)) return this.quote();
    this.sign();
  }

  private sign(): void {
    const { src } = this;
    const a = this.i;
    const pair = src.startsWith('&&', a) ? AND : pairAt(src, a);
    if (pair) {
      this.i += pair[0].length;
      return this.push(pair[1], a);
    }
    const char = String.fromCodePoint(src.codePointAt(a)!);
    this.i += char.length;
    switch (char) {
      case '*':
        return this.push({ t: 'op', op: 'dot' }, a);
      case '~':
        if (src[this.i] === '=') this.i++;
        return this.push({ t: 'rel', op: '~' }, a);
      case '{':
        this.brackets.push(char);
        return this.push({ t: 'open', kind: '{' }, a);
      case '}':
        this.brackets.pop();
        return this.push({ t: 'close', kind: '{' }, a);
      case '\u221a':
        return this.push({ t: 'root', list: this.list(() => this.operand(false)) }, a);
      case '%':
        // n % 2 is a remainder, 5% of something is not
        if (this.gap && /^\s+[\p{L}\d(]/u.test(src.slice(this.i, this.i + 9))) {
          return this.push({ t: 'op', op: 'mod' }, a);
        }
    }
    const sign = CHARS.get(char);
    if (sign) {
      if (sign.t === 'open' && OPENING.includes(char)) this.brackets.push(char);
      else if (sign.t === 'close') this.brackets.pop();
      return this.push(sign, a);
    }
    const small = smallAt(char);
    if (small) return this.small(small.up, a);
    const parts = fractionOf(char)?.map((raw): Tok[] => [
      { t: 'num', v: Number(raw), raw, a, b: this.i, gap: false, wrap: null }
    ]);
    if (parts) return this.push({ t: 'frac', over: parts[0], under: parts[1] }, a);
    this.push({ t: 'bad', why: 'syntax', message: `I don't know the sign ${char}.` }, a);
  }

  private number(): void {
    const a = this.i;
    const inList = this.brackets[this.brackets.length - 1] === '[';
    const { v, raw, end } = numeralAt(this.src, a, inList ? 'list' : 'text')!;
    // [1 2; 3 4], the way it is written in other languages
    if (inList && this.gap && this.last?.t === 'num') this.push({ t: 'sep', mark: ',' }, a);
    this.i = end;
    this.push({ t: 'num', v, raw }, a);
  }

  private quote(): void {
    const { src } = this;
    const a = this.i++;
    while (this.i < src.length && !QUOTES.includes(src[this.i])) this.i++;
    if (this.i >= src.length) {
      const message = 'The closing " is missing.';
      return this.push({ t: 'bad', why: 'incomplete', message }, a);
    }
    const s = src.slice(a + 1, this.i++);
    this.push({ t: 'str', s }, a);
  }

  /** `x²` and `a₁`, with characters that are small by themselves. */
  private small(up: boolean, a: number): void {
    let text = '';
    this.i = a;
    for (let s = smallAt(this.src[a]); s?.up === up; s = smallAt(this.src[this.i])) {
      text += s.plain;
      this.i++;
    }
    const list = readText(text, this.vocabulary).map((tok) => ({ ...tok, a, b: this.i }));
    this.push({ t: 'script', up, list }, a);
  }

  /** The letters from here on that belong together. */
  private letters(): string {
    let end = this.i;
    while (LETTER.test(this.src[end] ?? '')) end++;
    return this.src.slice(this.i, end);
  }

  private spell(text: string): void {
    for (const char of text) {
      const a = this.i;
      this.i += char.length;
      this.push({ t: 'letter', name: letterOf(char) ?? char }, a);
    }
  }

  private word(): void {
    const a = this.i;
    const text = this.letters();
    const sign = this.vocabulary.own.has(text) ? undefined : this.signOf(text);
    if (!sign) return this.spell(text);
    this.i += text.length;
    this.push(sign, a);
  }

  private signOf(text: string): Sign | undefined {
    if (LOGIC.has(text)) return { t: 'logic', op: WORDS.get(text)!, s: text };
    if (text === 'inf') return { t: 'word', name: 'infinity' };
    if (text === 'deg' && this.last?.t === 'num') return { t: 'post', mark: 'deg' };
    const between = BETWEEN.get(text);
    if (between) {
      const after = this.src.slice(this.i + text.length).trimStart()[0] ?? '';
      const { last } = this;
      const isClosed = last && (CLOSED.has(last.t) || (last.t === 'bar' && this.gap));
      const isBetween = isClosed && (after === '-' || VALUE.test(after));
      return isBetween ? between : undefined;
    }
    const sign = this.vocabulary.sign(text);
    // the others are found when the run is cut
    return sign?.t === 'big' || sign?.t === 'int' ? sign : undefined;
  }

  // ---------------------------------------------------------------- scripts

  private script(): void {
    const a = this.i;
    const up = this.src[a] !== '_';
    let k = this.out.length - 1;
    while (k >= 0 && this.out[k].t === 'script') k--;
    const big = k >= 0 && (this.out[k].t === 'big' || this.out[k].t === 'int');
    this.i += this.src[a] === '*' ? 2 : 1;
    const list = this.list(() => {
      if (this.braces()) return;
      if (up) this.raised(big);
      else this.lowered(big);
    });
    this.push({ t: 'script', up, list }, a);
  }

  /** `{…}` after `^` or `_` only says how far the script goes. */
  private braces(): boolean {
    const { src, brackets } = this;
    this.blanks();
    if (src[this.i] !== '{') return false;
    this.i++;
    const depth = brackets.length;
    brackets.push('{');
    while (this.i < src.length && (src[this.i] !== '}' || brackets.length > depth + 1)) this.next();
    brackets.length = depth;
    if (this.i < src.length) this.i++;
    else this.push({ t: 'bad', why: 'incomplete', message: 'A { is never closed.' }, this.i);
    return true;
  }

  private raised(big: boolean): void {
    const { src } = this;
    if (SIDE.test(src.slice(this.i, this.i + 3))) return this.sign();
    this.operand(big);
    // what still belongs to the value: 2^n!, 2^x_1, 2^3^2
    for (;;) {
      const c = src[this.i];
      const isLabel = c === '_' && this.last?.t === 'letter';
      if (isLabel || c === "'" || c === '^' || (c === '!' && src[this.i + 1] !== '=')) this.next();
      else return;
    }
  }

  private lowered(big: boolean): void {
    const { src } = this;
    const a = this.i;
    const name = this.letters();
    if (name) {
      this.spell(name);
      this.integer();
    } else if (!big && isDigit(src[a])) {
      this.integer();
      if (COUNTING.has(this.letters())) this.spell(this.letters());
    } else {
      this.operand(big);
    }
    if (big) return this.under();
    // x_n+1 = … can only be the next one
    const step = COUNTING.has(name) && /^[+-]\d+(?=\s*=)/.exec(src.slice(this.i));
    if (step) {
      const end = this.i + step[0].length;
      while (this.i < end) this.next();
    }
  }

  /** Under a big sign without braces: `sum_n=1^10`, `sum_x<2`, `lim_h->0`. */
  private under(): void {
    const { src } = this;
    if (!/^([<>=\u2260\u2264\u2265\u2192]|->|!=)/.test(src.slice(this.i, this.i + 2))) return;
    this.sign();
    this.operand(true);
    // from the right, or from the left
    if (/^[+-](\s|$)/.test(src.slice(this.i, this.i + 2))) this.sign();
  }

  private integer(): void {
    const a = this.i;
    while (isDigit(this.src[this.i])) this.i++;
    const raw = this.src.slice(a, this.i);
    if (raw) this.push({ t: 'num', v: Number(raw), raw }, a);
  }

  /** One value, with its sign. `big`: an end of a sum or an integral, where 2pi is one number. */
  private operand(big: boolean): void {
    const { src } = this;
    this.blanks();
    while ('+-\u2212'.includes(src[this.i] ?? ' ')) this.sign();
    const a = this.i;
    const c = src[a] ?? '';
    if (!VALUE.test(c)) return this.push({ t: 'hole' }, a);
    if ('([{|\u2016'.includes(c)) return this.group();
    if (isDigit(c) || c === '.') {
      const number = numeralAt(src, a, 'list');
      if (!number) return this.push({ t: 'hole' }, a);
      this.i = number.end;
      this.push({ t: 'num', v: number.v, raw: number.raw }, a);
      // x^1/2 can only mean one half
      if (number.raw === '1' && /^\/\d/.test(src.slice(this.i, this.i + 2))) {
        this.sign();
        this.number();
      }
      const after = this.letters();
      const ofE = /(^|[^\p{L}])e\^-?$/u.test(src.slice(Math.max(0, a - 4), a));
      if (after && (big || ofE || COUNTING.has(after))) this.letterValue(after);
      return;
    }
    if (c === '\\') this.i++;
    const text = this.letters();
    if (text) this.letterValue(text);
    else this.sign();
  }

  /** Letters in a script, up to the nudge that ends an integrand: `e^xdx`. */
  private letterValue(text: string): void {
    const { out } = this;
    const from = out.length;
    this.spell(text);
    const called = this.src[this.i] === '(';
    const run = out.slice(from) as Extract<Tok, { t: 'letter' }>[];
    const pieces = this.vocabulary.cut(run, called ? '(' : '');
    const end = pieces.find((p, k) => k > 0 && p.t === 'name' && p.nudge === 1);
    if (end) {
      this.i = end.a;
      out.splice(out.findIndex((tok) => tok.a === end.a));
      return;
    }
    const last = pieces[pieces.length - 1];
    if (last.t !== 'name') return;
    if (called && (last.fn || /^[fghFGH]$/.test(last.name))) this.group();
    else if (last.fn && /^\s+[\p{L}\d]/u.test(this.src.slice(this.i, this.i + 9))) this.operand(false);
  }

  /** A bracket and everything in it. */
  private group(): void {
    const { src } = this;
    if (!OPENING.includes(src[this.i])) {
      const end = src.indexOf(src[this.i], this.i + 1);
      const to = end < 0 ? src.length : end + 1;
      while (this.i < to) this.next();
      return;
    }
    const depth = this.brackets.length;
    this.next();
    while (this.i < src.length && this.brackets.length > depth) this.next();
  }
}
