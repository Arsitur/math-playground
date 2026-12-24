import { beforeEach, describe, expect, it } from 'vitest';
import { board, live } from '../../../src/lib/board/current.svelte';
import type { Draft } from '../../../src/lib/board/store.svelte';
import type { NoteNode, ObjectOf } from '../../../src/lib/board/types';
import { headingOf, nameOfLine, saidBy } from '../../../src/lib/trail/glimpse';
import { countMoods, indexOf, searchIn } from '../../../src/lib/trail/ideas/index-of';
import { graphFrom, tells } from '../../../src/lib/trail/way/board-graph';
import { wayTo } from '../../../src/lib/trail/way/way';
import { file, idea, plane, rect, thread } from '../board/make';
import { knowRealKinds } from './kinds';

knowRealKinds();

const words = (text: string): NoteNode => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const heading = (text: string): NoteNode => ({ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text }] });
const math = (src: string, id = src): NoteNode => ({ type: 'math', attrs: { id, src } });
const note = (x: number, y: number, ...content: NoteNode[]): Draft =>
  ({ type: 'note', doc: { type: 'doc', content }, size: 22, font: 'serif', color: 'ink', fixed: false, x, y, w: 120, h: 32 }) as Draft;

beforeEach(() => board.open(file()));

/** Puts these on the board one after the other, a minute apart. */
function add(...drafts: Draft[]): string[] {
  let born = 1000;
  return drafts.map((draft) => board.add({ ...draft, born: (born += 60_000) } as Draft)[0]);
}
const get = (id: string) => board.objects.get(id)!;
const index = () => indexOf(board.objects.values());

describe('all ideas of a board', () => {
  it('are listed in the order they were made, each followed by those in it', () => {
    const [outer, inner, other, titled, deep] = add(
      idea(0, 0, 1000, 800, { title: 'Areas' }),
      idea(100, 100, 300, 300, { title: 'Rings', mood: 'insight' }),
      idea(2000, 0, 300, 300, { title: 'Slopes', mood: 'question' }),
      note(500, 500, heading('Triangle'), math('A=\\pi r^2')),
      note(150, 150, heading('One ring'))
    );
    expect(index().entries.map(({ id, depth, within }) => [id, depth, within])).toEqual([
      [outer, 0, null],
      [inner, 1, 'Areas'],
      [deep, 2, 'Rings'],
      [titled, 1, 'Areas'],
      [other, 0, null]
    ]);
  });

  it('say the first formula that was written in them, not one that is only shown there', () => {
    const [home] = add(
      idea(0, 0, 1000, 800, { title: 'Areas' }),
      plane(500, 100, [{ id: 'r1', src: 'g(x)=1', ref: 'somewhere' }]),
      note(50, 50, words('Rings'), math('dA=2\\pi r\\,dr')),
      note(50, 300, math('A=\\pi r^2'))
    );
    const [entry] = index().entries;
    expect(entry).toMatchObject({ id: home, title: 'Areas', formula: '$dA=2\\pi r\\,dr$' });
    expect(entry.words).toEqual([
      'Areas',
      '$g(x)=1$',
      'Rings',
      '$$dA=2\\pi r\\,dr$$',
      '$$A=\\pi r^2$$'
    ]);
  });

  it('count notes without a heading as loose thoughts, when they are in no idea', () => {
    const [, , loose] = add(
      idea(0, 0, 1000, 800),
      note(50, 50, words('in it')),
      note(3000, 0, words('on its own')),
      note(3000, 200, { type: 'paragraph' }),
      note(3000, 400, heading('With a heading')),
      rect(3000, 600)
    );
    expect(index().loose).toEqual([loose]);
  });

  it('do not lose what is in an idea that is not there any more', () => {
    const [a] = add(idea(0, 0, 500, 500, { title: 'A' }));
    const lost = { ...get(a), idea: 'gone' };
    expect(indexOf([lost]).entries).toHaveLength(1);
    // ideas inside of each other, which can only come from a damaged file, do not go on for ever
    const [x, y] = [
      { ...get(a), id: 'x', idea: 'y' },
      { ...get(a), id: 'y', idea: 'x' }
    ];
    expect(indexOf([x, y]).entries.length).toBeLessThanOrEqual(2);
  });

  it('can be counted by their mark', () => {
    add(
      idea(0, 0, 300, 300, { mood: 'question' }),
      idea(1000, 0, 300, 300, { mood: 'question' }),
      idea(2000, 0, 300, 300),
      note(4000, 0, heading('Not an idea'))
    );
    expect([...countMoods(index().entries)]).toEqual([
      ['question', 2],
      ['none', 1]
    ]);
  });
});

