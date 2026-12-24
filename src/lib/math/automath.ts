import { isPlainFunction, isSign, lettersOf, read } from '../ui/math/words';

/**
 * Finds math in an ordinary sentence while it is being written, in English and in Romanian:
 * `1/2`, `x^2`, `x -> 0`, "suma de la 0 la infinit", "the derivative of x^2".
 *
 * Pure. It only says which part of the text is math and how that math would be typed; whoever
 * asks turns it into a formula the same way as anything typed in a math field.
 *
 * This is a helper, not the point. A word that turns into math by mistake is far more annoying
 * than a fraction that stays flat, so whatever has a second meaning is left alone.
 */

/** Stands for a formula that is in the text already. */
export const HOLE = '\uFFFC';

/** A piece of the formula: typed on a keyboard, or LaTeX that is there already. */
export type Part = { readonly typed: string } | { readonly latex: string };

export interface Found {
  /** The part of the text that is replaced. */
  readonly from: number;
  readonly to: number;
  /** The formula, or a plain character such as `≥`. */
  readonly put: readonly Part[] | string;
}

/**
 * `before` is the text of the paragraph up to the caret, with a `HOLE` for every formula in it,
 * and `formulas` their LaTeX in the same order. `key` is what was typed after it: a space,
 * punctuation, or `\n` for Enter. `known` are names defined on the board.
 */
export function automath(
  before: string,
  formulas: readonly string[],
  key: string,
  known?: ReadonlySet<string>
): Found | null {
  if (!/[\s.,;:!?]/.test(key)) return null;
  // after a space, the answer may still be typed: 2 + 3 = 5
  if (key !== ' ' && /=\s*$/.test(before)) return question(before, formulas, known);
  const last = before.at(-1);
  if (last === undefined || /\s/.test(last)) return null;
  // 3.5, 3,5 and x_train.csv are still being typed; the space after them will tell
  if (key === '.' ? last !== ')' : key === ',' && /\d/.test(last)) return null;
  const text = new Text(before, formulas, known);
  return phrase(text, key) ?? chain(text) ?? token(text) ?? sign(text);
}

