import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '../../../src/lib/board/changes';
import { readSteps, writeStep } from '../../../src/lib/board/codec';
import { merge } from '../../../src/lib/board/merge';
import {
  cardKey,
  Keeper,
  readFile,
  readObjects,
  readWhole,
  writeFile,
  type Card,
  type Surroundings,
  type Word
} from '../../../src/lib/board/persist';
import { BoardStore } from '../../../src/lib/board/store.svelte';
import type { BoardObject } from '../../../src/lib/board/types';
import { MemoryVault, type Batch } from '../../../src/lib/board/vault';
import { file, idea, knowKinds, note, rect, thread } from './make';

knowKinds();
beforeEach(() => void vi.useFakeTimers({ now: 1_000_000 }));
afterEach(() => void vi.useRealTimers());

/** A vault that can be made to fail or to take its time. */
class TestVault extends MemoryVault {
  broken: Error | null = null;
  writes = 0;
  delay = 0;
  override async write(batch: Batch): Promise<boolean> {
    if (this.delay) await new Promise((done) => setTimeout(done, this.delay));
    if (this.broken) throw this.broken;
    this.writes++;
    return super.write(batch);
  }
}

/** Notes and a channel shared by the windows of one browser. */
class Browser {
  vault = new TestVault();
  texts = new Map<string, string>();
  windows: { hear: ((e: { data: Word }) => void) | null }[] = [];

  notes: Surroundings['notes'] = {
    getItem: (k) => this.texts.get(k) ?? null,
    setItem: (k, v) => void this.texts.set(k, v),
    removeItem: (k) => void this.texts.delete(k)
  };

  window(): { board: BoardStore; keeper: Keeper } {
    const me: { hear: ((e: { data: Word }) => void) | null } = { hear: null };
    this.windows.push(me);
    const board = new BoardStore();
    const keeper = new Keeper(board, {
      vault: this.vault,
      notes: this.notes,
      channel: {
        postMessage: (data: Word) => {
          for (const w of this.windows) {
            if (w !== me) void Promise.resolve().then(() => w.hear?.({ data }));
          }
        },
        addEventListener: ((_: string, hear: (e: { data: Word }) => void) => {
          me.hear = hear;
        }) as unknown as BroadcastChannel['addEventListener']
      }
    });
    return { board, keeper };
  }

  /** The page is gone without a word: its timers and messages with it. */
  crash(): void {
    vi.clearAllTimers();
    this.windows = [];
  }
}

const settle = (ms = 5000) => vi.advanceTimersByTimeAsync(ms);
const contents = (board: BoardStore) => board.order.map((id) => board.objects.get(id));
const card = (b: Browser, id = 'board1') => b.vault.records.get(cardKey(id)) as Card;

let browser: Browser;
beforeEach(() => {
  browser = new Browser();
});

