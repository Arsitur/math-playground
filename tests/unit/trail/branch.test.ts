import { beforeEach, describe, expect, it } from 'vitest';
import { overlaps } from '../../../src/lib/board/geometry';
import { BoardStore, type Draft } from '../../../src/lib/board/store.svelte';
import type { BoardObject, Box, ObjectOf } from '../../../src/lib/board/types';
import { World } from '../../../src/lib/math';
import { findKind } from '../../../src/lib/objects/registry';
import { makeBranch } from '../../../src/lib/trail/branch/make';
import { placeFor } from '../../../src/lib/trail/branch/place';
import { wholeOf } from '../../../src/lib/trail/branch/whole';
import { file, idea, knowKinds, note, plane, rect, thread } from '../board/make';

knowKinds();

let board: BoardStore;
beforeEach(() => {
  board = new BoardStore();
  board.open(file());
});

const lines = (...all: [id: string, src: string][]) => ({
  ...note(0, 0),
  doc: { type: 'doc' as const, content: all.map(([id, src]) => ({ type: 'math', attrs: { id, src } })) }
});
const view = (a: string, b: string) => ({ ...thread(a, b), kind: 'view' }) as Draft;
const get = <T extends BoardObject['type']>(id: string) => board.objects.get(id) as ObjectOf<T>;
const all = <T extends BoardObject['type']>(type: T) =>
  [...board.objects.values()].filter((o) => o.type === type) as ObjectOf<T>[];
const branches = () => all('thread').filter((t) => t.kind === 'branch');
const held = (id: string) => [...board.objects.values()].filter((o) => o.idea === id);

/** What the lines are worth, with the names that every idea has for itself. */
function values(): Record<string, string> {
  const world = new World();
  world.setIdeas(all('idea').map((o) => ({ id: o.id, parent: o.idea })));
  const ids: string[] = [];
  for (const o of board.objects.values()) {
    for (const line of findKind(o.type)?.lines?.(o) ?? []) {
      world.set({ ...line, owner: o.id, idea: o.idea, at: o });
      ids.push(line.id);
    }
  }
  return Object.fromEntries(
    ids.map((id) => [id, JSON.stringify(world.read(id).parts.map((part) => part.value))])
  );
}

const write = (id: string, line: string, src: string) => {
  const o = get<'note'>(id);
  const content = o.doc.content!.map((n) => (n.attrs!.id === line ? { ...n, attrs: { id: line, src } } : n));
  board.update<ObjectOf<'note'>>(id, { doc: { ...o.doc, content } });
};

