import { COUNTING } from '../ast';
import { asLetter as plainly, builtin } from '../names';
import { alphabetIn } from './alphabet';
import { ALIASES, GREEK } from './signs';
import { cover, type Name, type Sign, type Tok } from './token';

/** Letters and words, the only signs that join to form names. */
export type Atom = Extract<Tok, { t: 'letter' | 'word' }>;

const set = (names: string): ReadonlySet<string> => new Set(names.split(' '));
const NONE: ReadonlySet<string> = new Set();

/** Functions that are recognised in the middle of other letters: `xlnx`, `rcos\theta`. */
const GLUE = set(
  'sin cos tan cot sec csc sinh cosh tanh coth arcsin arccos arctan ln log exp sqrt'
);
/** Words that contain a function or a Greek letter by accident. */
const ORDINARY = set(
  'cost sins sing sink sine tans tank tang stan logs logo blog slog exps expo secs spin pins pie ' +
    'pig pic pin pip pid api epic tops taus rhos'
);
/** Greek names that are part of too many other words. */
const SHORT = set('mu nu xi eta chi psi Xi Pi');
/** What `tg(x)` could also be: t times g(x). And `tr(x)` is t r x, unless it is upright. */
const DOUBTFUL = set('tg sh ch th lg tr');
/** Subscripts of counting names are places in a table, `A_{ij}`. These are words. */
const LABELS = set('in min lim');
export const isLabel = (run: string): boolean => LABELS.has(run);
/** Nobody nudges a constant: `2d\pi` is a product. */
const FIXED = set('d pi infinity');

/** Words for signs, when they are not a name on the board. */
const SIGNS: ReadonlyMap<string, Sign> = new Map<string, Sign>([
  ['sum', { t: 'big', op: 'sum', word: true }],
  ['prod', { t: 'big', op: 'prod' }],
  ['lim', { t: 'big', op: 'lim' }],
  ['int', { t: 'int', times: 1 }],
  ['iint', { t: 'int', times: 2 }],
  ['grad', { t: 'nabla' }],
  ['nabla', { t: 'nabla' }],
  ['partial', { t: 'partial' }],
  ['mod', { t: 'op', op: 'mod' }],
  ['infinity', value('infinity')],
  ['infty', value('infinity')],
  ['oo', value('infinity')]
]);

function value(name: string): Name {
  return { t: 'name', name, fn: false, command: false, nudge: 0 };
}

const isAtom = (tok: Tok | undefined): tok is Atom => tok?.t === 'letter' || tok?.t === 'word';
/** Whether it goes on with the letters before it. One with a mark only follows a d. */
const joins = (tok: Tok | undefined, before: Tok): boolean =>
  isAtom(tok) && !tok.gap && !isMarked(before) && (!isMarked(tok) || isD(before));

/** `\hat{x}`, once it is a letter. No other letter has a _ in it. */
const isMarked = (tok: Tok): boolean => isAtom(tok) && tok.name.includes('_');
export const isD = (tok: Tok): boolean => tok.t === 'letter' && tok.name === 'd';

/** `\hat{x}` is a letter like any other, which makes `d\hat{x}` a small change of it. */
function asLetter(tok: Tok): Tok {
  if (tok.t !== 'accent' || tok.list.length !== 1) return tok;
  const [inner] = tok.list;
  if (!isAtom(inner)) return tok;
  const { a, b, gap, wrap } = tok;
  return { t: 'letter', name: `${inner.name}_${tok.mark}`, a, b, gap, wrap };
}

export interface Reading {
  /** Inside a subscript, where words are labels: `v_{max}`. */
  label?: boolean;
  /** `dx` is a nudge here even if `d` is a quantity of its own. */
  nudges?: boolean;
}

/** Which letters belong together. Knows the names on the board and the built-in ones. */
export class Vocabulary {
  /** `loss` is a word when there is a `loss_0`. */
  private bases: ReadonlySet<string> | null = null;

  constructor(
    readonly own: ReadonlySet<string>,
    /** Runs on the left of `=` that are products and no names. */
    readonly products: ReadonlySet<string> = NONE,
    /** Letters that mean something by themselves. */
    readonly letters: ReadonlySet<string> = NONE,
    /** Letters without the special meaning they usually have, see `plainly`. */
    readonly plain = ''
  ) {}

  and(names: readonly string[]): Vocabulary {
    const more = names.filter((name) => name.length > 1 && !this.own.has(name));
    if (!more.length) return this;
    return new Vocabulary(new Set([...this.own, ...more]), this.products, this.letters, this.plain);
  }

