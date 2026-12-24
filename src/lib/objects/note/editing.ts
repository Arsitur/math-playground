import { baseKeymap, chainCommands, liftEmptyBlock, selectAll, setBlockType, splitBlockKeepMarks } from 'prosemirror-commands';
import { keymap } from 'prosemirror-keymap';
import type { Node, ResolvedPos } from 'prosemirror-model';
import { liftListItem, sinkListItem, splitListItem, wrapInList } from 'prosemirror-schema-list';
import {
  AllSelection,
  EditorState,
  NodeSelection,
  Plugin,
  Selection,
  TextSelection,
  type Command,
  type Transaction
} from 'prosemirror-state';
import { Decoration, DecorationSet, EditorView } from 'prosemirror-view';
import { flushSync } from 'svelte';
import { Cell } from '../../board/cell';
import { board, live } from '../../board/current.svelte';
import { newId } from '../../board/ids';
import type { Gesture } from '../../board/store.svelte';
import type { Color, NoteDoc, NoteNode, NoteObject, Point } from '../../board/types';
import { automath, HOLE, startsDefinition, type Part } from '../../math/automath';
import { keysHeight, type Caret, type Exit } from '../../ui/math/field';
import { knownNames } from '../../ui/math/known';
import type { Range } from '../../ui/math/numbers';
import { readLine, written } from '../../ui/math/scribe';
import { changeTo } from './change-to';
import { heading, ink, toggle } from './commands';
import { hintFor, isEmpty, wordsOf, type MathAttrs } from './doc';
import { farKey, isMac, MathView, type MathHost } from './math-view.svelte';
import { renewed, sliceOfText, withFormulas } from './paste';
import { fromJson, schema, toJson } from './schema';

const { nodes, marks } = schema;

/** A pause this long ends a burst of typing, which undoes in one go (ms). */
const PAUSE = 800;
/** The caret stays this far from the edge of the screen, in CSS pixels. */
const MARGIN = 28;
/** Says that a change comes from the board, so that it is not sent back there. */
const SHOWN = 'shown';

/** Where the caret was in a version of the note: in a formula, or in the words. */
type Place = { readonly line: string } | { readonly from: number; readonly to: number };

interface Stretch {
  from: number;
  to: number;
}

/**
 * Somebody writing in a note. Holds the editor, turns what is typed into math where it clearly is
 * math, and lets the caret walk in and out of formulas.
 *
 * There is only one history, the one of the board. Every burst of typing is a step in it, and so
 * is every word that turned into math, so that undo first gives the word back.
 */
export class Editing implements MathHost {
  readonly id: string;
  readonly view: EditorView;
  readonly #board = board.id;
  readonly #state: Cell<EditorState>;
  /** The document as the board has it. */
  #shown: NoteDoc;
  #gesture: Gesture | null = null;
  #label = 'Typing';
  #idle: ReturnType<typeof setTimeout> | undefined;

  readonly #lines = new Map<string, MathView>();
  readonly #places = new WeakMap<NoteNode, Place>();
  /** The last text that turned into math by itself, and the document right after that. */
  #turned: (Stretch & { doc: NoteDoc }) | null = null;
  /** Text that was taken back once. It stays text. */
  #kept: Stretch[] = [];
  /** Where the caret is right after a key that wrote something, as long as it stays there. */
  #fresh: number | null = null;
  /** An empty line that the arrows made where there was none. Goes away when it is not used. */
  #spare: number | null = null;
  /** The formula that a dollar has just started. */
  #dollar: string | null = null;
  #over = false;

  readonly #width: () => number | undefined;

  /** `host` becomes the editor. */
  constructor(host: HTMLElement, object: NoteObject, width: () => number | undefined) {
    this.id = object.id;
    this.#width = width;
    this.#shown = object.doc;
    const state = EditorState.create({
      doc: fromJson(object.doc),
      plugins: [keymap(baseKeymap), uniqueIds(), looks()]
    });
    this.#state = new Cell(state);
    const line = (node: Node, _: EditorView, where: () => number | undefined) => {
      const view = new MathView(node, where, this);
      this.#lines.set(view.attrs.id, view);
      return view;
    };
    this.view = new EditorView(
      { mount: host },
      {
        state,
        nodeViews: { math: line, imath: line },
        attributes: {
          role: 'textbox',
          'aria-multiline': 'true',
          'aria-label': 'Note',
          // squiggles under every formula and every second language, and `x` turned into `X`
          spellcheck: 'false',
          autocorrect: 'off',
          autocapitalize: 'off',
          'data-gramm': 'false'
        },
        dispatchTransaction: (tr) => this.#dispatch(tr),
        handleKeyDown: (_, e) => this.#key(e),
        handleTextInput: (_, from, to, text, insert) => this.#input(from, to, text, insert),
        handleDOMEvents: {
          // Escape is for the board, which leaves the note
          keydown: (_, e) => e.key === 'Escape' && !e.isComposing,
          pointerdown: () => {
            this.commit();
            return false;
          }
        },
        clipboardTextParser: (text) => sliceOfText(text),
        clipboardTextSerializer: (slice) =>
          wordsOf({ type: 'doc', content: slice.content.toJSON() ?? [] }),
        transformPasted: (slice, view) =>
          renewed(withFormulas(slice), (id) => live.whereIs(id) !== undefined || isIn(view.state.doc, id))
      }
    );
  }

  /** What is written and selected. Reactive. */
  get state(): EditorState {
    return this.#state.get();
  }

