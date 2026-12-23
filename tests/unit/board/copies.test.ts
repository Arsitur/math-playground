import { describe, expect, it } from 'vitest';
import { copiesOf, gathered, pack, unpack } from '../../../src/lib/board/copies';
import { BoardStore } from '../../../src/lib/board/store.svelte';
import type { BoardObject, ObjectOf } from '../../../src/lib/board/types';
import { file, idea, knowKinds, note, plane, rect, thread } from './make';

knowKinds();

const real = (draft: object, id: string, home: string | null = null) =>
  ({ id, idea: home, born: 1, ...draft }) as BoardObject;
const lineOf = (o: BoardObject) =>
  (o as ObjectOf<'note'>).doc.content!.map((n) => n.attrs!.id as string);
const row = (id: string, ref?: string) => ({ id, src: 'x^2', ...(ref ? { ref } : {}) });

describe('copying', () => {
  const board = [
    real(idea(0, 0), 'home'),
    real(note(10, 10, 'line'), 'text', 'home'),
    real(plane(200, 10, [row('r1', 'line'), row('r2', 'elsewhere')]), 'graph', 'home'),
    real(rect(900, 0), 'far'),
    real(thread('text', 'graph'), 'inside'),
    real(thread('text', 'far'), 'outside')
  ];
  const objects = new Map(board.map((o) => [o.id, o]));
  const order = board.map((o) => o.id);

  it('takes along what an idea holds, and the threads between', () => {
    const ids = gathered(['home'], order, objects).map((o) => o.id);
    expect(ids).toEqual(['home', 'text', 'graph', 'inside']);
  });

  it('gives everything a new id and points copies at copies', () => {
    const [home, text, graph, link] = copiesOf(gathered(['home'], order, objects), { x: 24, y: 8 });
    const old = new Set([...order, 'line', 'r1', 'r2']);
    for (const c of [home, text, graph, link]) expect(old.has(c.id!)).toBe(false);
    expect(text.idea).toBe(home.id);
    expect(graph.idea).toBe(home.id);
    expect([text.x, text.y]).toEqual([34, 18]);
    // the graph of the copy draws the line of the copy
    const [line] = lineOf(text as BoardObject);
    expect(line).not.toBe('line');
    const { rows } = graph as ObjectOf<'plane'>;
    expect(rows[0].ref).toBe(line);
    // and what was not copied stays the same
    expect(rows[1].ref).toBe('elsewhere');
    expect(link).toMatchObject({ a: text.id, b: graph.id });
  });

  it('leaves the originals as they were', () => {
    const before = JSON.stringify(board);
    copiesOf(board, { x: 5, y: 5 });
    expect(JSON.stringify(board)).toBe(before);
  });

  it('never gives the same id twice', () => {
    const twice = [...copiesOf(board), ...copiesOf(board)];
    expect(new Set(twice.map((o) => o.id)).size).toBe(twice.length);
  });

  it('puts a copy of something from an idea into that idea again', () => {
    const store = new BoardStore();
    store.open(file(board));
    const [id] = store.add(copiesOf([objects.get('text')!], { x: 24, y: 24 }), { label: 'Duplicate' });
    expect(store.get(id)!.idea).toBe('home');
  });
});

describe('the clipboard', () => {
  it('brings objects back', () => {
    const things = [real(note(0, 0), 'a'), real(rect(5, 5), 'b')];
    expect(unpack(pack(things))).toEqual(things);
  });

  it('ignores everything else', () => {
    for (const text of ['', 'hello', '{"format":"other","objects":[]}', 'null', '[1,2]']) {
      expect(unpack(text)).toBeNull();
    }
    expect(unpack(pack([{ id: 'x', type: 'shape' } as BoardObject]))).toBeNull();
  });
});