  /** The same names, for a line in which some letters have no special meaning. */
  plainly(line: readonly Tok[]): Vocabulary {
    const plain = alphabetIn(
      line,
      (run) => this.own.has(run) || SIGNS.has(run) || ORDINARY.has(run) || GREEK.has(run) || !!builtin(run)
    );
    return plain === this.plain ? this : new Vocabulary(this.own, this.products, this.letters, plain);
  }

  /** Whether the letters are a function that needs something to work on. */
  isFunction(name: string): boolean {
    return !this.own.has(name) && builtin(name) !== undefined;
  }

  /** The sign a word stands for, unless the word is a name on the board. */
  sign(word: string): Sign | undefined {
    return this.own.has(word) ? undefined : SIGNS.get(word);
  }

  /** Replaces every run of letters by the names it is made of. */
  read(written: readonly Tok[], reading: Reading = {}): Tok[] {
    const list = reading.label ? written : written.map(asLetter);
    const out: Tok[] = [];
    for (let i = 0; i < list.length; ) {
      if (!isAtom(list[i])) {
        out.push(list[i++]);
        continue;
      }
      let end = i + 1;
      while (
        !this.isAlone(list[end - 1]) &&
        joins(list[end], list[end - 1]) &&
        !this.isAlone(list[end])
      ) {
        end++;
      }
      const run = list.slice(i, end) as Atom[];
      const next = list[end];
      const called = next?.t === 'open' && next.kind === '(' && !next.gap;
      if (reading.label && !called) {
        while (isWhole(list[end]) && !list[end].gap) end++;
        out.push(...label(list.slice(i, end)));
      } else {
        const below = next?.t === 'script' && !next.up;
        out.push(...this.cut(run, called ? '(' : below ? '_' : '', reading.nudges));
      }
      i = end;
    }
    return out;
  }

  /** `\operatorname{mod}` is a sign, whatever stands next to it. */
  private isAlone(tok: Tok): boolean {
    return tok.t === 'word' && this.sign(tok.name) !== undefined;
  }

  /**
   * The fewest pieces a run can be cut into, the longest first when there is a choice. `next` is
   * what comes right after it.
   */
  cut(run: readonly Atom[], next: '(' | '_' | '' = '', nudges = false): Tok[] {
    const all = run.map((atom) => atom.name).join('');
    const sign = this.sign(all);
    if (sign) {
      return [{ ...sign, ...cover(run[0], run[run.length - 1]), gap: run[0].gap }];
    }
    const count = run.length;
    const loose = count > 1 && ORDINARY.has(all) && !this.own.has(all);

    /** For every place: how many pieces there are from here on, and the first of them. */
    const pieces: number[] = new Array<number>(count + 1).fill(0);
    const first: Omit<Name, 't'>[] = [];
    const ends: number[] = [];
    for (let i = count - 1; i >= 0; i--) {
      pieces[i] = pieces[i + 1] + 1;
      ends[i] = i + 1;
      first[i] = this.single(run[i], i === count - 1 ? next : '');
      if (loose) continue;
      let text = run[i].name;
      for (let end = i + 2; end <= count; end++) {
        text += run[end - 1].name;
        if (pieces[end] + 1 > pieces[i]) continue;
        // a letter on its own right after it, as the e in `sine`
        const follow = end < count && ends[end] === end + 1 ? run[end].name : '';
        const word = this.word(text, { run, from: i, end, next, nudges, follow });
        if (!word) continue;
        pieces[i] = pieces[end] + 1;
        ends[i] = end;
        first[i] = word;
      }
    }

    const out: Tok[] = [];
    let alone = 0;
    let unknown = false;
    for (let i = 0; i < count; i = ends[i]) {
      const end = ends[i];
      const isLetter = end === i + 1 && run[i].t === 'letter' && run[i].name.length === 1;
      alone = isLetter ? alone + 1 : 0;
      const last = out[out.length - 1];
      const nudged = last?.t === 'name' && last.nudge > 0;
      unknown ||= alone > 2 || (count > 3 && isLetter && nudged);
      out.push({ t: 'name', ...first[i], ...cover(run[i], run[end - 1]), gap: run[i].gap });
    }
    // somebody meant a word that nobody has defined yet
    if (unknown && !this.plain) for (const tok of out) (tok as Name).run = all.split('_', 1)[0];
    return out;
  }

  private single(atom: Atom, next: string): Omit<Name, 't'> {
    const { name } = atom;
    if (atom.t === 'word') {
      const known = ALIASES.get(name) ?? name;
      const isNudge = name[0] === 'd' && (this.own.has(name.slice(1)) || GREEK.has(name.slice(1)));
      return this.own.has(name) || !builtin(known)
        ? { name, fn: false, command: !!atom.command, nudge: isNudge ? 1 : 0 }
        : { name: known, fn: true, command: !!atom.command, nudge: 0 };
    }
    // the letters gamma and zeta, unless they are called
    const lower = name.toLowerCase();
    const fn = next === '(' && (name === 'zeta' || lower === 'gamma') && !this.own.has(name);
    const isPlain = this.plain.includes(name);
    return { name: fn ? lower : isPlain ? plainly(name) : name, fn, command: false, nudge: 0 };
  }

