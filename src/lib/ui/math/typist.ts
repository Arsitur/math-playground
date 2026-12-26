import { COUNTING } from '../../math/ast';
import { Formula, type Atom, type BranchName, type Snapshot } from './formula';
import {
  isName,
  isPlainFunction,
  isSign,
  lettersOf,
  read,
  readLate,
  type Piece,
  type Vocabulary
} from './words';

/**
 * Turns keys into a formula the way people type.
 *
 * The rule of thumb: what you type tightly means what it means in plain text (`x^3/3`, `1/2+x`,
 * `x_1y`), except that a counting name may go on with + or − (`x_n+1`), and a space always lets go
 * of the script, fraction or root you are in.
 *
 * Only the places opened by typing are ever left without being asked. Once the person has put the
 * caret somewhere with the mouse or the arrows, whatever they type stays there.
 */

type Place =
  | 'top'
  | 'fence'
  | 'cell'
  | 'sub'
  | 'sup'
  /** Under and over a big sign, or under `\lim`. What is over a bar is `to` as well. */
  | 'from'
  | 'to'
  /** Under a bar that looks back: `x^2|_{x=3}`. */
  | 'at'
  /** Of a fraction. */
  | 'over'
  | 'under'
  | 'root'
  | 'index'
  | 'other';

/** What is about to be typed. */
type Next = 'letter' | 'open' | 'add' | 'times' | 'divide' | 'relation' | 'comma';

/** What the caret stands after, within its branch. */
interface Last {
  kind:
    | 'nothing'
    /** An operator, a relation, a function without its argument: something has to follow. */
    | 'open'
    | 'number'
    | 'word'
    /** Anything complete that is not made of letters: a power, a bracket, a fraction. */
    | 'closed';
  text: string;
}

/** Letters typed one after another, and how they are shown right now. */
interface Run {
  text: string;
  /** What is before them. */
  from: Atom;
  /** The last atom of what they became. */
  to: Atom;
  /** Null when they are shown as they were typed. */
  pieces: Piece[] | null;
  /** They were separated from what is before them by a typed space. */
  spaced: boolean;
}

const LETTER = /^\p{L}$/u;
const DIGIT = /^\d$/;

/** Other ways to write what is on the keys, from other layouts, phones and pasted text. */
const ALIASES: Readonly<Record<string, string>> = {
  '−': '-',
  '–': '-',
  '⋅': '*',
  '·': '*',
  '∙': '*',
  '÷': '/',
  '∕': '/',
  '：': ':',
  '（': '(',
  '）': ')',
  '“': '"',
  '”': '"',
  '„': '"',
  '’': "'",
  '′': "'",
  ' ': ' '
};

const RELATIONS: Readonly<Record<string, string>> = {
  '≤': '\\le',
  '≥': '\\ge',
  '≠': '\\ne',
  '≈': '\\approx',
  '→': '\\to',
  '↦': '\\mapsto',
  '∈': '\\in'
};

const SYMBOLS: Readonly<Record<string, string>> = {
  '∑': '\\sum',
  '∏': '\\prod',
  '∫': '\\int',
  '∂': '\\partial',
  '∇': '\\nabla',
  '∞': '\\infty',
  α: '\\alpha',
  β: '\\beta',
  γ: '\\gamma',
  δ: '\\delta',
  ε: '\\varepsilon',
  ζ: '\\zeta',
  η: '\\eta',
  θ: '\\theta',
  κ: '\\kappa',
  λ: '\\lambda',
  μ: '\\mu',
  ν: '\\nu',
  ξ: '\\xi',
  π: '\\pi',
  ρ: '\\rho',
  σ: '\\sigma',
  τ: '\\tau',
  φ: '\\varphi',
  χ: '\\chi',
  ψ: '\\psi',
  ω: '\\omega',
  Γ: '\\Gamma',
  Δ: '\\Delta',
  Θ: '\\Theta',
  Λ: '\\Lambda',
  Σ: '\\Sigma',
  Φ: '\\Phi',
  Ψ: '\\Psi',
  Ω: '\\Omega'
};

const POWERS = '⁰¹²³⁴⁵⁶⁷⁸⁹';

/** Signs that can still become another one with the next key. */
const PAIRS: Readonly<Record<string, string>> = {
  '<=': '\\le',
  '>=': '\\ge',
  '!=': '\\ne',
  '~~': '\\approx',
  '~=': '\\approx'
};

const DELIMITERS: Readonly<Record<string, string>> = { '(': '(', '[': '[', '{': '\\{', '|': '|' };
const CLOSERS: Readonly<Record<string, string>> = { ')': '(', ']': '[', '}': '{' };

export class Typist {
  /** The first atom of every branch that was opened by typing and is still being typed in. */
  readonly #typed = new Set<Atom>();
  /** Those among them that were opened with a brace, and only end with one. */
  readonly #braced = new Set<Atom>();
  #run: Run | null = null;
  /** A space was typed. It only shows if something follows that would otherwise run together. */
  #space = false;
  /** The key before this one, unless the caret was moved in between. */
  #before = '';
  /** Where the caret was left. If it is somewhere else, the person moved it. */
  #expected = -1;
  /** Places left because a number was over, in case `pi` follows, which belongs to it. */
  #number: Atom[] = [];
  /** A place whose brackets have just been dropped, in case a power follows, which needs them. */
  #group: Atom | null = null;

  constructor(
    readonly formula: Formula,
    /** Names defined on the board right now. */
    readonly known: () => ReadonlySet<string> | undefined = () => undefined,
    /** The ones of a single letter. */
    readonly letters: () => ReadonlySet<string> = () => new Set()
  ) {}

  /** Forgets how the formula was typed. For when it was changed or the caret was moved. */
  reset(): void {
    this.#typed.clear();
    this.#braced.clear();
    this.#run = null;
    this.#space = false;
    this.#before = '';
    this.#number = [];
    this.#group = null;
    this.#expected = this.formula.caret;
  }

  /** One character, as if typed on a keyboard. */
  press(char: string): void {
    const key = ALIASES[char] ?? char;
    if (this.formula.mode !== 'math') {
      this.#pressText(key);
      return;
    }
    this.#notice();
    const group = this.#group;
    const number = this.#number;
    this.#group = null;
    this.#number = [];

    if (LETTER.test(key) && !(key in SYMBOLS)) this.#letter(key, number);
    else if (DIGIT.test(key)) this.#digit(key);
    else this.#sign(key, group);

    this.#before = key;
    this.#expected = this.formula.caret;
  }

