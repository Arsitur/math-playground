import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardStore, type News } from '../../../src/lib/board/store.svelte';
import type { BoardObject, NoteObject, ShapeObject } from '../../../src/lib/board/types';
import { file, idea, knowKinds, note, rect, thread } from './make';

knowKinds();

let board: BoardStore;
beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000, toFake: ['Date'] });
  board = new BoardStore();
  board.open(file());
});
/** Long enough for nothing to be joined with what came before. */
const later = () => vi.advanceTimersByTime(60_000);
const place = (id: string) => {
  const { x, y, w, h } = board.get(id)!;
  return [x, y, w, h];
};
/** The one thing that must always hold: the log tells how the board came to be. */
function expectLogMatches(): void {
  const { objects, order } = board.log.at(board.log.length);
  expect(order).toEqual(board.order);
  expect(new Map(objects)).toEqual(new Map(board.objects));
  let steps: ReadonlyMap<string, BoardObject> = new Map();
  for (let n = 0; n <= board.log.length; n++) steps = board.log.at(n).objects;
  expect(new Map(steps)).toEqual(new Map(board.objects));
}

describe('adding, changing, removing', () => {
  it('fills in id, idea and time', () => {
    const [id] = board.add(rect(10, 20));
    expect(board.get(id)).toMatchObject({ id, idea: null, born: 1_000_000, x: 10, y: 20 });
    expect(board.order).toEqual([id]);
  });

  it('replaces the object and leaves the others alone', () => {
    const [a, b] = board.add([rect(0, 0), rect(200, 0)]);
    const [oldA, oldB] = [board.get(a), board.get(b)];
    board.update(a, { x: 5 });
    expect(board.get(a)).not.toBe(oldA);
    expect(oldA!.x).toBe(0);
    expect(board.get(b)).toBe(oldB);
  });

  it('does nothing when nothing changes', () => {
    const [a] = board.add(rect(0, 0));
    const steps = board.log.length;
    board.update(a, { x: 0, color: 'ink' } as Partial<ShapeObject>);
    board.update('nobody', { x: 4 });
    expect(board.log.length).toBe(steps);
  });

  it('never changes what an object is, nor puts it nowhere', () => {
    const [a] = board.add(rect(0, 0));
    board.update(a, { id: 'other', type: 'ink', x: NaN, w: Infinity } as unknown as Partial<BoardObject>);
    expect(board.get(a)).toMatchObject({ id: a, type: 'shape', x: 0, w: 100 });
  });

  it('removes a key that is set to undefined', () => {
    const [a] = board.add(rect(0, 0, 10, 10, { extra: 1 } as object));
    board.update(a, { extra: undefined } as object);
    expect('extra' in board.get(a)!).toBe(false);
    board.undo();
    expect(board.get(a)).toHaveProperty('extra', 1);
  });

  it('removes the threads that led to an object', () => {
    const [a, b, c] = board.add([rect(0, 0), rect(200, 0), rect(400, 0)]);
    const [ab, bc] = board.add([thread(a, b), thread(b, c)]);
    board.remove([a]);
    expect(board.order).toEqual([b, c, bc]);
    board.undo();
    expect(board.order).toEqual([a, b, c, ab, bc]);
  });

  it('forgets what was deleted in the selection and inside', () => {
    const [a, b] = board.add([note(0, 0), rect(200, 0)]);
    board.enter(a, { x: 1, y: 2 });
    expect(board.inside).toBe(a);
    expect(board.insideAt).toEqual({ x: 1, y: 2 });
    board.remove([a]);
    expect(board.inside).toBe(null);
    board.select([b]);
    board.remove([b]);
    expect(board.selection).toEqual([]);
  });

  it('names what happened', () => {
    const [a] = board.add(rect(0, 0));
    later();
    board.add([rect(0, 0), rect(0, 0)]);
    later();
    board.remove([a]);
    expect(board.log.steps.map((s) => s.label)).toEqual(['Add shape', 'Add 2 shapes', 'Delete shape']);
  });
});