  private word(text: string, place: Place): Omit<Name, 't'> | null {
    const { from, end, run, next, follow } = place;
    const whole = from === 0 && end === run.length;
    const nudge = this.nudge(place, from);
    const named = (name = text): Omit<Name, 't'> => ({ name, fn: false, command: false, nudge });
    if (this.own.has(text) || nudge > 0) return named();
    // a\sin(x) is not arcsin
    if (run.slice(from, end).some((atom) => atom.t === 'word')) return null;
    if (end === run.length && next === '_' && this.isBase(text)) return named();
    if (GREEK.has(text)) {
      if (SHORT.has(text) ? !whole : follow === 's') return null;
      return end === run.length && next === '(' && (text === 'gamma' || text === 'zeta')
        ? { ...named(), fn: true }
        : named();
    }
    const fn = functionFrom(text, place);
    return fn ? { ...named(fn), fn: true } : null;
  }

  /** How many `d` stand before the name that ends the piece; 0 when it is not one. */
  private nudge(place: Place, from: number): number {
    const { run, end, next, nudges } = place;
    const d = run[from];
    const isQuantity = this.own.has('d') || this.plain.includes('d');
    if (d.t !== 'letter' || d.name !== 'd' || (isQuantity && !nudges)) return 0;
    if (from + 1 === end) return 0;
    if (from + 2 === end) return isNudged(run[from + 1], this) ? 1 : 0;
    const deeper = this.nudge(place, from + 1);
    if (deeper) return deeper + 1;
    let name = '';
    for (let i = from + 1; i < end; i++) name += run[i].name;
    const isName = this.own.has(name) || (GREEK.has(name) && !FIXED.has(name));
    return isName || (end === run.length && next === '_' && this.isBase(name)) ? 1 : 0;
  }

  private isBase(name: string): boolean {
    if (!this.bases) {
      const labelled = [...this.own].filter((n) => n.includes('_'));
      this.bases = new Set(labelled.map((n) => n.slice(0, n.indexOf('_'))));
    }
    return this.bases.has(name);
  }
}

interface Place {
  run: readonly Atom[];
  from: number;
  end: number;
  next: '(' | '_' | '';
  nudges: boolean;
  follow: string;
}

const isNudged = (atom: Atom, { own }: Vocabulary): boolean =>
  !FIXED.has(atom.name) && (atom.t === 'letter' || own.has(atom.name) || !builtin(atom.name));

/** The built-in function a piece of a run is. */
function functionFrom(text: string, { run, from, end, next, follow }: Place): string | null {
  const alias = ALIASES.get(text);
  const name = alias ?? text;
  if (!builtin(name) || DOUBTFUL.has(text)) return null;
  const whole = from === 0 && end === run.length;
  const called = end === run.length && next === '(';
  // r e^x, i m
  if (text.length === 2 && text !== 'ln') return called ? name : null;
  if (GLUE.has(name)) {
    // `sine` and `expo` are other words
    return whole || called || follow === '' || !'eious'.includes(follow) ? name : null;
  }
  if (alias) return called ? name : null;
  if (whole || called) return name;
  return from === 0 && end === run.length - 1 && /^[A-Z]$/.test(run[end].name) ? name : null;
}

/** π and ∞, however they are spelled. Nothing else can have these names. */
export const isConstant = (name: string): boolean => /^(pi|infinity|infty|oo)$/.test(name);

/** `sin`, `ln` and the like, which nobody can take as a name for something else. */
export const isGlue = (name: string): boolean => GLUE.has(name);

const isWhole = (tok: Tok | undefined): boolean => tok?.t === 'num' && /^\d+$/.test(tok.raw);

/** `max` in `v_{max}`: one label, except for places in a table: `A_{ij}`. */
function label(run: readonly Tok[]): Tok[] {
  const texts = run.map((tok) => (tok.t === 'num' ? tok.raw : (tok as Atom).name));
  const all = texts.join('');
  const places = run.length > 1 && texts.every((text) => COUNTING.has(text)) && !LABELS.has(all);
  if (places) return run.map((tok, i) => ({ ...tok, ...value(texts[i]) }));
  const { a, b, wrap } = cover(run[0], run[run.length - 1]);
  return [{ ...value(all), a, b, wrap, gap: run[0].gap }];
}
