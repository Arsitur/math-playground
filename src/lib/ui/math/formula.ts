import type { MathfieldElement } from 'mathlive';

/**
 * A narrow, typed door into MathLive's editing model. MathLive keeps these members to itself, but
 * nothing public says where in a formula the caret stands, and typing that feels right depends on
 * exactly that. Everything that relies on them is in this file, written against MathLive 0.111.
 */

export type BranchName = 'body' | 'above' | 'below' | 'superscript' | 'subscript';
export type Branch = BranchName | readonly [row: number, col: number];

/**
 * One glyph or one structure. The caret stands *after* an atom; every branch starts with an atom
 * of type `first`, so that there is something to stand after at the very beginning.
 */
export interface Atom {
  readonly type: string;
  readonly mode: string;
  readonly command: string;
  value?: string;
  parent?: Atom;
  parentBranch?: Branch;
  readonly leftSibling?: Atom;
  readonly rightSibling?: Atom;
  readonly firstSibling: Atom;
  readonly lastSibling: Atom;
  readonly isFunction?: boolean;
  /** Set on `\sum`, `\lim`, `\sin` …: scripts belong to the atom itself, not to one after it. */
  readonly subsupPlacement?: string;
  leftDelim?: string;
  rightDelim?: string;
  /** Of brackets: `mleft...mright` leaves no gap before them. */
  variant?: string;
  style: { color?: string };
  readonly children: readonly Atom[];
  isDirty: boolean;
  branch(name: BranchName): Atom[] | undefined;
  createBranch(name: BranchName): Atom[];
  removeBranch(name: BranchName): Atom[];
  removeChild(child: Atom): void;
  addChildrenAfter(children: readonly Atom[], after: Atom): Atom;
}

/** Opaque: a formula together with the caret in it. */
export interface Snapshot {
  readonly content: unknown;
  readonly selection: unknown;
  readonly mode: string;
}

interface Model {
  mode: string;
  silenceNotifications: boolean;
  position: number;
  readonly anchor: number;
  readonly lastOffset: number;
  readonly selectionIsCollapsed: boolean;
  readonly root: Atom;
  at(offset: number): Atom;
  offsetOf(atom: Atom): number;
  setSelection(from: number, to: number): boolean;
  getValue(from: number, to: number, format: string): string;
  getState(): Snapshot;
  setState(state: Snapshot, options?: { silenceNotifications?: boolean }): void;
}

type Command = Parameters<MathfieldElement['executeCommand']>[0];

interface Inner {
  readonly model: Model;
  dirty: boolean;
  scrollIntoView(): void;
  stopRecording(): void;
  switchMode(mode: string): void;
}

const inner = (field: MathfieldElement): Inner =>
  (field as unknown as { _mathfield: Inner })._mathfield;

/** The formula in a field, and the few things that can be done to it. */
export class Formula {
  constructor(readonly field: MathfieldElement) {
    inner(field).stopRecording();
  }