describe('saving', () => {
  it('happens shortly after a change and brings everything back', async () => {
    const one = browser.window();
    one.keeper.start(file());
    const [a, b] = one.board.add([rect(1, 2), note(3, 4)]);
    one.board.name = 'My board';
    expect(one.keeper.status).toBe('waiting');
    await settle(299);
    expect(browser.vault.writes).toBe(0);
    await settle(1);
    expect(browser.vault.writes).toBe(1);
    expect(one.keeper.status).toBe('saved');
    await settle();
    one.board.update(a, { x: 50 });
    one.board.arrange([a], 'front');
    await settle();
    browser.crash();

    const two = browser.window();
    expect(await two.keeper.open('board1')).toBe(true);
    expect(two.board.name).toBe('My board');
    expect(two.board.order).toEqual([b, a]);
    expect(contents(two.board)).toEqual(contents(one.board));
    expect(two.board.log.steps).toEqual(one.board.log.steps);
  });

  it('writes nothing for a board that nobody touched', async () => {
    const { keeper } = browser.window();
    keeper.start(file());
    await settle();
    await keeper.flush();
    keeper.hide();
    await settle();
    expect(browser.vault.records.size).toBe(0);
    expect(await browser.window().keeper.open('board1')).toBe(false);
  });

  it('knows whether anything has happened on a board that starts with something on it', async () => {
    const one = browser.window();
    const own = { ...note(3, 4), id: 'n', idea: null, born: 1 } as BoardObject;
    one.keeper.start({ ...file(), objects: [own] });
    expect(one.keeper.untouched).toBe(true);
    // a note that finds out how high it is, and somebody who looks around
    one.board.measured('n', { h: 71 });
    one.board.camera.set({ x: 50 });
    await settle();
    expect(one.keeper.untouched).toBe(true);
    expect(browser.vault.records.size).toBe(0);

    one.board.update('n', { x: 9 });
    expect(one.keeper.untouched).toBe(false);
    await settle();
    // all of it is stored now, not only what was changed
    const two = browser.window();
    expect(await two.keeper.open('board1')).toBe(true);
    expect(two.keeper.untouched).toBe(false);
    expect(contents(two.board)).toMatchObject([{ type: 'note', x: 9, h: 71 }]);

    one.keeper.start({ ...file(), id: 'board2' });
    expect(one.keeper.untouched).toBe(true);
    one.board.name = 'Mine';
    expect(one.keeper.untouched).toBe(false);
  });

  it('does not wait for ever while changes keep coming', async () => {
    const { board, keeper } = browser.window();
    keeper.start(file());
    const [a] = board.add(rect(0, 0));
    for (let i = 1; i <= 30; i++) {
      board.update(a, { x: i });
      await settle(100);
    }
    expect(browser.vault.writes).toBeGreaterThanOrEqual(1);
    expect(browser.vault.writes).toBeLessThan(5);
  });

  it('keeps an unfinished drag out of it', async () => {
    const { board, keeper } = browser.window();
    keeper.start(file());
    const [a] = board.add(rect(0, 0));
    const g = board.gesture('Move');
    g.update(a, { x: 10 });
    await settle();
    const two = browser.window();
    await two.keeper.open('board1');
    expect(two.board.get(a)!.x).toBe(0);
  });

  it('only rewrites the end of a long log, and drops pieces that are not needed', async () => {
    const { board, keeper } = browser.window();
    keeper.start(file());
    const long = 'x'.repeat(20_000);
    for (let i = 0; i < 12; i++) {
      board.add(note(i, 0, `l${i}`, long));
      await settle(3000);
    }
    const pieces = () => [...browser.vault.records.keys()].filter((k) => k.startsWith('log/'));
    expect(pieces().length).toBeGreaterThan(2);
    const first = browser.vault.records.get(pieces()[0]);
    board.add(rect(0, 0));
    await settle();
    expect(browser.vault.records.get(pieces()[0])).toBe(first);

    const two = browser.window();
    await two.keeper.open('board1');
    expect(contents(two.board)).toEqual(contents(board));
    expect(two.board.log.length).toBe(board.log.length);
    // and it goes on from there
    two.board.add(rect(1, 1));
    await settle();
    const three = browser.window();
    await three.keeper.open('board1');
    expect(three.board.log.length).toBe(14);
  });

  it('stores a whole board from elsewhere, with a long history that goes on', async () => {
    const elsewhere = new BoardStore();
    elsewhere.open(file());
    const [a] = elsewhere.add([rect(0, 0), rect(9, 9)], { keep: true });
    for (let i = 0; i < 12; i++) {
      vi.advanceTimersByTime(3000);
      elsewhere.add(note(i, 0, `l${i}`, 'x'.repeat(20_000)));
    }
    elsewhere.remove([a]);
    const { steps } = elsewhere.log;
    await writeFile(browser.vault, { ...elsewhere.file(), id: 'here' }, 'Import', steps);
    expect((await readWhole(browser.vault, 'here'))?.steps).toEqual(steps);
    expect([...browser.vault.records.keys()].filter((k) => k.startsWith('log/')).length).toBe(4);

    const { board, keeper } = browser.window();
    expect(await keeper.open('here')).toBe(true);
    expect(contents(board)).toEqual(contents(elsewhere));
    expect(board.log.steps).toEqual(steps);
    board.add(rect(5, 5));
    await settle();
    const later = browser.window();
    await later.keeper.open('here');
    expect(later.board.log.length).toBe(steps.length + 1);
    expect(contents(later.board)).toEqual(contents(board));
  });

  it('adds what does not follow from the history as one more step', async () => {
    const elsewhere = new BoardStore();
    elsewhere.open(file());
    const [a, b] = elsewhere.add([rect(0, 0), rect(9, 9)], { keep: true });
    const whole = elsewhere.file();
    const extra = { ...rect(5, 5), id: 'extra', idea: null, born: 1 } as BoardObject;
    const objects = [extra, { ...elsewhere.objects.get(b)!, x: 77 }];
    await writeFile(browser.vault, { ...whole, objects }, 'Import', elsewhere.log.steps);
    const { board, keeper } = browser.window();
    await keeper.open('board1');
    expect(contents(board)).toEqual(objects);
    expect(board.objects.has(a)).toBe(false);
    expect(board.log.steps.map((s) => s.label)).toEqual([elsewhere.log.steps[0].label, 'Import']);
  });

  it('gives the objects of a board that is not open, however its past is stored', async () => {
    const { board, keeper } = browser.window();
    keeper.start(file());
    const stored = async () => {
      const objects = await readObjects(browser.vault, 'board1');
      expect(objects).toEqual((await readFile(browser.vault, 'board1'))?.objects);
      expect(objects).toEqual(contents(board));
      return browser.vault.records.get('board/board1') as { steps: number };
    };
    // the objects are only stored again now and then, what came after them is in the log
    const long = 'x'.repeat(200_000);
    const [a, b] = board.add([note(0, 0, 'l1', long), note(0, 99, 'l2', long)]);
    await settle();
    await stored();
    board.update(a, { x: 40 });
    board.remove([b]);
    board.add(rect(5, 5));
    await settle();
    expect((await stored()).steps).toBeLessThan(board.log.length);
    expect(await readObjects(browser.vault, 'nowhere')).toEqual([]);

    // a damaged log
    const pieces = [...browser.vault.records].filter(([key]) => key.startsWith('log/'));
    for (const [key, piece] of pieces) {
      const { steps } = piece as { steps: string[] };
      browser.vault.records.set(key, { ...(piece as object), steps: steps.map(() => 'nonsense') });
    }
    const whole = (await readFile(browser.vault, 'board1'))!.objects;
    expect(whole).toHaveLength(2);
    expect(await readObjects(browser.vault, 'board1')).toEqual(whole);
  });

  it('remembers where the person was looking', async () => {
    const { board, keeper } = browser.window();
    keeper.start(file());
    board.add(rect(0, 0));
    await settle();
    const changed = card(browser).changed;
    board.camera.set({ x: 70, y: 80, z: 2 });
    await settle();
    expect(card(browser)).toMatchObject({ changed, camera: { x: 70, y: 80, z: 2 } });
    const two = browser.window();
    await two.keeper.open('board1');
    expect(two.board.camera.now).toEqual({ x: 70, y: 80, z: 2 });
  });
});