  /**
   * Backspace. Every press takes away something that can be seen, in the order it was typed.
   * False when there was nothing left to take away.
   */
  erase(): boolean {
    const { formula } = this;
    if (formula.mode !== 'math') {
      formula.command('deleteBackward');
      if (formula.mode === 'text' && formula.left.mode !== 'text') formula.mode = 'math';
      this.#expected = formula.caret;
      return true;
    }
    this.#notice();
    if (formula.selection && !this.#onPlaceholder()) {
      formula.command('deleteBackward');
      this.reset();
      return true;
    }
    if (formula.last === 0) return false;
    const typed = [...this.#typed];
    const braced = [...this.#braced];
    const done = this.#eraseOne();
    this.reset();
    for (const first of typed) if (this.#holds(first)) this.#typed.add(first);
    for (const first of braced) if (this.#typed.has(first)) this.#braced.add(first);
    return done;
  }

  /** The line is done: reads the last word, closes brackets, takes away scripts left empty. */
  finish(): void {
    const { formula } = this;
    if (formula.mode !== 'math') return;
    this.#notice();
    this.#endRun('end');
    while (this.#typed.has(formula.left.firstSibling) && !this.#isEmpty()) this.#leave();
    const visit = (atoms: readonly Atom[]): void => {
      for (const atom of [...atoms]) {
        if (atom.type === 'leftright' && (atom.rightDelim === '?' || atom.rightDelim === '.')) {
          atom.rightDelim = closerOf(atom.leftDelim);
          atom.isDirty = true;
        }
      }
    };
    visit(formula.root.children);
    this.#sweep();
    this.reset();
  }

  save(): Snapshot {
    return this.formula.save();
  }

  // ——— noticing what the person did in between ———

  #notice(): void {
    const { formula } = this;
    const { selection } = formula;
    const moved = formula.caret !== this.#expected || (selection && !this.#onPlaceholder());
    if (moved) this.reset();
  }

  #onPlaceholder(): boolean {
    const { selection, left } = this.formula;
    return selection !== null && selection[1] - selection[0] === 1 && left.type === 'placeholder';
  }

  /** True while the caret is in this branch or in something inside it. */
  #holds(first: Atom): boolean {
    let atom: Atom | undefined = this.formula.left;
    while (atom?.parent) {
      if (atom.firstSibling === first) return true;
      atom = atom.parent;
    }
    return false;
  }

  // ——— letters and digits ———

  #letter(key: string, number: Atom[]): void {
    const { formula } = this;
    const going = this.#going();
    let spaced = going?.spaced ?? false;
    if (!going) {
      this.#dotProduct();
      if (!COUNTING.has(key)) this.#releaseSign();
      const left = this.#settle('letter', key);
      if (left.length > 0) this.#number = left;
      if (this.#space && needsGap(this.#left())) {
        formula.insert('\\,');
        spaced = true;
      }
    }
    this.#space = false;
    this.#dropPlaceholder();

    const run: Run = going ?? this.#start(spaced);
    const text = run.text + key;
    const place = placeOf(formula.left);
    const vocabulary: Vocabulary = { known: this.known(), label: place === 'sub' };
    const pieces = read(text, vocabulary);
    if (pieces === null && run.pieces === null) {
      formula.insert(key);
      this.#run = { ...run, text, to: formula.left };
    } else {
      this.#show({ ...run, text, pieces });
    }
    if (going && number.length > 0) this.#number = number;
    if (this.#run) this.#rethink();
  }

  /** The run being typed, if the caret is still right after it. */
  #going(): Run | null {
    const { left } = this.formula;
    const run = this.#run;
    if (!run || this.#space || run.to !== left) return null;
    // w^Tx: a transpose, not a power, so the next letter is not part of it
    const first = left.firstSibling;
    const over = run.text === 'T' && this.#typed.has(first) && this.#isTranspose(first);
    return over && placeOf(left) === 'sup' ? null : run;
  }

  /** Starts a run, taking in letters that are already there. */
  #start(spaced: boolean): Run {
    const to = this.formula.left;
    let from = to;
    let text = '';
    while (!spaced && isLetter(from)) {
      text = from.value + text;
      from = from.leftSibling!;
    }
    return { text, from, to, pieces: null, spaced };
  }

  /** Replaces what the run looked like with what it is now read as. */
  #show(run: Run): void {
    const { formula } = this;
    const pieces = run.pieces ?? [{ text: run.text, latex: null }];
    let { from } = run;
    formula.remove(from, formula.left);
    const [head] = pieces;
    // operators bring their own space
    if (run.spaced && head.latex && !head.greek && from.type === 'spacing') {
      const before = from.leftSibling!;
      formula.remove(before, from);
      from = before;
    }
    const root = pieces.findIndex((p) => p.latex === '\\sqrt');
    const shown = root < 0 ? pieces : pieces.slice(0, root);
    if (shown.length > 0) formula.insert(latexOf(shown));
    if (root >= 0) {
      const inside = pieces.slice(root + 1);
      formula.insert(`\\sqrt{${latexOf(inside) || '\\placeholder{}'}}`);
      const body = formula.left.branch('body')!;
      this.#typed.add(body[0]);
      this.#enter(body[0]);
      this.#run = null;
      return;
    }
    this.#run = { ...run, from, to: formula.left, pieces: run.pieces };
  }