describe('branching off', () => {
  it('takes along what shows it, as far as that goes, and what ideas hold', () => {
    const [n, p, q, far] = board.add([note(0, 0), plane(300, 0), plane(800, 0), rect(5000, 0)]);
    const [home, inside] = board.add([idea(0, 1000), rect(100, 1100)]);
    board.add([view(n, p), view(p, q), thread(n, far)]);
    expect([...wholeOf([n], board.objects)].sort()).toEqual([n, p, q].sort());
    expect([...wholeOf([home], board.objects)].sort()).toEqual([home, inside].sort());
  });

  it('ends when things show each other in a circle', () => {
    const [a, b] = board.add([plane(0, 0), plane(500, 0)]);
    board.add([view(a, b), view(b, a)]);
    expect(wholeOf([a], board.objects).size).toBe(2);
  });

  it('puts a copy with a frame of its own next to the original, in one step', () => {
    const [n, p] = board.add([lines(['f', 'f(x)=x^2'], ['dx', 'dx=0.1']), plane(300, 0, [{ id: 'r', src: '', ref: 'f' }])]);
    board.add(view(n, p));
    const before = board.log.length;
    const branch = makeBranch(board, [n])!;
    expect(board.log.length).toBe(before + 1);
    expect(board.selection).toEqual([branch.frame.id]);

    const frame = get<'idea'>(branch.frame.id);
    expect(frame.title).toBe('What if…');
    const [copy, picture] = held(frame.id) as [ObjectOf<'note'>, ObjectOf<'plane'>];
    expect([copy.type, picture.type]).toEqual(['note', 'plane']);
    // the picture in the branch shows the line in the branch
    expect(picture.rows[0].ref).toBe(copy.doc.content![0].attrs!.id);
    // everything is where it was, just further to the right
    expect(picture.x - copy.x).toBe(get(p).x - get(n).x);
    expect(copy.y).toBe(get(n).y);
    expect(frame.x).toBeGreaterThan(get(p).x + get(p).w);
    expect(all('thread').filter((t) => t.kind === 'view')).toHaveLength(2);
    expect(branches()).toMatchObject([{ a: n, b: frame.id }]);
    expect(branches()[0].lines!.map(([was]) => was)).toEqual(['f', 'dx']);

    board.undo();
    expect(board.objects.size).toBe(3);
  });

  it('leaves the original alone when something is changed in the branch', () => {
    const [n] = board.add(lines(['f', 'f(x)=x^2'], ['dx', 'dx=0.1'], ['s', 'f(3)\\cdot dx']));
    const before = values();
    const { frame } = makeBranch(board, [n])!;
    const [copy] = held(frame.id);
    const [, dx, s] = (copy as ObjectOf<'note'>).doc.content!.map((l) => String(l.attrs!.id));
    write(copy.id, dx, 'dx=0.01');
    const now = values();
    expect(now[s]).toBe('[0.09]');
    expect({ dx: now.dx, s: now.s }).toEqual({ dx: before.dx, s: before.s });
  });

  it('makes the copy of an idea the frame, with its title', () => {
    const [home, n] = board.add([
      idea(0, 0, 400, 300, { title: 'Strips', mood: 'true' } as object),
      { ...note(50, 50), x: 50, y: 50 }
    ]);
    const { frame } = makeBranch(board, [home])!;
    expect(get<'idea'>(frame.id)).toMatchObject({ title: 'Strips', mood: 'none', w: 400, h: 300 });
    expect(held(frame.id)).toHaveLength(1);
    expect(all('idea')).toHaveLength(2);
    expect(branches()).toMatchObject([{ a: home, b: frame.id }]);
    expect(get(n).idea).toBe(home);
  });

  it('puts a second branch below the first, and a branch of a branch next to that', () => {
    const [n] = board.add(note(0, 0));
    const first = makeBranch(board, [n])!.frame.id;
    const second = makeBranch(board, [n])!.frame.id;
    expect(get(second).x).toBe(get(first).x);
    expect(get(second).y).toBeGreaterThan(get(first).y + get(first).h);
    const third = makeBranch(board, [first])!.frame.id;
    expect(get(third).x).toBeGreaterThan(get(first).x + get(first).w);
    const fourth = makeBranch(board, [first])!.frame.id;
    expect(get(fourth).y).toBeGreaterThan(get(third).y + get(third).h);
    const frames = all('idea');
    for (const a of frames) for (const b of frames) if (a !== b) expect(overlaps(a, b)).toBe(false);
  });

  it('means the branch when everything in it is selected', () => {
    const [n] = board.add(note(0, 0));
    const first = makeBranch(board, [n])!.frame.id;
    const [copy] = held(first);
    const again = makeBranch(board, [copy.id])!.frame.id;
    expect(get(again).idea).toBeNull();
    expect(branches().at(-1)).toMatchObject({ a: first, b: again });
  });

  it('stays in the idea of the original, which grows', () => {
    const [home, n] = board.add([idea(0, 0, 300, 200), { ...note(0, 0), x: 40, y: 40 }]);
    const { frame } = makeBranch(board, [n])!;
    expect(get(frame.id).idea).toBe(home);
    expect(get(home).w).toBeGreaterThan(300);
    expect(get(n).idea).toBe(home);
    // something right next to the idea is not swallowed when there is room below
    const other = board.add([idea(3000, 0, 300, 200), { ...note(0, 0), x: 3040, y: 40 }, rect(3340, 20)]);
    makeBranch(board, [other[1]]);
    expect(get(other[2]).idea).toBeNull();
    expect(get(other[0]).h).toBeGreaterThan(200);
  });

  it('does not move the original when the range of a copied plane changes', () => {
    const shared = { tie: { x: 'elsewhere' } } as object;
    const [p, q] = board.add([
      { ...plane(0, 0), ...shared },
      { ...plane(500, 0), ...shared }
    ]);
    makeBranch(board, [p, q]);
    const ties = all('plane').map((o) => o.tie!.x);
    expect(ties.slice(0, 2)).toEqual(['elsewhere', 'elsewhere']);
    expect(ties[2]).not.toBe('elsewhere');
    expect(ties[3]).toBe(ties[2]);
  });

  it('does nothing without anything to copy', () => {
    const [a, b] = board.add([note(0, 0), note(500, 0)]);
    const [t] = board.add(thread(a, b));
    expect(makeBranch(board, [t])).toBeNull();
    expect(makeBranch(board, [])).toBeNull();
    board.travel(0);
    expect(makeBranch(board, [a])).toBeNull();
  });
});

describe('a place for a branch', () => {
  const at = (x: number, y: number, w = 100, h = 100): Box => ({ x, y, w, h });

  it('is found quickly among thousands of things, and covers none of them', () => {
    const others = Array.from({ length: 2500 }, (_, i) => at((i % 50) * 140, Math.floor(i / 50) * 130));
    const from = at(140 * 20, 130 * 20);
    const start = performance.now();
    const size = { w: 400, h: 300 };
    const place = placeFor({ from, size, others, earlier: [], around: [] });
    expect(performance.now() - start).toBeLessThan(200);
    expect(others.some((o) => overlaps(o, { ...place, ...size }))).toBe(false);
  });
});
