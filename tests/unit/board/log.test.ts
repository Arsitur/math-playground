import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { orderDiff, replay, reorder, type Change } from '../../../src/lib/board/changes';
import { writeStep } from '../../../src/lib/board/codec';
import { amend, join, Log } from '../../../src/lib/board/log';
import { readPast } from '../../../src/lib/board/past';
import { BoardStore, type Gesture } from '../../../src/lib/board/store.svelte';
import type { BoardObject } from '../../../src/lib/board/types';
import { file, idea, knowKinds, note, rect, thread } from './make';

knowKinds();
beforeEach(() => void vi.useFakeTimers({ now: 1_000_000, toFake: ['Date'] }));
afterEach(() => void vi.useRealTimers());

/** What a person (or two hands, or an animation) could do, with objects picked by number. */
const number = fc.integer({ min: -400, max: 400 });
const pick = fc.nat({ max: 30 });
const action = fc.oneof(
  { weight: 4, arbitrary: fc.record({ do: fc.constant('add' as const), x: number, y: number }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant('idea' as const), x: number, y: number }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant('thread' as const), a: pick, b: pick }) },
  { weight: 4, arbitrary: fc.record({ do: fc.constant('move' as const), a: pick, x: number }) },
  { weight: 2, arbitrary: fc.record({ do: fc.constant('measured' as const), a: pick, x: number }) },
  { weight: 2, arbitrary: fc.record({ do: fc.constant('remove' as const), a: pick, b: pick }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant('wrap' as const), a: pick, b: pick }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant('unwrap' as const), a: pick }) },
  {
    weight: 2,
    arbitrary: fc.record({
      do: fc.constant('arrange' as const),
      a: pick,
      b: pick,
      to: fc.constantFrom('front' as const, 'back' as const)
    })
  },
  { weight: 3, arbitrary: fc.record({ do: fc.constant('undo' as const) }) },
  { weight: 2, arbitrary: fc.record({ do: fc.constant('redo' as const) }) },
  { weight: 2, arbitrary: fc.record({ do: fc.constant('begin' as const), g: fc.nat({ max: 2 }) }) },
  {
    weight: 6,
    arbitrary: fc.record({
      do: fc.constant('drag' as const),
      g: fc.nat({ max: 2 }),
      a: pick,
      x: number,
      y: number
    })
  },
  {
    weight: 2,
    arbitrary: fc.record({ do: fc.constant('draw' as const), g: fc.nat({ max: 2 }), x: number })
  },
  {
    weight: 2,
    arbitrary: fc.record({ do: fc.constant('erase' as const), g: fc.nat({ max: 2 }), a: pick })
  },
  { weight: 2, arbitrary: fc.record({ do: fc.constant('commit' as const), g: fc.nat({ max: 2 }) }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant('cancel' as const), g: fc.nat({ max: 2 }) }) },
  { weight: 3, arbitrary: fc.record({ do: fc.constant('wait' as const), ms: fc.nat({ max: 3000 }) }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant('look back' as const), n: fc.nat({ max: 40 }) }) }
);
type Action = typeof action extends fc.Arbitrary<infer T> ? T : never;

function play(board: BoardStore, actions: readonly Action[]): void {
  const hands: (Gesture | undefined)[] = [];
  const at = (n: number) => board.order[n % Math.max(board.order.length, 1)] ?? 'nobody';
  for (const a of actions) {
    if (a.do === 'add') board.add(a.x % 2 ? rect(a.x, a.y) : note(a.x, a.y));
    else if (a.do === 'idea') board.add(idea(a.x, a.y, 300 + a.x / 4, 200));
    else if (a.do === 'thread') board.add(thread(at(a.a), at(a.b)));
    else if (a.do === 'move') board.update(at(a.a), { x: a.x });
    else if (a.do === 'measured') board.measured(at(a.a), { h: Math.abs(a.x) });
    else if (a.do === 'remove') board.remove([at(a.a), at(a.b)]);
    else if (a.do === 'wrap') board.wrap([at(a.a), at(a.b)]);
    else if (a.do === 'unwrap') board.unwrap(at(a.a));
    else if (a.do === 'arrange') board.arrange([at(a.a), at(a.b)], a.to);
    else if (a.do === 'undo') board.undo();
    else if (a.do === 'redo') board.redo();
    else if (a.do === 'begin') hands[a.g] ??= board.gesture(`Hand ${a.g}`);
    else if (a.do === 'drag') hands[a.g]?.update(at(a.a), { x: a.x, y: a.y });
    else if (a.do === 'draw') hands[a.g]?.add(rect(a.x, 0));
    else if (a.do === 'erase') hands[a.g]?.remove([at(a.a)]);
    else if (a.do === 'wait') vi.advanceTimersByTime(a.ms);
    else if (a.do === 'look back') {
      board.travel(a.n);
      board.travel(null);
    } else {
      hands[a.g]?.[a.do]();
      hands[a.g] = undefined;
    }
  }
}