describe('order', () => {
  it('brings to the front and sends to the back, keeping the order among them', () => {
    const [a, b, c, d] = board.add([rect(0, 0), rect(1, 0), rect(2, 0), rect(3, 0)]);
    board.arrange([c, a], 'front');
    expect(board.order).toEqual([b, d, a, c]);
    board.arrange([d, c], 'back');
    expect(board.order).toEqual([d, c, b, a]);
    board.undo();
    expect(board.order).toEqual([b, d, a, c]);
    board.undo();
    expect(board.order).toEqual([a, b, c, d]);
    expectLogMatches();
  });

  it('puts a deleted object back in its place', () => {
    const ids = board.add([rect(0, 0), rect(1, 0), rect(2, 0), rect(3, 0), rect(4, 0)]);
    board.remove([ids[1], ids[3]]);
    board.undo();
    expect(board.order).toEqual(ids);
  });
});

describe('gestures', () => {
  it('makes one undo step out of many changes', () => {
    const [a] = board.add(rect(0, 0));
    const g = board.gesture('Move');
    for (let x = 1; x <= 50; x++) g.update(a, { x });
    g.commit();
    expect(board.get(a)!.x).toBe(50);
    board.undo();
    expect(board.get(a)!.x).toBe(0);
    board.redo();
    expect(board.get(a)!.x).toBe(50);
  });

  it('puts everything back when cancelled', () => {
    const [a, b, c] = board.add([rect(0, 0), rect(1, 0), rect(2, 0)]);
    board.select([b]);
    const before = [...board.objects];
    const g = board.gesture('Mess');
    g.update(a, { x: 9, color: 'red' });
    const made = g.add(rect(7, 7));
    g.update(made, { x: 8 });
    g.remove([b]);
    g.update(c, { y: 4 });
    g.cancel();
    expect([...board.objects].sort()).toEqual(before.sort());
    expect(board.order).toEqual([a, b, c]);
    expect(board.selection).toEqual([b]);
    expect(board.log.length).toBe(1);
  });

  it('leaves no trace when it changed nothing in the end', () => {
    const [a] = board.add(rect(0, 0));
    later();
    const g = board.gesture('Move');
    g.update(a, { x: 10 });
    g.update(a, { x: 0 });
    g.commit();
    expect(board.log.length).toBe(1);
    board.undo();
    expect(board.order).toEqual([]);
  });

  it('ignores anything after it ended', () => {
    const [a] = board.add(rect(0, 0));
    const g = board.gesture('Move');
    g.update(a, { x: 10 });
    g.commit();
    expect(g.open).toBe(false);
    g.update(a, { x: 99 });
    g.cancel();
    g.commit();
    expect(board.get(a)!.x).toBe(10);
  });

  it('is what undo takes back when it is pressed in the middle', () => {
    const [a] = board.add(rect(0, 0));
    const g = board.gesture('Move');
    g.update(a, { x: 10 });
    board.undo();
    expect(board.get(a)!.x).toBe(0);
    expect(g.open).toBe(false);
    g.update(a, { x: 20 });
    g.commit();
    expect(board.get(a)!.x).toBe(0);
    board.redo();
    expect(board.get(a)!.x).toBe(10);
    expectLogMatches();
  });

  it('lets two go on at once on the same object', () => {
    const [a] = board.add(rect(0, 0));
    later();
    const move = board.gesture('Move');
    const paint = board.gesture('Colour');
    move.update(a, { x: 5 });
    paint.update(a, { color: 'red' });
    move.update(a, { x: 10 });
    move.commit();
    later();
    paint.update(a, { color: 'blue' });
    paint.commit();
    expect(board.get(a)).toMatchObject({ x: 10, color: 'blue' });
    expectLogMatches();
    board.undo();
    expect(board.get(a)).toMatchObject({ x: 10, color: 'ink' });
    board.undo();
    expect(board.get(a)).toMatchObject({ x: 0, color: 'ink' });
    expectLogMatches();
  });

  it('does not take over a plain change made in the middle of it', () => {
    const [a, b] = board.add([rect(0, 0), rect(300, 0)]);
    later();
    const g = board.gesture('Move');
    g.update(a, { x: 5 });
    board.update(a, { color: 'red' } as Partial<ShapeObject>);
    board.update(b, { x: 310 });
    g.update(a, { x: 10 });
    g.cancel();
    expect(board.get(a)).toMatchObject({ x: 0, color: 'red' });
    expect(board.get(b)!.x).toBe(310);
    expectLogMatches();
  });

  it('keeps the order right when another one is still making things', () => {
    const [a, b, c] = board.add([rect(0, 0), rect(1, 0), rect(2, 0)]);
    later();
    const g = board.gesture('Draw');
    const x = g.add(rect(5, 5));
    g.remove([a]);
    const [y] = board.add(rect(6, 6));
    board.arrange([b], 'front');
    expect(board.order).toEqual([c, x, y, b]);
    g.commit();
    expectLogMatches();
    board.undo();
    expect(board.order.filter((id) => id !== x)).toEqual([a, c, y, b]);
    expectLogMatches();
  });
});