/** Only numbers and signs: `12/4`, `3 - 5`. With an equals sign after it, it is no range and no date. */
const ARITHMETIC = /(?<![^\s(])\(*\d[\d.]*\)*(?:\s*[-+*/^]\s*\(*\d[\d.]*\)*)+$/;

/** `2+3=` wants to know how much that is. */
function question(
  before: string,
  formulas: readonly string[],
  known: ReadonlySet<string> | undefined
): Found | null {
  const text = before.replace(/\s*=\s*$/, '');
  const to = text.length;
  const sum = ARITHMETIC.exec(text);
  let found = sum && { from: sum.index, to, put: [{ typed: sum[0] }] as readonly Part[] | string };
  // it has become a formula already, with the space before the sign
  if (text.endsWith(HOLE)) found = { from: to - 1, to, put: [{ latex: formulas.at(-1) ?? '' }] };
  found ??= automath(text, formulas, '\n', known);
  if (!found || typeof found.put === 'string' || found.to < to) return null;
  return { from: found.from, to: before.length, put: [...found.put, { typed: '=' }] };
}

/**
 * True when a line that has nothing but this text in it becomes a line of math as soon as `=` is
 * typed after it: `a`, `f(x)`, `x_0`, `loss`.
 */
export function startsDefinition(before: string): boolean {
  const text = before.trim().replace(/, /g, ',');
  if (text === HOLE) return true;
  if (/^[A-Za-zͰ-Ͽ]\w?'*(_(\w{1,5}|\{[\w+-]+\}))?$/.test(text)) return !WORDS.has(text.toLowerCase());
  if (/^[a-z]{3,10}(_\w{1,5})?$/.test(text)) return true;
  return /^[A-Za-zͰ-Ͽ]\w*'*\([^()]*\)$/.test(text) && shapeOf(text) !== null;
}

/** Words that a sentence about math begins with, and a formula never. */
const OPENERS = new Set(
  (
    'fie daca atunci deci pentru unde cand cum acum aici avem stim adica orice exista punem luam ' +
    'let if then thus for where when how why now here the this that these since because every any ' +
    'each there suppose assume given note'
  ).split(' ')
);

/**
 * The other way around: true when what was typed in a line of math turns out to be a sentence,
 * such as "aria unui " or "Fie ". Asked when a word ends; `key` is what ended it.
 */
export function startsSentence(typed: string, key: string, known?: ReadonlySet<string>): boolean {
  if (!/[\s.,;:!?]/.test(key)) return false;
  // nothing but words so far
  if (!/^\p{L}+(?:[-'’]\p{L}+)*(?:,? \p{L}+(?:[-'’]\p{L}+)*)*$/u.test(typed)) return false;
  // x', and Greek letters from a Greek keyboard
  if (/[Ͱ-Ͽ]/.test(typed)) return false;
  if (/[^\x00-\x7f’]/.test(typed)) return true;
  const words = typed.toLowerCase().split(/[ ,]+/);
  if (words.some((word) => known?.has(word))) return false;
  if (OPENERS.has(words[0])) return true;
  if (words.some((word) => STEP.test(word))) return false;
  const strange = words.filter((word) => word.length > 1 && !meansMath(word));
  const long = Math.max(0, ...strange.map((word) => word.length));
  // a sum alone says nothing, but infinity is all there is to say
  if (words.length === 1) return long > 3 && words[0] !== 'infinit' && /[\n.:!?]/.test(key);
  return strange.length > 1 && long > 2;
}

/** Turn into signs in a formula, and are ordinary words next to others: "suma tuturor". */
const EITHER = new Set(['suma', 'integrala', 'limita', 'radical', 'infinit', 'produs']);

/** Not `da`, `de`, `do`, which are words far more often than nudges. */
const STEP = /^d[b-df-hj-np-tv-z]$/;

const meansMath = (word: string): boolean =>
  isPlainFunction(word) ||
  isSign(word) ||
  (!EITHER.has(word) && read(word)?.length === 1);

// ——— the text ———

/** Letters without what is above and below them, one for one, so that places stay the same. */
const bare = (text: string): string =>
  text.replace(/[^\x00-\x7f]/g, (c) => c.normalize('NFD').toLowerCase()[0] ?? c).toLowerCase();

class Text {
  /** Lower case, without diacritics. */
  readonly plain: string;
  /** Where the last word starts and ends, without the punctuation around it. */
  readonly from: number;
  readonly to: number;

  constructor(
    readonly before: string,
    readonly formulas: readonly string[],
    readonly known: ReadonlySet<string> | undefined
  ) {
    this.plain = bare(before);
    const start = before.search(/\S+$/);
    [this.from, this.to] = core(before, start, before.length);
  }

  get word(): string {
    return this.before.slice(this.from, this.to);
  }
  /** The formula at a hole in the text. */
  formulaAt(hole: number): string {
    let n = 0;
    for (let i = 0; i < hole; i++) if (this.before[i] === HOLE) n++;
    return this.formulas[n] ?? '';
  }
  /** A stretch of the text as parts of a formula. */
  parts(from: number, to: number): Part[] {
    const parts: Part[] = [];
    let typed = '';
    const flush = () => {
      if (typed) parts.push({ typed });
      typed = '';
    };
    for (let i = from; i < to; i++) {
      if (this.before[i] === HOLE) {
        flush();
        parts.push({ latex: this.formulaAt(i) });
      } else if (this.before[i] !== ' ') typed += this.before[i];
    }
    flush();
    return parts;
  }
}

/** Leaves out punctuation and brackets that belong to the sentence: `(1/2),` is `1/2`. */
function core(text: string, from: number, to: number): [from: number, to: number] {
  let a = from;
  let b = to;
  for (;;) {
    const first = text[a];
    const last = text[b - 1];
    if (b - a < 2) break;
    if (/[.,;:?…"”»]/.test(last)) b--;
    // n! is a factorial, "x = 3!" is joy
    else if (last === '!' && !/[=/].*[a-z)]!$/.test(text.slice(a, b))) b--;
    else if (/["„“«]/.test(first)) a++;
    else if (first === '(' && closing(text, a, b) !== b - 1 && closing(text, a, b) < 0) a++;
    else if (first === '(' && closing(text, a, b) === b - 1) {
      a++;
      b--;
    } else if (last === ')' && opens(text.slice(a, b)) < 0) b--;
    else break;
  }
  return [a, b];
}

/** Where the bracket at `from` is closed, or -1. */
function closing(text: string, from: number, to: number): number {
  let depth = 0;
  for (let i = from; i < to; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')' && --depth === 0) return i;
  }
  return -1;
}
const opens = (text: string): number =>
  (text.match(/\(/g)?.length ?? 0) - (text.match(/\)/g)?.length ?? 0);

// ——— what a piece of text is made of ———

/** Two letters that are a word far more often than a product. */
const WORDS = new Set(
  (
    'ai am au ba ca ce cu da de ea ei el eu fi ii il in la le li lu mi ne ni nu oi ok pe pt sa se si ' +
    'su te ti to tu ui un va vi vo za an as at be by do go ha he hi id if is it me my no of oh on or so ' +
    'st tv pc pm us up vs we ie eg nr hr mr ms etc'
  ).split(' ')
);
/** Letters that are words by themselves, in one of the two languages. */
const WORD_LETTER = /^[aeiosAEIOS]$/;
/** Words that stand for a quantity without a name. */
const ENDLESS = /^(oo|inf|infinity|infinit)$/;
const NUDGE = /^d([a-zA-Z]|alpha|beta|gamma|delta|theta|lambda|phi|psi|rho|sigma|tau|omega)$/;
const GREEK = /[Ͱ-Ͽ]/;

type Run = 'letter' | 'greek' | 'nudge' | 'function' | 'mixed' | 'pair' | 'known';

/** What a run of letters can be in a formula. Null when it is just a word. */
function runOf(run: string, known?: ReadonlySet<string>): Run | null {
  if (run.length === 1) return GREEK.test(run) ? 'greek' : 'letter';
  if (GREEK.test(run)) return 'mixed';
  if (known?.has(run) || ENDLESS.test(run)) return 'known';
  if (WORDS.has(run.toLowerCase())) return null;
  if (NUDGE.test(run)) return 'nudge';
  if (run === 'sqrt' || isPlainFunction(run)) return 'function';
  const pieces = read(run);
  if (pieces) {
    if (pieces.every((p) => p.greek)) return 'greek';
    if (pieces.length > 1) return 'mixed';
    return pieces[0].latex && lettersOf(pieces[0].latex) ? 'function' : null;
  }
  if (run.length === 2) return 'pair';
  // xdx, mgh, nRT
  if (run.length === 3 && (NUDGE.test(run.slice(1)) || !/[aeiou]/i.test(run))) return 'pair';
  return null;
}

interface Shape {
  /** `=`, `<`, `->` … in reading order. */
  relations: string[];
  runs: { text: string; is: Run }[];
  numbers: string[];
  plus: number;
  minus: number;
  times: number;
  over: number;
  power: number;
  index: number;
  /** A function with its argument in brackets. */
  call: number;
  /** Brackets with something to calculate in them. */
  group: number;
  bars: number;
  prime: number;
  factorial: number;
  root: number;
}

const RELATION = /^(<=|>=|!=|->|=(?!=)|<|>|≤|≥|≠|≈|→)/;

/** Reads a piece of text without spaces as math. Null when it is not. */
function shapeOf(text: string, known?: ReadonlySet<string>): Shape | null {
  const shape: Shape = {
    relations: [], runs: [], numbers: [], plus: 0, minus: 0, times: 0, over: 0, power: 0,
    index: 0, call: 0, group: 0, bars: 0, prime: 0, factorial: 0, root: 0
  };
  // x2, H2O, A4: letters come after numbers in math, never before them
  if (/[A-Za-z]\d/.test(text.replace(/\d+(\.\d+)?e[+-]?\d+/g, '1'))) return null;
  let at = 0;
  const take = (pattern: RegExp): string | null => {
    const found = pattern.exec(text.slice(at))?.[0];
    if (!found) return null;
    at += found.length;
    return found;
  };

  const relation = (): boolean => {
    if (!sum()) return false;
    for (;;) {
      const sign = take(RELATION);
      if (!sign) return true;
      shape.relations.push(sign);
      if (!sum()) return false;
    }
  };
  const sum = (): boolean => {
    take(/^[+\-−]/);
    if (!term()) return false;
    for (;;) {
      const sign = take(/^([+−]|-(?!>))/);
      if (!sign) return true;
      if (sign === '+') shape.plus++;
      else shape.minus++;
      if (!term()) return false;
    }
  };
  const term = (): boolean => {
    if (!factor()) return false;
    for (;;) {
      if (take(/^[*·×]/)) shape.times++;
      else if (take(/^\//)) shape.over++;
      else if (at >= text.length || !/^[\p{L}\d([√\uFFFC]/u.test(text[at])) return true;
      if (!factor()) return false;
    }
  };
  const list = (close: string): boolean => {
    do if (!relation()) return false;
    while (take(/^[,;]/));
    if (text[at] !== close) return false;
    at++;
    return true;
  };
  const factor = (): boolean => {
    const number = take(/^\d+(\.\d+)?(e[+-]?\d+(?![\w.]))?/);
    if (number) shape.numbers.push(number);
    else if (take(/^\uFFFC/)) shape.group++;
    else if (take(/^√/)) {
      shape.root++;
      return factor();
    } else if (take(/^\(/)) {
      const inside = at;
      if (!list(')')) return false;
      if (/[+\-*/^=<>]/.test(text.slice(inside, at))) shape.group++;
    } else if (take(/^\[/)) {
      if (!list(']')) return false;
    } else if (take(/^\|\|?/)) {
      shape.bars++;
      if (!sum() || !take(/^\|\|?/)) return false;
    } else {
      const run = take(/^[A-Za-zͰ-Ͽ]+/);
      const is = run && runOf(run, known);
      if (!run || !is) return false;
      shape.runs.push({ text: run, is });
      if (!script(is)) return false;
      if (is !== 'function' && is !== 'letter') return true;
      const open = text[at] === '(';
      if (is === 'function' && !open) return false;
      if (open) {
        shape.call++;
        at++;
        return list(')') && script(is);
      }
      return true;
    }
    return script(null);
  };
  /** Primes, an index, a power, a factorial. */
  const script = (after: Run | null): boolean => {
    const primes = take(/^['′]+/);
    if (primes) {
      if (after !== 'letter') return false;
      shape.prime++;
    }
    if (take(/^_/)) {
      if (after === null || after === 'pair' || after === 'mixed') return false;
      const index = take(/^(\{[^{}\s]+\}|\d+|[A-Za-z]+)/);
      if (!index || !isIndex(index, shape.runs.at(-1)!.text)) return false;
      shape.index++;
    }
    if (take(/^(\^|\*\*)/)) {
      shape.power++;
      take(/^[+\-−]/);
      if (take(/^\{/) ? !list('}') : !factor()) return false;
    }
    if (take(/^!(?!=)/)) shape.factorial++;
    take(/^[%°]/);
    return true;
  };

  return text !== '' && relation() && at === text.length ? shape : null;
}

/** `x_1`, `a_n`, `v_max`, but not `my_file` or `a_b`. */
function isIndex(index: string, base: string): boolean {
  if (/^(\{.+\}|\d+|[ijklmnptxyzNTX])$/.test(index)) return true;
  return index.length > 1 && index.length <= 5 && !WORD_LETTER.test(base) && base.length === 1;
}

// ——— one word ———

/** Letters that stand for numbers, never for words or units. */
const VARIABLE = /^[xyztnkpqruv]$/;

/** Whether a word can only be math. */
function isClear(shape: Shape, word: string): boolean {
  const { relations, runs, numbers } = shape;
  const letters = runs.filter((r) => r.is === 'letter');
  if (relations.length > 0) {
    // a function without its argument is a word again: max=10
    return runs.length > 0 || shape.plus + shape.minus + shape.times + shape.over + shape.power > 0;
  }
  if (shape.root > 0 || shape.bars > 0) return true;
  if (shape.power > 0) return true;
  if (shape.prime > 0) return shape.call > 0;
  if (shape.call > 0) return isCall(word);
  if (shape.index > 0) return true;
  if (shape.over > 0) return isFraction(shape, word);
  if (shape.group > 0 && runs.length > 0) return true;
  if (shape.times > 0) return runs.every((r) => r.is !== 'pair');
  if (shape.plus > 0) return runs.every((r) => r.is !== 'pair');
  if (shape.minus > 0) {
    // 2-3 days, s-a, x-ray, a 3-a, F-16
    if (numbers.length === 0 || runs.length === 0) return false;
    return letters.every((r) => VARIABLE.test(r.text) || r.text === 'm' || r.text === 'j') &&
      runs.every((r) => r.is !== 'pair');
  }
  // 2pi, but not 2x, 3D, H2O
  if (numbers.length > 0) return runs.some((r) => r.is === 'greek' || r.is === 'mixed') && !/^[A-Za-z]/.test(word);
  return runs.length === 1 && /^d([xyzt]|theta)$/.test(runs[0].text);
}

/** `f(x)`, `P(A)`, `sin(x)`, but not `point(s)`, `a(n)`, `s(he)`. */
function isCall(word: string): boolean {
  const calls = [...word.matchAll(/([A-Za-zͰ-Ͽ]+)['′]*(?:_\w+)?(?:\^\w+)?\(([^()]*)/g)];
  return calls.every(([, name, inside]) => {
    if (inside === '') return true;
    if (WORDS.has(inside.toLowerCase())) return false;
    if (name.length > 1 && isPlainFunction(name)) return inside !== 's' && inside !== 'e';
    if (name !== 'O' && WORD_LETTER.test(name)) return !/^[a-su-wyz]$/.test(inside);
    return true;
  });
}

/** `1/2`, `x/2`, `dy/dx`, but not `24/7`, `22/12`, `5/2020`, `km/h`, `and/or`. */
function isFraction({ over, numbers, runs, group, factorial, call }: Shape, word: string): boolean {
  if (runs.length === 0 && group === 0) {
    const whole = /^(\d+)\/(\d+)$/.exec(word);
    if (!whole) return over === 1 || !/^[\d/]+$/.test(word);
    const [a, b] = [Number(whole[1]), Number(whole[2])];
    if (/^0\d|\/0/.test(word) || a === b || b >= 1900) return false;
    if (word === '24/7' || word === '9/11') return false;
    // the 22nd of December, in either order
    return !((a > 12 && a <= 31 && b >= 10 && b <= 12) || (b > 12 && b <= 31 && a >= 10 && a <= 12));
  }
  if (group > 0 || factorial > 0 || call > 0) return true;
  if (runs.some((r) => r.is === 'pair')) return false;
  if (/^d(\^?2?[a-zA-Z]*)?\/d/.test(word)) return true;
  if (numbers.length > 0) return !/^\d+\/[aeiosl]$/.test(word) && !/^[A-Z]\/\d+$/.test(word) || /^1\/a$/.test(word);
  if (runs.some((r) => r.is === 'greek' || r.is === 'mixed')) return true;
  return over === 1 && word !== 'y/n' && runs.every((r) => VARIABLE.test(r.text));
}

function token(text: Text): Found | null {
  const { word, from, to } = text;
  if (word.includes(HOLE) || waits(text)) return null;
  const shape = shapeOf(word, text.known);
  if (!shape || !isClear(shape, word)) return null;
  return { from, to, put: [{ typed: word }] };
}

const UNFINISHED =
  /\b(sum|suma|sumei|product|produs|produsul|integral|integrala|integralei|limit|limita|lim)\b[^.;!?]{0,60}\b(from|de la|for|pentru|dupa|over|as|when|cand)\s*$/;

/** True for the bounds of a sum that is still being written: "suma de la n=1 …". */
function waits({ plain, from, word }: Text): boolean {
  const start = plain.slice(0, from);
  return /^[a-z](=|->).+/.test(word) && UNFINISHED.test(start);
}

// ——— with spaces around the signs ———

const SIGNS: Readonly<Record<string, string>> = {
  '=': '=',
  '<': '<',
  '>': '>',
  '<=': '\\le ',
  '>=': '\\ge ',
  '≤': '\\le ',
  '≥': '\\ge ',
  '!=': '\\ne ',
  '≠': '\\ne ',
  '≈': '\\approx ',
  '->': '\\to ',
  '→': '\\to ',
  '+': '+',
  '-': '-',
  '−': '-',
  '–': '-',
  '*': '\\cdot ',
  '·': '\\cdot '
};
const RELATES = /^(=|<|>|<=|>=|≤|≥|!=|≠|≈|->|→)$/;

type Operand = 'formula' | 'strong' | 'letter' | 'number';

/** What a word can be next to a sign. Null when it cannot be math. */
function operandOf(word: string, known?: ReadonlySet<string>): Operand | null {
  if (word === HOLE) return 'formula';
  if (/^[+\-−]?\d+(\.\d+)?$/.test(word)) return 'number';
  if (/^(oo|∞|-oo|-∞)$/.test(word)) return 'number';
  if (/^[A-Za-zͰ-Ͽ]$/.test(word)) return 'letter';
  const shape = shapeOf(word.replaceAll(HOLE, '(x+1)'), known);
  if (!shape) return null;
  return shape.runs.length === 1 && shape.runs[0].is === 'pair' && shape.power + shape.numbers.length === 0
    ? null
    : 'strong';
}

/** `x = 3`, `x^2 + 1`, `dx -> 0`, `x = 0 -> 3`: goes back as long as it is math. */
function chain(text: Text): Found | null {
  const { before, known, to } = text;
  if (waits(text)) return null;
  /** From right to left, operands and signs in turn. */
  const words: { from: number; to: number; is: Operand | 'sign'; text: string }[] = [];
  let end = to;
  let start = text.from;
  for (;;) {
    const word = before.slice(start, end);
    const wantsSign = words.length % 2 === 1;
    const is = wantsSign ? (word in SIGNS ? 'sign' : null) : operandOf(word, known);
    if (!is) break;
    words.push({ from: start, to: end, is, text: word });
    const gap = /\S+ +$/.exec(before.slice(0, start));
    if (!gap) break;
    end = start - (gap[0].length - gap[0].trimEnd().length);
    start = gap.index;
    // the bracket before "(x = 3" belongs to the sentence
    while (start < end - 1 && /["„“«(]/.test(before[start]) && closing(before, start, end) < 0) start++;
  }
  if (words.length % 2 === 0) words.pop();
  if (words.length < 3) return null;

  const signs = words.filter((w) => w.is === 'sign').map((w) => w.text);
  const operands = words.filter((w) => w.is !== 'sign');
  const relates = signs.some((s) => RELATES.test(s));
  if (!relates && !operands.some((o) => o.is === 'formula')) return null;
  const right = operands[0];
  // "x = 3 - a fost": a dash, and a word
  if (/^[-−–]$/.test(signs[0]) && WORD_LETTER.test(right.text)) return null;
  // 3 < 5 stays text, 2 + 2 = 4 does not
  if (operands.every((o) => o.is === 'number') && signs.length < 2) return null;
  if (relates && operands.every((o) => o.is === 'letter') && !signs.some((s) => /^(=|->|→)$/.test(s))) {
    if (!operands.every((o) => !WORD_LETTER.test(o.text))) return null;
  }

  const parts: Part[] = [];
  for (const { from, to: until, is, text: word } of [...words].reverse()) {
    if (is === 'sign') parts.push({ latex: SIGNS[word] });
    else parts.push(...text.parts(from, until));
  }
  return { from: words.at(-1)!.from, to, put: joined(parts) };
}

/** What was typed and has nothing but signs in between is read in one go. */
function joined(parts: readonly Part[]): Part[] {
  const out: Part[] = [];
  for (const part of parts) {
    const before = out.at(-1);
    const sign = 'latex' in part && Object.entries(SIGNS).find(([, latex]) => latex === part.latex);
    const typed = 'typed' in part ? part.typed : sign ? sign[0] : null;
    if (typed !== null && before && 'typed' in before) out[out.length - 1] = { typed: before.typed + typed };
    else out.push(typed !== null && !('latex' in part) ? { typed } : part);
  }
  return out;
}

const CHARACTERS: Readonly<Record<string, string>> = {
  '->': '→',
  '=>': '⇒',
  '<=>': '⇔',
  '>=': '≥',
  '<=': '≤',
  '!=': '≠'
};

/** A sign between words becomes the character that it was meant to be. */
function sign({ before }: Text): Found | null {
  const from = before.search(/\S+$/);
  const put = CHARACTERS[before.slice(from)];
  return put ? { from, to: before.length, put } : null;
}

// ——— in words ———

const INFINITY = /^([+-]|plus |minus )?(infinity|infinite|infin+it(ul)?|inf|oo|∞)$/;

/** A bound the way it is typed: `n`, `10`, `oo`, `2pi`. Null when it is not one. */
function bound(text: Text, from: number, to: number): string | null {
  const word = text.plain.slice(from, to);
  const infinite = INFINITY.exec(word);
  if (infinite) return /^(-|minus )/.test(infinite[1] ?? '') ? '-oo' : 'oo';
  const typed = text.before.slice(from, to);
  if (typed === HOLE) return flat(text.formulaAt(from));
  return operandOf(typed, text.known) && !/[=<>]/.test(typed) ? typed : null;
}

/** Simple LaTeX as it would be typed, for a bound that became a formula too early. */
function flat(latex: string): string | null {
  const typed = latex
    .replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, '($1)/($2)')
    .replace(/\\(left|right)/g, '')
    .replace(/\\(pi|infty|theta|alpha|beta)(?![a-z])/g, (_, name: string) => (name === 'infty' ? 'oo' : name))
    .replace(/_\{(\w)\}/g, '_$1')
    .trim();
  return /[\\{}]/.test(typed) ? null : typed;
}

/** The letters that a formula or a typed expression depends on. */
function variables(source: string): string[] {
  const letters = source
    .replace(/\\(operatorname|text|mathrm)\{[^{}]*\}/g, ' ')
    .replace(/_(\{[^{}]*\}|\w)/g, '')
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(/\b(sin|cos|tan|ln|log|exp|sqrt|pi)\b/g, ' ')
    .replace(/[A-Za-z](?=\\left\(|\()/g, ' ')
    .match(/[a-zA-Z]/g);
  return [...new Set(letters ?? [])].filter((c) => c !== 'e' && c !== 'd');
}

/** What an expression changes with: `x` if it is there, `t`, or the only letter in it. */
function mainVariable(source: string): string | null {
  const all = variables(source);
  return ['x', 't'].find((v) => all.includes(v)) ?? (all.length === 1 ? all[0] : null);
}

/** Letters that count: 1, 2, 3 … */
const COUNTS = /^[ijkmn]$/;

const source = (part: Part): string => ('typed' in part ? part.typed : part.latex);

/** The expression in a phrase: a formula, or a word that can be read as one, maybe squared. */
function body(text: Text, from: number, to: number): Part | null {
  const power = SQUARED.exec(text.plain.slice(from, to));
  if (power) {
    const base = body(text, from, from + power.index);
    return base && raised(base, { typed: power[1].includes('cub') ? '3' : '2' });
  }
  const [a, b] = core(text.before, from, to);
  const word = text.before.slice(a, b);
  if (word === HOLE) return { latex: text.formulaAt(a) };
  if (word.includes(HOLE) || WORD_LETTER.test(word)) return null;
  return operandOf(word, text.known) ? { typed: word } : null;
}

const SQUARED = / (squared|cubed|la patrat|la cub)$/;

/** "3x squared" is 3x^2, but the square of a whole formula needs brackets. */
function raised(base: Part, by: Part): Part | null {
  if ('typed' in base) return base.typed === 'd' ? null : { typed: `${base.typed}^{${source(by)}}` };
  const simple = /^(d?[a-zA-Z]|\d+|d?\\[a-z]+)$/.test(base.latex);
  return { latex: `${simple ? base.latex : `\\left(${base.latex}\\right)`}^{${source(by)}}` };
}

const THE = String.raw`(?:\bthe |\bunei |\b)`;
/** What a sum or a limit is about: "sum of …", "suma din …". */
const OF = String.raw`(?:of|din|lui|a lui|ale lui|de)`;
const FROM = String.raw`(?:from|de la)`;
const TO = String.raw`(?:to|up to|until|pana la|la|pana in)`;
const WORD = String.raw`(\S+(?: (?:squared|cubed|la patrat|la cub))?)`;
const GOAL = String.raw`((?:plus |minus )?\S+)`;
const GOES = String.raw`(?:->|→|goes to|tends to|approaches|tinde la|tinde catre|tinde spre|merge la|se apropie de|se duce la)`;

/** `d`, so that it is known where in the text each word was. */
const words = (...parts: string[]): RegExp => new RegExp(`${parts.join('')}$`, 'd');

const SUM = words(
  `${THE}(sum|suma|sumei|product|produsul|produs)(?: ${OF} ${WORD})?`,
  `(?:,? (?:for|over|pentru|dupa) ([a-z]))?,? (?:${FROM}|for|pentru) (?:([a-z]) ?(?:=|${FROM}) ?)?${WORD}`,
  ` ${TO} ${GOAL}`
);
const INTEGRAL = words(
  `${THE}(?:integral|integrala|integralei)(?: ${OF} ${WORD}(?: (d[a-z]))?)?,? ${FROM} ${GOAL} ${TO} ${GOAL}`
);
const INTEGRAL_OF = words(`${THE}(?:integral|integrala) ${OF} ${WORD}(?: (d[a-z]))?`);
const BOUNDS = words(`${HOLE},? ${FROM} (?:([a-z]) ?= ?)?${GOAL} ${TO} ${GOAL}`);
const LIMIT = words(
  `${THE}(?:limit|limita|limitei|lim)(?: ${OF} ${WORD})?,? (?:as|when|for|cand|pentru) ([a-z]) ?${GOES} ?${GOAL}`
);
const ROOT = words(
  `${THE}(?:(square|cube) root of|sqrt of|radical(?: de ordin(?:ul)? (\\d+))? din|`,
  `radacina (patrata |cubica )?(?:din|a lui|lui)) ${WORD}`
);
const DERIVATIVE = words(
  `${THE}(?:derivative of|derivata (?:lui|functiei|din|de la|a lui)) ${WORD}`
);
const POWER = words(String.raw`(?<!\S)(\S+ (?:squared|cubed|la patrat|la cub))`);
const TO_THE_POWER = words(
  String.raw`(?<!\S)(\S+) (?:la puterea|to the power of|to the power) (\S+)`
);

/** A match, and where in the text its groups are. */
class Match {
  constructor(
    readonly text: Text,
    readonly found: RegExpExecArray
  ) {}

  has(group: number): string | undefined {
    return this.found[group];
  }
  #at(group: number): [from: number, to: number] {
    return this.found.indices![group]!;
  }
  body(group: number): Part | null {
    return this.found[group] === undefined ? null : body(this.text, ...this.#at(group));
  }
  bound(group: number): string | null {
    return bound(this.text, ...this.#at(group));
  }
  /** The whole match becomes this. */
  put(...parts: Part[]): Found {
    return { from: this.found.index, to: this.text.to, put: parts };
  }
}

type Phrase = readonly [pattern: RegExp, read: (m: Match) => Found | null];

const PHRASES: readonly Phrase[] = [
  // "suma de la 0 la infinit", "sum of 1/n^2 from n=1 to 10"
  [
    SUM,
    (m) => {
      const inside = m.body(2);
      const [from, to] = [m.bound(5), m.bound(6)];
      if ((m.has(2) && !inside) || from === null || to === null) return null;
      // "suma de la 0 la infinit" does not say what counts, and something has to
      const used = inside ? variables(source(inside)).filter((v) => COUNTS.test(v)) : [];
      const guess = m.has(4) ?? m.has(3) ?? (used.length === 1 ? used[0] : 'n');
      const [name, start] = /^([a-zA-Z])=(.+)$/.exec(from)?.slice(1) ?? [guess, from];
      const sign = m.has(1)!.startsWith('prod') ? 'prod' : 'sum';
      return m.put({ typed: `${sign}_{${name}=${start}}^{${to}}` }, ...(inside ? [inside] : []));
    }
  ],
  // "integrala de la 0 la 8", "the integral of x^2 from 0 to 3"
  [
    INTEGRAL,
    (m) => {
      const inside = m.body(1);
      const [from, to] = [m.bound(3), m.bound(4)];
      if ((m.has(1) && !inside) || from === null || to === null) return null;
      const sign = { typed: `int_{${from}}^{${to}}` };
      if (!inside) return m.put(sign);
      const nudge = m.has(2) ?? missingNudge(inside);
      return m.put(sign, inside, ...(nudge ? [{ typed: nudge }] : []));
    }
  ],
  // "integral of x^2 dx"
  [
    INTEGRAL_OF,
    (m) => {
      const inside = m.body(1);
      const nudge = m.has(2);
      if (!inside || !(nudge || HAS_NUDGE.test(source(inside)))) return null;
      return m.put({ typed: 'int' }, inside, ...(nudge ? [{ typed: nudge }] : []));
    }
  ],
  // "∫ x^2 dx de la 0 la 3"
  [
    BOUNDS,
    (m) => {
      const [, sign, rest] = /^\\(int|sum|prod)(?![a-z_^])(.*)$/.exec(m.text.formulaAt(m.found.index)) ?? [];
      const [from, to] = [m.bound(2), m.bound(3)];
      if (!sign || from === null || to === null) return null;
      const name = sign === 'int' ? '' : `${m.has(1) ?? 'n'}=`;
      return m.put({ typed: `${sign}_{${name}${from}}^{${to}}` }, { latex: rest.trim() });
    }
  ],
  // "limit of sin(x)/x as x -> 0", "limita cand x tinde la 0"
  [
    LIMIT,
    (m) => {
      const inside = m.body(1);
      const to = m.bound(3);
      // "as x approaches a number"
      if ((m.has(1) && !inside) || to === null || WORD_LETTER.test(to)) return null;
      return m.put({ typed: `lim_{${m.has(2)}->${to}}` }, ...(inside ? [inside] : []));
    }
  ],
  // "square root of 2", "radical din 2"
  [
    ROOT,
    (m) => {
      const inside = m.body(4);
      if (!inside) return null;
      const cube = m.has(1) === 'cube' || m.has(3) === 'cubica ';
      const order = m.has(2) ?? (cube ? '3' : '2');
      return m.put({ latex: order === '2' ? '\\sqrt{' : `\\sqrt[${order}]{` }, inside, { latex: '}' });
    }
  ],
  // "the derivative of x^2", "derivata lui f(x)"
  [
    DERIVATIVE,
    (m) => {
      const inside = m.body(1);
      if (!inside) return null;
      const what = source(inside);
      // "the derivative of x" is only the beginning of something
      if (/^[a-zA-Z]$/.test(what)) return null;
      const by = mainVariable(what) ?? /\((?:\\left)?([a-z])(?:\\right)?\)/.exec(what)?.[1];
      if (!by) return null;
      const sum = /[^({[|^_][+-]/.test(what.replace(/\\(left|right)/g, ''));
      return m.put({ typed: `d/d${by}` }, ...(sum ? inBrackets(inside) : [inside]));
    }
  ],
  // "x squared", "2 la puterea 10"
  [
    POWER,
    (m) => {
      const power = m.body(1);
      return power && m.put(power);
    }
  ],
  [
    TO_THE_POWER,
    (m) => {
      const [base, by] = [m.body(1), m.body(2)];
      const power = base && by && raised(base, by);
      return power && m.put(power);
    }
  ]
];

const inBrackets = (part: Part): Part[] => [{ latex: '\\left(' }, part, { latex: '\\right)' }];

/** "suma de la 0 la infinit", "limit of sin(x)/x as x -> 0", "radical din 2" … */
function phrase(text: Text, key: string): Found | null {
  const said = text.plain.slice(0, text.to);
  for (const [pattern, read] of PHRASES) {
    const found = pattern.exec(said);
    if (found) return read(new Match(text, found));
  }
  return (key === '\n' ? opening(text) : null) ?? follows(text);
}

const HAS_NUDGE = /(?<![a-zA-Z\\])d(\\?[a-zA-Z])/;

/** The `dx` that "integral of x^2 from 0 to 3" does not mention. */
function missingNudge(part: Part): string | null {
  const by = HAS_NUDGE.test(source(part)) ? null : mainVariable(source(part));
  return by && `d${by}`;
}

/** A sum, integral or limit that still waits for what it is about. */
const OPEN =
  /\\(sum|prod|int|lim)(_(\{([^{}]|\{[^{}]*\})*\}|\w))?(\^(\{([^{}]|\{[^{}]*\})*\}|\\infty|\w))?\s*$/;
const NEEDS_NUDGE = /\\int(?!.*(?<![a-zA-Z\\])d(\\?[a-zA-Z]))/;

/** What comes after a sign that waits for it: "∑ of 1/n^2", "∫ t(8-t) dt". */
function follows(text: Text): Found | null {
  const { before, plain, from, to, word } = text;
  const lead = / (?:(?:of|din|lui|a lui|ale lui|de|pentru|for) )?$/.exec(plain.slice(0, from));
  const hole = lead ? lead.index - 1 : -1;
  if (before[hole] !== HOLE) return null;
  const formula = text.formulaAt(hole);
  const nudge = runOf(word) === 'nudge';
  if (!OPEN.test(formula)) {
    // x^2 dx
    const takes = nudge && lead![0] === ' ' && !/[=<>]|\\(to|le|ge|ne)(?![a-z])/.test(formula.replace(/^[^=]*=/, ''));
    if (!takes || (HAS_NUDGE.test(formula) && !NEEDS_NUDGE.test(formula) && !/d[a-z]$/.test(formula))) return null;
    return { from: hole, to, put: [{ latex: formula }, { typed: word }] };
  }
  if (WORD_LETTER.test(word) && lead![0] === ' ') return null;
  const inside = body(text, from, to);
  if (!inside) return null;
  return { from: hole, to, put: [{ latex: renamed(formula, inside) }, inside] };
}

/** "suma de la 0 la infinit din 1/k^2" counts with `k`, although nobody said so at first. */
function renamed(formula: string, inside: Part): string {
  const m = /^(\\(?:sum|prod)_\{)n(=.*)$/.exec(formula);
  const used = variables(source(inside));
  const counting = used.filter((v) => COUNTS.test(v));
  return m && !used.includes('n') && counting.length === 1 ? `${m[1]}${counting[0]}${m[2]}` : formula;
}

/** A line that is nothing but `sum x^2 dx`. */
function opening(text: Text): Found | null {
  const { plain, to } = text;
  const m = /^\s*(sum|suma|int|integral|integrala|prod|product) (\S+)(?: (d[a-z]))?$/d.exec(
    plain.slice(0, to)
  );
  if (!m) return null;
  const inside = body(text, ...m.indices![2]!);
  if (!inside || !(m[3] || HAS_NUDGE.test(source(inside)))) return null;
  const typed = m[1].startsWith('sum') ? 'sum' : m[1].startsWith('prod') ? 'prod' : 'int';
  const from = m.indices![1]![0];
  return { from, to, put: [{ typed }, inside, ...(m[3] ? [{ typed: m[3] }] : [])] };
}
