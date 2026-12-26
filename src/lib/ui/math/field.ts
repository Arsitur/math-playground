import { MathfieldElement } from 'mathlive';
import './field.css';
import { Formula, type Snapshot } from './formula';
import { layOut } from './keyboard';
import { touch } from './touch.svelte';
import { Typist } from './typist';

/** Which way the person left a field: past its ends with the arrows, with Tab, or with Escape. */
export type Exit = 'left' | 'right' | 'up' | 'down' | 'next' | 'previous' | 'escape';

/** Where the caret should be: an end, everything selected, or the nearest place to a point. */
export type Caret = 'start' | 'end' | 'all' | { readonly x: number; readonly y: number };

export interface FieldEvents {
  /** The formula changed, by the person. */
  change?(latex: string): void;
  /** Enter, and whether the caret stands before everything that is there. */
  enter?(atStart: boolean): void;
  /**
   * The person wants out. The caret stays where it is until something else takes it; `x` is where
   * it is on the screen, so that going up and down keeps to a column.
   */
  exit?(way: Exit, x: number): void;
  /** Ctrl+A when everything is selected already. */
  selectMore?(): void;
  /** Backspace in an empty field. */
  deleteEmpty?(): void;
  /** Several lines were pasted; the first one is in the field already. */
  lines?(rest: string[]): void;
  /** When given, undo is up to the owner. The field undoes its own typing otherwise. */
  undo?(): void;
  redo?(): void;
  focus?(): void;
  blur?(): void;
}

export interface FieldOptions extends FieldEvents {
  latex: string;
  /** What a screen reader calls it. */
  label: string;
  /** Set like a formula on a line of its own. Otherwise it stays within a line of text. */
  display?: boolean;
  /** Names defined on the board right now. */
  known?: () => ReadonlySet<string> | undefined;
  /** The ones of a single letter. */
  letters?: () => ReadonlySet<string>;
  /** Reads pasted text that is not LaTeX. Null when it cannot. */
  fromText?: (text: string) => string | null;
}

interface Moment {
  latex: string;
  state: Snapshot;
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/** What a dead key (`^` on many layouts) puts on the next letter, written out. */
const ACCENTS: Readonly<Record<string, string>> = {
  '\u0302': '^',
  '\u0303': '~',
  '\u0301': "'",
  '\u0300': '`',
  '\u0308': '"'
};

/** Changes closer together than this undo together, unless a word turned into a sign. */
const BURST = 700;
const REMEMBER = 200;

const KEEP = /^(move(To(Previous|Next)(Char|Word)|To(Group|Mathfield)(Start|End)|Up|Down)|extend|delete|selectAll)/;

/** The one with the caret, which the keys on the screen write in. */
let current: Field | undefined;
/** Somebody typed on real keys, so the ones on the screen would only be in the way. */
let hardware = false;
let hiding: ReturnType<typeof setTimeout> | undefined;
let ready = false;

/** Things that MathLive keeps once for the whole page. */
function setUp(): void {
  if (ready) return;
  ready = true;
  // the fonts come with the page, and nothing here should make a sound
  MathfieldElement.fontsDirectory = null;
  MathfieldElement.soundsDirectory = null;
  MathfieldElement.plonkSound = null;
  MathfieldElement.keypressSound = null;
  // without this the loudspeaker is opened for every key, only to find nothing to play
  MathfieldElement.playSound = async () => {};
  // otherwise 1e5 turns into 1×10^5 a second after it was typed
  MathfieldElement.scientificNotationTemplate = null;
}

/** One line of math being written. Everything typed goes through a `Typist`. */
export class Field {
  readonly element: MathfieldElement;
  readonly #options: FieldOptions;
  readonly #formula: Formula;
  readonly #typist: Typist;
  readonly #sink: HTMLElement;
  readonly #off = new AbortController();
  /** What the owner knows. */
  #latex: string;
  /** The same formula in MathLive's words. Only when this changes has the person changed it. */
  #own: string;
  #back: Moment[] = [];
  #forward: Moment[] = [];
  #at = 0;
  /**
   * The formula before a key that MathLive handles, until it is known what that key did. For
   * `\alpha` that takes until the whole command is there.
   */
  #pending: Moment | null = null;
  #composing = false;
  #dead = false;