describe('undo', () => {
  it('knows when there is something to undo', () => {
    expect([board.canUndo, board.canRedo]).toEqual([false, false]);
    board.add(rect(0, 0));
    expect([board.canUndo, board.canRedo]).toEqual([true, false]);
    board.undo();
    expect([board.canUndo, board.canRedo]).toEqual([false, true]);
    board.add(rect(0, 0));
    expect([board.canUndo, board.canRedo]).toEqual([true, false]);
  });

  it('joins typing into one step, but not separate actions', () => {
    const [a] = board.add(note(0, 0));
    later();
    for (const size of [23, 24, 25]) {
      board.update(a, { size } as object, 'Size');
      vi.advanceTimersByTime(300);
    }
    later();
    board.update(a, { size: 40 } as object, 'Size');
    board.undo();
    expect(board.get(a)).toHaveProperty('size', 25);
    board.undo();
    expect(board.get(a)).toHaveProperty('size', 22);
  });

  it('brings the selection back', () => {
    const [a, b] = board.add([rect(0, 0), rect(200, 0)]);
    board.select([a]);
    const g = board.gesture('Move');
    g.update(a, { x: 10 });
    g.commit();
    board.select([a, b]);
    board.remove([a, b]);
    expect(board.selection).toEqual([]);
    board.undo();
    expect(board.selection).toEqual([a, b]);
    board.select([b]);
    board.undo();
    expect(board.selection).toEqual([a]);
  });

  it('takes a new note along with its first words, and brings both back', () => {
    const written = (src: string) => ({ doc: (note(0, 0, 'l1', src) as NoteObject).doc }) as object;
    const [other] = board.add(rect(0, 0));
    const [a] = board.add(note(0, 0, 'l1', ''));
    board.enter(a);
    board.update(a, written('x=1'), 'Typing');
    // with the caret in there, only the words go
    board.undo();
    expect(board.order).toEqual([other, a]);
    expect(board.get(a)).toMatchObject(written(''));
    board.redo();
    later();
    board.update(a, written('x=12'), 'Typing');
    board.leave();

    board.undo();
    expect(board.get(a)).toMatchObject(written('x=1'));
    board.undo();
    expect(board.order).toEqual([other]);
    board.redo();
    expect(board.get(a)).toMatchObject(written('x=1'));
    board.redo();
    expect(board.get(a)).toMatchObject(written('x=12'));
    expect(board.canRedo).toBe(false);
    expectLogMatches();
    // two for the note, one for what was there before
    board.undo();
    board.undo();
    board.undo();
    expect([board.order, board.canUndo]).toEqual([[], false]);
    expectLogMatches();
  });

  it('does the same while the caret is in another note', () => {
    const written = (src: string) => ({ doc: (note(0, 0, 'l1', src) as NoteObject).doc }) as object;
    const [other] = board.add(note(300, 0));
    const [a] = board.add(note(0, 0, 'l1', ''));
    board.update(a, written('x=1'), 'Typing');
    board.enter(other);
    board.undo();
    expect(board.order).toEqual([other]);
    board.redo();
    expect(board.get(a)).toMatchObject(written('x=1'));
  });

  it('forgets a note that never got any words', () => {
    const [other] = board.add(rect(0, 0));
    board.enter(board.add(note(0, 0, 'l1', ''))[0]);
    board.undo();
    expect(board.order).toEqual([other]);
    expect([board.canUndo, board.canRedo]).toEqual([true, false]);
    board.redo();
    expect(board.order).toEqual([other]);
    expectLogMatches();
  });

  it('does not stop at an object finding out its own size', () => {
    const [a] = board.add(note(0, 0));
    later();
    board.update(a, { size: 30 } as object, 'Size');
    board.measured(a, { w: 200, h: 44 });
    expect(place(a)).toEqual([0, 0, 200, 44]);
    expect(board.log.length).toBe(2);
    expectLogMatches();
    board.undo();
    expect(board.get(a)).toHaveProperty('size', 22);
    board.measured(a, { w: 120, h: 32 });
    expect(board.canRedo).toBe(true);
    board.redo();
    expect(board.get(a)).toHaveProperty('size', 30);
    expectLogMatches();
  });

  it('ignores a size that is only a hair off', () => {
    const [a] = board.add(note(0, 0));
    const before = board.get(a);
    board.measured(a, { w: 120.3, h: 31.8 });
    expect(board.get(a)).toBe(before);
  });
});