  /** Looks again at where a run belongs, now that one more of its letters is known. */
  #rethink(): void {
    const { formula } = this;
    const run = this.#run!;
    // a number and π are one number: int_0^2pi, 1/2pi
    if (run.text === 'pi' && run.pieces && this.#number.length > 0) {
      const back = this.#number[0];
      if (this.#exists(back)) {
        const pi = formula.left;
        formula.remove(run.from, pi);
        this.#enter(back);
        for (const first of this.#number) this.#typed.add(first);
        formula.insert('\\pi');
        this.#run = { ...run, from: formula.left.leftSibling!, to: formula.left };
      }
      this.#number = [];
      return;
    }
    if (run.text.length > 2) this.#number = [];

    const first = formula.left.firstSibling;
    if (!this.#typed.has(first) || this.#braced.has(first)) return;
    const place = placeOf(first);
    const before = run.from;
    // 2n is one exponent, but in x^2ln(x) the logarithm is not part of it
    if ((place === 'sub' || place === 'sup') && run.text.length === 2 && COUNTING.has(run.text[0])) {
      if (isDigit(before) && !this.#isBaseE(first)) this.#carryOut(before);
      else if (isPending(before)) this.#carryOut(before.leftSibling!);
      else return;
      const pieces = read(run.text, { known: this.known() });
      if (pieces) this.#show({ ...this.#run!, pieces });
      return;
    }
    // e^xdx: the nudge is not part of the exponent
    if (
      (place === 'sup' || place === 'to' || place === 'under') &&
      /^\p{L}d\p{L}$/u.test(run.text) &&
      !this.known()?.has(run.text) &&
      run.pieces === null
    ) {
      const letter = before.rightSibling!;
      this.#run = { ...run, text: run.text.slice(1), from: letter };
      this.#carryOut(letter);
    }
  }

  /**
   * `x_n+1` is one name, but `x_n+x_n` is a sum: a sign that was kept in a script goes back out
   * when what follows it is not another part of the index.
   */
  #releaseSign(): void {
    const { left } = this.formula;
    const first = left.firstSibling;
    const place = placeOf(left);
    if ((place !== 'sub' && place !== 'sup') || !isPending(left)) return;
    if (!this.#typed.has(first) || this.#braced.has(first)) return;
    this.#carryOut(left.leftSibling!);
  }

  /** Moves what is after `from` out of the place it was typed in. */
  #carryOut(from: Atom): void {
    const { formula } = this;
    const run = this.#run;
    const parent = from.parent!;
    const atoms: Atom[] = [];
    for (let atom = from.rightSibling; atom; atom = from.rightSibling) {
      parent.removeChild(atom);
      atoms.push(atom);
    }
    formula.after(from);
    this.#leave();
    this.#settle(isSignAtom(atoms[0]) ? 'add' : 'letter');
    const at = formula.left;
    at.parent!.addChildrenAfter(atoms, at);
    formula.after(atoms[atoms.length - 1]);
    if (run) this.#run = { ...run, from: isSignAtom(atoms[0]) ? atoms[0] : at, to: formula.left };
  }

  #digit(key: string): void {
    const { formula } = this;
    this.#endRun('digit');
    const last = this.#last();
    if (this.#space && last.kind === 'word') formula.insert('\\,');
    // [1 2; 3 4], the way it is written in other languages
    if (this.#space && last.kind === 'number' && this.#fence()?.leftDelim === '[') {
      this.#settle('comma');
      formula.insert(',');
    }
    this.#space = false;
    this.#dropPlaceholder();
    formula.insert(key);
  }

  // ——— everything else ———

  #sign(key: string, group: Atom | null): void {
    const { formula } = this;
    switch (key) {
      case ' ':
        this.#spaceBar();
        return;
      case '(':
      case '[':
      case '{':
        this.#endRun('open');
        this.#dotProduct();
        this.#releaseSign();
        this.#open(key);
        break;
      case ')':
      case ']':
      case '}':
        this.#endRun('close');
        this.#close(key);
        break;
      case '|':
        this.#endRun('open');
        this.#bar();
        break;
      case '+':
      case '-':
        this.#endRun('operator');
        this.#settle('add');
        this.#put(key);
        break;
      case '*':
        this.#star();
        break;
      case '/':
        this.#endRun('operator');
        this.#divide();
        break;
      case '^':
        this.#endRun('script');
        this.#lookBack();
        this.#power(group);
        break;
      case '_':
        this.#endRun('script');
        this.#lookBack();
        this.#index();
        break;
      case '=':
      case '<':
      case '>':
      case '~':
        this.#relation(key);
        break;
      case ',':
      case ';':
      case ':':
        this.#endRun('operator');
        this.#settle('comma', key);
        this.#put(key);
        break;
      case '.':
        this.#dot();
        break;
      case '!':
        this.#endRun('operator');
        if (group) this.#regroup(group);
        this.#put('!');
        break;
      case "'":
        this.#endRun('script');
        this.#prime(group);
        break;
      case '%':
        this.#endRun('operator');
        this.#put('\\%');
        break;
      case '°':
        this.#endRun('operator');
        this.#put('^{\\circ}');
        break;
      case '"':
        this.#endRun('operator');
        this.#space = false;
        formula.mode = 'text';
        break;
      case '\\':
        this.#endRun('operator');
        this.#space = false;
        formula.command('switchMode', 'latex', '', '\\');
        break;
      default:
        this.#other(key);
    }
    this.#space = false;
  }

