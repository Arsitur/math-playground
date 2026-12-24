import { AllSelection, EditorState, NodeSelection, TextSelection, type Command } from 'prosemirror-state';
import { describe, expect, it, vi } from 'vitest';
import type { NoteDoc, NoteNode } from '../../../src/lib/board/types';
import { changeTo } from '../../../src/lib/objects/note/change-to';
import { formatOf, heading, highlight, ink, list, toggle } from '../../../src/lib/objects/note/commands';
import { linesOf, withLine, withLineAbove, wordsOf } from '../../../src/lib/objects/note/doc';
import { renewed, sliceOfText, withFormulas } from '../../../src/lib/objects/note/paste';
import { fromJson, toJson } from '../../../src/lib/objects/note/schema';
import { doc, h, imath, li, math, ol, p, text, ul } from './docs';

// typing is read by a real field, which needs a page; here it is enough to see what it was given
vi.mock('../../../src/lib/ui/math/scribe', () => ({ readLine: (line: string) => `⌨${line}` }));

const strong = { type: 'strong' };
const blue = { type: 'color', attrs: { name: 'blue' } };

const stateOf = (json: NoteDoc): EditorState => EditorState.create({ doc: fromJson(json) });
const jsonOf = (state: EditorState): NoteDoc => toJson(state.doc) as NoteDoc;

describe('saving and reading', () => {
  const note = doc(
    h(2, text('Titlu')),
    p(text('a '), imath('m', 'x^2'), text(' b', blue, strong), { type: 'hard_break' }),
    ul(li(p(text('c'))), li(p(), ol(li(math('n', 'y')))))
  );

  it('gives back the very same document', () => {
    expect(toJson(fromJson(note))).toBe(note);
  });

  it('gives back the same parts where nothing changed', () => {
    const state = stateOf(note);
    const next = jsonOf(state.apply(state.tr.insertText('!', 6)));
    expect(next.content![0]).toEqual(h(2, text('Titlu!')));
    expect(next.content![1]).toBe(note.content![1]);
    expect(next.content![2]).toBe(note.content![2]);
  });

  it('keeps the words of a document it does not know', () => {
    const strange = doc(
      { type: 'table', content: [{ type: 'row', content: [text('celule')] }] },
      p(text('text', { type: 'blink' }, blue, { type: 'color', attrs: { name: 'nope' } })),
      p(math('m', 'x=1')),
      math('n', 'y=2')
    );
    const read = toJson(fromJson(strange)) as NoteDoc;
    expect(wordsOf(read)).toBe('celule\ntext\n$x=1$\n$$y=2$$');
    expect(read.content![1].content![0].marks).toEqual([blue]);
    expect(linesOf(read).map((l) => l.id)).toEqual(['m', 'n']);
  });

  it('makes a note that can be written in out of nothing', () => {
    expect(toJson(fromJson({ type: 'doc' }))).toEqual(doc(p()));
    expect(toJson(fromJson({ type: 'doc', content: [] }))).toEqual(doc(p()));
  });
});

describe('the smallest change to another document', () => {
  const into = (from: NoteDoc, to: NoteDoc, follow = false) => {
    const state = stateOf(from);
    return { state, tr: changeTo(state, fromJson(to), follow) };
  };

  it('is none when they say the same', () => {
    expect(into(doc(p(text('a'))), doc(p(text('a')))).tr).toBeNull();
  });

  it('leaves the caret where it is when something else changes', () => {
    const note = doc(math('m', 'dx=0.5'), p(text('unu doi')));
    let state = stateOf(note);
    state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 6)));
    const tr = changeTo(state, fromJson(withLine(note, 'm', 'dx=0.25')))!;
    expect(tr.selection.head).toBe(6);
    expect(jsonOf(state.apply(tr))).toEqual(withLine(note, 'm', 'dx=0.25'));
  });

  it('keeps a formula selected while its own number changes', () => {
    const note = doc(p(text('fie ')), math('m', 'dx=0.5'));
    let state = stateOf(note);
    state = state.apply(state.tr.setSelection(NodeSelection.create(state.doc, 6)));
    const next = state.apply(changeTo(state, fromJson(withLine(note, 'm', 'dx=0.4')))!);
    expect(next.selection).toBeInstanceOf(NodeSelection);
    expect((next.selection as NodeSelection).node.attrs.src).toBe('dx=0.4');
  });

  it('moves the caret along with what is put in front of it', () => {
    const note = doc(math('m', 'k'), p(text('unu')));
    let state = stateOf(note);
    state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 4)));
    const next = state.apply(changeTo(state, fromJson(withLineAbove(note, 'm', 'k=1')))!);
    expect(next.selection.head).toBe(5);
  });

  it('puts the caret at the end of what changed when it follows', () => {
    const undone = into(doc(p(text('unu trei'))), doc(p(text('unu doi trei'))), true).tr!;
    expect(undone.selection.head).toBe(9);
    // the same letters on both sides of the change
    const doubled = into(doc(p(text('aa'))), doc(p(text('aaa'))), true).tr!;
    expect(doubled.doc.textContent).toBe('aaa');
  });

  it('gets there from any note to any other', () => {
    const random = seeded(7);
    const notes = Array.from({ length: 60 }, () => someNote(random));
    for (const from of notes) {
      for (const to of notes.slice(0, 20)) {
        const { state, tr } = into(from, to, random() < 0.5);
        const got = tr ? state.apply(tr).doc : state.doc;
        got.check();
        expect(toJson(got)).toEqual(to);
      }
    }
  });
});