  constructor(host: HTMLElement, options: FieldOptions) {
    setUp();
    this.#options = options;
    const field = new MathfieldElement();
    this.element = field;
    field.setAttribute('aria-label', options.label);
    if (options.display === false) field.defaultMode = 'inline-math';
    // everything below has to be in place before the first key, so nothing waits for `mount`
    host.append(field);
    field.menuItems = [];
    field.inlineShortcuts = {};
    field.keybindings = field.keybindings.filter(
      ({ command, ifMode }) => ifMode === 'latex' || (typeof command === 'string' && KEEP.test(command))
    );
    field.popoverPolicy = 'off';
    field.environmentPopoverPolicy = 'off';
    field.mathVirtualKeyboardPolicy = 'manual';
    field.smartMode = false;
    field.smartFence = true;
    field.smartSuperscript = false;
    field.removeExtraneousParentheses = false;
    field.mathModeSpace = '';
    field.onScrollIntoView = () => {};

    this.#formula = new Formula(field);
    this.#typist = new Typist(this.#formula, options.known, options.letters);
    this.#sink = field.shadowRoot!.querySelector<HTMLElement>('[part=keyboard-sink]')!;
    this.#latex = options.latex;
    this.#formula.set(options.latex);
    this.#own = this.#formula.latex;
    this.#typist.reset();
    this.#listen();
    this.#formula.draw();
  }

  get latex(): string {
    return this.#latex;
  }
  /**
   * Shows another formula, without telling anyone. When it is one that was here a moment ago
   * (undo), the caret goes back to where it was then.
   */
  set latex(latex: string) {
    if (latex === this.#latex) return;
    const known = [...this.#back, ...this.#forward].findLast((m) => m.latex === latex);
    this.#latex = latex;
    if (known) this.#formula.restore(known.state);
    else this.#formula.set(latex);
    this.#own = this.#formula.latex;
    this.#pending = null;
    this.#typist.reset();
    this.#formula.draw();
  }

  get hasFocus(): boolean {
    return this.element.shadowRoot?.activeElement === this.#sink;
  }

  /**
   * Puts the caret in the field. MathLive's own `focus` only takes effect after 60 ms, and keys
   * typed in the meantime are lost; giving it to the element that listens to them loses none.
   */
  focus(at?: Caret): void {
    if (!this.hasFocus) this.#sink.focus({ preventScroll: true });
    if (at !== undefined) this.place(at);
    else this.#formula.draw();
  }

  place(at: Caret): void {
    const formula = this.#formula;
    if (at === 'start') formula.caret = 0;
    else if (at === 'end') formula.caret = formula.last;
    else if (at === 'all') formula.select(0, formula.last);
    else {
      formula.draw();
      const offset = this.element.getOffsetFromPoint(at.x, at.y);
      if (offset >= 0) formula.caret = offset;
    }
    this.#typist.reset();
    formula.draw();
  }

  /** Where the caret is on the screen. */
  get caretBox(): DOMRect {
    const caret = this.element.shadowRoot?.querySelector('[class*=caret]');
    return (caret ?? this.element).getBoundingClientRect();
  }

  /** Puts in a formula that was copied from somewhere, or text that is read like typing. */
  insert(source: string, isLatex = false): void {
    this.#edit(() => this.#insert(source, isLatex));
  }

  /** Types this, as if it came from the keyboard. */
  type(text: string): void {
    this.#edit(() => {
      for (const char of text) this.#typist.press(char);
    });
  }