describe('ideas', () => {
  it('hold what is made or dropped in them', () => {
    const [i] = board.add(idea(0, 0));
    const [inside, outside] = board.add([rect(50, 50), rect(1000, 0)]);
    expect(board.get(inside)!.idea).toBe(i);
    expect(board.get(outside)!.idea).toBe(null);
    const g = board.gesture('Move');
    g.update(outside, { x: 100, y: 100 });
    g.update(inside, { x: 2000 });
    g.commit();
    expect(board.get(inside)!.idea).toBe(null);
    expect(board.get(outside)!.idea).toBe(i);
    board.undo();
    expect(board.get(inside)!.idea).toBe(i);
  });

  it('take in what they are drawn around, but not what they are moved over', () => {
    const [a, b] = board.add([rect(50, 50), rect(1050, 50)]);
    const [i] = board.add(idea(0, 0));
    expect(board.get(a)!.idea).toBe(i);
    const g = board.gesture('Move');
    g.update(i, { x: 1000 });
    g.update(a, { x: 1050 });
    g.commit();
    expect(board.get(a)!.idea).toBe(i);
    expect(board.get(b)!.idea).toBe(null);
  });

  it('nest, always in a larger one', () => {
    const [outer, inner] = board.add([idea(0, 0, 800, 600), idea(50, 50, 200, 200)]);
    const [a] = board.add(rect(60, 60, 20, 20));
    expect(board.get(inner)!.idea).toBe(outer);
    expect(board.get(a)!.idea).toBe(inner);
    board.update(inner, { x: 0, y: 0, w: 900, h: 700 });
    expect(board.get(inner)!.idea).toBe(null);
    expect(board.get(outer)!.idea).toBe(inner);
    expect(board.get(a)!.idea).toBe(outer);
  });

  it('let go of what is left out when they shrink', () => {
    const [i] = board.add(idea(0, 0));
    const [a] = board.add(rect(280, 50));
    expect(board.get(a)!.idea).toBe(i);
    board.update(i, { w: 200 });
    expect(board.get(a)!.idea).toBe(null);
  });

  it('take their contents with them when deleted, and give them back', () => {
    const [outer] = board.add(idea(0, 0, 800, 600));
    const [inner] = board.add(idea(50, 50, 200, 200));
    const [a, b] = board.add([rect(60, 60, 20, 20), rect(2000, 0)]);
    board.remove([outer]);
    expect(board.order).toEqual([b]);
    board.undo();
    expect(board.order).toEqual([outer, inner, a, b]);
    expect(board.get(a)!.idea).toBe(inner);
  });

  it('can be put around a selection and taken away again', () => {
    const [a, b] = board.add([rect(0, 0), rect(300, 100)]);
    const i = board.wrap([a, b])!;
    expect(place(i)).toEqual([-32, -32, 464, 214]);
    expect(board.selection).toEqual([i]);
    expect(board.get(a)!.idea).toBe(i);
    board.unwrap(i);
    expect(board.get(i)).toBe(undefined);
    expect(board.get(a)!.idea).toBe(null);
    expect(board.selection).toEqual([a, b]);
    board.undo();
    expect(board.get(b)!.idea).toBe(i);
    expectLogMatches();
  });

  it('do not take in their surroundings when they are copies', () => {
    const [a] = board.add(rect(500, 50));
    const ids = board.add(
      [idea(400, 0, 400, 300, { id: 'copy' }), rect(2000, 60, 10, 10, { idea: 'copy' })],
      { keep: true }
    );
    expect(board.get(a)!.idea).toBe(null);
    expect(board.get(ids[1])!.idea).toBe('copy');
  });
});