describe('when saving fails', () => {
  it('says so, tries again, and recovers', async () => {
    const { board, keeper } = browser.window();
    keeper.start(file());
    browser.vault.broken = new Error('disk on fire');
    const [a] = board.add(rect(0, 0));
    await settle(400);
    expect(keeper.status).toBe('failed');
    expect(keeper.problem).toMatch(/not saved yet/);
    board.update(a, { x: 5 });
    await settle(3000);
    expect(keeper.status).toBe('failed');
    expect(await keeper.flush()).toBe(false);
    browser.vault.broken = null;
    await settle(30_000);
    expect(keeper.status).toBe('saved');
    expect(keeper.problem).toBe(null);
    const two = browser.window();
    await two.keeper.open('board1');
    expect(two.board.get(a)!.x).toBe(5);
  });

  it('says when the device is full', async () => {
    const { board, keeper } = browser.window();
    keeper.start(file());
    browser.vault.broken = new DOMException('full', 'QuotaExceededError');
    board.add(rect(0, 0));
    await settle(400);
    expect(keeper.problem).toMatch(/storage is full/);
  });
});

describe('closing the page', () => {
  it('saves at once what was still waiting, also a drag', async () => {
    const { board, keeper } = browser.window();
    keeper.start(file());
    const [a] = board.add(rect(0, 0));
    const g = board.gesture('Move');
    g.update(a, { x: 10 });
    keeper.hide();
    await Promise.resolve();
    browser.crash();
    const two = browser.window();
    await two.keeper.open('board1');
    expect(two.board.get(a)!.x).toBe(10);
    expect(two.keeper.status).toBe('saved');
  });

  it('loses nothing when the database did not get to it', async () => {
    const one = browser.window();
    one.keeper.start(file());
    const [a, b] = one.board.add([rect(0, 0), rect(200, 0)]);
    await settle();
    one.board.update(a, { x: 10 });
    one.board.remove([b]);
    one.board.name = 'New name';
    const [c] = one.board.add(note(5, 5));
    browser.vault.broken = new Error('gone');
    one.keeper.hide();
    await Promise.resolve();
    browser.crash();
    browser.vault.broken = null;

    const two = browser.window();
    await two.keeper.open('board1');
    expect(contents(two.board)).toEqual(contents(one.board));
    expect(two.board.order).toEqual([a, c]);
    expect(two.board.name).toBe('New name');
    expect(browser.texts.size).toBe(1);
    await settle();
    expect(browser.texts.size).toBe(0);
    const three = browser.window();
    await three.keeper.open('board1');
    expect(contents(three.board)).toEqual(contents(one.board));
  });

  it('brings back a board that was never stored at all', async () => {
    const one = browser.window();
    one.keeper.start(file());
    const [a] = one.board.add(rect(0, 0));
    browser.vault.broken = new Error('gone');
    one.keeper.hide();
    await Promise.resolve();
    browser.crash();
    browser.vault.broken = null;
    const two = browser.window();
    expect(await two.keeper.open('board1')).toBe(false);
    two.keeper.start(file());
    expect(two.board.order).toEqual([a]);
  });

  it('is not fooled by a rescue that was not needed, or that is nonsense', async () => {
    const one = browser.window();
    one.keeper.start(file());
    const [a] = one.board.add(rect(0, 0));
    one.keeper.hide();
    const text = browser.texts.get('math-playground:rescue:board1')!;
    expect(text).toBeTruthy();
    await settle();
    one.board.update(a, { x: 30 });
    await settle();
    browser.crash();
    for (const old of [text, '{', '{"from":99,"steps":["]"]}', 'null']) {
      browser.texts.set('math-playground:rescue:board1', old);
      const two = browser.window();
      await two.keeper.open('board1');
      expect(two.board.get(a)!.x).toBe(30);
      expect(two.board.order).toEqual([a]);
      browser.crash();
    }
  });
});

