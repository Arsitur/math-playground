import { mount, unmount } from 'svelte';
import type { Node } from 'prosemirror-model';
import type { NodeView, ViewMutationRecord } from 'prosemirror-view';
import type { Caret, Exit } from '../../ui/math/field';
import MathLine from '../../ui/math/MathLine.svelte';
import type { Range } from '../../ui/math/numbers';
import { startsSentence } from '../../math/automath';
import { knownNames } from '../../ui/math/known';
import type { MathAttrs } from './doc';

/** What a formula in a note asks of the editor around it. */
export interface MathHost {
  /** How wide a line can be, in letters, when somebody has decided that. */
  readonly width: number | undefined;
  change(view: MathView, latex: string): void;
  enter(view: MathView, atStart: boolean): void;
  exit(view: MathView, way: Exit, x: number): void;
  deleteEmpty(view: MathView): void;
  /** More lines were pasted. */
  lines(view: MathView, rest: string[]): void;
  selectAll(): void;
  undo(): void;
  redo(): void;
  focused(view: MathView): void;
  blurred(view: MathView): void;
  add(view: MathView, latex: string): void;
  range(view: MathView, range: Range): void;
  /** What was typed in it is not math but the beginning of a sentence. */
  words(view: MathView, typed: string): void;
  /** `$$`: the formula wants a line of its own. */
  alone(view: MathView): void;
  /** To the very beginning of the note, or to its end. */
  far(dir: -1 | 1): void;
  /** It is not on the page any more. */
  gone(view: MathView): void;
}

/** A formula inside the editor: a living line, exactly as at rest, that can be written in. */
export class MathView implements NodeView {
  readonly dom: HTMLElement;
  #node: Node;
  /** Goes up with every other node, for the component that shows it. */
  #version = $state(0);
  readonly #host: MathHost;
  readonly #where: () => number | undefined;
  readonly #line: ReturnType<typeof MathLine>;
  #gone = false;
  /** What was typed since the line was empty, or null once something else happened to it. */
  #typed: string | null = null;

  constructor(node: Node, where: () => number | undefined, host: MathHost) {
    this.#node = node;
    this.#where = where;
    this.#host = host;
    this.dom = document.createElement(node.isInline ? 'span' : 'div');
    this.dom.className = node.type.name;
    this.dom.contentEditable = 'false';
    this.dom.addEventListener('keydown', (e) => this.#key(e), { capture: true });
    this.dom.addEventListener('pointerdown', (e) => this.#press(e));
    this.#line = mount(MathLine, { target: this.dom, props: this.#props() });
  }

  get node(): Node {
    return this.#node;
  }
  get attrs(): MathAttrs {
    return this.#node.attrs as MathAttrs;
  }
  get inline(): boolean {
    return this.#node.isInline;
  }
  /** Where it is in the document, or undefined when it is not there any more. */
  get pos(): number | undefined {
    return this.#gone ? undefined : this.#where();
  }

  focus(at: Caret): void {
    if (!this.#gone) this.#line.focus(at);
  }
  /** One key by name, as if it was pressed in the formula. */
  press(key: string): void {
    this.#line.press(key);
  }
  /** Reads the last word and closes what is still open. */
  finish(): void {
    this.#line.finish();
  }
  get hasFocus(): boolean {
    return this.dom.contains(document.activeElement);
  }
  get caretBox(): DOMRect | undefined {
    return this.#line.caretBox();
  }

  // ——— what ProseMirror asks ———

  update(node: Node): boolean {
    if (node.type !== this.#node.type || node.attrs.id !== this.#node.attrs.id) return false;
    this.#node = node;
    this.#version++;
    return true;
  }

  selectNode(): void {}
  deselectNode(): void {}
  /** Everything that happens inside a formula is its own business. */
  stopEvent(): boolean {
    return true;
  }
  /**
   * Except for a selection that the browser puts in here while the words have the keyboard: whatever
   * is typed next would land somewhere else.
   */
  ignoreMutation(mutation: ViewMutationRecord): boolean {
    return mutation.type !== 'selection';
  }

  destroy(): void {
    this.#gone = true;
    this.#host.gone(this);
    void unmount(this.#line);
  }

  // ——— inside ———

  /** The attributes, read again whenever they change. */
  get #shown(): MathAttrs {
    void this.#version;
    return this.attrs;
  }

  #props() {
    const view = this;
    const host = this.#host;
    const tell =
      <A extends unknown[]>(run: (...args: A) => void) =>
      (...args: A) => {
        if (!view.#gone) run(...args);
      };
    return {
      get id() {
        return view.#shown.id;
      },
      get src() {
        return view.#shown.src;
      },
      get color() {
        return view.#shown.color;
      },
      get range() {
        return view.#shown.range;
      },
      get width() {
        return host.width;
      },
      display: !view.inline,
      onchange: tell((latex: string) => host.change(view, latex)),
      onenter: tell((atStart: boolean) => host.enter(view, atStart)),
      onexit: tell((way: Exit, x: number) => host.exit(view, way, x)),
      ondeleteempty: tell(() => host.deleteEmpty(view)),
      onlines: tell((rest: string[]) => host.lines(view, rest)),
      onselectmore: tell(() => host.selectAll()),
      onundo: tell(() => host.undo()),
      onredo: tell(() => host.redo()),
      onfocus: tell(() => host.focused(view)),
      onblur: tell(() => host.blurred(view)),
      onadd: tell((latex: string) => host.add(view, latex)),
      onrange: tell((range: Range) => host.range(view, range))
    };
  }

  /** On the way down to the field, so that it never sees a key that is not for a formula. */
  #key(e: KeyboardEvent): void {
    const command = (e.ctrlKey || e.metaKey) && !e.getModifierState('AltGraph');
    if (e.isComposing || /^(Shift|CapsLock|AltGraph|Dead)$/.test(e.key)) return;
    const far = farKey(e);
    if (far) {
      take(e);
      this.#host.far(far);
      return;
    }
    if (this.attrs.src === '') this.#typed = '';
    if (command || (e.key.length > 1 && e.key !== 'Backspace' && e.key !== 'Enter')) {
      this.#typed = null;
      return;
    }
    if (e.key === '$' && this.inline && this.attrs.src === '') {
      take(e);
      this.#host.alone(this);
      return;
    }
    if (this.#typed === null) return;
    if (e.key === 'Backspace') {
      this.#typed = this.#typed.slice(0, -1);
      return;
    }
    const key = e.key === 'Enter' ? '\n' : e.key;
    if (!this.inline && startsSentence(this.#typed, key, knownNames())) {
      take(e);
      this.#host.words(this, this.#typed + key);
      return;
    }
    this.#typed += key;
  }

  /** The line goes on to the right of the formula, and a click there means its end. */
  #press(e: PointerEvent): void {
    this.#typed = null;
    if (e.button !== 0 || e.target !== this.dom) return;
    e.preventDefault();
    this.focus('end');
  }
}

function take(e: Event): void {
  e.preventDefault();
  e.stopPropagation();
}

export const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

/** Whether a key goes to the very beginning (-1) or the end (1) of everything that is written. */
export function farKey(e: KeyboardEvent): -1 | 1 | null {
  if (e.shiftKey || e.altKey || !(isMac ? e.metaKey : e.ctrlKey)) return null;
  const [up, down] = isMac ? ['ArrowUp', 'ArrowDown'] : ['Home', 'End'];
  return e.key === up ? -1 : e.key === down ? 1 : null;
}