  get #model(): Model {
    return inner(this.field).model;
  }

  get mode(): string {
    return this.#model.mode;
  }
  set mode(mode: string) {
    inner(this.field).switchMode(mode);
  }

  // ——— where things are ———

  /** What the caret stands after. */
  get left(): Atom {
    return this.#model.at(this.#model.position);
  }
  get root(): Atom {
    return this.#model.root;
  }
  get caret(): number {
    return this.#model.position;
  }
  set caret(offset: number) {
    this.#quietly(() => (this.#model.position = offset));
  }
  get last(): number {
    return this.#model.lastOffset;
  }
  /** Stands the caret right after this atom. */
  after(atom: Atom): void {
    this.caret = this.#model.offsetOf(atom);
  }

  /** What is selected, as offsets, or null when there is only a caret. */
  get selection(): readonly [from: number, to: number] | null {
    const { anchor, position, selectionIsCollapsed } = this.#model;
    if (selectionIsCollapsed) return null;
    return anchor < position ? [anchor, position] : [position, anchor];
  }
  select(from: number, to: number): void {
    this.#quietly(() => this.#model.setSelection(from, to));
  }

  // ——— reading ———

  /** The whole formula, without the colours put on while editing. */
  get latex(): string {
    return plain(this.field.getValue('latex-unstyled'));
  }
  /** The part of a branch after `from` up to and including `to`. */
  latexBetween(from: Atom, to: Atom): string {
    const model = this.#model;
    return this.latexOf(model.offsetOf(from), model.offsetOf(to));
  }
  latexOf(from: number, to: number): string {
    return plain(this.#model.getValue(from, to, 'latex-unstyled'));
  }

  /** Where the empty boxes are, in the order the arrows visit them. */
  boxes(): number[] {
    const model = this.#model;
    const found: number[] = [];
    for (let i = 1; i <= model.lastOffset; i++) if (model.at(i).type === 'placeholder') found.push(i);
    return found;
  }

  save(): Snapshot {
    return this.#model.getState();
  }
  restore(state: Snapshot): void {
    this.#quietly(() => this.#model.setState(state, { silenceNotifications: true }));
  }

  // ——— changing ———

  set(latex: string): void {
    this.#quietly(() =>
      this.field.setValue(latex, { silenceNotifications: true, selectionMode: 'after' })
    );
    this.caret = this.last;
  }

  /**
   * Puts LaTeX where the caret is, replacing what is selected. The caret ends up after it or, with
   * `inside`, on the first empty box in it.
   */
  insert(latex: string, inside = false): void {
    this.#quietly(() =>
      this.field.insert(latex, {
        format: 'latex',
        insertionMode: 'replaceSelection',
        selectionMode: inside ? 'placeholder' : 'after',
        silenceNotifications: true,
        // otherwise what is typed after a coloured name takes its colour
        style: undefined
      })
    );
  }

  /** Removes everything in a branch after `from` up to and including `to`. */
  remove(from: Atom, to: Atom): void {
    const parent = from.parent;
    if (!parent) return;
    let atom = to;
    while (atom !== from && atom.type !== 'first') {
      const before = atom.leftSibling!;
      parent.removeChild(atom);
      atom = before;
    }
    this.after(from);
  }

  /** Lets go of a structure and leaves what was in the given branches in its place. */
  unwrap(atom: Atom, ...branches: BranchName[]): void {
    const parent = atom.parent!;
    const before = atom.leftSibling!;
    const inside = branches.flatMap((name) => (atom.branch(name) ? atom.removeBranch(name) : []));
    parent.removeChild(atom);
    parent.addChildrenAfter(
      inside.filter((a) => a.type !== 'placeholder'),
      before
    );
  }

  /** Runs one of MathLive's own commands: moving, selecting, deleting. */
  command(name: string, ...args: string[]): void {
    this.field.executeCommand([name, ...args] as unknown as Command);
  }

  /** Draws now instead of on the next frame, so that a key and its glyph share one. */
  draw(): void {
    this.field.toggleAttribute('data-empty', this.last === 0);
    this.#tighten();
    const field = inner(this.field);
    field.dirty = true;
    field.scrollIntoView();
  }

  /** No gap between a value and the bracket after it. See `tightBrackets`. */
  #tighten(): void {
    for (const atom of this.root.children) {
      if (atom.type !== 'leftright') continue;
      const round = /^([([|]|\\lbrack|\\lparen)$/.test(atom.leftDelim ?? '');
      const variant = round && isValue(atom.leftSibling!) ? 'mleft...mright' : 'left...right';
      if (atom.variant === variant) continue;
      atom.variant = variant;
      atom.isDirty = true;
    }
  }

  #quietly(work: () => void): void {
    const model = this.#model;
    const was = model.silenceNotifications;
    model.silenceNotifications = true;
    try {
      work();
    } finally {
      model.silenceNotifications = was;
    }
  }
}

const SIGNS = new Set(['first', 'mbin', 'mrel', 'mpunct', 'mopen', 'minner', 'spacing', 'macro']);

function isValue(atom: Atom): boolean {
  if (/^[+\-−]$/.test(atom.value ?? '')) return !isValue(atom.leftSibling!);
  return !SIGNS.has(atom.type) && atom.type !== 'extensible-symbol' && atom.type !== 'operator';
}

/** One thing without braces: a letter, a digit, `\alpha`. */
const ONE = '(\\w|\\\\[a-zA-Z]+(?![a-zA-Z{]))';
const INDEX = new RegExp(`(?<!\\\\)_${ONE}`, 'g');
const POWER_AFTER_INDEX = new RegExp(`(_\\{(?:[^{}]|\\{[^{}]*\\})*\\})\\^${ONE}`, 'g');

/**
 * Without styles MathLive spells out that the letters of a function are upright, which they are.
 * It also leaves out braces where TeX lets it, and then the parts of `\frac12` cannot be marked
 * and `x_1` cannot be told from the start of `x_12`.
 */
const plain = (latex: string): string =>
  latex
    .replace(/\\operatorname\{\\mathrm\{([^{}]*)\}\}/g, '\\operatorname{$1}')
    .replace(/\\frac(\w)(\w)/g, '\\frac{$1}{$2}')
    .replace(/\\sqrt(\w)/g, '\\sqrt{$1}')
    .replace(/\\m(left|right)(?![a-z])/g, '\\$1')
    .replace(INDEX, '_{$1}')
    .replace(POWER_AFTER_INDEX, '$1^{$2}');
