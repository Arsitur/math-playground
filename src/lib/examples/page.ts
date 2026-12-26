import { boundsOf, grow } from '../board/geometry';
import { newId } from '../board/ids';
import type {
  BoardObject,
  Box,
  CellsObject,
  Color,
  IdeaObject,
  MapsObject,
  MathRow,
  NoteNode,
  ObjectOf,
  ObjectType,
  PlaneObject,
  SpaceObject,
  TableObject,
  ThreadObject
} from '../board/types';
import { definedNames, textToLatex } from '../math/parse';
import { mathNode } from '../objects/note/doc';
import { kindOf } from '../objects/registry';
import { newRow } from '../objects/rows/rows';

/** One of the boards that come with the app: something to take apart. */
export interface Example {
  /** In the address of the page: `#example/circle`. */
  id: string;
  title: string;
  /** What books call it. */
  topic: string;
  /** What there is to do with it, in one line. */
  about: string;
  /** What it is about, as one formula in LaTeX. */
  face: string;
  draw(page: Page): void;
}

/** A line of math in a note, which other things can show. */
export type Written = NoteNode & { attrs: { id: string; src: string } };
/** A row of a plane or of anything else with rows: a line from a note, or one of its own. */
export type Row = string | Written | readonly [line: string | Written, how: Partial<MathRow>];

type Init<T extends ObjectType, Where = [x: number, y: number, w: number, h: number]> = Partial<
  Omit<ObjectOf<T>, keyof Box | 'id' | 'type' | 'rows'>
> & { box: Where; rows?: Row[] };
/** A table is as large as what is in it. */
type Corner = [x: number, y: number];

/** Room between what an idea holds and its frame, and for its title. */
const EDGE = 28;
const TITLE = 26;

/**
 * Writes an example the way a person would: notes first, then what is made from them. Math is
 * written as it is typed. Everything gets a new id every time, because an example that somebody
 * has changed is a board like any other.
 */
export class Page {
  readonly objects: BoardObject[] = [];
  readonly #words = new Set<string>();
  /** The note in which a line is. */
  readonly #home = new Map<string, string>();
  #born = Date.now();

