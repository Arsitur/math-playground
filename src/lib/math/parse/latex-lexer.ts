import { isDigit, numeralAt } from './number';
import { CHARS, COMMANDS, fractionOf, letterOf, pairAt, smallAt, WORDS } from './signs';
import { add, cover, type Bracket, type Sign, type Tok, type Wrap } from './token';
import { isD } from './vocabulary';

/** Reads LaTeX the way MathLive writes it, and most of what people paste. */
export const readLatex = (src: string): Tok[] => new Reader(src).list('end');

/** Where the pieces of a line are, for those who want to put something around them. */
export interface Trace {
  /** Where signs, and braces or commands around them, start and end. */
  starts: Set<number>;
  ends: Set<number>;
  /** Commands that belong to what they contain, `\mathrm{loss}`, by where their content starts. */
  wraps: Map<number, { a: number; b: number; end: number }>;
  /** Where an argument without braces starts: the 2 in `x^2`. */
  bare: Set<number>;
  /** Exponents, subscripts and primes: from where to where. */
  scripts: Map<number, number>;
}

export function traceLatex(src: string): Trace {
  const trace: Trace = {
    starts: new Set(),
    ends: new Set(),
    wraps: new Map(),
    bare: new Set(),
    scripts: new Map()
  };
  new Reader(src, trace).list('end');
  return trace;
}

type End = 'end' | '}' | ']' | 'cell';

const set = (names: string): ReadonlySet<string> => new Set(names.split(' '));

const SPACES = set(', : ; > quad qquad enspace thinspace medspace thickspace nobreakspace');
/** Commands that only say how to draw what follows. */
const LOOKS = set(
  '! displaystyle textstyle scriptstyle scriptscriptstyle limits nolimits displaylimits ' +
    'mathstrut strut negthinspace negmedspace nonumber tiny scriptsize footnotesize small ' +
    'normalsize large Large LARGE huge Huge bf it rm sf tt'
);
/** The same, for the argument that comes after. */
const CLEAR = set(
  'mathbf bm boldsymbol pmb mathbb mathcal mathfrak mathscr mathbfit mathnormal vec ' +
    'overrightarrow overleftrightarrow overleftarrow underline mathop mathbin mathrel mathord ' +
    'mathopen mathclose mathpunct mathinner boxed ensuremath displaylines smash'
);
/** The same, after arguments that are about looks. */
const STYLED: ReadonlyMap<string, number> = new Map([
  ...[
    ...set(
      'textcolor colorbox class htmlClass cssId htmlId htmlData htmlStyle style href overset ' +
        'underset stackrel mathtip texttip'
    )
  ].map((name): [string, number] => [name, 1]),
  ['fcolorbox', 2]
]);
const NAMED = set('mathrm mathit mathsf mathtt operatorname');
/** How wide a space is: the `3mu` of `\kern3mu`. */
const WIDTH = /^\s*-?[\d.]*\s*(mu|em|ex|pt|px|cm|mm|in|pc)?/;
const TEXT = set(
  'text textrm textbf textit texttt textsf textup textmd textsl textsc textnormal mbox hbox'
);
const ACCENTS: ReadonlyMap<string, string> = new Map([
  ['hat', 'hat'],
  ['widehat', 'hat'],
  ['bar', 'bar'],
  ['overline', 'bar'],
  ['tilde', 'tilde'],
  ['widetilde', 'tilde'],
  ['dot', 'dot'],
  ['ddot', 'ddot'],
  ['check', 'check'],
  ['breve', 'breve']
]);
const QUOTES = '"\u201c\u201d\u201e';

class Reader {
  private i = 0;
  private gap = false;
  private wrap: Wrap | null = null;
  private out: Tok[] = [];
  /** The last one inside `\vec{…}` or another font. */
  private dressedLast: Tok | undefined;

  constructor(
    private readonly src: string,
    private readonly trace?: Trace
  ) {}

  /** Everything up to what ends the list, which is left for the caller. */
  list(end: End): Tok[] {
    const { out, gap } = this;
    const list: Tok[] = (this.out = []);
    this.gap = false;
    while (!this.over(end)) this.next();
    this.out = out;
    this.gap = gap;
    return list;
  }