  #other(key: string): void {
    this.#endRun('operator');
    const relation = RELATIONS[key];
    if (relation) {
      this.#settle('relation');
      this.#put(relation);
      return;
    }
    if (key === '×') {
      this.#settle('times');
      this.#put('\\times');
      return;
    }
    if (key === '√') {
      this.#settle('letter');
      this.#show({ ...this.#start(true), text: 'sqrt', pieces: [{ text: 'sqrt', latex: '\\sqrt' }] });
      return;
    }
    if (key === '…') {
      this.#put('\\ldots');
      return;
    }
    const power = POWERS.indexOf(key);
    if (power >= 0) {
      this.#power(null);
      this.formula.insert(String(power));
      return;
    }
    const symbol = SYMBOLS[key];
    if (symbol) {
      this.#settle('letter');
      this.#put(symbol);
      return;
    }
    this.#put(key in { $: 1, '#': 1, '&': 1 } ? `\\${key}` : key);
  }

  #put(latex: string): void {
    this.#dropPlaceholder();
    this.formula.insert(latex);
  }

  /** Typing words between quotes: letters stay letters and spaces are kept. */
  #pressText(key: string): void {
    const { formula } = this;
    if (formula.mode === 'text' && key === '"') {
      formula.mode = 'math';
      this.reset();
      return;
    }
    formula.command('typedText', key);
    this.#expected = formula.caret;
  }

  #spaceBar(): void {
    this.#endRun('space');
    const last = this.formula.left;
    if (last.value === '.' && this.#before === '.' && this.#space) {
      this.formula.remove(last.leftSibling!, last);
      this.#put('\\cdot');
    } else {
      this.#dotProduct();
    }
    let left = false;
    while (this.#mayLeave()) {
      this.#leave();
      left = true;
    }
    if (!left && !this.#typed.has(this.formula.left.firstSibling)) {
      const place = placeOf(this.formula.left);
      if (place !== 'top' && place !== 'fence' && place !== 'cell' && place !== 'other') this.#leave();
    }
    this.#space = true;
  }

  /** True when a space should let go of the place the caret is in: not in `1/sin x` or `e^-`. */
  #mayLeave(): boolean {
    const first = this.formula.left.firstSibling;
    if (!this.#typed.has(first) || this.#braced.has(first)) return false;
    const { kind } = this.#last();
    return kind !== 'nothing' && kind !== 'open';
  }

  /** `v.w`: a dot that is not part of a number multiplies. */
  #dotProduct(): void {
    const dot = this.formula.left;
    if (dot.value !== '.' || this.#before !== '.') return;
    const before = dot.leftSibling;
    if (!before || before.type === 'first' || isDigit(before) || before.value === '.') return;
    this.formula.remove(before, dot);
    this.formula.insert('\\cdot');
  }

  #dot(): void {
    const { formula } = this;
    this.#endRun('operator');
    const one = formula.left;
    const two = one.leftSibling;
    if (this.#before === '.' && one.value === '.' && two?.value === '.') {
      formula.remove(two.leftSibling!, one);
      this.#put('\\ldots');
      return;
    }
    const spaced = this.#space;
    this.#put('.');
    // kept for the space bar: in `v . w` the dot stands on its own
    this.#space = spaced;
    this.#before = '.';
    if (spaced) this.#expected = formula.caret;
  }

  #star(): void {
    const { formula } = this;
    this.#endRun('operator');
    if (this.#before === '*' && formula.left.command === '\\cdot') {
      formula.remove(formula.left.leftSibling!, formula.left);
      this.#power(null);
      return;
    }
    this.#settle('times');
    this.#put('\\cdot');
  }

  #relation(key: string): void {
    const { formula } = this;
    this.#endRun(key === '=' ? 'equals' : 'operator');
    const { left } = formula;
    const pair = PAIRS[this.#before + key];
    const arrow = key === '>' && this.#before === '-' && left.type !== 'first';
    if (arrow || pair) {
      const before = left.leftSibling!;
      formula.remove(before, left);
      const fence = before.type === 'first' ? before.parent : undefined;
      if (arrow && fence?.type === 'leftright' && fence.leftDelim === '|') {
        const outside = fence.leftSibling!;
        formula.remove(outside, fence);
        this.#put('\\mapsto');
        return;
      }
      this.#settle('relation');
      this.#put(pair ?? '\\to');
      return;
    }
    // == is how programmers ask whether two things are equal, and that is what = means here
    if (key === '=' && this.#before === '=' && left.value === '=') return;
    this.#settle('relation', key);
    this.#put(key === '~' ? '\\sim' : key);
  }

  // ——— words ———

  /** The letters are over. What comes next decides how some words are read. */
  #endRun(
    next: 'space' | 'digit' | 'open' | 'close' | 'operator' | 'script' | 'equals' | 'end'
  ): void {
    const run = this.#lastRun();
    if (next === 'equals') this.#asName(run);
    this.#run = null;
    if (!run || run.text === '') return;
    const place = placeOf(this.formula.left);
    const vocabulary: Vocabulary = { known: this.known(), label: place === 'sub' };
    const pieces = run.pieces ? null : readLate(run.text, before(run.from), vocabulary);
    if (pieces) {
      this.#show({ ...run, pieces, spaced: run.spaced && isSign(run.text) });
      this.#run = null;
    } else if (next === 'open' && !run.pieces && isPlainFunction(run.text) && !this.#isProduct(run.text)) {
      this.formula.remove(run.from, run.to);
      this.formula.insert(`\\operatorname{${run.text}}`);
    } else if (next === 'space' && !this.#mayLeave()) {
      // remembered in case an `=` follows: `max = 3`
      this.#run = run;
    }
  }

  /** `tr(2)` with a `t` and an `r` on the board. */
  #isProduct(text: string): boolean {
    const letters = this.letters();
    return text.length === 2 && [...text].every((letter) => letters.has(letter));
  }

  /** The run the caret is right after, also when a space was typed since. */
  #lastRun(): Run | null {
    const { left } = this.formula;
    if (this.#run) return this.#run.to === left ? this.#run : null;
    if (this.#space || !isLetter(left)) return null;
    return this.#start(false);
  }

  /** In `cost = 3` and `max = 3` the word is a name, whatever it looked like so far. */
  #asName(run: Run | null): void {
    const { formula } = this;
    const { left } = formula;
    if (placeOf(left) !== 'top') return;
    const starts = (atom: Atom): boolean =>
      atom.type === 'first' || atom.value === ',' || (atom.type === 'spacing' && starts(atom.leftSibling!));
    if (run?.pieces && !isName(run.pieces) && starts(run.from)) {
      this.#show({ ...run, pieces: null });
      return;
    }
    const letters = run ? undefined : lettersOf(left.command);
    const bare = !left.branch('subscript') && !left.branch('superscript');
    if (letters && bare && starts(left.leftSibling!)) {
      formula.remove(left.leftSibling!, left);
      formula.insert(letters);
    }
  }

  // ——— places ———

  #left(): Atom {
    const { left } = this.formula;
    return left.type === 'placeholder' ? left.leftSibling! : left;
  }

  #isEmpty(): boolean {
    const first = this.formula.left.firstSibling;
    return !first.rightSibling || first.rightSibling.type === 'placeholder';
  }

  #exists(first: Atom): boolean {
    let atom: Atom | undefined = first;
    while (atom?.parent) atom = atom.parent;
    return atom === this.formula.root;
  }

  #isTranspose(first: Atom): boolean {
    const base = first.parent!.leftSibling;
    if (first.rightSibling !== first.lastSibling || !base) return false;
    return base.type === 'leftright' || base.type === 'subsup' || (isLetter(base) && base.value !== 'e');
  }

  #isBaseE(first: Atom): boolean {
    const base = first.parent!.leftSibling;
    return base?.value === 'e' && !isLetter(base.leftSibling);
  }

  #last(): Last {
    let atom: Atom = this.#left();
    while (atom.type === 'spacing') atom = atom.leftSibling!;
    if (atom.type === 'first') return { kind: 'nothing', text: '' };
    if (isDigit(atom) || atom.value === '.') return { kind: 'number', text: this.#digitsTo(atom) };
    if (isLetter(atom)) {
      let text = '';
      while (isLetter(atom)) {
        text = atom.value + text;
        atom = atom.leftSibling!;
      }
      // 1e-3
      if (text === 'e' && isDigit(atom)) return { kind: 'open', text };
      return { kind: 'word', text };
    }
    if (atom.command === '\\infty') return { kind: 'number', text: 'oo' };
    if (atom.command === '\\pi' && isDigit(atom.leftSibling)) return { kind: 'number', text: 'pi' };
    if (isOpen(atom)) return { kind: 'open', text: '' };
    return { kind: 'closed', text: '' };
  }

  #digitsTo(atom: Atom): string {
    let text = '';
    for (let a = atom; isDigit(a) || a.value === '.'; a = a.leftSibling!) text = a.value + text;
    return text;
  }

  /** Leaves every place that is complete, given what comes next. Returns those that were left. */
  #settle(next: Next, key = ''): Atom[] {
    const left: Atom[] = [];
    while (this.#isOver(next, key)) {
      left.push(this.formula.left.firstSibling);
      this.#leave();
    }
    return left;
  }

  /** Whether the place the caret is in ends here, because of what is typed next. */
  #isOver(next: Next, key: string): boolean {
    const { left } = this.formula;
    const first = left.firstSibling;
    if (!this.#typed.has(first) || this.#braced.has(first) || left.rightSibling) return false;
    const place = placeOf(left);
    if (place === 'from' || place === 'over' || place === 'index') return false;
    const last = this.#last();
    if (last.kind === 'nothing') return false;
    if (next === 'relation' || next === 'comma') return place !== 'at' || !this.#saysMore(last, key);
    if (last.kind === 'open') return false;
    switch (next) {
      case 'letter':
        return this.#endsBeforeLetter(place, last, first, key);
      case 'open':
        if (place === 'root') return false;
        if (place === 'under') return last.kind !== 'word' || /^d\p{L}/u.test(last.text);
        return place === 'sub' || last.kind !== 'word' || !this.#isCallable(last.text);
      case 'add':
        if (place === 'to') return last.kind !== 'word';
        if (place === 'under' || place === 'root') return true;
        return !(last.kind === 'word' && COUNTING.has(last.text));
      case 'times':
        return true;
      case 'divide':
        if (place === 'to' || place === 'at') return false;
        return !(place === 'sup' && last.kind === 'number' && this.#isUnit(first));
    }
  }

  /** Under a bar an `x` still gets its value, and after `x=1` another name may follow. */
  #saysMore({ kind }: Last, key: string): boolean {
    const left = this.#left();
    let hasEquals = false;
    for (let a = left; a.type !== 'first' && a.value !== ','; a = a.leftSibling!) {
      if (a.value === '=') hasEquals = true;
    }
    if (key === ',') return hasEquals;
    return key === '=' && !hasEquals && kind !== 'number' && left.type !== 'leftright';
  }

  /** A letter after a complete number, power or bracket starts something new. */
  #endsBeforeLetter(place: Place, last: Last, first: Atom, key: string): boolean {
    if (place === 'root') return false;
    if (last.kind === 'word') return place === 'sup' && last.text === 'T' && this.#isTranspose(first);
    // x^2n and a_2n are read as one, and e^2t too
    const whole = COUNTING.has(key) || (place === 'sup' && this.#isBaseE(first));
    return !(last.kind === 'number' && (place === 'sup' || place === 'sub') && whole);
  }

  /** `x^1/2` and `x^-1/2` can only mean a fraction in the exponent. */
  #isUnit(first: Atom): boolean {
    const one = first.rightSibling!;
    const digit = one.value === '-' || one.value === '−' ? one.rightSibling : one;
    return digit?.value === '1' && !digit.rightSibling;
  }

  #isCallable(text: string): boolean {
    return /^[fgh]$/.test(text) || isPlainFunction(text) || (this.known()?.has(text) ?? false);
  }

  #enter(first: Atom): void {
    const { formula } = this;
    const last = first.lastSibling;
    if (last.type === 'placeholder') {
      formula.after(last);
      formula.select(formula.caret - 1, formula.caret);
    } else {
      formula.after(last);
    }
  }

  /** Steps out of the place the caret is in, to the right. */
  #leave(): void {
    const { formula } = this;
    const { left } = formula;
    const first = left.firstSibling;
    const owner = left.parent!;
    const place = placeOf(left);
    this.#typed.delete(first);
    this.#braced.delete(first);
    if (place === 'over') {
      const below = owner.branch('below')![0];
      this.#typed.add(below);
      this.#enter(below);
      return;
    }
    const empty = !first.rightSibling || first.rightSibling.type === 'placeholder';
    if (empty && isScript(place)) {
      this.#dropBranch(owner, left.parentBranch as BranchName);
      return;
    }
    formula.after(owner);
  }

  /** Removes an empty script, and the caret goes back to what it was a script of. */
  #dropBranch(owner: Atom, branch: BranchName): void {
    const { formula } = this;
    const base = owner.leftSibling!;
    owner.removeBranch(branch);
    const other = branch === 'subscript' ? 'superscript' : 'subscript';
    if (owner.type === 'subsup' && !owner.branch(other)) {
      owner.parent!.removeChild(owner);
      formula.after(base);
    } else {
      formula.after(owner);
    }
  }

  #dropPlaceholder(): void {
    if (!this.#onPlaceholder()) return;
    const { left } = this.formula;
    this.formula.remove(left.leftSibling!, left);
  }

  /** Takes away the scripts that nothing was written in. */
  #sweep(): void {
    const { formula } = this;
    const { left } = formula;
    const atoms = [...formula.root.children];
    let gone = false;
    for (const atom of atoms) {
      for (const branch of ['subscript', 'superscript'] as const) {
        const inside = atom.branch(branch);
        if (!inside || inside.length > 1) continue;
        gone ||= inside[0] === left;
        this.#dropBranch(atom, branch);
      }
    }
    if (gone || !this.#exists(left)) formula.caret = formula.last;
    else formula.after(left);
  }

  // ——— brackets ———

  /** The bracket the caret is in, looking through scripts, fractions and bars that look back. */
  #fence(): Atom | undefined {
    let atom: Atom | undefined = this.formula.left.parent;
    while (atom && (atom.type !== 'leftright' || isBar(atom))) {
      atom = atom.type === 'array' ? undefined : atom.parent;
    }
    return atom;
  }

  #open(key: string): void {
    const { formula } = this;
    if (formula.selection && !this.#onPlaceholder()) {
      const [from, to] = formula.selection;
      const latex = formula.latexOf(from, to);
      const close = closerOf(DELIMITERS[key]);
      formula.insert(`\\left${DELIMITERS[key]}${latex}\\right${close}`);
      return;
    }
    this.#settle('open');
    const { left } = formula;
    const first = left.firstSibling;
    const place = placeOf(left);
    if (key === '{' && this.#typed.has(first) && this.#isEmpty() && place !== 'root') {
      this.#braced.add(first);
      return;
    }
    this.#dropPlaceholder();
    const at = formula.left;
    // what is already there may be what the bracket is for
    const rest: Atom[] = [];
    for (let atom = at.rightSibling; atom; atom = at.rightSibling) {
      if (rest.length === 0 && isOpen(atom)) break;
      at.parent!.removeChild(atom);
      rest.push(atom);
    }
    formula.insert(`\\left${DELIMITERS[key]}\\right?`);
    const fence = formula.left;
    const start = fence.branch('body')![0];
    if (rest.length > 0) fence.addChildrenAfter(rest, start);
    formula.after(start);
  }

  #close(key: string): void {
    const { formula } = this;
    // up through scripts and fractions, to the bracket this one closes
    let atom: Atom = formula.left;
    while (atom.parent) {
      const first = atom.firstSibling;
      const owner = atom.parent;
      if (key === '}' && this.#braced.has(first)) {
        this.#enter(first);
        this.#leave();
        return;
      }
      if (owner.type === 'leftright' && this.#fits(owner, key)) {
        formula.after(atom);
        this.#closeFence(owner, key);
        return;
      }
      if (owner.type === 'array') break;
      atom = owner;
    }
    this.#closeAnyway(key);
  }

  #fits(fence: Atom, key: string): boolean {
    if (isBar(fence)) return false;
    const curly = fence.leftDelim === '\\{' || fence.leftDelim === '\\lbrace';
    return key === '}' ? curly : !curly && fence.leftDelim !== '|' && !isDouble(fence);
  }

  /** Ends a bracket at the caret. What was after it moves out. */
  #closeFence(fence: Atom, key: string): void {
    const { formula } = this;
    const { left } = formula;
    const rest: Atom[] = [];
    for (let atom = left.rightSibling; atom; atom = left.rightSibling) {
      fence.removeChild(atom);
      rest.push(atom);
    }
    if (rest.length > 0) fence.parent!.addChildrenAfter(rest, fence);
    if (rest.length > 0 || fence.rightDelim === '?' || fence.rightDelim === '.') {
      fence.rightDelim = key === '}' ? '\\}' : isDouble(fence) ? fence.leftDelim : key;
      fence.isDirty = true;
    }
    formula.after(fence);
    if (rest.length === 0) this.#dropGroup(fence);
  }

  /**
   * Brackets typed only to hold an exponent, a denominator or what is under a root together have
   * done their work once they are closed.
   */
  #dropGroup(fence: Atom): void {
    const { formula } = this;
    const first = fence.firstSibling;
    if (!this.#typed.has(first) || fence.leftDelim !== '(' || fence.rightDelim !== ')') return;
    if (fence.leftSibling !== first || fence.rightSibling) return;
    const place = placeOf(fence);
    const inside = fence.branch('body')!;
    if (inside.length === 1) return;
    // under a bar, (1, 2) is a point
    if (place === 'at' && !inside.some((atom) => atom.value === '=')) return;
    formula.unwrap(fence, 'body');
    this.#enter(first);
    this.#leave();
    if (place === 'under' || place === 'sup') this.#group = first;
  }

  /** Puts the brackets back, because what comes next applies to all that was in them. */
  #regroup(first: Atom): void {
    const { formula } = this;
    if (!this.#exists(first)) return;
    this.#typed.add(first);
    this.#enter(first);
    const latex = formula.latexBetween(first, formula.left);
    formula.remove(first, formula.left);
    formula.insert(`\\left(${latex}\\right)`);
  }

  /** A closing bracket without an opening one: takes everything since the last sign. */
  #closeAnyway(key: string): void {
    const { formula } = this;
    this.#settle('comma');
    const to = formula.left;
    let from = to;
    while (from.type !== 'first' && from.type !== 'mrel' && from.type !== 'mpunct') from = from.leftSibling!;
    if (from === to) return;
    const latex = formula.latexBetween(from, to);
    formula.remove(from, to);
    formula.insert(`\\left${DELIMITERS[CLOSERS[key]]}${latex}\\right${key === '}' ? '\\}' : key}`);
  }

  #bar(): void {
    const { formula } = this;
    const { left } = formula;
    if (this.#before === '|') {
      const around = left.parent;
      // ||v||: the second one of a pair
      if (left.type === 'leftright' && isDouble(left)) return;
      if (around?.type === 'leftright' && around.leftDelim === '|' && !left.rightSibling) {
        if (left.type === 'first') {
          around.leftDelim = '\\Vert';
          around.isDirty = true;
          return;
        }
      }
    }
    const inner = this.#fence();
    if (inner && (inner.leftDelim === '|' || isDouble(inner)) && !this.#opens()) {
      let atom: Atom = left;
      while (atom.parent !== inner) atom = atom.parent!;
      if (atom.type !== 'first') {
        formula.after(atom);
        this.#closeFence(inner, isDouble(inner) ? inner.leftDelim! : '|');
        return;
      }
    }
    this.#open('|');
  }

  /**
   * `x^2|_3`: a bar that gets something under it was never meant to open. It stands after the
   * product before it, the way it is read when it is typed as text.
   */
  #lookBack(): void {
    const { formula } = this;
    const { left } = formula;
    const fence = left.parent!;
    if (this.#before !== '|' || left.type !== 'first' || fence.leftDelim !== '|') return;
    const before = fence.leftSibling!;
    if (before.type === 'first' || isOpen(before)) return;
    formula.unwrap(fence, 'body');
    formula.after(before);
    while (this.#typed.has(formula.left.firstSibling)) this.#leave();
    const to = formula.left;
    let from = to;
    while (from.type !== 'first' && !isBetweenTerms(from)) from = from.leftSibling!;
    const latex = formula.latexBetween(from, to);
    formula.remove(from, to);
    formula.insert(`\\left.${latex}\\right|`);
  }

  /** After `+` or `(` a bar can only open, never close. */
  #opens(): boolean {
    const { kind } = this.#last();
    return kind === 'open' || kind === 'nothing';
  }

  // ——— scripts, fractions, primes ———

  #power(group: Atom | null): void {
    const { formula } = this;
    if (group) {
      this.#regroup(group);
      this.#script('superscript');
      return;
    }
    const { left } = formula;
    const first = left.firstSibling;
    const place = placeOf(left);
    const owner = left.parent!;
    const may = this.#typed.has(first) && !this.#braced.has(first) && !this.#isEmpty();
    // from the lower bound to the upper one, and from x_1 to its power
    const isDone = place === 'sub' || place === 'at' || (place === 'from' && hasUpper(owner));
    if (may && isDone) this.#leave();
    this.#script('superscript');
  }

  #index(): void {
    const { formula } = this;
    const { left } = formula;
    const first = left.firstSibling;
    const place = placeOf(left);
    const owner = left.parent!;
    const may = this.#typed.has(first) && !this.#braced.has(first) && !this.#isEmpty();
    // m_1m_2: a counting name that gets a subscript of its own was not counting
    if (may && place === 'sub' && isCounting(left) && isDigit(left.leftSibling)) {
      this.#run = this.#start(false);
      this.#carryOut(left.leftSibling!);
      this.#run = null;
    }
    const free = !owner.branch('subscript');
    if (may && free && (place === 'to' || (place === 'sup' && this.#last().kind === 'number'))) {
      this.#leave();
    }
    this.#script('subscript');
  }

  /** Opens a script on what the caret stands after. */
  #script(branch: 'subscript' | 'superscript'): void {
    const { formula } = this;
    let left = this.#left();
    const taken = left.branch(branch);
    if (left.type === 'genfrac' || (left.type === 'subsup' && taken && taken.length > 1)) {
      this.#wrap(left);
      left = formula.left;
    }
    const next = left.rightSibling;
    const owner = left.subsupPlacement !== undefined ? left : next?.type === 'subsup' ? next : null;
    if (owner) {
      owner.createBranch(branch);
      const first = owner.branch(branch)![0];
      this.#typed.add(first);
      this.#enter(first);
      return;
    }
    formula.insert(branch === 'subscript' ? '_{}' : '^{}');
    const first = formula.left.branch(branch)![0];
    this.#typed.add(first);
    this.#enter(first);
  }

  /** Brackets around a power or a fraction that is about to get a power of its own. */
  #wrap(atom: Atom): void {
    const { formula } = this;
    const from = atom.type === 'subsup' ? atom.leftSibling!.leftSibling! : atom.leftSibling!;
    const latex = formula.latexBetween(from, atom);
    formula.remove(from, atom);
    formula.insert(`\\left(${latex}\\right)`);
  }

  #prime(group: Atom | null): void {
    const { formula } = this;
    if (group) this.#regroup(group);
    const { left } = formula;
    const first = left.firstSibling;
    if (placeOf(left) === 'sub' && this.#typed.has(first) && !this.#isEmpty()) this.#leave();
    const at = formula.left;
    const primes = at.type === 'subsup' ? at.branch('superscript') : undefined;
    if (primes && primes.length > 1 && primes.slice(1).every((a) => a.command === '\\prime')) {
      this.#enter(primes[0]);
    } else {
      this.#script('superscript');
    }
    formula.insert('\\prime');
    this.#leave();
  }

  #divide(): void {
    const { formula } = this;
    let above: string;
    if (formula.selection && !this.#onPlaceholder()) {
      const [from, to] = formula.selection;
      above = formula.latexOf(from, to);
    } else {
      this.#settle('divide');
      this.#dropPlaceholder();
      // between a letter and its power, the fraction is of both
      const script = formula.left.rightSibling;
      if (script?.type === 'subsup') formula.after(script);
      const to = formula.left;
      const from = this.#space ? to : startOfTerm(to);
      const only = from.rightSibling === to && to.type === 'leftright' && to.leftDelim === '(';
      above = only
        ? formula.latexBetween(to.branch('body')![0], to.branch('body')!.at(-1)!)
        : formula.latexBetween(from, to);
      if (from !== to) formula.remove(from, to);
      else above = '';
    }
    // in front of an x, `1/` makes 1/x
    const at = formula.left;
    const end = endOfFactor(at);
    const below = end === at ? '' : formula.latexBetween(at, end);
    if (below) formula.remove(at, end);
    formula.insert(`\\frac{${above || '\\placeholder{}'}}{${below || '\\placeholder{}'}}`);
    const place = formula.left.branch(above ? 'below' : 'above')![0];
    this.#typed.add(place);
    if (below && above) formula.after(place);
    else this.#enter(place);
  }

  // ——— backspace ———

  #eraseOne(): boolean {
    const { formula } = this;
    const { left } = formula;
    if (left.type === 'placeholder' || left.type === 'first') return this.#eraseEdge();

    // letters that became a word go one at a time, symbols go whole
    const run = this.#lastRun();
    const letters = lettersOf(left.command) ?? (left.type === 'mop' ? spelled(left) : undefined);
    const bare = !left.branch('subscript') && !left.branch('superscript');
    if (letters && bare) {
      const from = left.leftSibling!;
      formula.remove(from, left);
      formula.insert(letters.slice(0, -1));
      return true;
    }
    const letter = run?.to === left && left.command.length === 1;
    switch (letter ? 'mord' : left.type) {
      case 'subsup':
      case 'extensible-symbol':
      case 'operator':
      case 'mop': {
        const branch = left.branch('superscript') ?? left.branch('subscript');
        if (!branch) break;
        return this.#eraseInside(branch[0]);
      }
      case 'genfrac':
        return this.#eraseInside(left.branch('below')![0]);
      case 'surd':
        return this.#eraseInside(left.branch('body')![0]);
      case 'leftright':
        if (isBar(left)) {
          const before = left.leftSibling!;
          const last = left.branch('body')!.at(-1)!;
          formula.unwrap(left, 'body');
          formula.after(last.type === 'first' ? before : last);
          return true;
        }
        // opens it again
        left.rightDelim = '?';
        left.isDirty = true;
        formula.after(left.branch('body')!.at(-1)!);
        return true;
      case 'array':
        formula.command('deleteBackward');
        return true;
    }
    formula.remove(left.leftSibling!, left);
    // a thin space without anything after it cannot be seen
    if (formula.left.type === 'spacing') formula.remove(formula.left.leftSibling!, formula.left);
    if (left.command === '\\prime' && this.#isEmpty()) {
      this.#dropBranch(formula.left.parent!, 'superscript');
    }
    this.#boxIfEmpty();
    return true;
  }

  #eraseInside(first: Atom): boolean {
    const { formula } = this;
    this.#typed.add(first);
    this.#enter(first);
    if (first.rightSibling?.type === 'placeholder' || !first.rightSibling) return this.#eraseEdge();
    formula.after(first.lastSibling);
    return this.#eraseOne();
  }

  /** At the beginning of a branch: lets go of the structure around it. */
  #eraseEdge(): boolean {
    const { formula } = this;
    const { left } = formula;
    const owner = left.parent!;
    const place = placeOf(left);
    const before = owner.leftSibling;
    if (isBar(owner) && place === 'fence') {
      // nothing can be seen there: the bar stands at the other end
      formula.after(before!);
      return this.#eraseOne();
    }
    switch (place) {
      case 'top':
        return formula.last > 0 && !left.rightSibling;
      case 'sub':
      case 'sup':
      case 'from':
      case 'to':
      case 'at': {
        const branch = left.parentBranch as BranchName;
        if (this.#isEmpty()) {
          this.#dropBranch(owner, branch);
          return true;
        }
        const inside = owner.removeBranch(branch);
        const other = owner.branch('subscript') ?? owner.branch('superscript');
        const at = owner.type === 'subsup' && !other ? before! : owner;
        if (at === before) owner.parent!.removeChild(owner);
        at.parent!.addChildrenAfter(inside, at);
        formula.after(at);
        return true;
      }
      case 'under': {
        const above = owner.branch('above')!;
        const last = above.at(-1)!;
        const kept = last.type === 'first' || last.type === 'placeholder' ? before! : last;
        formula.unwrap(owner, 'above', 'below');
        formula.after(kept);
        return true;
      }
      case 'over':
      case 'root':
      case 'fence':
        formula.unwrap(owner, ...(place === 'over' ? (['above', 'below'] as const) : (['body'] as const)));
        formula.after(before!);
        return true;
      default:
        formula.command('deleteBackward');
        return true;
    }
  }

  /** Fractions and roots show a box where something is missing. */
  #boxIfEmpty(): void {
    const { formula } = this;
    const { left } = formula;
    const place = placeOf(left);
    if (left.type !== 'first' || left.rightSibling) return;
    if (place !== 'over' && place !== 'under' && place !== 'root') return;
    formula.insert('\\placeholder{}');
    this.#enter(left);
  }
}

