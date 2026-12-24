import { newId } from '../../board/ids';
import type { Color, NoteDoc, NoteNode } from '../../board/types';
import { questionIn, stillAsking } from '../../ui/math/question';
import type { OwnLine } from '../registry';

/**
 * What is written in a note, as plain JSON. Pure, and without the editor: a board full of notes
 * that nobody is writing in never needs it.
 *
 * Every function gives back the same document when there was nothing to change, and shares
 * everything that stayed the same.
 */

/** A line of math in a note: `math` on a line of its own, `imath` inside a sentence. */
export interface MathAttrs {
  id: string;
  /** LaTeX. */
  src: string;
  color: Color | null;
  /** Ends of its slider, when they were chosen. */
  range: [from: number, to: number] | null;
}

export type Marks = NonNullable<NoteNode['marks']>;

export const isMath = (node: NoteNode): boolean => node.type === 'math' || node.type === 'imath';

export const mathNode = (type: 'math' | 'imath', attrs: Partial<MathAttrs> = {}): NoteNode => ({
  type,
  attrs: { id: newId(), src: '', color: null, range: null, ...attrs }
});

/** A note nobody has written in yet. */
export const emptyDoc = (how: 'text' | 'math'): NoteDoc => ({
  type: 'doc',
  content: [how === 'math' ? mathNode('math') : { type: 'paragraph' }]
});

/** True when there is nothing to see in it. */
export function isEmpty(doc: NoteNode): boolean {
  if (isMath(doc)) return !(doc.attrs?.src as string | undefined)?.trim();
  if (doc.text !== undefined) return doc.text.trim() === '';
  return (doc.content ?? []).every(isEmpty);
}

/** What an empty note says before the first key, so that nobody wonders how to begin. */
export function hintFor(doc: NoteDoc): string | null {
  const [first, ...rest] = doc.content ?? [];
  if (!first || rest.length > 0 || !isEmpty(doc)) return null;
  if (first.type === 'math') return 'Math. Enter for words.';
  return first.type === 'paragraph' && !first.content ? 'Words. $ for math.' : null;
}

function* mathIn(node: NoteNode): Generator<NoteNode> {
  if (isMath(node)) yield node;
  else for (const child of node.content ?? []) yield* mathIn(child);
}

const known = new WeakMap<NoteDoc, OwnLine[]>();

/** The lines of math in it as the board sees them, in reading order. */
export function linesOf(doc: NoteDoc): OwnLine[] {
  let lines = known.get(doc);
  if (!lines) {
    lines = [...mathIn(doc)].map((node, order) => {
      const { id, src, color } = node.attrs as unknown as MathAttrs;
      return { id, src: questionIn(src) ?? src, order, ...(color ? { color } : {}) };
    });
    known.set(doc, lines);
  }
  return lines;
}

/** Changes nodes where `change` gives another one back. */
function mapped<T extends NoteNode>(node: T, change: (node: NoteNode) => NoteNode): T {
  const next = change(node) as T;
  if (!next.content) return next;
  let same = true;
  const content = next.content.map((child) => {
    const made = mapped(child, change);
    if (made !== child) same = false;
    return made;
  });
  return same ? next : { ...next, content };
}

/** Changes attributes of one line of math. */
export const withMath = (doc: NoteDoc, id: string, attrs: Partial<MathAttrs>): NoteDoc =>
  changed(doc, id, () => attrs);

/** Puts another formula in place of one of its lines, as the board sees them. */
export const withLine = (doc: NoteDoc, id: string, src: string): NoteDoc =>
  changed(doc, id, (now) => ({ src: stillAsking(now.src, src) }));

function changed(doc: NoteDoc, id: string, how: (now: MathAttrs) => Partial<MathAttrs>): NoteDoc {
  return mapped(doc, (node) => {
    if (!isMath(node) || node.attrs?.id !== id) return node;
    const now = node.attrs as unknown as MathAttrs;
    const next = { ...now, ...how(now) };
    const isSame = Object.entries(next).every(([k, v]) => Object.is(now[k as keyof MathAttrs], v));
    return isSame ? node : { ...node, attrs: next };
  });
}

/** Adds a line of math above the paragraph or line that holds the given one. */
export function withLineAbove(doc: NoteDoc, id: string, src: string): NoteDoc {
  const content = doc.content ?? [];
  const at = content.findIndex((block) => [...mathIn(block)].some((node) => node.attrs?.id === id));
  if (at < 0) return doc;
  return { ...doc, content: content.toSpliced(at, 0, mathNode('math', { src })) };
}

/** Passes every id in it through `fresh`, for copies. */
export const renameIds = (doc: NoteDoc, fresh: (id: string) => string): NoteDoc =>
  mapped(doc, (node) => {
    if (!isMath(node)) return node;
    const id = node.attrs?.id as string;
    const next = fresh(id);
    return next === id ? node : { ...node, attrs: { ...node.attrs, id: next } };
  });

/** Everything in it as plain text, with LaTeX between dollars. */
export function wordsOf(node: NoteNode): string {
  const src = (n: NoteNode) => ((n.attrs?.src as string | undefined) ?? '').trim();
  if (node.type === 'imath') return src(node) && `$${src(node)}$`;
  if (node.type === 'math') return src(node) && `$$${src(node)}$$`;
  if (node.type === 'hard_break') return '\n';
  if (node.text !== undefined) return node.text;
  const parts = (node.content ?? []).map(wordsOf);
  const inline = node.type === 'paragraph' || node.type === 'heading';
  if (node.type === 'bullet_list') return parts.map((p) => item('- ', p)).join('\n');
  if (node.type === 'ordered_list') return parts.map((p, i) => item(`${i + 1}. `, p)).join('\n');
  return parts.join(inline ? '' : '\n');
}

/** What belongs to an item of a list stands under its first word. */
const item = (sign: string, words: string): string =>
  sign + words.replaceAll('\n', '\n' + ' '.repeat(sign.length));

/**
 * The part worth showing when nobody is writing: without the empty lines at the end, which are
 * only there for the caret.
 */
export function shownOf(doc: NoteDoc): readonly NoteNode[] {
  const content = doc.content ?? [];
  const last = content.findLastIndex((block) => !isEmpty(block));
  return content.slice(0, Math.max(last, 0) + 1);
}

// ——— drawing ———

/** Inline content as it nests: neighbours with the same mark share one element. */
export type Piece =
  | { readonly node: NoteNode }
  | { readonly mark: Marks[number]; readonly inside: readonly Piece[] };

/** Nests inline content by its marks exactly like the editor does, so that both look the same. */
export function pieces(content: readonly NoteNode[], depth = 0): Piece[] {
  const out: Piece[] = [];
  for (let i = 0; i < content.length; ) {
    const mark = content[i].marks?.[depth];
    if (!mark) {
      out.push({ node: content[i++] });
      continue;
    }
    let end = i + 1;
    while (end < content.length && sameMark(content[end].marks?.[depth], mark)) end++;
    out.push({ mark, inside: pieces(content.slice(i, end), depth + 1) });
    i = end;
  }
  return out;
}

const sameMark = (a: Marks[number] | undefined, b: Marks[number]): boolean =>
  a?.type === b.type && a.attrs?.name === b.attrs?.name;
