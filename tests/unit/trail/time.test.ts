import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '../../../src/lib/board/changes';
import { encloses, overlaps } from '../../../src/lib/board/geometry';
import type { Step } from '../../../src/lib/board/log';
import { BoardStore } from '../../../src/lib/board/store.svelte';
import type { Box, Camera, ObjectOf } from '../../../src/lib/board/types';
import { broughtBack } from '../../../src/lib/trail/time/bring';
import { Follower, placeOf } from '../../../src/lib/trail/time/follow';
import { dayName, daysThatFit, marksOf, moment } from '../../../src/lib/trail/time/marks';
import { file, idea, knowKinds, note, plane, rect, thread } from '../board/make';

knowKinds();

/** Thursday, 24 December 2026, in the afternoon. */
const NOW = new Date(2026, 11, 24, 15, 0).getTime();
const at = (...when: [number, number, number, number?, number?]) => new Date(...when).getTime();

describe('the days on the strip', () => {
  it('have the names that one would say', () => {
    expect(dayName(at(2026, 11, 24, 0, 1), NOW)).toBe('Today');
    expect(dayName(at(2026, 11, 23, 23, 59), NOW)).toBe('Yesterday');
    expect(dayName(at(2026, 11, 22), NOW)).toBe('Tuesday');
    expect(dayName(at(2026, 11, 18, 23), NOW)).toBe('Friday');
    expect(dayName(at(2026, 11, 17, 23), NOW)).toBe('17 Dec');
    expect(dayName(at(2025, 4, 12), NOW)).toBe('12 May 2025');
    // a clock that was wrong once
    expect(dayName(at(2027, 0, 3), NOW)).toBe('Today');
    expect(moment(at(2026, 11, 24, 9, 5), NOW)).toBe('Today, 09:05');
  });

  it('are counted right when the clock was changed in between', () => {
    // the last Sunday of March has 23 hours in Europe, the last one of October has 25
    for (const [month, day] of [
      [2, 29],
      [9, 25]
    ]) {
      const now = new Date(2026, month, day + 1, 0, 30).getTime();
      expect(dayName(new Date(2026, month, day, 0, 10).getTime(), now)).toBe('Yesterday');
      expect(dayName(new Date(2026, month, day - 1, 23, 50).getTime(), now)).not.toBe('Yesterday');
    }
  });

  it('begin where the first step of a day is, and new things have marks', () => {
    const board = new BoardStore();
    board.open(file());
    const step = (when: number, ...made: ReturnType<typeof note>[]): Step => ({
      at: when,
      label: 'x',
      changes: made.map((o, i) => ({ id: `${when}${i}`, before: null, after: { ...o, id: 'a' } as never }))
    });
    const steps = [
      step(at(2026, 11, 22, 10), note(0, 0)),
      step(at(2026, 11, 22, 11), rect(0, 0)),
      step(at(2026, 11, 24, 9), idea(0, 0), note(0, 0)),
      step(at(2026, 11, 24, 10), note(0, 0))
    ];
    expect(marksOf(steps, NOW)).toEqual({
      days: [
        { n: 0, label: 'Tuesday' },
        { n: 2, label: 'Today' }
      ],
      ideas: [3],
      notes: [1, 4]
    });
    expect(marksOf([], NOW)).toEqual({ days: [], ideas: [], notes: [] });
  });

  it('never stand on top of each other, and the last one is always there', async () => {
    const days = fc
      .uniqueArray(fc.integer({ min: 0, max: 500 }), { minLength: 1, maxLength: 40 })
      .map((ns) => ns.sort((a, b) => a - b).map((n) => ({ n, label: 'x'.repeat(5 + (n % 9)) })));
    await fc.assert(
      fc.property(days, fc.integer({ min: 200, max: 900 }), (days, wide) => {
        const width = (label: string) => label.length * 6;
        const told = daysThatFit(days, (n) => (n / 500) * wide, width, wide);
        expect(told.at(-1)?.n).toBe(days.at(-1)!.n);
        told.forEach((day, i) => {
          expect(day.x).toBeGreaterThanOrEqual(0);
          expect(day.x + width(day.label)).toBeLessThanOrEqual(wide + 1e-9);
          if (i > 0) expect(day.x).toBeGreaterThan(told[i - 1].x + width(told[i - 1].label));
        });
      })
    );
  });
});