// ——— small questions about atoms ———

export function placeOf(atom: Atom): Place {
  const owner = atom.parent!;
  switch (atom.parentBranch) {
    case 'subscript':
      return isBig(owner) ? 'from' : isUnderBar(owner) ? 'at' : 'sub';
    case 'superscript':
      return isBig(owner) || isUpperEnd(owner) ? 'to' : 'sup';
    case 'above':
      return owner.type === 'genfrac' ? 'over' : 'index';
    case 'below':
      return owner.type === 'genfrac' ? 'under' : 'other';
    case 'body':
      if (!owner.parent) return 'top';
      if (owner.type === 'leftright') return 'fence';
      return owner.type === 'surd' ? 'root' : 'other';
    default:
      return 'cell';
  }
}

const isScript = (place: Place): boolean => /^(sub|sup|from|to|at)$/.test(place);

/** What ends the product before a bar: a sum, a relation, a comma. */
const isBetweenTerms = (atom: Atom): boolean =>
  /^(mrel|mpunct|mopen)$/.test(atom.type) || isSignAtom(atom) || /^\\(pm|mp|land|lor)$/.test(atom.command);

const isBig = (atom: Atom): boolean =>
  atom.type === 'extensible-symbol' || atom.subsupPlacement === 'over-under';

/** `\sum` and `\int` have an upper bound; `\lim` and `\max` do not. */
const hasUpper = (atom: Atom): boolean => atom.type === 'extensible-symbol';