describe('text from elsewhere', () => {
  const read = (source: string): string => wordsOf(doc(...contentOf(sliceOfText(source).content)));
  const contentOf = (fragment: { toJSON(): NoteNode[] | null }): NoteNode[] => fragment.toJSON() ?? [];

  it('turns LaTeX between dollars into formulas', () => {
    expect(read('fie $\\frac12$ și \\(\\alpha\\).')).toBe('fie $\\frac12$ și $\\alpha$.');
    expect(sliceOfText('fie $x$').content.firstChild!.childCount).toBe(2);
  });

  it('reads what people type between dollars like typing', () => {
    expect(read('$x+1/2$')).toBe('$⌨x+1/2$');
  });

  it('leaves money alone', () => {
    for (const money of ['$5 and $10', 'costă 5$', '$ 5 $', 'de la $5 la $7.']) {
      expect(sliceOfText(money).content.firstChild!.textContent, money).toBe(money);
    }
  });

  it('gives a formula between double dollars its own line, also over several lines', () => {
    const { content } = sliceOfText('suma\n$$\n\\sum_{n}\nn\n$$\nși gata');
    expect(content.childCount).toBe(3);
    expect(content.child(1).type.name).toBe('math');
    expect(content.child(1).attrs.src).toBe('\\sum_{n} n');
    expect(content.child(0).textContent).toBe('suma');
    expect(content.child(2).textContent).toBe('și gata');
  });

  it('sees headings, lists and bold words', () => {
    expect(contentOf(sliceOfText('# Unu\n### Doi\n- a\n- b\n1. c\n\ntext **tare** aici').content)).toEqual([
      h(1, text('Unu')),
      h(2, text('Doi')),
      ul(li(p(text('a'))), li(p(text('b')))),
      ol(li(p(text('c')))),
      p(),
      p(text('text '), text('tare', strong), text(' aici'))
    ]);
  });

  it('keeps signs that only look like something', () => {
    for (const plain of ['-5 grade', '#hashtag', '2 * 3 * 4', '1.5 metri', '** nu **']) {
      expect(contentOf(sliceOfText(plain).content), plain).toEqual([p(text(plain))]);
    }
  });

  it('joins the sentence it is put into at both ends', () => {
    const { openStart, openEnd } = sliceOfText('un cuvânt');
    expect([openStart, openEnd]).toEqual([1, 1]);
    expect(sliceOfText('$$x\\,$$').openStart).toBe(0);
  });

  it('finds dollars in text that is formatted already', () => {
    const bold = fromJson(doc(p(text('a $x\\,y$ b', strong)))).slice(0);
    const [, found] = contentOf(withFormulas(bold).content)[0].content!;
    expect(found).toMatchObject({ type: 'imath', attrs: { src: 'x\\,y' }, marks: [strong] });
  });

  it('gives a formula a new id only when its own is taken', () => {
    const slice = fromJson(doc(math('here', '1'), math('new', '2'), math('new', '3'))).slice(0);
    const ids = renewed(slice, (id) => id === 'here').content.content.map((n) => n.attrs.id);
    expect(ids[0]).not.toBe('here');
    expect(ids[1]).toBe('new');
    expect(ids[2]).not.toBe('new');
    expect(new Set(ids).size).toBe(3);
  });
});