describe('a log that cannot be read', () => {
  it('costs the history, not the board, and heals', async () => {
    const one = browser.window();
    one.keeper.start(file());
    const long = 'x'.repeat(20_000);
    for (let i = 0; i < 8; i++) one.board.add(note(i, 0, `l${i}`, long));
    await settle();
    const keys = [...browser.vault.records.keys()].filter((k) => k.startsWith('log/'));
    expect(keys.length).toBeGreaterThan(1);
    browser.vault.records.delete(keys[1]);
    browser.crash();

    const two = browser.window();
    await two.keeper.open('board1');
    expect(contents(two.board)).toEqual(contents(one.board));
    expect(two.board.log.length).toBe(1);
    const [a] = two.board.add(rect(0, 0));
    await settle();
    browser.crash();
    const three = browser.window();
    await three.keeper.open('board1');
    expect(three.board.order.at(-1)).toBe(a);
    expect(three.board.log.length).toBe(2);
  });
});

describe('two windows', () => {
  const both = async () => {
    const one = browser.window();
    one.keeper.start(file());
    const [a, b] = one.board.add([rect(0, 0), rect(200, 0)]);
    await settle();
    const two = browser.window();
    await two.keeper.open('board1');
    return { one, two, a, b };
  };

  it('follow each other', async () => {
    const { one, two, a } = await both();
    two.board.camera.place({ x: 9, y: 9, z: 1 });
    two.board.select([a]);
    one.board.update(a, { x: 33 });
    await settle(400);
    expect(two.board.get(a)!.x).toBe(33);
    expect(two.board.camera.x).toBe(9);
    expect(two.board.selection).toEqual([a]);
    two.board.update(a, { y: 44 });
    await settle(400);
    expect(one.board.get(a)).toMatchObject({ x: 33, y: 44 });
  });

  it('wait until nothing is being edited', async () => {
    const { one, two, a, b } = await both();
    const g = two.board.gesture('Move');
    g.update(b, { x: 250 });
    one.board.update(a, { x: 33 });
    await settle(3000);
    expect(two.board.get(a)!.x).toBe(0);
    expect(g.open).toBe(true);
    g.commit();
    await settle(3000);
    for (const w of [one, two]) {
      expect(w.board.get(a)!.x).toBe(33);
      expect(w.board.get(b)!.x).toBe(250);
    }
  });

  it('keep what both did at the same moment', async () => {
    const { one, two, a, b } = await both();
    one.board.update(a, { x: 33 });
    const [c] = one.board.add(rect(5, 5));
    two.board.update(a, { y: 44 });
    two.board.remove([b]);
    const [d] = two.board.add(rect(6, 6));
    await settle(10_000);
    for (const w of [one, two]) {
      expect(w.board.get(a)).toMatchObject({ x: 33, y: 44 });
      expect([...w.board.order].sort()).toEqual([a, c, d].sort());
    }
  });

  it('do not overwrite each other on the way out', async () => {
    const { one, two, a, b } = await both();
    const g = two.board.gesture('Move');
    g.update(b, { x: 250 });
    one.board.update(a, { x: 33 });
    await settle(1000);
    two.keeper.hide();
    await Promise.resolve();
    browser.crash();
    const three = browser.window();
    await three.keeper.open('board1');
    expect(three.board.get(a)!.x).toBe(33);
    expect(three.board.get(b)!.x).toBe(250);
    void one;
  });

  it('notice a deleted board, but keep it when there are changes', async () => {
    const { one, two, a } = await both();
    let gone = 0;
    two.keeper.onDeleted = () => gone++;
    const drop = [...browser.vault.records.keys()];
    await browser.vault.write({ drop });
    one.keeper.drop();
    one.keeper.tell({ k: 'deleted', board: 'board1' });
    await settle(10);
    expect(gone).toBe(1);

    two.board.update(a, { x: 1 });
    one.keeper.tell({ k: 'deleted', board: 'board1' });
    await settle();
    expect(gone).toBe(1);
    browser.crash();
    const three = browser.window();
    expect(await three.keeper.open('board1')).toBe(true);
    expect(three.board.get(a)!.x).toBe(1);
    expect(three.board.order).toHaveLength(2);
  });
});