  private over(end: End): boolean {
    const { src, i } = this;
    if (i >= src.length) return true;
    if (end === 'end') return false;
    if (end === 'cell') return src[i] === '&' || src.startsWith('\\\\', i) || this.atEndOfTable();
    return src[i] === end;
  }

  private atEndOfTable(): boolean {
    return this.src.startsWith('\\end', this.i) && !/[a-zA-Z]/.test(this.src[this.i + 4] ?? '');
  }

  private push(sign: Sign, a: number): void {
    const { trace, i } = this;
    const { out } = this;
    const before = out[out.length - 1];
    // the y in \vec{x}y has nothing to do with the arrow, while \mathrm{d}x is one thing
    const isApart =
      sign.t === 'letter' && before !== undefined && before === this.dressedLast && !isD(before);
    add(out, { ...sign, a, b: i, gap: this.gap || isApart, wrap: this.wrap });
    this.gap = false;
    if (!trace) return;
    trace.starts.add(a);
    trace.ends.add(i);
    if ("^_'".includes(this.src[a])) trace.scripts.set(a, i);
  }

  private unknown(what: string, a: number): void {
    this.push({ t: 'bad', why: 'syntax', message: `I don't know ${what}.` }, a);
  }

  private unclosed(): Tok {
    const { i, wrap } = this;
    const message = 'A { is never closed.';
    return { t: 'bad', why: 'incomplete', message, a: i, b: i, gap: false, wrap };
  }

  private blanks(): void {
    while (/\s/.test(this.src[this.i] ?? '')) this.i++;
  }

  /** The next character, whatever it is. Empty at the end of the line. */
  private take(): string {
    return this.i < this.src.length ? this.src[this.i++] : '';
  }

  // ---------------------------------------------------------------- one sign