  // ——— the board ———

  #dispatch(tr: Transaction): void {
    const { selection: before } = this.view.state;
    const { state, transactions } = this.view.state.applyTransaction(tr);
    this.view.updateState(state);
    this.#state.set(state);
    if (transactions.some((t) => t.docChanged)) {
      for (const { mapping } of transactions) {
        this.#kept = this.#kept
          .map(({ from, to }) => ({ from: mapping.map(from, 1), to: mapping.map(to, -1) }))
          .filter(({ from, to }) => from < to);
        if (this.#spare !== null) this.#spare = mapping.map(this.#spare, -1);
      }
      if (!tr.getMeta(SHOWN)) this.#write();
    } else if (tr.selectionSet) this.commit();
    const { selection } = state;
    if (this.#fresh !== selection.head) this.#fresh = null;
    // whatever is typed next would take the place of a formula that is selected as a whole
    if (selection instanceof NodeSelection && !tr.getMeta(SHOWN) && this.view.hasFocus()) {
      this.#into(selection.node, before.head > selection.from ? -1 : 1);
    }
    this.#places.set(
      this.#shown,
      selection instanceof NodeSelection
        ? { line: selection.node.attrs.id as string }
        : { from: selection.anchor, to: selection.head }
    );
    this.#tidy();
  }