  /** One key by name: a character, or `Backspace`, `ArrowLeft`, `Enter` … */
  key(key: string): void {
    if (key === 'Backspace') this.#erase();
    else if (key === 'Enter') this.#enter();
    else if (key === 'ArrowLeft') this.#formula.command('moveToPreviousChar');
    else if (key === 'ArrowRight') this.#formula.command('moveToNextChar');
    else if (key === 'ArrowUp') this.#formula.command('moveUp');
    else if (key === 'ArrowDown') this.#formula.command('moveDown');
    else if (key === 'Delete') this.#edit(() => this.#formula.command('deleteForward'));
    else if (key === 'Escape') this.#exit('escape');
    else if (key === 'Tab') this.#exit('next');
    else this.type(key);
  }

  /** Reads the last word and closes what is still open. */
  finish(): void {
    this.#edit(() => this.#typist.finish());
  }

  destroy(): void {
    if (this.hasFocus) hideKeyboard();
    if (current === this) current = undefined;
    this.#off.abort();
    this.element.remove();
  }

  // ——— changing ———

  #edit(work: () => void): void {
    this.#look();
    const before = this.#now();
    work();
    this.#changed(before);
  }

  #now(): Moment {
    return { latex: this.#latex, state: this.#formula.save() };
  }

  /** Lets MathLive have a key, and looks afterwards whether it changed anything. */
  #letThrough(): void {
    this.#look();
    this.#pending ??= this.#now();
    setTimeout(() => this.#look());
  }

  #look(): void {
    const before = this.#pending;
    if (!before || this.#off.signal.aborted || this.#formula.mode === 'latex') return;
    this.#pending = null;
    this.#changed(before);
  }

  /** Records what an edit did and tells the owner. */
  #changed(before: Moment): void {
    this.#formula.draw();
    const latex = this.#formula.latex;
    if (latex === this.#own) return;
    this.#own = latex;
    const now = performance.now();
    // a word turning into a sign can be undone on its own, to get the word back
    const turned = commands(latex) > commands(before.latex);
    if (now - this.#at > BURST || turned || this.#back.length === 0) this.#back.push(before);
    if (this.#back.length > REMEMBER) this.#back.shift();
    this.#at = now;
    this.#forward = [];
    this.#latex = latex;
    this.#options.change?.(latex);
  }

  #undo(): void {
    this.#look();
    if (this.#options.undo) return this.#options.undo();
    this.#travel(this.#back, this.#forward);
  }
  #redo(): void {
    this.#look();
    if (this.#options.redo) return this.#options.redo();
    this.#travel(this.#forward, this.#back);
  }
  #travel(from: Moment[], to: Moment[]): void {
    const moment = from.pop();
    if (!moment) return;
    to.push({ latex: this.#latex, state: this.#formula.save() });
    this.#formula.restore(moment.state);
    this.#typist.reset();
    this.#formula.draw();
    this.#at = 0;
    this.#latex = moment.latex;
    this.#own = this.#formula.latex;
    this.#options.change?.(moment.latex);
  }

  #erase(): void {
    if (this.#formula.last === 0) {
      this.#options.deleteEmpty?.();
      return;
    }
    this.#edit(() => this.#typist.erase());
  }

  #enter(): void {
    const atStart = this.#formula.caret === 0 && this.#formula.last > 0;
    this.finish();
    this.#options.enter?.(atStart);
  }

  #dollar(): void {
    if (this.#options.display !== false) return;
    this.finish();
    this.#exit('right');
  }

  #exit(way: Exit): void {
    if (way === 'escape' || way === 'next' || way === 'previous') this.finish();
    this.#options.exit?.(way, this.caretBox.left);
  }

  // ——— listening ———