describe('searching ideas', () => {
  beforeEach(() => {
    add(
      idea(0, 0, 500, 500, { title: 'Why is the area of a circle πr²?' }),
      note(50, 50, words('Cut it into rings'), math('dA=2\\pi r\\,dr')),
      idea(1000, 0, 500, 500, { title: 'Rings and more rings' }),
      note(2000, 0, heading('Câmp de vectori'), words('ca la fizică'))
    );
  });
  const find = (query: string) => searchIn(index().entries, query);
  const titles = (query: string) => find(query).map((f) => f.entry.title);

  it('finds titles first, then what is said', () => {
    expect(titles('rings')).toEqual(['Rings and more rings', 'Why is the area of a circle πr²?']);
    const [, second] = find('rings');
    expect(second.line).toEqual([
      { text: 'Cut it into ', math: false, hit: false },
      { text: 'rings', math: false, hit: true }
    ]);
  });

  it('does not care about accents, and looks into formulas', () => {
    expect(titles('camp')).toEqual(['Câmp de vectori']);
    expect(titles('fizica')).toEqual(['Câmp de vectori']);
    expect(titles('dA=2')).toEqual(['Why is the area of a circle πr²?']);
    expect(find('dA=2')[0].line).toEqual([{ text: 'dA=2\\pi r\\,dr', math: true, hit: true }]);
  });

  it('leaves out what has the letters only here and there', () => {
    expect(titles('zebra')).toEqual([]);
    expect(titles('wcm')).toEqual([]);
  });

  it('gives everything in its order when nothing was typed', () => {
    expect(titles('  ')).toHaveLength(3);
    expect(find('')[0].line).toEqual([{ text: 'dA=2\\pi r\\,dr', math: true, hit: false }]);
    expect(find('')[1].line).toBeNull();
  });
});

describe('what stands for a thing in a list', () => {
  const said = (draft: Draft, lines?: ReadonlySet<string>) => saidBy(get(add(draft)[0]), lines);

  it('is what it says first', () => {
    expect(said(note(0, 0, words('One'), { type: 'paragraph' }, words('Two'), words('Three')))).toEqual(['One', 'Two']);
    expect(said(rect(0, 0))).toEqual([]);
  });

  it('is the lines that matter, with the words around them and its heading', () => {
    const inline: NoteNode = {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'so ' },
        { type: 'imath', attrs: { id: 'k', src: 'k=2' } },
        { type: 'text', text: ' fits' }
      ]
    };
    const content = [heading('Springs'), words('First'), math('F=-kx', 'f'), inline];
    expect(said(note(0, 0, ...content), new Set(['k']))).toEqual(['Springs', 'so $k=2$ fits']);
    expect(said(note(0, 500, ...content), new Set(['f']))).toEqual(['Springs', '$$F=-kx$$']);
    expect(said(note(0, 900, ...content), new Set(['elsewhere']))).toEqual(['Springs', 'First']);
  });

  it('is what rows say now, also those that show a line from elsewhere', () => {
    add(note(0, 0, math('f(x)=x^2', 'f')));
    const rows = [
      { id: 'r1', src: 'f(x)=x', ref: 'f' },
      { id: 'r2', src: 'y=1' },
      { id: 'r3', src: ' ' }
    ];
    expect(said(plane(500, 0, rows))).toEqual(['$f(x)=x^2$', '$y=1$']);
  });

  it('knows a heading only at the start of a note', () => {
    const [a, b, c] = add(
      note(0, 0, { type: 'paragraph' }, heading('Areas')),
      note(0, 200, words('First'), heading('Later')),
      rect(0, 400)
    );
    expect([a, b, c].map((id) => headingOf(get(id)))).toEqual(['Areas', null, null]);
  });

  it('calls a line by its name, or by itself when it is short', () => {
    add(
      note(0, 0, math('f(x)=x^2', 'f'), math('x^2+1', 'short'), math('', 'empty')),
      note(0, 300, math('\\frac{x^2+3x+1}{x^3-4x^2+2x+17}+\\sin x+\\cos x', 'long'))
    );
    expect(['f', 'short', 'empty', 'long', 'gone'].map(nameOfLine)).toEqual(['f', 'x^2+1', null, null, null]);
  });
});

describe('the way through a real board', () => {
  it('goes by names, by what shows a line, and by the threads', () => {
    const [f, sum, view, last] = add(
      note(0, 0, math('f(x)=x^2', 'f')),
      note(0, 400, math('\\int_0^3 f(x)\\,dx', 's')),
      plane(500, 0, [{ id: 'r1', src: '', ref: 'f' }]),
      note(0, 900, words('It is nine'))
    );
    add(thread(sum, last));
    const graph = graphFrom(board.objects, live);
    expect(wayTo(last, graph).map((step) => step.id)).toEqual([f, sum, last]);
    expect(wayTo(view, graph).map((step) => step.id)).toEqual([f, view]);
  });

  it('only asks things that have something to say', () => {
    const [a, b, c, d] = add(note(0, 0, words('Yes')), note(0, 200, { type: 'paragraph' }), rect(0, 400), plane(0, 900));
    expect([a, b, c, d].map((id) => tells(get(id)))).toEqual([true, false, false, true]);
  });

  it('follows a line that was given another meaning', () => {
    const [a, b] = add(note(0, 0, math('k=2', 'k')), note(0, 400, math('3k', 'u')));
    const known = () =>
      wayTo(b, graphFrom(board.objects, live)).filter((step) => !step.guess).map((step) => step.id);
    expect(known()).toEqual([a, b]);
    // now it is only the thing next to it that was there before
    board.update<ObjectOf<'note'>>(a, { doc: { type: 'doc', content: [math('m=2', 'k')] } });
    expect(known()).toEqual([b]);
  });
});