  #write(): void {
    const doc = toJson(this.view.state.doc) as NoteDoc;
    if (doc === this.#shown) return;
    this.#shown = doc;
    if (!this.#gesture?.open) this.#gesture = board.gesture(this.#label);
    this.#gesture.update(this.id, { doc });
    clearTimeout(this.#idle);
    this.#idle = setTimeout(() => this.commit(), PAUSE);
  }

  /** What was typed until now becomes a step of its own. */
  commit(): void {
    clearTimeout(this.#idle);
    this.#gesture?.commit();
    this.#gesture = null;
  }

  /** Everything that `work` changes is one step, apart from the typing before and after it. */
  step(label: string, work: () => void): void {
    this.commit();
    this.#label = label;
    work();
    this.commit();
    this.#label = 'Typing';
  }

  /** Runs a command on what is selected, as one step. */
  run(label: string, command: Command): void {
    if (this.view.state.selection instanceof NodeSelection) this.#leaveLine();
    if (this.view.state.selection.empty) command(this.view.state, this.view.dispatch, this.view);
    else this.step(label, () => command(this.view.state, this.view.dispatch, this.view));
    this.#settle();
  }

  /** Commands are about words. From inside a formula they are about the line it is in. */
  #leaveLine(): void {
    const { state } = this.view;
    const { $from } = state.selection;
    if ($from.parent.inlineContent) {
      this.view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, $from.pos + 1)));
    }
  }

  undo(): void {
    this.commit();
    const turned = this.#turned?.doc === this.#shown ? this.#turned : null;
    board.undo();
    this.#followBoard();
    if (turned) this.#kept.push({ from: turned.from, to: turned.to });
  }

  redo(): void {
    this.commit();
    board.redo();
    this.#followBoard();
  }

  #followBoard(): void {
    const object = this.#object();
    // the step before this one was something else, and the note was left with it
    if (!object || board.inside !== this.id) return;
    this.show(object.doc, true);
    flushSync();
    this.#settle();
  }

  #object(): NoteObject | undefined {
    if (board.id !== this.#board) return undefined;
    const object = board.objects.get(this.id);
    return object?.type === 'note' ? object : undefined;
  }

  /** Takes over a document that was changed somewhere else: undo, or a number that is dragged. */
  show(doc: NoteDoc, follow = false): void {
    if (doc === this.#shown) return;
    this.commit();
    const place = this.#places.get(doc);
    this.#shown = doc;
    const tr = changeTo(this.view.state, fromJson(doc), follow);
    if (!tr) return;
    if (follow && place) {
      const selection = selectionAt(tr.doc, place);
      if (selection) tr.setSelection(selection);
    }
    this.view.dispatch(tr.setMeta(SHOWN, true));
  }

  /**
   * The person is leaving. Called while everything is still on the page, so that the last word is
   * read like any other, even without a space after it.
   */
  end(): void {
    if (this.#over) return;
    this.#over = true;
    if (!this.#object() || board.past !== null) return;
    for (const line of this.#lines.values()) if (line.hasFocus) line.finish();
    if (this.#fresh !== null && this.#convert('\n', this.#fresh)) this.#promote(false);
    this.#spare = null;
    // an empty note goes away, together with whatever was erased last
    if (!this.empty) this.commit();
    else clearTimeout(this.#idle);
  }

  get empty(): boolean {
    return isEmpty(this.#shown);
  }

  get width(): number | undefined {
    return this.#width();
  }

  /**
   * Takes the note away if there is nothing in it. One that was only just made is as if it had
   * never been there: undo does not stop at it, because nothing was done.
   */
  discard(): void {
    const object = this.#object();
    if (!object || !isEmpty(object.doc) || board.past !== null || board.inside === this.id) return;
    const was = board.log.now.objects.get(this.id);
    if (this.#gesture?.open && was?.type === 'note' && !isEmpty(was.doc)) {
      // emptying it and leaving is one thing: deleting it
      this.#gesture.remove([this.id]);
      return this.commit();
    }
    this.commit();
    const step = board.log.steps.at(-1);
    const [change, ...others] = step?.changes ?? [];
    if (change?.id === this.id && change.before === null && others.length === 0) {
      const { selection } = board;
      board.undo();
      board.select(selection);
    } else board.remove([this.id], 'Delete empty note');
  }

  destroy(): void {
    this.end();
    this.view.destroy();
  }

  // ——— the caret ———

  /** Starts writing where the note was clicked (screen), or at its end. */
  start(at: Point | null): void {
    if (!at) return this.#to(this.view.state.doc.content.size, -1);
    const line = document.elementFromPoint(at.x, at.y)?.closest<HTMLElement>('[data-line]');
    const math = line && this.view.dom.contains(line) && this.#lines.get(line.dataset.line!);
    if (math) return math.focus(at);
    const found = this.view.posAtCoords({ left: at.x, top: at.y });
    this.#to(found?.pos ?? this.view.state.doc.content.size, found ? 1 : -1, at);
  }

  /** Puts the caret at a place in the document, into a formula if that is what is there. */
  #to(pos: number, bias: -1 | 1, at?: Caret): void {
    const { doc, tr } = this.view.state;
    const selection = Selection.near(doc.resolve(Math.min(pos, doc.content.size)), bias);
    if (selection instanceof NodeSelection) {
      this.#lines.get(selection.node.attrs.id)?.focus(at ?? (bias < 0 ? 'end' : 'start'));
      return;
    }
    this.view.dispatch(tr.setSelection(selection));
    this.view.focus();
  }

  /** Gives the keyboard to whatever holds the caret. */
  #settle(): void {
    const { selection } = this.view.state;
    if (selection instanceof NodeSelection) {
      const line = this.#lines.get(selection.node.attrs.id);
      if (line && !line.hasFocus) line.focus('end');
    } else if (!this.view.hasFocus()) this.view.focus();
  }

  /**
   * The line above or below a block, in the same column. False when there is nothing there.
   */
  #vertical(from: number, dir: -1 | 1, x: number): boolean {
    const { doc, tr } = this.view.state;
    const next = Selection.findFrom(doc.resolve(from), dir);
    if (!next) return false;
    if (next instanceof NodeSelection) {
      const line = this.#lines.get(next.node.attrs.id);
      const box = line?.dom.getBoundingClientRect();
      if (box) line?.focus({ x, y: (box.top + box.bottom) / 2 });
      return true;
    }
    const edge = this.view.coordsAtPos(next.head);
    const found = this.view.posAtCoords({ left: x, top: (edge.top + edge.bottom) / 2 });
    const near = found && doc.resolve(found.pos).sameParent(next.$head);
    this.view.dispatch(tr.setSelection(near ? TextSelection.create(doc, found.pos) : next));
    this.view.focus();
    return true;
  }

  /** The browser does not see where the caret of a formula goes, so the camera follows it here. */
  #keepInSight(line: MathView): void {
    const box = line.caretBox;
    if (!box) return;
    const { w, h } = board.camera.screen;
    const free = h - keysHeight();
    const past = (from: number, to: number, size: number) =>
      from < MARGIN ? MARGIN - from : to > size - MARGIN ? size - MARGIN - to : 0;
    const by = { x: past(box.left, box.right, w), y: past(box.top, box.bottom, free) };
    if (by.x !== 0 || by.y !== 0) board.camera.panBy(by.x, by.y);
  }

  /** A line that was only made for the caret is only there while the caret is in it. */
  #tidy(): void {
    if (this.#spare === null) return;
    const { state } = this.view;
    const node = state.doc.nodeAt(this.#spare);
    if (node?.type !== nodes.paragraph || node.childCount > 0) this.#spare = null;
    else if (state.selection.$from.parent !== node) {
      const from = this.#spare;
      this.#spare = null;
      this.view.dispatch(state.tr.delete(from, from + node.nodeSize));
    }
  }

  // ——— keys in the words ———

  #key(e: KeyboardEvent): boolean {
    if (e.isComposing) return false;
    believeCaret(this.view);
    const third = e.getModifierState('AltGraph');
    const byWord = isMac ? e.altKey && !e.metaKey : e.ctrlKey && !e.altKey;
    if (byWord && e.key === 'ArrowLeft') return this.#jump(-1, e.shiftKey);
    if (byWord && e.key === 'ArrowRight') return this.#jump(1, e.shiftKey);
    const far = farKey(e);
    if (far) {
      this.far(far);
      return true;
    }
    if ((e.ctrlKey || e.metaKey) && !third) return !e.altKey && this.#shortcut(e);
    if (e.altKey && !third) return false;
    switch (e.key) {
      case 'Enter':
        if (e.shiftKey) this.#break();
        else this.enterText();
        return true;
      case 'Backspace':
        return this.#backspace();
      case 'Delete':
        return !e.shiftKey && this.#delete();
      case 'Tab':
        this.#tab(e.shiftKey);
        return true;
      case 'ArrowLeft':
        return !e.shiftKey && this.#sideways(-1);
      case 'ArrowRight':
        return !e.shiftKey && this.#sideways(1);
      case 'ArrowUp':
        return !e.shiftKey && this.#upDown(-1);
      case 'ArrowDown':
        return !e.shiftKey && this.#upDown(1);
    }
    return false;
  }

  #shortcut(e: KeyboardEvent): boolean {
    const key = e.key.toLowerCase();
    if (key === 'z') e.shiftKey ? this.redo() : this.undo();
    else if (key === 'y') this.redo();
    else if (key === 'a') selectAll(this.view.state, this.view.dispatch);
    else if (key === 'b') this.run('Bold', toggle('strong'));
    else if (key === 'i') this.run('Italic', toggle('em'));
    else if (key === 'u') this.run('Underline', toggle('underline'));
    else if (key === 'x' && e.shiftKey) this.run('Strike through', toggle('strike'));
    else return false;
    return true;
  }

  #break(): void {
    const { tr } = this.view.state;
    this.view.dispatch(tr.replaceSelectionWith(nodes.hard_break.create()).scrollIntoView());
  }

  enterText(): void {
    this.commit();
    const { $from, empty } = this.view.state.selection;
    if (empty && $from.parentOffset === $from.parent.content.size) {
      this.#convert('\n', $from.pos);
      if (this.#promote()) return this.commit();
    }
    chainCommands(splitListItem(nodes.list_item), liftEmptyBlock, splitBlockKeepMarks)(
      this.view.state,
      (tr) => this.view.dispatch(tr.scrollIntoView())
    );
  }

  /** A line with nothing but a formula in it is a line of math, and is followed by a new one. */
  #promote(goOn = true): boolean {
    const { state } = this.view;
    const { $from } = state.selection;
    const only = onlyFormula($from.parent);
    if (!only || $from.parent.type !== nodes.paragraph) return false;
    const { id, src, color, range } = only.attrs as MathAttrs;
    const around = marks.color.isInSet(only.marks)?.attrs.name as Color | undefined;
    const math = nodes.math.create({ id, src, color: color ?? around ?? null, range });
    const at = $from.before();
    this.step('Turn into math', () => {
      this.view.dispatch(state.tr.replaceWith(at, $from.after(), math));
      if (goOn) this.#lineAfter(at + 1, nodes.paragraph.create());
    });
    return true;
  }

  /** Puts a new line after a place between blocks, in a list as a new item, and goes there. */
  #lineAfter(pos: number, block: Node): void {
    const { state } = this.view;
    const $pos = state.doc.resolve(pos);
    const inList = $pos.parent.type === nodes.list_item;
    const at = inList ? $pos.after() : pos;
    const tr = state.tr.insert(at, inList ? nodes.list_item.create(null, block) : block);
    this.view.dispatch(tr);
    this.#to(inList ? at + 1 : at, 1);
  }

  #tab(back: boolean): void {
    const move = back ? liftListItem(nodes.list_item) : sinkListItem(nodes.list_item);
    if (move(this.view.state, this.view.dispatch)) return;
    const inList = this.view.state.selection.$from.node(-1)?.type === nodes.list_item;
    if (!back && !inList) this.view.dispatch(this.view.state.tr.insertText('\t').scrollIntoView());
  }

  #sideways(dir: -1 | 1): boolean {
    const { doc, selection } = this.view.state;
    const { $head, empty } = selection;
    if (!empty) return false;
    const beside = dir < 0 ? $head.nodeBefore : $head.nodeAfter;
    if (beside?.type === nodes.imath) return this.#into(beside, dir);
    const edge = dir < 0 ? 0 : $head.parent.content.size;
    if (!$head.parent.inlineContent || $head.parentOffset !== edge) return false;
    const next = Selection.findFrom(doc.resolve(dir < 0 ? $head.before() : $head.after()), dir);
    return next instanceof NodeSelection && this.#into(next.node, dir);
  }

  /**
   * Word by word. Within a line the browser knows best, but a formula is one word for us, and at
   * the ends of a note Chromium goes on to look for a word outside of it and comes back at the
   * other end.
   */
  #jump(dir: -1 | 1, extend: boolean): boolean {
    const { doc, selection, tr } = this.view.state;
    if (selection instanceof AllSelection && !extend) {
      this.far(dir);
      return true;
    }
    if (!(selection instanceof TextSelection)) return false;
    const { $anchor, $head } = selection;
    const beside = dir < 0 ? $head.nodeBefore : $head.nodeAfter;
    if (beside?.type === nodes.imath) {
      const to = $head.pos + dir * beside.nodeSize;
      tr.setSelection(TextSelection.create(doc, extend ? $anchor.pos : to, to));
      this.view.dispatch(tr.scrollIntoView());
      return true;
    }
    if ($head.parentOffset !== (dir < 0 ? 0 : $head.parent.content.size)) return false;
    if (!extend && this.#sideways(dir)) return true;
    const outside = doc.resolve(dir < 0 ? $head.before() : $head.after());
    if (Selection.findFrom(outside, dir, true)) return false;
    if (!extend) this.view.dispatch(tr.setSelection(TextSelection.create(doc, $head.pos)));
    return true;
  }

  /** Into a formula, from the side that `dir` comes from. */
  #into(node: Node, dir: -1 | 1): boolean {
    const line = this.#lines.get(node.attrs.id);
    line?.focus(dir < 0 ? 'end' : 'start');
    return line !== undefined;
  }

  #upDown(dir: -1 | 1): boolean {
    const { doc, selection } = this.view.state;
    const { $head, empty } = selection;
    if (!empty || !$head.parent.inlineContent) return false;
    if (!this.view.endOfTextblock(dir < 0 ? 'up' : 'down')) return false;
    const from = dir < 0 ? $head.before() : $head.after();
    const next = Selection.findFrom(doc.resolve(from), dir);
    if (!(next instanceof NodeSelection)) return false;
    return this.#vertical(from, dir, this.view.coordsAtPos($head.pos).left);
  }

  #backspace(): boolean {
    if (this.#turned?.doc === this.#shown) {
      this.undo();
      return true;
    }
    const { state } = this.view;
    const { $head, empty } = state.selection;
    if (!empty || !$head.parent.inlineContent) return false;
    if ($head.nodeBefore?.type === nodes.imath) {
      // formulas are erased from the end, one thing at a time, like words
      const line = this.#lines.get($head.nodeBefore.attrs.id);
      line?.focus('end');
      line?.press('Backspace');
      return true;
    }
    if ($head.parentOffset > 0) return false;
    if ($head.parent.type === nodes.heading) return setBlockType(nodes.paragraph)(state, this.view.dispatch);
    const before = $head.before();
    const above = state.doc.resolve(before).nodeBefore;
    if (above?.type === nodes.math) {
      if ($head.parent.childCount === 0) {
        this.view.dispatch(state.tr.delete(before, $head.after()));
        this.#into(above, -1);
      } else if (above.attrs.src === '') this.view.dispatch(state.tr.delete(before - 1, before));
      else this.#into(above, -1);
      return true;
    }
    const first = $head.depth > 1 && $head.node(-1).type === nodes.list_item && $head.index(-1) === 0;
    return first && liftListItem(nodes.list_item)(state, this.view.dispatch);
  }

  #delete(): boolean {
    const { state } = this.view;
    const { $head, empty } = state.selection;
    if (!empty || !$head.parent.inlineContent) return false;
    if ($head.nodeAfter?.type === nodes.imath) {
      const line = this.#lines.get($head.nodeAfter.attrs.id);
      line?.focus('start');
      line?.press('Delete');
      return true;
    }
    if ($head.parentOffset < $head.parent.content.size) return false;
    const after = $head.after();
    const below = state.doc.resolve(after).nodeAfter;
    if (below?.type !== nodes.math) return false;
    if ($head.parent.childCount === 0) {
      this.view.dispatch(state.tr.delete($head.before(), after));
      this.#into(below, 1);
    } else if (below.attrs.src === '') this.view.dispatch(state.tr.delete(after, after + 1));
    else this.#into(below, 1);
    return true;
  }

  // ——— words that turn into something ———

  #input(from: number, to: number, text: string, insert: () => Transaction): boolean {
    const { selection } = this.view.state;
    if (!(selection instanceof TextSelection)) return false;
    if (text === '$') return this.#startFormula(from, to);
    if (from !== to || !/^[\s.,;:!?=]$/.test(text)) {
      if (from !== to) return false;
      this.view.dispatch(insert());
      this.#fresh = this.view.state.selection.head;
      return true;
    }
    if (text === '=') return this.#startLine(from, insert);
    if (text === ' ' && this.#startBlock(from, insert)) return true;
    this.view.dispatch(insert());
    if (!this.#convert(text, from)) this.#fresh = this.view.state.selection.head;
    return true;
  }

  /** The text of the line up to a place, as `automath` reads it. */
  #read($pos: ResolvedPos): { text: string; formulas: string[]; start: number } {
    let formulas: string[] = [];
    const text = $pos.parent.textBetween(0, $pos.parentOffset, undefined, (leaf) => {
      if (leaf.type !== nodes.imath) {
        formulas = [];
        return '\n';
      }
      formulas.push(leaf.attrs.src as string);
      return HOLE;
    });
    const line = text.lastIndexOf('\n') + 1;
    return { text: text.slice(line), formulas, start: $pos.start() + line };
  }

  /** Turns what stands before a place into math, if that is clearly what it is. */
  #convert(key: string, at: number): boolean {
    const { doc } = this.view.state;
    const $at = doc.resolve(at);
    if (!$at.parent.inlineContent) return false;
    const { text, formulas, start } = this.#read($at);
    const skip = $at.parentOffset + (key === '\n' ? 0 : key.length);
    // in the middle of a word
    if (/^[\p{L}\p{N}]/u.test($at.parent.textBetween(skip, $at.parent.content.size, '', ' '))) return false;
    const found = automath(text, formulas, key, knownNames());
    if (!found) return false;
    const [from, to] = [start + found.from, start + found.to];
    if (this.#kept.some((k) => k.from < to && k.to > from)) return false;
    const { put } = found;
    const src = typeof put === 'string' ? put : written(put);
    if (!src.trim()) return false;
    this.step('Turn into math', () => {
      const { tr } = this.view.state;
      if (typeof put === 'string') tr.insertText(put, from, to);
      else {
        // a formula that grows is still the same one
        let old: Partial<MathAttrs> = {};
        doc.nodesBetween(from, to, (node) => {
          if (node.type === nodes.imath && !old.id) old = node.attrs;
        });
        const attrs = { id: newId(), color: null, range: null, ...old, src };
        tr.replaceWith(from, to, nodes.imath.create(attrs, null, doc.resolve(from + 1).marks()));
      }
      this.view.dispatch(tr);
    });
    this.#turned = { doc: this.#shown, from, to };
    return true;
  }

  /** `a =` in an otherwise empty line starts a line of math. */
  #startLine(at: number, insert: () => Transaction): boolean {
    const { $from } = this.view.state.selection;
    const { parent } = $from;
    const place = $from.index(-1);
    const fits =
      parent.type === nodes.paragraph &&
      $from.parentOffset === parent.content.size &&
      $from.node(-1).canReplaceWith(place, place + 1, nodes.math);
    const { text, formulas } = this.#read($from);
    if (!fits || !startsDefinition(text) || this.#kept.some((k) => k.from < at && k.to >= at)) {
      this.view.dispatch(insert());
      this.#fresh = this.view.state.selection.head;
      return true;
    }
    this.view.dispatch(insert());
    const from = $from.before();
    const old = onlyFormula(parent)?.attrs as MathAttrs | undefined;
    const color = marks.color.isInSet($from.marks())?.attrs.name as Color | undefined;
    const src = written([...partsOf(text, formulas), { typed: '=' }]);
    const id = old?.id ?? newId();
    this.step('Turn into math', () => {
      const { tr } = this.view.state;
      const math = nodes.math.create({ id, src, color: old?.color ?? color ?? null, range: null });
      this.view.dispatch(tr.replaceWith(from, from + parent.nodeSize + 1, math));
    });
    this.#turned = { doc: this.#shown, from: from + 1, to: at + 1 };
    this.#lines.get(id)?.focus('end');
    return true;
  }

  /** `# `, `- ` and `1. ` at the start of a line. */
  #startBlock(at: number, insert: () => Transaction): boolean {
    const { $from } = this.view.state.selection;
    if ($from.parent.type !== nodes.paragraph) return false;
    const sign = $from.parent.textBetween(0, $from.parentOffset, undefined, HOLE);
    const inList = $from.depth > 1 && $from.node(-1).type === nodes.list_item;
    const command = BLOCKS[sign];
    if (!command || (inList && !sign.startsWith('#'))) return false;
    this.view.dispatch(insert());
    this.step(sign.startsWith('#') ? 'Heading' : 'List', () => {
      const { tr } = this.view.state;
      this.view.dispatch(tr.delete(at - sign.length, at + 1));
      command(this.view.state, this.view.dispatch, this.view);
    });
    return true;
  }

  /** A dollar starts a formula, or makes one out of what is selected. */
  #startFormula(from: number, to: number): boolean {
    const { state } = this.view;
    const { $from, $to } = state.selection;
    if (!$from.sameParent($to) || !$from.parent.inlineContent) return false;
    // `\$` is a real one
    if (from === to && $from.parent.textBetween(0, $from.parentOffset, undefined, HOLE).endsWith('\\')) {
      this.view.dispatch(state.tr.insertText('$', from - 1, to));
      return true;
    }
    const parts: Part[] = [];
    state.doc.nodesBetween(from, to, (node, pos) => {
      if (node.type === nodes.imath) parts.push({ latex: node.attrs.src as string });
      else if (node.isText) {
        parts.push({ typed: node.text!.slice(Math.max(0, from - pos), to - pos).replaceAll(' ', '') });
      }
    });
    this.commit();
    const attrs = { id: newId(), src: from === to ? '' : written(parts) };
    this.view.dispatch(state.tr.replaceWith(from, to, nodes.imath.create(attrs, null, $from.marks())));
    if (from === to) this.#dollar = attrs.id;
    this.#lines.get(attrs.id)?.focus('end');
    return true;
  }

  // ——— what formulas ask for ———

  change(line: MathView, latex: string): void {
    const { pos } = line;
    if (pos === undefined) return;
    this.#dollar = null;
    this.view.dispatch(this.view.state.tr.setNodeAttribute(pos, 'src', latex));
    this.#keepInSight(line);
  }

  enter(line: MathView, atStart: boolean): void {
    const { pos } = line;
    if (pos === undefined) return;
    if (line.inline) return this.#beside(line, 1);
    this.commit();
    const { tr } = this.view.state;
    if (line.attrs.src === '') {
      this.view.dispatch(tr.replaceWith(pos, pos + 1, nodes.paragraph.create()));
      this.#to(pos + 1, 1);
    } else if (atStart) this.view.dispatch(tr.insert(pos, emptyLine()));
    else this.#lineAfter(pos + 1, emptyLine());
    this.commit();
    const { selection } = this.view.state;
    if (selection instanceof NodeSelection) {
      const now = this.#lines.get(selection.node.attrs.id);
      if (now) this.#keepInSight(now);
    }
  }

  exit(line: MathView, way: Exit, x: number): void {
    const { pos } = line;
    if (pos === undefined) return;
    const { doc } = this.view.state;
    if (way === 'next' || way === 'previous') {
      const other = this.#neighbour(pos, way === 'next' ? 1 : -1);
      if (other) other.focus(way === 'next' ? 'start' : 'end');
      else if (line.inline) this.#beside(line, way === 'next' ? 1 : -1);
      return;
    }
    if (way === 'escape') {
      if (line.inline) this.#beside(line, 1);
      else board.leave();
      return;
    }
    const dir = way === 'left' || way === 'up' ? -1 : 1;
    if (way === 'left' || way === 'right') {
      if (line.inline) this.#beside(line, dir);
      else {
        const next = Selection.findFrom(doc.resolve(dir < 0 ? pos : pos + 1), dir);
        if (next) this.#to(next.from, dir);
      }
      return;
    }
    if (line.inline) this.#upDownFrom(line, dir, x);
    else if (!this.#vertical(dir < 0 ? pos : pos + 1, dir, x)) this.#newLine(pos, dir);
  }

  /** Above the first formula and below the last one there is no place for the caret, so make one. */
  #newLine(pos: number, dir: -1 | 1): void {
    const at = dir < 0 ? pos : pos + 1;
    this.view.dispatch(this.view.state.tr.insert(at, nodes.paragraph.create()));
    this.#to(at + 1, 1);
    this.#spare = at;
  }

  /** From a formula in a sentence to the line of text above or below. */
  #upDownFrom(line: MathView, dir: -1 | 1, x: number): void {
    const { doc, tr } = this.view.state;
    const $pos = doc.resolve(line.pos!);
    const box = line.dom.getBoundingClientRect();
    const middle = (box.top + box.bottom) / 2;
    const edge = this.view.coordsAtPos(dir < 0 ? $pos.start() : $pos.end());
    const height = edge.bottom - edge.top;
    const last = Math.abs((edge.top + edge.bottom) / 2 - middle) < height * 0.7;
    if (last) {
      const block = dir < 0 ? $pos.before() : $pos.after();
      if (!this.#vertical(block, dir, x)) this.#beside(line, dir);
      return;
    }
    const top = dir < 0 ? box.top - height * 0.4 : box.bottom + height * 0.4;
    const found = this.view.posAtCoords({ left: x, top });
    if (!found) return this.#beside(line, dir);
    this.view.dispatch(tr.setSelection(Selection.near(doc.resolve(found.pos))));
    this.#settle();
  }

  /** The caret goes right before or after a formula in a sentence. An empty one goes away. */
  #beside(line: MathView, dir: -1 | 1): void {
    const { pos } = line;
    if (pos === undefined) return;
    const { tr } = this.view.state;
    const empty = line.attrs.src.trim() === '';
    // what is written next looks like what was written before
    const around = line.node.marks;
    if (empty) tr.delete(pos, pos + 1);
    tr.setSelection(TextSelection.create(tr.doc, dir > 0 && !empty ? pos + 1 : pos));
    tr.setStoredMarks(around);
    this.view.dispatch(tr);
    this.view.focus();
  }

  #neighbour(pos: number, dir: -1 | 1): MathView | undefined {
    const ids: { id: string; pos: number }[] = [];
    this.view.state.doc.descendants((node, at) => {
      if (isMath(node)) ids.push({ id: node.attrs.id as string, pos: at });
    });
    const other = dir > 0 ? ids.find((l) => l.pos > pos) : ids.findLast((l) => l.pos < pos);
    return other && this.#lines.get(other.id);
  }

  deleteEmpty(line: MathView): void {
    const { pos } = line;
    if (pos === undefined) return;
    const { doc, tr } = this.view.state;
    if (line.inline) {
      // right after a dollar: a dollar was meant
      const put = this.#dollar === line.attrs.id ? [schema.text('$', line.node.marks)] : [];
      tr.replaceWith(pos, pos + 1, put);
      tr.setSelection(TextSelection.create(tr.doc, pos + put.length));
      this.view.dispatch(tr);
      this.view.focus();
      return;
    }
    const $pos = doc.resolve(pos);
    const before = Selection.findFrom($pos, -1);
    const alone = $pos.parent.childCount === 1;
    if (alone || !before) {
      this.view.dispatch(tr.replaceWith(pos, pos + 1, nodes.paragraph.create()));
      this.#to(pos + 1, 1);
      return;
    }
    this.view.dispatch(tr.delete(pos, pos + 1));
    this.#to(before.to, -1);
  }

  lines(line: MathView, rest: string[]): void {
    const { pos } = line;
    if (pos === undefined) return;
    const { doc, tr } = this.view.state;
    const made = rest.map(readLine).filter((src) => src !== '').map(emptyLine);
    if (made.length === 0) return;
    const at = line.inline ? doc.resolve(pos).after() : pos + 1;
    this.view.dispatch(tr.insert(at, made));
    this.#lines.get(made.at(-1)!.attrs.id)?.focus('end');
  }

  selectAll(): void {
    const { doc, tr } = this.view.state;
    this.view.dispatch(tr.setSelection(new AllSelection(doc)));
    this.view.focus();
  }

  focused(line: MathView): void {
    const { pos } = line;
    if (pos === undefined) return;
    const { doc, selection, tr } = this.view.state;
    if (selection instanceof NodeSelection && selection.from === pos) return;
    this.view.dispatch(tr.setSelection(NodeSelection.create(doc, pos)));
  }

  blurred(line: MathView): void {
    const { pos } = line;
    if (pos === undefined || !line.inline || line.attrs.src.trim() !== '') return;
    this.view.dispatch(this.view.state.tr.delete(pos, pos + 1));
  }

  add(line: MathView, latex: string): void {
    const { pos } = line;
    if (pos === undefined) return;
    const { doc, tr } = this.view.state;
    const $pos = doc.resolve(pos);
    this.step('Add a line', () => {
      this.view.dispatch(tr.insert($pos.depth > 0 ? $pos.before(1) : pos, emptyLine(latex)));
    });
  }

  range(line: MathView, range: Range): void {
    const { pos } = line;
    if (pos === undefined) return;
    this.step('Change range', () => {
      this.view.dispatch(this.view.state.tr.setNodeAttribute(pos, 'range', range));
    });
  }

  words(line: MathView, typed: string): void {
    const { pos } = line;
    if (pos === undefined) return;
    const text = typed.replace(/\n$/, '');
    const around = line.attrs.color ? [marks.color.create({ name: line.attrs.color })] : [];
    this.step('Turn into words', () => {
      const { tr } = this.view.state;
      tr.replaceWith(pos, pos + 1, nodes.paragraph.create(null, schema.text(text, around)));
      tr.setSelection(TextSelection.create(tr.doc, pos + 1 + text.length));
      this.view.dispatch(tr);
    });
    this.view.focus();
    this.#fresh = this.view.state.selection.head;
    if (text !== typed) this.enterText();
  }

  alone(line: MathView): void {
    const { pos } = line;
    if (pos === undefined) return;
    const { doc, tr } = this.view.state;
    const $pos = doc.resolve(pos);
    if ($pos.parent.type !== nodes.paragraph || $pos.parent.childCount > 1) return;
    const made = emptyLine();
    this.view.dispatch(tr.replaceWith($pos.before(), $pos.after(), made));
    this.#lines.get(made.attrs.id)?.focus('end');
  }

  far(dir: -1 | 1): void {
    this.#to(dir < 0 ? 0 : this.view.state.doc.content.size, dir < 0 ? 1 : -1);
  }

  gone(line: MathView): void {
    if (this.#lines.get(line.attrs.id) === line) this.#lines.delete(line.attrs.id);
  }

  /** Colours what is selected, or what is written next. False when that is not up to the words. */
  color(color: Color): boolean {
    const { selection, tr } = this.view.state;
    if (selection instanceof NodeSelection) {
      if (!isMath(selection.node)) return false;
      const { pos } = selection.$from;
      this.step('Colour', () => {
        tr.setNodeAttribute(pos, 'color', color === 'ink' ? null : color);
        if (selection.node.isInline) tr.removeMark(pos, pos + 1, marks.color);
        this.view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, pos)));
      });
      return true;
    }
    this.run('Colour', ink(color));
    return true;
  }
}