describe('the camera while the board is played', () => {
  const screen = { w: 1000, h: 800 };
  const free: Box = { x: 40, y: 60, w: 920, h: 600 };
  const framing = (box: Box): Camera => {
    const z = Math.min(1, free.w / box.w, free.h / box.h);
    return {
      x: box.x + box.w / 2 - (free.x + free.w / 2) / z,
      y: box.y + box.h / 2 - (free.y + free.h / 2) / z,
      z
    };
  };
  const shown = (box: Box, c: Camera): Box => ({
    x: (box.x - c.x) * c.z,
    y: (box.y - c.y) * c.z,
    w: box.w * c.z,
    h: box.h * c.z
  });
  const run = (follower: Follower, from: Camera, seconds: number, each?: (c: Camera) => void) => {
    let camera = from;
    for (let t = 0; t < seconds; t += 1 / 60) {
      camera = follower.next(camera, 1 / 60) ?? camera;
      each?.(camera);
    }
    return camera;
  };

  it('stays where it is as long as everything happens in view', () => {
    const follower = new Follower(screen, free, framing);
    expect(follower.next({ x: 0, y: 0, z: 1 }, 1 / 60)).toBeNull();
    follower.look({ x: 300, y: 300, w: 200, h: 100 }, 0);
    expect(follower.next({ x: 0, y: 0, z: 1 }, 1 / 60)).toBeNull();
  });

  it('goes to what is out of view, smoothly and without swinging over', () => {
    const follower = new Follower(screen, free, framing);
    const box = { x: 3000, y: 200, w: 300, h: 200 };
    follower.look(box, 0);
    let before = 0;
    let fastest = 0;
    const end = run(follower, { x: 0, y: 0, z: 1 }, 3, ({ x }) => {
      expect(x).toBeGreaterThanOrEqual(before - 1e-6);
      fastest = Math.max(fastest, x - before);
      before = x;
    });
    expect(encloses(free, shown(box, end))).toBe(true);
    // not a jump: at 60 frames a second no frame goes further than a third of the screen
    expect(fastest).toBeLessThan(screen.w / 3);
  });

  it('looks at things together when they are close, and only at the last when they are not', () => {
    const near = new Follower(screen, free, framing);
    const [a, b] = [
      { x: 2000, y: 0, w: 200, h: 200 },
      { x: 2600, y: 300, w: 200, h: 200 }
    ];
    near.look(a, 0);
    near.look(b, 0.1);
    const both = run(near, { x: 0, y: 0, z: 1 }, 4);
    expect(encloses(free, shown(a, both)) && encloses(free, shown(b, both))).toBe(true);

    const far = new Follower(screen, free, framing);
    const c = { x: 9000, y: 0, w: 200, h: 200 };
    far.look(a, 0);
    far.look(c, 0.1);
    const last = run(far, { x: 0, y: 0, z: 1 }, 4);
    expect(encloses(free, shown(c, last))).toBe(true);
    expect(last.z).toBeCloseTo(1, 1);
  });

  it('knows where something happened, also when it was deleted', () => {
    const o = { ...rect(10, 20, 30, 40), id: 'a' } as never;
    const tie = { ...thread('a', 'b'), id: 't' } as never;
    expect(placeOf([{ id: 'a', before: o, after: null }])).toMatchObject({ x: 10, y: 20, w: 30, h: 40 });
    expect(placeOf([{ id: 't', before: null, after: tie }])).toBeNull();
  });
});

describe('bringing something back', () => {
  let board: BoardStore;
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
    board = new BoardStore();
    board.open(file());
  });
  afterEach(() => void vi.useRealTimers());
  /** What follows at once would belong to the same step. */
  const later = () => vi.setSystemTime(Date.now() + 10_000);
  const hasLine = (line: string) =>
    [...board.objects.values()].some(
      (o) => o.type === 'note' && o.doc.content!.some((n) => n.attrs!.id === line)
    );
  const past = (n: number): Snapshot => board.log.at(n);

  it('puts it where it was, as itself, with its threads to what is still there', () => {
    const [a, b] = board.add([note(0, 0, 'l1'), note(600, 0, 'l2')]);
    const [t] = board.add(thread(a, b));
    const before = board.objects.get(b)!;
    later();
    board.remove([b]);
    expect(board.objects.has(t)).toBe(false);

    const drafts = broughtBack([b], past(2), board.log.now, hasLine);
    const made = board.add(drafts, { keep: true });
    expect(made).toEqual([b, t]);
    expect(board.objects.get(b)).toEqual(before);
    expect(board.objects.get(t)).toMatchObject({ type: 'thread', a, b });
  });

  it('goes next to what has taken its place', () => {
    const [a] = board.add(note(0, 0, 'l1'));
    later();
    board.remove([a]);
    const [wall] = board.add(rect(-50, -50, 300, 300));
    const [back] = board.add(broughtBack([a], past(1), board.log.now, hasLine), { keep: true });
    expect(back).toBe(a);
    expect(overlaps(board.objects.get(back)!, board.objects.get(wall)!)).toBe(false);
  });

  it('makes a copy of what is still there, with lines of its own', () => {
    const [a] = board.add(note(0, 0, 'l1', 'x=1'));
    const { doc } = board.objects.get(a) as ObjectOf<'note'>;
    const content = [{ ...doc.content![0], attrs: { id: 'l1', src: 'x=2' } }];
    later();
    board.update<ObjectOf<'note'>>(a, { doc: { type: 'doc', content } }, 'Write');
    const [copy] = board.add(broughtBack([a], past(1), board.log.now, hasLine), { keep: true });
    expect(copy).not.toBe(a);
    const { attrs } = (board.objects.get(copy) as ObjectOf<'note'>).doc.content![0];
    expect(attrs!.src).toBe('x=1');
    expect(attrs!.id).not.toBe('l1');
    expect((board.objects.get(a) as ObjectOf<'note'>).doc.content![0].attrs!.src).toBe('x=2');
  });

  it('brings an idea with all that was in it, and nothing else', () => {
    const [home] = board.add(idea(0, 0, 800, 600));
    const [n, p] = board.add([note(50, 50, 'l1'), plane(300, 100, [{ id: 'r1', src: '', ref: 'l1' }])]);
    board.add(note(2000, 0, 'l9'));
    expect(board.objects.get(n)!.idea).toBe(home);
    later();
    board.remove([home, n, p]);
    const made = board.add(broughtBack([home], past(3), board.log.now, hasLine), { keep: true });
    expect(made.sort()).toEqual([home, n, p].sort());
    expect(board.objects.get(p)!.idea).toBe(home);
    expect((board.objects.get(p) as ObjectOf<'plane'>).rows[0].ref).toBe('l1');
  });

  it('has nothing to bring when only a thread was chosen', () => {
    const [a, b] = board.add([note(0, 0, 'l1'), note(600, 0, 'l2')]);
    const [t] = board.add(thread(a, b));
    expect(broughtBack([t], past(2), board.log.now, hasLine)).toEqual([]);
  });
});