const isLetter = (atom: Atom | undefined): boolean =>
  atom?.type === 'mord' && LETTER.test(atom.value ?? '') && atom.command === atom.value;

const isDigit = (atom: Atom | undefined): boolean =>
  atom?.type === 'mord' && DIGIT.test(atom.value ?? '');

const isCounting = (atom: Atom | undefined): boolean =>
  isLetter(atom) && COUNTING.has(atom!.value!) && !isLetter(atom!.leftSibling);

const isSignAtom = (atom: Atom | undefined): boolean => /^[+\-−]$/.test(atom?.value ?? '');

/** The sign in `x_n+`: whether it belongs to the index depends on what comes next. */
const isPending = (atom: Atom | undefined): boolean =>
  isSignAtom(atom) && isCounting(atom!.leftSibling);

/** `\left. … \right|`: what stands before the bar, and the bar. */
const isBar = (atom: Atom | undefined): boolean =>
  atom?.type === 'leftright' && atom.leftDelim === '.' && atom.rightDelim === '|';

/** Whether these scripts belong to a bar, and say from where to where. */
const isUnderBar = (scripts: Atom): boolean =>
  scripts.type === 'subsup' && isBar(scripts.leftSibling);

/** The upper end of `[F]_0^3`, which looks like a power of a list. */
const isUpperEnd = (scripts: Atom): boolean =>
  isUnderBar(scripts) ||
  (scripts.type === 'subsup' &&
    scripts.leftSibling!.type === 'leftright' &&
    /^(\[|\\lbrack)$/.test(scripts.leftSibling!.leftDelim ?? '') &&
    scripts.branch('subscript') !== undefined);

const isDouble = (fence: Atom): boolean =>
  fence.leftDelim === '\\Vert' || fence.leftDelim === '\\lVert' || fence.leftDelim === '\\|';

/** Something has to follow this: an operator, a relation, a function without its argument. */
function isOpen(atom: Atom): boolean {
  if (/^(mbin|mrel|mopen|mpunct|extensible-symbol)$/.test(atom.type)) return true;
  if (atom.type === 'operator' || atom.type === 'mop') return true;
  if (isDerivative(atom)) return true;
  // a minus with nothing before it is not a binary operator
  return isSignAtom(atom);
}

const isDerivative = (atom: Atom): boolean => atom.command === '\\partial' || atom.command === '\\nabla';

function before(from: Atom): 'nothing' | 'value' | 'number' {
  let atom = from;
  while (atom.type === 'spacing') atom = atom.leftSibling!;
  if (isDigit(atom)) return 'number';
  return atom.type === 'first' || isOpen(atom) ? 'nothing' : 'value';
}

/** True when a name typed after this, with a space, would run into it. */
const needsGap = (atom: Atom): boolean =>
  isLetter(atom) || atom.type === 'subsup' || atom.type === 'leftright' || atom.type === 'surd';

const RIGHT: Readonly<Record<string, string>> = {
  '(': ')',
  '[': ']',
  '\\lbrack': ']',
  '\\{': '\\}',
  '\\lbrace': '\\}',
  '|': '|'
};
const closerOf = (delimiter: string | undefined): string =>
  RIGHT[delimiter ?? '('] ?? delimiter ?? ')';

/** The letters of `\operatorname{…}`. */
const spelled = (atom: Atom): string | undefined =>
  atom.branch('body')
    ?.slice(1)
    .map((a) => a.value ?? '')
    .join('');

function latexOf(pieces: readonly Piece[]): string {
  let latex = '';
  for (const { text, latex: symbol } of pieces) {
    const next = symbol ?? text;
    latex += /\\[a-zA-Z]+$/.test(latex) && /^[a-zA-Z]/.test(next) ? ` ${next}` : next;
  }
  return latex;
}

/**
 * Goes back over the product that ends at `to` and returns what is before it: `2x`, `sin(x)`,
 * `f(x)`, `x^3`. Signs, typed spaces and functions without brackets end it.
 */
function startOfTerm(to: Atom): Atom {
  let atom = to;
  while (atom.type !== 'first') {
    const next = atom.rightSibling;
    const isCall = atom !== to && atom.isFunction === true && next?.type === 'leftright';
    if (atom.type === 'spacing') break;
    if (isOpen(atom) && !isCall && !isDerivative(atom)) break;
    if (atom.type === 'genfrac' && atom !== to) break;
    atom = atom.leftSibling!;
  }
  return atom;
}

/** The last atom of the one factor that follows: a number, a word, a bracket, with its scripts. */
function endOfFactor(from: Atom): Atom {
  const next = from.rightSibling;
  if (!next || isOpen(next) || next.type === 'spacing') return from;
  let end = next;
  const alike = isDigit(next) ? isDigit : isLetter(next) ? isLetter : () => false;
  while (alike(end.rightSibling)) end = end.rightSibling!;
  if (end.rightSibling?.type === 'subsup') end = end.rightSibling;
  return end;
}