  /** A line of math, as it is typed. */
  math(typed: string, how: { color?: Color; range?: [number, number] } = {}): Written {
    return mathNode('math', { src: this.#latex(typed), ...how }) as Written;
  }

  /**
   * A note. Text that starts with `# ` is a heading; `$…$` in it is math, `**…**` is bold, and
   * `[words](blue)` and `$x^2$(blue)` have a colour.
   */
  note(x: number, y: number, content: readonly (string | Written)[], w = 440): string {
    const blocks = content.map((block) => (typeof block === 'string' ? this.#text(block) : block));
    const size = 22;
    const h = heightOf(blocks, size, w);
    const id = this.#add('note', { x, y, w, h, size, fixed: true, doc: { type: 'doc', content: blocks } });
    for (const block of blocks) {
      for (const node of [block, ...(block.content ?? [])]) {
        if (node.attrs?.id) this.#home.set(node.attrs.id as string, id);
      }
    }
    return id;
  }

  plane(init: Init<'plane'> & { window: [x0: number, x1: number, y0: number, y1: number] }): string {
    const { window, ...rest } = init;
    const [x0, x1, y0, y1] = window;
    return this.#show('plane', { ...rest, view: { x0, x1, y0, y1 } });
  }
  space = (init: Init<'space'>): string => this.#show('space', init);
  maps = (init: Init<'maps'>): string => this.#show('maps', init);
  table = (init: Init<'table', Corner>): string => this.#show('table', init);
  cells = (init: Init<'cells', Corner>): string => this.#show('cells', init);
  /**
   * `learns` is the function that it imitates. Without it, it tells two kinds of points apart. It
   * needs a name, or it would get one that is free on the board that happens to be open.
   */
  net({ learns, ...init }: Init<'net'> & { name: string; learns?: Row }): string {
    if (learns === undefined) return this.#show('net', init);
    const row = this.#row(learns, []);
    const id = this.#show('net', { ...init, data: { kind: 'board', noise: 0, seed: 1, row } });
    this.#tie([row], id);
    return id;
  }

  /** A frame with a title around some things, or a standalone header when `held` is empty. */
  idea(title: string, held: readonly string[], how: Partial<IdeaObject> = {}): string {
    const things = this.objects.filter((o) => held.includes(o.id));
    const found = boundsOf(things);
    const box = found
      ? { ...grow(found, EDGE), y: grow(found, EDGE).y - TITLE, h: grow(found, EDGE).h + TITLE }
      : { x: how.x ?? 0, y: how.y ?? 0, w: how.w ?? 420, h: how.h ?? 44 };
    const id = this.#add('idea', { title, ...box, ...how });
    for (const o of this.objects) if (held.includes(o.id)) o.idea = id;
    return id;
  }

  /** "b came from a." */
  thread(a: string, b: string, label = '', kind: ThreadObject['kind'] = 'link'): void {
    this.objects.push({
      ...{ id: newId(), type: 'thread', idea: null, born: this.#born++ },
      ...{ x: 0, y: 0, w: 0, h: 0, a, b, label, kind }
    });
  }

  #show<T extends 'plane' | 'space' | 'maps' | 'table' | 'cells' | 'net'>(
    type: T,
    { box: [x, y, w, h], rows, ...init }: Init<T, [x: number, y: number, w?: number, h?: number]>
  ): string {
    const made: MathRow[] = [];
    for (const row of rows ?? []) made.push(this.#row(row, made));
    const place = { x, y, ...(w && { w }), ...(h && { h }) };
    const id = this.#add(type, { ...init, ...place, ...(rows && { rows: made }) } as object);
    this.#tie(made, id);
    return id;
  }

  /** Threads to something from the notes whose lines it shows. */
  #tie(rows: readonly MathRow[], id: string): void {
    const from = new Set(rows.flatMap(({ ref }) => (ref ? [this.#home.get(ref)] : [])));
    for (const note of from) if (note) this.thread(note, id, '', 'view');
  }

  #row(row: Row, before: readonly MathRow[]): MathRow {
    const [line, how] = Array.isArray(row) ? (row as [string | Written, Partial<MathRow>]) : [row as string | Written, {}];
    const { src, ref } =
      typeof line === 'string'
        ? { src: this.#latex(line), ref: undefined }
        : { src: line.attrs.src, ref: line.attrs.id };
    return newRow(before, { src, ...(ref && { ref }), ...(how.color && { chosen: true }), ...how });
  }

  #add<T extends ObjectType>(type: T, init: Partial<ObjectOf<T>>): string {
    const { create } = kindOf({ type } as ObjectOf<T>);
    const at = { x: init.x ?? 0, y: init.y ?? 0 };
    const id = newId();
    const object = { ...create!(at, init as never), id, idea: null, born: this.#born++ };
    // frames lie behind what they hold
    if (type === 'idea') this.objects.unshift(object as unknown as BoardObject);
    else this.objects.push(object as unknown as BoardObject);
    return id;
  }

  #latex(typed: string): string {
    const src = textToLatex(typed, this.#words);
    if (src === null) throw new Error(`This cannot be read: ${typed}`);
    for (const name of definedNames(typed, { format: 'text' })) this.#words.add(name);
    return src;
  }

  #text(line: string): NoteNode {
    const heading = /^(#{1,2}) /.exec(line);
    const content = this.#inline(heading ? line.slice(heading[0].length) : line);
    return heading
      ? { type: 'heading', attrs: { level: heading[1].length }, content }
      : { type: 'paragraph', content };
  }

  #inline(text: string): NoteNode[] {
    const nodes: NoteNode[] = [];
    for (const [part, math, ink, bold, words, color] of text.matchAll(
      /\$([^$]+)\$(?:\((\w+)\))?|\*\*([^*]+)\*\*|\[([^\]]+)\]\((\w+)\)|(?:(?!\$[^$]+\$|\*\*[^*]+\*\*|\[[^\]]+\]\(\w+\))[^])+/g
    )) {
      if (math) nodes.push(mathNode('imath', { src: this.#latex(math), ...(ink && { color: ink as Color }) }));
      else if (bold) nodes.push({ type: 'text', text: bold, marks: [{ type: 'strong' }] });
      else if (words) nodes.push({ type: 'text', text: words, marks: [{ type: 'color', attrs: { name: color } }] });
      else nodes.push({ type: 'text', text: part });
    }
    return nodes;
  }
}

/** About how high a note will be. It measures itself as soon as it can be seen. */
function heightOf(blocks: readonly NoteNode[], size: number, w: number): number {
  let h = 0;
  for (const block of blocks) {
    const src = block.attrs?.src as string | undefined;
    if (src !== undefined) {
      h += size * (/\\frac|\\sum|\\int|pmatrix|bmatrix/.test(src) ? 2.9 : 1.75);
      continue;
    }
    const chars = (block.content ?? []).reduce((n, { text, attrs }) => n + (text ?? (attrs?.src as string)).length, 0);
    const large = block.type === 'heading' ? 1.5 : 1;
    h += Math.max(1, Math.ceil((chars * size * large * 0.47) / w)) * size * large * 1.45;
  }
  return Math.round(h);
}

export type { CellsObject, MapsObject, PlaneObject, SpaceObject, TableObject };
