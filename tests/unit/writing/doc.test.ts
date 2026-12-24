import { describe, expect, it } from 'vitest';
import type { NoteDoc, NoteNode } from '../../../src/lib/board/types';
import {
  emptyDoc,
  hintFor,
  isEmpty,
  linesOf,
  mathNode,
  pieces,
  renameIds,
  shownOf,
  withLine,
  withLineAbove,
  withMath,
  wordsOf,
  type Marks,
  type Piece
} from '../../../src/lib/objects/note/doc';
import { doc, h, imath, li, math, p, text, ul } from './docs';

const strong: Marks[number] = { type: 'strong' };
const em: Marks[number] = { type: 'em' };
const blue: Marks[number] = { type: 'color', attrs: { name: 'blue' } };
const red: Marks[number] = { type: 'color', attrs: { name: 'red' } };

const story = doc(
  h(1, text('Arii')),
  p(text('Fie '), imath('a', 'f(x)=x^2'), text(', pe care '), text('o tăiem', strong), text('.')),
  math('b', 'dx=0.5', { color: 'yellow' }),
  ul(li(p(text('suma '), imath('c', '\\sum f(x)dx'))), li(math('d', 'x=0\\to 3'))),
  p()
);

describe('lines of math in a note', () => {
  it('come in reading order, from sentences and lists too', () => {
    expect(linesOf(story)).toEqual([
      { id: 'a', src: 'f(x)=x^2', order: 0 },
      { id: 'b', src: 'dx=0.5', order: 1, color: 'yellow' },
      { id: 'c', src: '\\sum f(x)dx', order: 2 },
      { id: 'd', src: 'x=0\\to 3', order: 3 }
    ]);
  });

  it('are the same list as long as the document is the same', () => {
    expect(linesOf(story)).toBe(linesOf(story));
  });

  it('are none in a note of words', () => {
    expect(linesOf(doc(p(text('doar cuvinte'))))).toEqual([]);
    expect(linesOf({ type: 'doc' })).toEqual([]);
  });
});

describe('changing one line', () => {
  it('leaves everything around it as it was', () => {
    const next = withLine(story, 'b', 'dx=0.1');
    expect(linesOf(next)[1]).toEqual({ id: 'b', src: 'dx=0.1', order: 1, color: 'yellow' });
    expect(linesOf(story)[1].src).toBe('dx=0.5');
    next.content!.forEach((block, i) => {
      if (i !== 2) expect(block).toBe(story.content![i]);
    });
  });

  it('reaches into sentences and lists', () => {
    const inSentence = withLine(story, 'a', 'f(x)=x^3');
    expect(inSentence.content![1].content![1].attrs!.src).toBe('f(x)=x^3');
    expect(inSentence.content![1].content![0]).toBe(story.content![1].content![0]);
    const inList = withLine(story, 'd', 'x=0\\to 9');
    expect(linesOf(inList)[3].src).toBe('x=0\\to 9');
    expect(inList.content![3].content![0]).toBe(story.content![3].content![0]);
  });

  it('gives back the same document when nothing is different', () => {
    expect(withLine(story, 'b', 'dx=0.5')).toBe(story);
    expect(withLine(story, 'nowhere', 'x=1')).toBe(story);
    expect(withMath(story, 'b', { color: 'yellow', src: 'dx=0.5' })).toBe(story);
    expect(withMath(story, 'b', {})).toBe(story);
  });

  it('changes only the attributes it is given', () => {
    const next = withMath(story, 'b', { range: [0, 1] });
    expect(next.content![2].attrs).toEqual({ id: 'b', src: 'dx=0.5', color: 'yellow', range: [0, 1] });
  });

  it('takes two lines with the same id for what they are: copies', () => {
    const twice = doc(math('a', '1'), p(imath('a', '1')));
    expect(linesOf(withLine(twice, 'a', '2')).map((l) => l.src)).toEqual(['2', '2']);
  });
});

describe('a question', () => {
  const asking = doc(math('q', '2+3='), p(text('Suma e '), imath('s', '\\sum x\\,dx =')), math('d', 'a='));

  it('reaches the board without its equals sign, and a definition on its way as it is', () => {
    expect(linesOf(asking).map((line) => line.src)).toEqual(['2+3', '\\sum x\\,dx', 'a=']);
  });

  it('is still one when the board changes a number in it', () => {
    const next = withLine(asking, 'q', '4+3');
    expect(wordsOf(next)).toContain('$$4+3=$$');
    expect(linesOf(next)[0].src).toBe('4+3');
    // nothing is different
    expect(withLine(asking, 'q', '2+3')).toBe(asking);
    expect(withLine(asking, 'q', '2+3=')).toBe(asking);
    expect(wordsOf(withLine(asking, 'd', 'a=1'))).toContain('$$a=1$$');
  });
});

describe('a line above', () => {
  it('is a new block above the one that holds the line', () => {
    const next = withLineAbove(story, 'a', 'k=1');
    expect(next.content!.map((b) => b.type)).toEqual([
      'heading',
      'math',
      'paragraph',
      'math',
      'bullet_list',
      'paragraph'
    ]);
    expect(next.content![1].attrs).toMatchObject({ src: 'k=1', color: null, range: null });
    expect(next.content![1].attrs!.id).toMatch(/\S/);
    expect(linesOf(next).map((l) => l.src)[0]).toBe('k=1');
  });

  it('goes above the whole list when the line is in one', () => {
    const next = withLineAbove(story, 'd', 'k=1');
    expect(next.content!.map((b) => b.type).slice(2, 5)).toEqual(['math', 'math', 'bullet_list']);
    expect(next.content![4]).toBe(story.content![3]);
  });

  it('does nothing for a line that is not there', () => {
    expect(withLineAbove(story, 'nowhere', 'k=1')).toBe(story);
  });
});

