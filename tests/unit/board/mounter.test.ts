import type { Component } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Mounter } from '../../../src/lib/board/mounter';
import { BoardStore } from '../../../src/lib/board/store.svelte';
import type { ObjectOf } from '../../../src/lib/board/types';
import { register } from '../../../src/lib/objects/registry';
import { file, rect } from './make';

const icon = (() => {}) as unknown as Component<{ size?: number | string }>;
const view = (() => {}) as unknown as Component<{ object: ObjectOf<'shape'> }>;
register({ type: 'shape', label: 'Shape', icon, view, resize: 'free', inside: true });

let board: BoardStore;
let mounter: Mounter;
/** The time (ms), which passes only when something is made, and how long making one takes. */
let clock = 0;
let each = 0.5;
beforeEach(() => {
  each = 0.5;
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
  board = new BoardStore();
  board.open(file());
  board.camera.screen = { w: 1000, h: 800 };
  mounter = new Mounter(board);
});
afterEach(() => void vi.restoreAllMocks());

const shown = (): string[] => mounter.shelves.flatMap((shelf) => shelf.ids);
/** One frame. Returns how many have a component after it. */
const frame = (): number => {
  mounter.update(() => (clock += each));
  return shown().length;
};
/** Frames until there is nothing left to do. */
const settle = () => {
  for (let n = 0; n < 500; n++) {
    frame();
    if (!mounter.waiting) return;
  }
  throw new Error('never settles');
};
/** Many small things, all on screen. */
const crowd = (n: number): string[] =>
  board.add(Array.from({ length: n }, (_, i) => rect((i % 30) * 30, Math.floor(i / 30) * 30, 20, 20)));

describe('what has a component on the page', () => {
  it('is what is on screen or close to it', () => {
    const [near, beside] = board.add([rect(100, 100), rect(1100, 100), rect(50_000, 0)]);
    settle();
    expect([...shown()].sort()).toEqual([near, beside].sort());
    board.camera.set({ x: 49_800 });
    settle();
    expect(shown()).toHaveLength(1);
    expect(shown()).not.toContain(near);
  });

  it('follows what is added and removed without waiting for a frame', () => {
    settle();
    mounter.hear({ k: 'changes', changes: [] });
    const [a, b] = board.add([rect(0, 0), rect(200, 0)]);
    const [first, second] = [board.get(a)!, board.get(b)!];
    mounter.hear({
      k: 'changes',
      changes: [
        { id: a, before: null, after: first },
        { id: b, before: null, after: second }
      ]
    });
    expect(shown()).toEqual([a, b]);
    board.remove([a]);
    mounter.hear({ k: 'changes', changes: [{ id: a, before: first, after: null }] });
    expect(shown()).toEqual([b]);
  });

  it('comes and goes a few at a time, and nothing is ever missing', () => {
    const all = crowd(300).sort();
    settle();
    expect(shown()).toHaveLength(300);

    // 20 board units are 4 pixels now: too small to see anything in them, all at the same moment
    board.camera.set({ z: 0.2 });
    let before = 300;
    for (let frames = 0; before > 0; frames++) {
      expect(frames).toBeLessThan(100);
      const left = frame();
      expect(before - left).toBeGreaterThan(0);
      expect(before - left).toBeLessThanOrEqual(40);
      // each one is either there or hinted at, and never both
      expect([...shown(), ...mounter.far.map((o) => o.id)].sort()).toEqual(all);
      before = left;
    }

    board.camera.set({ z: 1 });
    expect(frame()).toBeLessThan(300);
    expect([...shown(), ...mounter.far.map((o) => o.id)].sort()).toEqual(all);
    settle();
    expect(shown()).toHaveLength(300);
    expect(mounter.far).toEqual([]);
  });

  it('keeps those that stay in their order, so that their elements are not moved about', () => {
    const [big] = board.add(rect(0, 0, 900, 700));
    crowd(60);
    const [last] = board.add(rect(0, 0, 800, 600));
    settle();
    board.camera.set({ z: 0.2 });
    settle();
    expect(new Set(shown())).toEqual(new Set([big, last]));
    const order = [...shown()];
    board.camera.set({ z: 0.15 });
    settle();
    expect(shown()).toEqual(order);
  });

  it('leaves the frames after a slow one alone, but only while something moves', () => {
    crowd(300);
    frame();
    board.camera.set({ x: 1 });
    const before = frame();
    expect(before).toBeLessThan(300);
    mounter.took(20);
    expect(frame()).toBe(before);
    expect(mounter.changed).toBe(false);
    // there is more to come, so it has to be asked again
    expect(mounter.waiting).toBe(true);
    clock += 30;
    const after = frame();
    expect(after).toBeGreaterThan(before);
    expect(mounter.changed).toBe(true);

    mounter.took(20);
    board.camera.place(board.camera.now);
    expect(frame()).toBeGreaterThan(after);
    // one that was in time costs nothing
    board.camera.set({ x: 2 });
    mounter.took(8);
    const then = shown().length;
    expect(frame()).toBeGreaterThan(then);
  });

  it('brings heavy ones one by one', () => {
    crowd(60);
    each = 30;
    const first = frame();
    expect(first).toBeLessThan(5);
    board.camera.set({ x: 1 });
    expect([frame(), frame(), frame()]).toEqual([first + 1, first + 2, first + 3]);
  });

  it('does not touch the others when one comes or goes', () => {
    crowd(200);
    settle();
    const before = mounter.shelves.map((shelf) => shelf.ids);
    const changed = () => mounter.shelves.filter((shelf, i) => shelf.ids !== before[i]).length;
    const [id] = board.add(rect(500, 500));
    mounter.include(id);
    expect(shown()).toHaveLength(201);
    expect(changed()).toBe(1);
    const [gone] = before[2];
    mounter.hear({ k: 'changes', changes: [{ id: gone, before: board.get(gone)!, after: null }] });
    expect(shown()).toHaveLength(200);
    expect(changed()).toBe(2);
  });

  it('never loses the one somebody is working in', () => {
    const [id] = board.add(rect(100, 100, 20, 20));
    settle();
    board.enter(id);
    board.camera.set({ x: 90_000, y: 0, z: 0.1 });
    settle();
    expect(shown()).toEqual([id]);
    board.leave();
    board.camera.set({ x: 180_000 });
    settle();
    expect(shown()).toEqual([]);
  });
});