/**
 * For a moment after it got the keyboard, ProseMirror takes a caret at the very beginning for a
 * mistake of the browser and puts it back where it was. After a key it is there on purpose.
 */
function believeCaret(view: EditorView): void {
  const { input } = view as unknown as { input?: { lastFocus: number } };
  if (input) input.lastFocus = 0;
}

/** What `# ` and the like turn a line into. */
const BLOCKS: Readonly<Record<string, Command>> = {
  '#': heading(1),
  '##': heading(2),
  '-': wrapInList(nodes.bullet_list),
  '*': wrapInList(nodes.bullet_list),
  '1.': wrapInList(nodes.ordered_list),
  '1)': wrapInList(nodes.ordered_list)
};

const isMath = (node: Node): boolean => node.type === nodes.math || node.type === nodes.imath;

const emptyLine = (src = ''): Node => nodes.math.create({ id: newId(), src });

/** The formula in a line that has nothing else in it but spaces. */
function onlyFormula(block: Node): Node | null {
  let only: Node | null = null;
  for (const child of block.children) {
    if (child.type === nodes.imath && !only) only = child;
    else if (!child.isText || child.text!.trim() !== '') return null;
  }
  return only;
}

/** Text with holes, as pieces of one formula. */
function partsOf(text: string, formulas: readonly string[]): Part[] {
  let n = 0;
  return text
    .split(new RegExp(`(${HOLE})`))
    .map((piece): Part => (piece === HOLE ? { latex: formulas[n++] } : { typed: piece.replaceAll(' ', '') }))
    .filter((part) => 'latex' in part || part.typed !== '');
}