const everything = (board: BoardStore) => board.order.map((id) => board.objects.get(id));

/** A sane board: the order lists every object once, and ideas and threads point at what exists. */
function expectSound(board: BoardStore): void {
  expect([...board.order].sort()).toEqual([...board.objects.keys()].sort());
  for (const o of board.objects.values()) {
    if (o.idea !== null) expect(board.objects.get(o.idea)?.type).toBe('idea');
  }
}

describe('the log', () => {
  it('played from an empty board gives exactly the current board', async () => {
    await fc.assert(
      fc.property(fc.array(action, { maxLength: 60 }), (actions) => {
        const board = new BoardStore();
        board.open(file());
        play(board, actions);
        board.finish();
        expectSound(board);

        const objects = new Map<string, BoardObject>();
        let order: readonly string[] = [];
        const met = [order];
        for (const step of board.log.steps) {
          order = replay(objects, order, step.changes);
          met.push(order);
        }
        expect(order.map((id) => objects.get(id))).toEqual(everything(board));
        expect(objects.size).toBe(order.length);

        // and backwards to nothing, through the same boards
        for (const step of [...board.log.steps].reverse()) {
          expect(order).toEqual(met.pop());
          order = replay(objects, order, step.changes, 0);
        }
        expect(order).toEqual([]);
        expect(objects.size).toBe(0);
      }),
      { numRuns: 1500 }
    );
  });

  it('is believed when it comes back in a file, whatever somebody did', async () => {
    await fc.assert(
      fc.property(fc.array(action, { maxLength: 60 }), (actions) => {
        const board = new BoardStore();
        board.open(file());
        play(board, actions);
        board.finish();
        const written = JSON.parse(`[${board.log.steps.map(writeStep).join(',')}]`) as unknown;
        expect(readPast(written)).toEqual(board.log.steps);
      }),
      { numRuns: 600 }
    );
  });

  it('undo goes all the way back to the start, and redo all the way forward', async () => {
    await fc.assert(
      fc.property(fc.array(action, { maxLength: 40 }), (actions) => {
        const board = new BoardStore();
        board.open(file());
        play(board, actions);
        board.finish();
        while (board.canRedo) board.redo();
        const end = everything(board);
        while (board.canUndo) board.undo();
        expect(everything(board)).toEqual([]);
        while (board.canRedo) board.redo();
        // sizes that were measured on the way are not part of undo; everything else is
        const known = (o: BoardObject | undefined) => ({ ...o, h: 0 });
        expect(everything(board).map(known)).toEqual(end.map(known));
        expectSound(board);
      }),
      { numRuns: 800 }
    );
  });

  it('can look at any moment in any order', async () => {
    await fc.assert(
      fc.property(
        fc.array(action, { minLength: 5, maxLength: 40 }),
        fc.array(fc.nat({ max: 40 }), { maxLength: 12 }),
        (actions, visits) => {
          const board = new BoardStore();
          board.open(file());
          play(board, actions);
          board.finish();
          for (const visit of visits) {
            const n = visit % (board.log.length + 1);
            const objects = new Map<string, BoardObject>();
            let order: readonly string[] = [];
            for (const step of board.log.steps.slice(0, n)) {
              order = replay(objects, order, step.changes);
            }
            const seen = board.log.at(n);
            expect(seen.order).toEqual(order);
            expect(new Map(seen.objects)).toEqual(objects);
          }
        }
      ),
      { numRuns: 300 }
    );
  });

  it('joins a burst of changes to the same object', () => {
    const log = new Log();
    const make = (x: number) => ({ ...rect(x, 0), id: 'a', idea: null, born: 0 }) as BoardObject;
    const step = (x: number, at: number) =>
      log.record('Move', log.diff(new Map([['a', make(x)]]), ['a']), 'burst', at);
    step(0, 0);
    step(1, 1500);
    step(2, 3000);
    expect(log.length).toBe(1);
    expect(log.steps[0].at).toBe(0);
    step(3, 5100);
    expect(log.length).toBe(2);
    expect(log.steps[1].changes[0]).toMatchObject({ before: { x: 2 }, after: { x: 3 } });
  });

  it('remembers that something was deleted, however quickly it comes back', () => {
    const log = new Log();
    const a = { ...rect(0, 0), id: 'a', idea: null, born: 0 } as BoardObject;
    log.record('Add', log.diff(new Map([['a', a]]), ['a']), 'burst', 0);
    log.record('Delete', log.diff(new Map([['a', null]]), []), 'burst', 5000);
    log.record('Bring back', log.diff(new Map([['a', a]]), ['a']), 'burst', 5100);
    expect(log.steps.map((step) => step.label)).toEqual(['Add', 'Delete', 'Bring back']);
  });

  it('takes in a size that text found, whatever the step before was', () => {
    const board = new BoardStore();
    board.open(file());
    const [a, b, c] = board.add([note(0, 0, 'l1'), note(0, 99, 'l2'), note(0, 198, 'l3')]);
    board.measured(b, { h: 77 });
    expect(board.log.length).toBe(1);
    expect(board.log.steps[0].changes.map((x) => [x.id, x.before, x.after?.h, x.index])).toEqual([
      [a, null, 32, [null, 0]],
      [b, null, 77, [null, 1]],
      [c, null, 32, [null, 2]]
    ]);
    board.update(a, { x: 40 });
    board.measured(c, { h: 50 });
    expect(board.log.steps[1].changes.map((x) => x.id)).toEqual([a, c]);
    // back to what it was before that step: nothing happened to it
    board.measured(c, { h: 32 });
    expect(board.log.steps[1].changes.map((x) => x.id)).toEqual([a]);
  });

  it('joins changes that leave the order alone the quick way, with the same result', async () => {
    const at = (x: number): BoardObject => ({ ...rect(x, 0), id: 'o', idea: null, born: 1 }) as BoardObject;
    const object = fc.constantFrom(at(0), at(1), at(2));
    const names = fc.constantFrom('a', 'b', 'c', 'd');
    const plain: fc.Arbitrary<Change> = fc.record({ id: names, before: object, after: object });
    const moved: fc.Arbitrary<Change> = plain.map((c) => ({ ...c, index: [3, 1] }));
    /** Each object at most once, and only if something happened to it. */
    const several = (change: fc.Arbitrary<Change>) =>
      fc
        .uniqueArray(change, { selector: (c) => c.id })
        .map((list) => list.filter((c) => c.index || c.before !== c.after));
    await fc.assert(
      fc.property(several(fc.oneof(plain, moved)), several(plain), (first, second) => {
        const places = new Map(first.flatMap((c) => (c.index ? [[c.id, c.index] as const] : [])));
        expect(amend(first, second)).toEqual(join(first, second, places));
      })
    );
  });

  it('does not let a burst go on for ever', () => {
    const log = new Log();
    const make = (x: number) => ({ ...rect(x, 0), id: 'a', idea: null, born: 0 }) as BoardObject;
    for (let t = 0; t <= 60; t++) {
      log.record('Write', log.diff(new Map([['a', make(t)]]), ['a']), 'burst', t * 1000);
    }
    expect(log.length).toBe(3);
  });
});