describe('listening', () => {
  it('tells once per change what became of each object', () => {
    const heard: News[] = [];
    const [a, b] = board.add([rect(0, 0), rect(200, 0)]);
    const stop = board.watch((n) => heard.push(n));
    const g = board.gesture('Move');
    board.batch(() => {
      g.update(a, { x: 1 });
      g.update(a, { x: 2 });
      g.update(b, { x: 201 });
    });
    expect(heard).toHaveLength(1);
    expect(heard[0]).toMatchObject({
      k: 'changes',
      changes: [
        { id: a, before: { x: 0 }, after: { x: 2 } },
        { id: b, before: { x: 200 }, after: { x: 201 } }
      ]
    });
    g.commit();
    expect(heard.map((n) => n.k)).toEqual(['changes', 'step']);
    board.name = 'Other';
    board.open(file([], { id: 'x' }));
    expect(heard.map((n) => n.k)).toEqual(['changes', 'step', 'name', 'open']);
    stop();
    board.add(rect(0, 0));
    expect(heard).toHaveLength(4);
  });
});

describe('looking back', () => {
  it('shows the past without changing anything, and can bring it back', () => {
    const [a] = board.add(rect(0, 0));
    later();
    board.update(a, { x: 100 });
    later();
    const [b] = board.add(rect(5, 5));
    board.travel(1);
    expect(board.past).toBe(1);
    expect(board.order).toEqual([a]);
    expect(board.get(a)!.x).toBe(0);
    board.update(a, { x: 7 });
    board.remove([a]);
    expect(board.add(rect(1, 1))).toEqual([]);
    board.undo();
    expect(board.get(a)!.x).toBe(0);
    expect(board.file().objects).toHaveLength(2);
    board.travel(null);
    expect(board.order).toEqual([a, b]);
    expect(board.get(a)!.x).toBe(100);

    board.travel(1);
    board.restore();
    expect(board.past).toBe(null);
    expect(board.order).toEqual([a]);
    expect(board.get(a)!.x).toBe(0);
    expectLogMatches();
    board.undo();
    expect(board.order).toEqual([a, b]);
    expectLogMatches();
  });
});

describe('opening', () => {
  it('starts a log that explains a board that came without one', () => {
    const objects = [rect(0, 0, 10, 10, { id: 'a', idea: null, born: 1 })] as BoardObject[];
    board.open(file(objects));
    expect(board.loaded).toBe(true);
    expect(board.log.length).toBe(1);
    expect(board.canUndo).toBe(false);
    expectLogMatches();
  });

  it('continues a log, and mends it when the board is ahead of it', () => {
    const [a] = board.add(rect(0, 0));
    later();
    board.update(a, { x: 50 });
    const steps = structuredClone(board.log.steps) as typeof board.log.steps;
    const saved = structuredClone(board.file());

    const again = new BoardStore();
    again.open(saved, steps);
    expect(again.log.length).toBe(2);
    expect(again.log.at(1).objects.get(a)!.x).toBe(0);

    again.open(saved, steps.slice(0, 1));
    expect(again.log.length).toBe(2);
    expect(again.get(a)!.x).toBe(50);
    expect(again.log.at(1).objects.get(a)!.x).toBe(0);
  });
});