describe('what the bar does', () => {
  const run = (json: NoteDoc, command: Command, select: [number, number]): EditorState => {
    let state = stateOf(json);
    state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, ...select)));
    command(state, (tr) => (state = state.apply(tr)));
    return state;
  };
  const everything = (json: NoteDoc, command: Command): NoteDoc => {
    let state = stateOf(json);
    state = state.apply(state.tr.setSelection(new AllSelection(state.doc)));
    command(state, (tr) => (state = state.apply(tr)));
    return jsonOf(state);
  };
  const note = doc(p(text('unu '), imath('m', 'x', { color: 'red' }), text(' doi')), math('n', 'y'));

  it('colours words, and formulas like the words around them', () => {
    const all = everything(note, ink('blue'));
    expect(all.content![0].content!.map((n) => n.marks)).toEqual([[blue], [blue], [blue]]);
    expect(linesOf(all).map((l) => l.color)).toEqual([undefined, 'blue']);
    const none = everything(all, ink('ink'));
    expect(none.content![0].content!.every((n) => !n.marks)).toBe(true);
    expect(linesOf(none).every((l) => !l.color)).toBe(true);
  });

  it('gives one colour the place of another', () => {
    const state = run(doc(p(text('abc', blue))), ink('red'), [2, 3]);
    expect(jsonOf(state).content![0].content!.map((n) => n.marks![0].attrs!.name)).toEqual([
      'blue',
      'red',
      'blue'
    ]);
  });

  it('colours what is written next when nothing is selected', () => {
    let state = run(doc(p(text('ab'))), ink('blue'), [3, 3]);
    expect(formatOf(state).strong).toBe(false);
    state = state.apply(state.tr.insertText('c'));
    expect(jsonOf(state).content![0].content).toEqual([text('ab'), text('c', blue)]);
  });

  it('says a word is bold only when all of it is', () => {
    const half = doc(p(text('ab', strong), text('cd')));
    expect(formatOf(run(half, () => true, [1, 3])).strong).toBe(true);
    expect(formatOf(run(half, () => true, [1, 5])).strong).toBe(false);
    expect(formatOf(run(half, toggle('strong'), [1, 5])).strong).toBe(true);
  });

  it('knows the colour of the marker', () => {
    const marked = run(doc(p(text('abc'))), highlight('yellow'), [1, 4]);
    expect(formatOf(marked).highlight).toBe('yellow');
    expect(formatOf(run(jsonOf(marked), highlight(null), [1, 4])).highlight).toBeNull();
  });

  it('turns lines into headings and back', () => {
    const title = run(doc(p(text('a'))), heading(1), [1, 1]);
    expect(formatOf(title).heading).toBe(1);
    expect(formatOf(run(jsonOf(title), heading(2), [1, 1])).heading).toBe(2);
    expect(formatOf(run(jsonOf(title), heading(1), [1, 1])).heading).toBe(0);
  });

  it('makes lists, changes their kind and takes them apart', () => {
    const made = run(doc(p(text('a')), p(text('b'))), list('bullet_list'), [1, 5]);
    expect(jsonOf(made)).toEqual(doc(ul(li(p(text('a'))), li(p(text('b'))))));
    const other = run(jsonOf(made), list('ordered_list'), [3, 3]);
    expect(formatOf(other).list).toBe('ordered_list');
    expect(formatOf(run(jsonOf(other), list(null), [3, 3])).list).toBeNull();
  });
});

function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

/** A small note made of pieces that repeat a lot, which is what makes finding differences hard. */
function someNote(random: () => number): NoteDoc {
  const pick = <T>(all: readonly T[]): T => all[Math.floor(random() * all.length)];
  const some = <T>(most: number, make: () => T): T[] =>
    Array.from({ length: 1 + Math.floor(random() * most) }, make);
  const formula = (make: typeof math) => () => make(pick(['a', 'b']), pick(['x', 'xx']));
  const words = (): NoteNode[] =>
    some(3, () => pick([() => text(pick(['a', 'aa', 'ab'])), formula(imath)])());
  const blocks = (deep: number): NoteNode[] =>
    some(3, () => {
      const kind = random();
      if (kind < 0.25) return formula(math)();
      if (kind < 0.45 && deep > 0) return pick([ul, ol])(...some(2, () => li(...blocks(deep - 1))));
      if (kind < 0.55) return h(pick([1, 2]), ...words());
      return p(...(random() < 0.2 ? [] : words()));
    });
  return joined(doc(...blocks(2)));
}

/** Pieces of text next to each other are one piece in a saved note. */
function joined<T extends NoteNode>(node: T): T {
  if (!node.content) return node;
  const content: NoteNode[] = [];
  for (const child of node.content) {
    const last = content.at(-1);
    if (child.text !== undefined && last?.text !== undefined) {
      content[content.length - 1] = text(last.text + child.text);
    } else content.push(joined(child));
  }
  return { ...node, content };
}