describe('orders', () => {
  const lists = fc
    .uniqueArray(fc.integer({ min: 0, max: 30 }).map(String), { maxLength: 20 })
    .chain((a) =>
      fc.tuple(
        fc.constant(a),
        fc.uniqueArray(fc.integer({ min: 0, max: 30 }).map(String), { maxLength: 20 })
      )
    );
  const asChanges = (moved: ReturnType<typeof orderDiff>): Change[] =>
    [...moved].map(([id, index]) => ({ id, before: null, after: null, index }));

  it('can be turned into each other from their difference', async () => {
    await fc.assert(
      fc.property(lists, ([a, b]) => {
        const changes = asChanges(orderDiff(a, b));
        expect(reorder(a, changes, 1)).toEqual(b);
        expect(reorder(b, changes, 0)).toEqual(a);
      }),
      { numRuns: 3000 }
    );
  });

  it('differ by as little as possible', () => {
    expect([...orderDiff(['a', 'b', 'c', 'd'], ['b', 'c', 'd', 'a'])]).toEqual([['a', [0, 3]]]);
    expect([...orderDiff(['a', 'b', 'c'], ['a', 'b', 'c', 'd'])]).toEqual([['d', [null, 3]]]);
    expect(orderDiff(['a', 'b'], ['a', 'b']).size).toBe(0);
  });
});