describe('the written log', () => {
  it('reads back exactly', async () => {
    await fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.nat({ max: 5 }), fc.nat({ max: 20 }), fc.integer({ min: -50, max: 50 })), {
          maxLength: 40
        }),
        (actions) => {
          const board = new BoardStore();
          board.open(file());
          for (const [what, n, x] of actions) {
            const id = board.order[n % Math.max(board.order.length, 1)] ?? '';
            if (what === 0) board.add(x % 2 ? rect(x, 0) : note(x, 1));
            if (what === 1) board.update(id, { x });
            if (what === 2) board.remove([id]);
            if (what === 3) board.arrange([id], x > 0 ? 'front' : 'back');
            if (what === 4) board.undo();
            if (what === 5) board.update(id, (x > 0 ? { extra: x } : { extra: undefined }) as object);
            vi.setSystemTime(Date.now() + 60_000);
          }
          const texts = board.log.steps.map(writeStep);
          expect(readSteps(texts.map((t) => String(JSON.parse(JSON.stringify(t)))))).toEqual(
            board.log.steps
          );
        }
      ),
      { numRuns: 400 }
    );
  });
});

describe('merging', () => {
  const snap = (objects: BoardObject[]): Snapshot => ({
    objects: new Map(objects.map((o) => [o.id, o])),
    order: objects.map((o) => o.id)
  });
  const box = (id: string, x: number, more: object = {}) =>
    ({ ...rect(x, 0), id, idea: null, born: 0, ...more }) as BoardObject;
  const ids = (objects: BoardObject[]) => objects.map((o) => o.id);

  it('keeps both sides, per key', () => {
    const a = box('a', 0);
    const b = box('b', 1);
    const c = box('c', 2);
    const base = snap([a, b, c]);
    const mine = snap([{ ...a, x: 5 }, b, box('mine', 9)]);
    const theirs = snap([c, { ...a, y: 7 }, box('theirs', 8)]);
    const both = merge(base, mine, theirs);
    // b: they deleted it, nobody changed it. c: deleted here, untouched there
    expect(ids(both)).toEqual(['a', 'theirs', 'mine']);
    expect(both[0]).toMatchObject({ x: 5, y: 7 });
  });

  it('prefers keeping something over deleting it', () => {
    const a = box('a', 0);
    const b = box('b', 1);
    const both = merge(snap([a, b]), snap([{ ...a, x: 5 }]), snap([{ ...b, x: 6 }]));
    expect(ids(both).sort()).toEqual(['a', 'b']);
  });

  it('leaves nothing pointing at what is gone', () => {
    const i = { ...idea(0, 0), id: 'i', idea: null, born: 0 } as BoardObject;
    const a = box('a', 10);
    const base = snap([i, a]);
    const mine = snap([i, a, box('b', 20, { idea: 'i' }), { ...thread('a', 'b'), id: 't', idea: null, born: 0 } as BoardObject]);
    const both = merge(base, mine, snap([]));
    expect(ids(both)).toEqual(['b']);
    expect(both[0].idea).toBe(null);
  });
});