function isIn(doc: Node, id: string): boolean {
  let found = false;
  doc.descendants((node) => {
    if (node.attrs.id === id) found = true;
    return !found;
  });
  return found;
}

function selectionAt(doc: Node, place: Place): Selection | null {
  if ('from' in place) {
    const { size } = doc.content;
    const [$from, $to] = [place.from, place.to].map((pos) => doc.resolve(Math.min(pos, size)));
    return TextSelection.between($from, $to);
  }
  let at: number | null = null;
  doc.descendants((node, pos) => {
    if (node.attrs.id === place.line) at = pos;
    return at === null;
  });
  return at === null ? null : NodeSelection.create(doc, at);
}

/** Every formula has an id that no other one in the note has. */
const uniqueIds = (): Plugin =>
  new Plugin({
    appendTransaction(transactions, _, state) {
      if (!transactions.some((tr) => tr.docChanged) || transactions.some((tr) => tr.getMeta(SHOWN))) {
        return null;
      }
      const seen = new Set<string>();
      const { tr } = state;
      state.doc.descendants((node, pos) => {
        if (!isMath(node)) return;
        const id = node.attrs.id as string;
        if (id === '' || seen.has(id)) tr.setNodeAttribute(pos, 'id', newId());
        seen.add(id);
      });
      return tr.docChanged ? tr : null;
    }
  });

/** Formulas within a selection are selected as a whole, and an empty note says what it is for. */
const looks = (): Plugin =>
  new Plugin({
    props: {
      decorations({ doc, selection }) {
        const all: Decoration[] = [];
        const hint = hintFor(toJson(doc) as NoteDoc);
        if (hint) {
          const { nodeSize } = doc.firstChild!;
          all.push(Decoration.node(0, nodeSize, { class: 'hint', 'data-hint': hint }));
        }
        if (!selection.empty && !(selection instanceof NodeSelection)) {
          doc.nodesBetween(selection.from, selection.to, (node, pos) => {
            if (isMath(node)) all.push(Decoration.node(pos, pos + node.nodeSize, { class: 'picked' }));
          });
        }
        return all.length > 0 ? DecorationSet.create(doc, all) : null;
      }
    }
  });