  #listen(): void {
    const field = this.element;
    const { signal } = this.#off;
    const first = { capture: true, signal };
    // on the way down, so that MathLive never sees the keys that are handled here
    field.addEventListener('keydown', (e) => this.#keydown(e), first);
    field.addEventListener('compositionstart', () => (this.#composing = true), first);
    field.addEventListener('compositionend', (e) => this.#compositionend(e), first);
    field.addEventListener('beforeinput', (e) => this.#beforeinput(e), first);
    field.addEventListener('paste', (e) => this.#paste(e), first);
    field.addEventListener('copy', (e) => this.#copy(e), first);
    field.addEventListener('cut', (e) => this.#cut(e), first);
    field.addEventListener('pointerdown', (e) => this.#pointerdown(e), first);
    field.addEventListener('move-out', (e) => this.#moveout(e), { signal });
    field.addEventListener('contextmenu', (e) => e.stopImmediatePropagation(), first);
    // whatever else MathLive changed by itself, such as with a drag and drop
    field.addEventListener('input', () => this.#look(), { signal });
    this.#sink.addEventListener('focus', () => this.#focused(), { signal });
    this.#sink.addEventListener('blur', () => this.#blurred(), { signal });
  }

  #keydown(e: KeyboardEvent): void {
    if (e.isTrusted && e.code) {
      if (!hardware) hideKeyboard();
      hardware = true;
    }
    if (e.key === 'Dead') {
      this.#dead = true;
      e.stopImmediatePropagation();
      return;
    }
    if (e.isComposing || this.#composing || e.key === 'Process') return;
    const dead = this.#dead;
    this.#dead = false;
    // Alt+letter types a letter on a Mac, and opens a menu elsewhere
    const third = e.getModifierState('AltGraph') || (isMac && e.altKey);
    const command = (e.ctrlKey || e.metaKey) && !third;
    const types = [...e.key].length === 1 && !command && (!e.altKey || third);
    if (types && dead) {
      // what the two keys make together comes as text
      this.#dead = true;
      e.stopImmediatePropagation();
      return;
    }
    if (command && this.#command(e)) return handled(e);
    if (this.#formula.mode === 'latex') {
      // a space ends a command, like it does in a file; Escape takes it back
      const way = { ' ': 'accept', Escape: 'reject' }[e.key];
      if (way && !command) {
        handled(e);
        this.#formula.command('complete', way);
        this.#look();
        return;
      }
    } else {
      if (types) {
        handled(e);
        // the dollar that ends a formula in a sentence, for those who write LaTeX
        if (e.key === '$') this.#dollar();
        else this.#edit(() => this.#typist.press(e.key));
        return;
      }
      if (!command && !e.altKey && this.#named(e)) return handled(e);
    }
    this.#letThrough();
  }

  #command(e: KeyboardEvent): boolean {
    const key = e.key.toLowerCase();
    if (key === 'z' && !e.shiftKey) this.#undo();
    else if (key === 'y' || (key === 'z' && e.shiftKey)) this.#redo();
    else if (key === 'a' && this.#options.selectMore && this.#allSelected()) {
      this.#options.selectMore();
    } else return false;
    return true;
  }

  #named(e: KeyboardEvent): boolean {
    switch (e.key) {
      case 'Enter':
        this.#enter();
        return true;
      case 'Tab':
        if (!this.#nextBox(e.shiftKey)) this.#exit(e.shiftKey ? 'previous' : 'next');
        return true;
      case 'Escape':
        this.#exit('escape');
        return true;
      case 'Backspace':
        this.#erase();
        return true;
    }
    return false;
  }

  #allSelected(): boolean {
    const { selection, last } = this.#formula;
    return last === 0 || (selection !== null && selection[0] === 0 && selection[1] === last);
  }

  /** Tab goes to the next empty box, if there is one. */
  #nextBox(back: boolean): boolean {
    const boxes = this.#formula.boxes();
    if (boxes.length === 0) return false;
    const at = this.#formula.caret;
    const next = back ? boxes.findLast((b) => b < at) : boxes.find((b) => b > at);
    if (next === undefined) return false;
    this.#formula.select(next - 1, next);
    this.#typist.reset();
    this.#formula.draw();
    return true;
  }

  #compositionend(e: CompositionEvent): void {
    this.#composing = false;
    e.stopImmediatePropagation();
    this.#sink.textContent = '';
    if (e.data) this.#text(e.data);
  }

  /** Text that comes without a key of its own: dead keys, dictation, emoji panels. */
  #beforeinput(e: InputEvent): void {
    if (this.#composing || this.#formula.mode === 'latex') return;
    if (e.inputType !== 'insertText' && e.inputType !== 'insertReplacementText') return;
    if (!e.data) return;
    handled(e);
    this.#text(e.data);
  }

  #text(text: string): void {
    // `^` and then `a` comes as `â`, which is not what x^a means
    const plain = this.#dead
      ? text.normalize('NFD').replace(/(.)([\u0300-\u036f])/gu, (all, base: string, mark: string) =>
          mark in ACCENTS ? ACCENTS[mark] + base : all
        )
      : text;
    this.#dead = false;
    this.type(plain);
  }

  #copy(e: ClipboardEvent): void {
    const { selection } = this.#formula;
    if (!e.clipboardData) return;
    handled(e);
    const latex = selection ? this.#formula.latexOf(selection[0], selection[1]) : this.#latex;
    e.clipboardData.setData('text/plain', latex);
    e.clipboardData.setData('application/x-latex', latex);
  }

  #cut(e: ClipboardEvent): void {
    this.#copy(e);
    if (this.#formula.selection) this.#edit(() => this.#typist.erase());
  }

  #paste(e: ClipboardEvent): void {
    const data = e.clipboardData;
    if (!data) return;
    handled(e);
    const latex = data.getData('application/x-latex');
    const text = latex || data.getData('text/plain');
    const [line = '', ...rest] = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    this.insert(line, latex !== '');
    if (rest.length > 0) this.#options.lines?.(rest);
  }

  #insert(source: string, isLatex: boolean): void {
    const inner = /^(\$\$?|\\\(|\\\[)\s*([\s\S]*?)\s*(\$\$?|\\\)|\\\])$/.exec(source);
    const text = inner ? inner[2] : source;
    if (isLatex || inner || /\\[a-zA-Z{]|[_^]\{/.test(text)) {
      this.#formula.insert(text);
      this.#typist.reset();
      return;
    }
    const latex = this.#options.fromText?.(text);
    if (latex) {
      this.#formula.insert(latex);
      this.#typist.reset();
      return;
    }
    for (const char of text) this.#typist.press(char);
  }

  #pointerdown(e: PointerEvent): void {
    if (e.button !== 0) return;
    this.#look();
    if (!this.hasFocus) this.#sink.focus({ preventScroll: true });
    if (touch.isLast) showKeyboard();
  }

  #moveout(e: Event): void {
    const { direction } = (e as CustomEvent<{ direction: string }>).detail;
    e.preventDefault();
    const ways: Record<string, Exit> = {
      forward: 'right',
      backward: 'left',
      upward: 'up',
      downward: 'down'
    };
    this.#exit(ways[direction] ?? 'right');
  }

  #focused(): void {
    current = this;
    if (touch.isLast) showKeyboard();
    this.#options.focus?.();
  }

  #blurred(): void {
    // the browser window lost focus, not the field
    if (!document.hasFocus()) return;
    if (current === this) current = undefined;
    hideKeyboard();
    this.#options.blur?.();
  }
}

/**
 * Shows the keys for fingers. Whether there is a real keyboard cannot be asked, only noticed: the
 * field never calls up the keyboard of the system, so a key that arrives comes from a real one.
 */
function showKeyboard(): void {
  clearTimeout(hiding);
  if (hardware) return;
  layOut(window.mathVirtualKeyboard, (key) => current?.key(key));
  window.mathVirtualKeyboard.show({ animate: true });
}

/** Not at once: from one line to the next the keys stay where they are. */
function hideKeyboard(): void {
  clearTimeout(hiding);
  hiding = setTimeout(() => {
    if (window.mathVirtualKeyboard.visible) window.mathVirtualKeyboard.hide({ animate: true });
  }, 50);
}

/** How much of the screen the keys cover, from below, in CSS pixels. */
export const keysHeight = (): number => window.mathVirtualKeyboard.boundingRect.height;

function handled(e: Event): void {
  e.preventDefault();
  e.stopImmediatePropagation();
}

const commands = (latex: string): number => latex.match(/\\[a-zA-Z]+/g)?.length ?? 0;