describe('copies', () => {
  it('get new ids everywhere and keep the rest', () => {
    const next = renameIds(story, (id) => `${id}2`);
    expect(linesOf(next).map((l) => l.id)).toEqual(['a2', 'b2', 'c2', 'd2']);
    expect(linesOf(next).map((l) => l.src)).toEqual(linesOf(story).map((l) => l.src));
    expect(next.content![0]).toBe(story.content![0]);
    expect(linesOf(story).map((l) => l.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('are the same document when no id changes', () => {
    expect(renameIds(story, (id) => id)).toBe(story);
  });
});

describe('an empty note', () => {
  it('has one empty line to begin with, of words or of math', () => {
    expect(emptyDoc('text')).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] });
    const made = emptyDoc('math').content![0];
    expect(made).toMatchObject({ type: 'math', attrs: { src: '', color: null, range: null } });
    expect(emptyDoc('math').content![0].attrs!.id).not.toBe(made.attrs!.id);
  });

  it('is one with nothing to see in it', () => {
    for (const empty of [
      emptyDoc('text'),
      emptyDoc('math'),
      { type: 'doc' } as NoteDoc,
      doc(p(text('  ')), p()),
      doc(math('a', '  ')),
      doc(ul(li(p()))),
      doc(p(imath('a', '')))
    ]) {
      expect(isEmpty(empty), JSON.stringify(empty)).toBe(true);
    }
    expect(isEmpty(doc(p(), p(text('a'))))).toBe(false);
    expect(isEmpty(doc(math('a', '1')))).toBe(false);
    expect(isEmpty(doc(p(imath('a', 'x'))))).toBe(false);
  });

  it('says how to begin until the first key', () => {
    expect(hintFor(emptyDoc('text'))).toBe('Words. $ for math.');
    expect(hintFor(emptyDoc('math'))).toBe('Math. Enter for words.');
    // a space is a key too, and a list is a decision
    expect(hintFor(doc(p(text(' '))))).toBeNull();
    expect(hintFor(doc(ul(li(p()))))).toBeNull();
    expect(hintFor(doc(h(1)))).toBeNull();
    expect(hintFor(doc(p(), p()))).toBeNull();
    expect(hintFor(doc(math('a', '1')))).toBeNull();
    expect(hintFor({ type: 'doc' })).toBeNull();
  });
});

describe('what is shown at rest', () => {
  it('leaves out the empty lines at the end', () => {
    expect(shownOf(story)).toEqual(story.content!.slice(0, 4));
    expect(shownOf(doc(p(text('a')), p(), math('b', ''), p()))).toHaveLength(1);
  });

  it('keeps the empty lines in between', () => {
    expect(shownOf(doc(p(text('a')), p(), p(text('b'))))).toHaveLength(3);
  });

  it('keeps one line of an empty note, so that it has a height', () => {
    expect(shownOf(emptyDoc('text'))).toHaveLength(1);
    expect(shownOf(doc(p(), p(), p()))).toHaveLength(1);
    expect(shownOf({ type: 'doc' })).toEqual([]);
  });
});

describe('as plain text', () => {
  it('has its formulas between dollars', () => {
    expect(wordsOf(story)).toBe(
      [
        'Arii',
        'Fie $f(x)=x^2$, pe care o tăiem.',
        '$$dx=0.5$$',
        '- suma $\\sum f(x)dx$',
        '- $$x=0\\to 3$$',
        ''
      ].join('\n')
    );
  });

  it('counts, breaks lines and goes in for lists in lists', () => {
    const list: NoteNode = {
      type: 'ordered_list',
      content: [li(p(text('unu'))), li(p(text('doi')), ul(li(p(text('a'))), li(p(text('b')))))]
    };
    expect(wordsOf(doc(list))).toBe('1. unu\n2. doi\n   - a\n   - b');
    expect(wordsOf(doc(p(text('unu'), { type: 'hard_break' }, text('doi'))))).toBe('unu\ndoi');
  });

  it('says nothing about empty formulas', () => {
    expect(wordsOf(doc(p(text('a'), imath('x', ' '))))).toBe('a');
    expect(wordsOf(doc(math('x', '')))).toBe('');
  });
});

describe('marks around words', () => {
  /** `<strong>a<em>b</em></strong>`, as the browser will have it. */
  const drawn = (all: readonly Piece[]): string =>
    all
      .map((piece) =>
        'node' in piece
          ? (piece.node.text ?? `[${piece.node.attrs?.src}]`)
          : `<${piece.mark.attrs?.name ?? piece.mark.type}>${drawn(piece.inside)}</>`
      )
      .join('');

  it('are shared by neighbours that have the same', () => {
    expect(
      drawn(pieces([text('a', strong), text('b', strong, em), text('c', em), text('d')]))
    ).toBe('<strong>a<em>b</></><em>c</>d');
  });

  it('nest in the order that the document has them', () => {
    expect(drawn(pieces([text('a', blue), text('b', blue, strong), text('c', red, strong)]))).toBe(
      '<blue>a<strong>b</></><red><strong>c</></>'
    );
  });

  it('go around formulas as well', () => {
    const marked = { ...imath('m', 'x'), marks: [blue] };
    expect(drawn(pieces([text('fie ', blue), marked, text('.')]))).toBe('<blue>fie [x]</>.');
  });

  it('are nothing for no words', () => {
    expect(pieces([])).toEqual([]);
  });
});

it('makes formulas that each have an id of their own', () => {
  const ids = Array.from({ length: 200 }, () => mathNode('imath').attrs!.id);
  expect(new Set(ids).size).toBe(200);
});