  private next(): void {
    const { src } = this;
    const a = this.i;
    const c = src[a];
    if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')) {
      this.i++;
      this.push({ t: 'letter', name: c }, a);
      return;
    }
    if (c === '\\') return this.command();
    if (isDigit(c) || (c === '.' && isDigit(src[a + 1]))) return this.number();
    switch (c) {
      case '{':
        this.i++;
        return this.inside(a);
      case '}':
        this.i++;
        this.push({ t: 'bad', why: 'syntax', message: 'This } closes nothing.' }, a);
        return;
      case '^':
      case '_':
        this.i++;
        this.push({ t: 'script', up: c === '^', list: this.argument() }, a);
        return;
      case '.':
        return this.dots();
      case '~':
      case '\u00a0':
      case '\u2009':
      case '\u202f':
        this.i++;
        this.gap = true;
        return;
      case '&':
      case '$':
        this.i++;
        return;
    }
    if (/\s/.test(c)) this.i++;
    else if (QUOTES.includes(c)) this.quote();
    else this.sign();
  }

  /** One sign and nothing more: after `^`, `\frac` or `\vec` a second digit is not part of it. */
  private one(): void {
    if (isDigit(this.src[this.i])) {
      const a = this.i++;
      const raw = this.src[a];
      this.push({ t: 'num', v: Number(raw), raw }, a);
      return;
    }
    const { length } = this.out;
    while (this.out.length === length && this.i < this.src.length) this.next();
  }

  private number(): void {
    const a = this.i;
    const { v, raw, end } = numeralAt(this.src, a, 'latex')!;
    this.i = end;
    this.push({ t: 'num', v, raw }, a);
  }

  /** A loose dot is the dot product, two or more are "and so on". */
  private dots(): void {
    const a = this.i;
    while (this.src[this.i] === '.') this.i++;
    this.push(this.i - a > 1 ? { t: 'dots' } : { t: 'op', op: 'dot' }, a);
  }

  private quote(): void {
    const { src } = this;
    const a = this.i++;
    while (this.i < src.length && !QUOTES.includes(src[this.i])) this.i++;
    if (this.i >= src.length) {
      this.push({ t: 'bad', why: 'incomplete', message: 'The closing " is missing.' }, a);
      return;
    }
    const s = plainText(src.slice(a + 1, this.i++));
    this.push({ t: 'str', s }, a);
  }

  private sign(): void {
    const { src } = this;
    const a = this.i;
    // in a formula `!=` is a factorial and an equals sign, because "not equal" is one sign there
    const pair = src[a] === '!' ? undefined : pairAt(src, a);
    if (pair) {
      this.i += pair[0].length;
      this.push(pair[1], a);
      return;
    }
    const char = String.fromCodePoint(src.codePointAt(a)!);
    this.i += char.length;
    const sign = CHARS.get(char);
    if (sign) return this.push(sign, a);
    const small = smallAt(char);
    if (small) return this.small(small.up, a);
    if (char === '\u221a') return this.push({ t: 'root', list: this.argument() }, a);
    const parts = fractionOf(char)?.map((raw): Tok[] => [
      { t: 'num', v: Number(raw), raw, a, b: this.i, gap: false, wrap: this.wrap }
    ]);
    if (parts) return this.push({ t: 'frac', over: parts[0], under: parts[1] }, a);
    const name = letterOf(char);
    if (name) this.push({ t: 'letter', name }, a);
    else this.unknown(`the sign ${char}`, a);
  }

  /** `x²` and `a₁`, with characters that are small by themselves. */
  private small(up: boolean, a: number): void {
    let text = '';
    this.i = a;
    for (let s = smallAt(this.src[a]); s?.up === up; s = smallAt(this.src[this.i])) {
      text += s.plain;
      this.i++;
    }
    const list = readLatex(text).map((tok) => ({ ...tok, a, b: this.i, wrap: this.wrap }));
    this.push({ t: 'script', up, list }, a);
  }

  // ---------------------------------------------------------------- arguments

  /** `{…}`, or the one sign that stands there without braces. */
  private argument(): Tok[] {
    this.blanks();
    const { src } = this;
    if (src[this.i] === '{') {
      this.i++;
      return this.braced('}');
    }
    const { out, gap } = this;
    const list: Tok[] = (this.out = []);
    this.gap = false;
    if (this.i >= src.length || src[this.i] === '}' || src[this.i] === '&') {
      this.push({ t: 'hole' }, this.i);
    } else {
      this.trace?.bare.add(this.i);
      this.one();
    }
    this.out = out;
    this.gap = gap;
    return list;
  }

  private braced(end: '}' | ']'): Tok[] {
    const list = this.list(end);
    if (this.src[this.i] === end) this.i++;
    else list.push(this.unclosed());
    return list;
  }

  /** What is in the braces that just opened belongs to the list around them. */
  private inside(a: number): void {
    this.wrapped(a, () => {
      while (!this.over('}')) this.next();
      if (this.src[this.i] === '}') this.i++;
      else this.out.push(this.unclosed());
    });
  }

  /** The same for the argument of a command that started at `a`. */
  private clear(a: number): void {
    this.blanks();
    if (this.src[this.i] === '{') {
      this.i++;
      return this.inside(a);
    }
    this.trace?.bare.add(this.i);
    this.wrapped(a, () => this.one());
  }

  private wrapped(a: number, read: () => void): void {
    const own: Wrap = { a, b: this.src.length, up: this.wrap };
    this.wrap = own;
    read();
    own.b = this.i;
    this.wrap = own.up;
    this.trace?.starts.add(a);
    this.trace?.ends.add(own.b);
  }

  /**
   * A command that is part of the letters in it: a font, an arrow on top. They are no part of the
   * letters around them, so `A\vec{v}` is a product. Only a d goes with what comes: `d\vec{r}`.
   */
  private dressed(a: number): void {
    this.blanks();
    const width = this.src[this.i] === '{' ? 1 : 0;
    const from = this.i + width;
    const before = this.out[this.out.length - 1];
    if (before?.t === 'letter' && !isD(before)) this.gap = true;
    this.clear(a);
    this.dressedLast = this.out[this.out.length - 1];
    this.trace?.wraps.set(from, { a, b: this.i, end: this.i - width });
  }

  /** The text of an argument that is not math: a color, a length, words. */
  private raw(open = '{', close = '}'): string {
    this.blanks();
    const { src } = this;
    if (src[this.i] !== open) return open === '{' ? this.take() : '';
    const from = ++this.i;
    for (let depth = 1; this.i < src.length; ) {
      const c = this.take();
      if (c === '\\') this.take();
      else if (c === open) depth++;
      else if (c === close && --depth === 0) return src.slice(from, this.i - 1);
    }
    return src.slice(from);
  }

  // ---------------------------------------------------------------- commands

  private command(): void {
    const { src } = this;
    const a = this.i++;
    while (/[a-zA-Z]/.test(src[this.i] ?? '')) this.i++;
    if (this.i === a + 1 && this.i < src.length) this.i++;
    const name = src.slice(a + 1, this.i);

    const sign = COMMANDS.get(name);
    if (sign) return this.push(sign, a);
    if (SPACES.has(name) || /^\s$/.test(name)) {
      this.gap = true;
      return;
    }
    if (LOOKS.has(name)) return;
    if (CLEAR.has(name)) return this.dressed(a);
    if (NAMED.has(name)) return this.named(name, a);
    if (TEXT.has(name)) return this.words(this.raw(), a);
    const skip = STYLED.get(name);
    if (skip) {
      for (let k = 0; k < skip; k++) this.raw();
      return this.clear(a);
    }
    const mark = ACCENTS.get(name);
    if (mark) return this.marked(mark, a);
    if (/^(left|mleft|[bB]igg?l)$/.test(name)) return this.delimiter('open', a);
    if (/^(right|mright|[bB]igg?r)$/.test(name)) return this.delimiter('close', a);
    if (/^(middle|[bB]igg?m?)$/.test(name)) return this.delimiter(null, a);
    this.special(name, a);
  }

  /** `\hat{x}`. The mark in `\hat{y_i}` is on the y alone: an entry of `\hat{y}`. */
  private marked(mark: string, a: number): void {
    const list = this.argument();
    const [letter, below] = list;
    const isEntry = list.length === 2 && below.t === 'script' && !below.up;
    this.push({ t: 'accent', mark, list: isEntry ? [letter] : list }, a);
    if (isEntry) add(this.out, { ...below, b: this.i, wrap: null });
  }

  private special(name: string, a: number): void {
    switch (name) {
      case 'frac':
      case 'dfrac':
      case 'tfrac':
      case 'cfrac':
      case 'nicefrac':
      case 'sfrac':
      case 'binom':
      case 'dbinom':
      case 'tbinom': {
        const over = this.argument();
        const under = this.argument();
        return this.push({ t: 'frac', over, under, choose: name.endsWith('binom') }, a);
      }
      case 'sqrt': {
        this.blanks();
        let degree: Tok[] | undefined;
        if (this.src[this.i] === '[') {
          this.i++;
          degree = this.braced(']');
        }
        return this.push({ t: 'root', list: this.argument(), degree }, a);
      }
      case 'begin':
        return this.table(a);
      case 'placeholder':
        while (this.src[this.i] === '[') this.raw('[', ']');
        this.raw();
        return this.push({ t: 'hole' }, a);
      case '\\':
        if (this.src[this.i] === '[') this.raw('[', ']');
        return this.push({ t: 'sep', mark: ';' }, a);
      case 'not':
        return this.not(a);
      case 'color':
        this.raw();
        return;
      case 'hspace':
        if (this.src[this.i] === '*') this.i++;
        this.raw();
        this.gap = true;
        return;
      case 'kern':
      case 'mkern':
      case 'hskip':
      case 'mskip':
        this.i += WIDTH.exec(this.src.slice(this.i))![0].length;
        this.gap = true;
        return;
      case 'phantom':
      case 'hphantom':
      case 'vphantom':
        this.raw();
        this.gap = true;
        return;
      case 'bbox':
        if (this.src[this.i] === '[') this.raw('[', ']');
        return this.clear(a);
      case 'underbrace':
      case 'overbrace':
        this.clear(a);
        this.blanks();
        // the words under a brace are a remark
        if (this.src[this.i] === '_' || this.src[this.i] === '^') {
          this.i++;
          this.argument();
        }
        return;
    }
    this.unknown(`\\${name}`, a);
  }

  /** `\mathrm{loss}` is one name; `\mathrm{d}x` is still the letters d and x. */
  private named(command: string, a: number): void {
    const glued = command === 'operatorname';
    if (glued && this.src[this.i] === '*') this.i++;
    const { out } = this;
    const start = out.length;
    this.dressed(a);
    for (let i = start; i < out.length; i++) {
      let end = i;
      let name = '';
      for (let tok = out[i]; tok?.t === 'letter'; tok = out[++end]) {
        if (tok.gap && !glued && end > i) break;
        name += tok.name;
      }
      if (end - i < 2) continue;
      const { gap } = out[i];
      const { a, b, wrap } = cover(out[i], out[end - 1]);
      out.splice(i, end - i, { t: 'word', name, a, b, gap, wrap });
    }
  }

  private words(raw: string, a: number): void {
    const s = plainText(raw);
    const word = s.trim().replace(/[.,:]$/, '');
    if (word === '') {
      this.gap = true;
      return;
    }
    const op = WORDS.get(word.toLowerCase());
    this.push(op ? { t: 'logic', op, s } : { t: 'str', s }, a);
  }

  private delimiter(side: 'open' | 'close' | null, a: number): void {
    this.blanks();
    const { src } = this;
    if (this.i >= src.length) return this.push({ t: 'hole' }, a);
    let sign: Sign | undefined;
    if (src[this.i] === '\\') {
      const from = ++this.i;
      while (/[a-zA-Z]/.test(src[this.i] ?? '')) this.i++;
      if (this.i === from) this.take();
      sign = COMMANDS.get(src.slice(from, this.i));
    } else {
      const char = this.take();
      sign = char === '.' ? { t: 'open', kind: '.' } : CHARS.get(char);
    }
    const kind = sign && kindOf(sign);
    if (!kind) this.unknown('this kind of bracket', a);
    else this.push(side ? { t: side, kind } : sign!, a);
  }

  private not(a: number): void {
    this.blanks();
    if (/^(=|\\equiv\b)/.test(this.src.slice(this.i, this.i + 7))) {
      this.i += this.src[this.i] === '=' ? 1 : 6;
      this.push({ t: 'rel', op: '!=' }, a);
    } else {
      this.unknown('\\not before this sign', a);
    }
  }

  private table(a: number): void {
    const name = this.raw().replace('*', '');
    if (this.src[this.i] === '[') this.raw('[', ']');
    if (name === 'array') this.raw();
    const rows: Tok[][][] = [];
    let row: Tok[][] = [];
    for (;;) {
      row.push(this.list('cell'));
      if (this.src[this.i] === '&') {
        this.i++;
      } else if (this.src.startsWith('\\\\', this.i)) {
        this.i += 2;
        if (this.src[this.i] === '[') this.raw('[', ']');
        rows.push(row);
        row = [];
      } else {
        break;
      }
    }
    // a line break at the very end does not start another row
    if (rows.length === 0 || row.length > 1 || row[0].length > 0) rows.push(row);
    if (this.i >= this.src.length) {
      this.out.push(this.unclosed());
      return;
    }
    this.i += 4;
    this.raw();
    this.push({ t: 'table', name, rows }, a);
  }
}

function kindOf(sign: Sign): Bracket | undefined {
  if (sign.t === 'open' || sign.t === 'close') return sign.kind;
  if (sign.t === 'bar') return sign.double ? '||' : '|';
  return undefined;
}

/** Words without what LaTeX needs around them. */
const plainText = (raw: string): string =>
  raw
    .replace(
      /\\([%$#&_{}])|(\\(?:[,:;> ]|q?quad\b)|~)|\\[a-zA-Z]+\s*|\\.|[{}$]/g,
      (_, kept?: string, space?: string) => kept ?? (space ? ' ' : '')
    )
    .replace(/\s+/g, ' ');
