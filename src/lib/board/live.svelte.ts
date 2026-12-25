import { SvelteMap } from 'svelte/reactivity';
import { World } from '../math';
import type { Value } from '../math/value';
import type { Elsewhere, Handle, Reading, Sweep, Token, Tune, View } from '../math/world-types';
import { Share } from '../objects/easel';
import { findKind } from '../objects/registry';
import { gripAt, retune, type Grip } from '../ui/math/grip';
import { decimalsNeeded } from '../ui/math/numbers';
import { isIdea } from './ideas';
import { Latecomers } from './late';
import type { BoardStore, Gesture, News } from './store.svelte';
import type { BoardObject } from './types';

/** Once numbers stop moving for this long (ms), the slower answers are worked out too. */
const AT_REST = 160;
/**
 * A line that takes longer than this (ms) has to wait until nobody does anything, so that the page
 * goes on. There is less time while numbers move.
 */
const PATIENCE = { rest: 80, moving: 40 };
/** And so has a line that comes after others that have taken so long together. */
const IN_ALL = { rest: 400, moving: 100 };

/**
 * Keeps the math in step with the board: hands every line to the world and makes the answers
 * reactive. A component that reads something about a line runs again when that may have changed.
 */
export class Live {
  readonly #world = new World();
  /** Goes up with every change in what is known about a line. */
  readonly #revs = new SvelteMap<string, number>();
  /** The object each line is in. */
  readonly #owners = new Map<string, string>();
  readonly #lines = new Map<string, readonly string[]>();
  /** Where a number is after it was changed: whoever drags it may still know the place it had. */
  readonly #drags = new WeakMap<Tune, { src: string; grip: Grip }>();
  #rest: ReturnType<typeof setTimeout> | undefined;
  #moving = $state(false);

  readonly #share = new Share();
  readonly #late = new Latecomers(this.#world);

  constructor(readonly store: BoardStore) {
    this.#world.patience = PATIENCE.rest;
    this.#world.subscribe((lines) => {
      for (const id of lines) this.#revs.set(id, (this.#revs.get(id) ?? 0) + 1);
    });
    this.#readAll();
    store.watch((news) => this.#hear(news));
  }

  // ——— questions ———

  read(line: string): Reading {
    return this.#ask(line, () => this.#world.read(line));
  }

  /** What there is to see in a line, on a drawing whose axes have these names. */
  view(line: string, names?: readonly string[]): View[] {
    return this.#ask(line, () => this.#world.view(line, names));
  }

  /**
   * Whether that is from before, because it takes longer than there was time for. Its functions must
   * not be asked then: what they are made of is not there.
   */
  isOld(line: string, names?: readonly string[]): boolean {
    this.#follow(line);
    return this.#world.isOld(line, names);
  }

  /** Why there is nothing to see in it there, when somebody could wonder. */
  unseen(line: string, names: readonly string[]): string | undefined {
    return this.#ask(line, () => this.#world.unseen(line, names));
  }

  /** What gives a name a meaning in an idea that cannot be seen from a line. */
  elsewhere(line: string, name: string): Elsewhere | undefined {
    this.#follow(line);
    const found = this.#world.elsewhere(line, name);
    if (found) this.#follow(found.line);
    return found;
  }

  /** Names for the axes of a drawing made for this line alone; three when it needs space. */
  axes(line: string): readonly string[] {
    return this.#ask(line, () => this.#world.axes(line));
  }

  /** From where to where a name runs, seen from a line. Undefined when it does not run. */
  runs(line: string, name: string): readonly [from: number, to: number] | undefined {
    return this.#ask(line, () => this.#world.runs(line, name));
  }

  handles(line: string): Handle[] {
    return this.#ask(line, () => this.#world.handles(line));
  }

  /** The two things a line multiplies, when it is a product: `A` and `B` for `C = A B`. */
  factors(line: string): readonly [Value, Value] | null {
    return this.#ask(line, () => this.#world.factors(line));
  }

  tokens(line: string): Token[] {
    return this.#ask(line, () => this.#world.tokens(line));
  }

  /** The lines it is built on. */
  sources(line: string): string[] {
    return this.#ask(line, () => this.#world.sources(line));
  }

  /** The lines built on it. */
  users(line: string): string[] {
    return this.#ask(line, () => this.#world.users(line));
  }

  /** The object that contains a line. */
  whereIs(line: string): string | undefined {
    return this.#owners.get(line);
  }

  /** What a line does as a nudge goes to zero. Null when it does not depend on one. */
  sweep(line: string, nudge?: string): Sweep | null {
    return this.#ask(line, () => this.#world.sweep(line, nudge));
  }

  /** What a line would be worth if these names had these values. */
  probe(line: string, given: Readonly<Record<string, number>>): Value | null {
    return this.#ask(line, () => this.#world.probe(line, given));
  }

  /**
   * A line as a function of these names, whatever they are worth. It holds until the line changes.
   * `later`: something it is made of takes longer than there was time for.
   */
  ask(line: string, names: readonly string[]): ((...at: number[]) => Value) | 'later' | null {
    return this.#ask(line, () => this.#world.ask(line, names));
  }

  /** Somebody has asked for something and waits for it: there is all the time it takes. */
  patiently<T>(run: () => T): T {
    return this.#world.patiently(run);
  }

  /** Numbers are being dragged or played. Drawings may be rough until it stops. */
  get moving(): boolean {
    return this.#moving;
  }

  // ——— changes ———

  /**
   * Puts another number in the place of one written in a line. While something is being dragged,
   * hand over the gesture, and either the tune the drag began with or a fresh one each time.
   */
  tune(tune: Tune, value: number, gesture?: Gesture): void {
    const owner = this.#owners.get(tune.line);
    const object = owner === undefined ? undefined : this.store.objects.get(owner);
    const kind = object && findKind(object.type);
    if (!object || !kind?.setLine) return;
    const src = kind.lines?.(object).find((l) => l.id === tune.line)?.src;
    if (src === undefined) return;
    let drag = this.#drags.get(tune);
    if (drag?.src !== src) {
      // while an answer is late, somebody may know a place where there is something else by now
      if (!this.#isThere(tune)) return;
      drag = { src, grip: gripAt(src, tune.at) };
    }
    const next = retune(src, drag.grip, value, decimalsNeeded(value));
    if (next.src === src) return;
    this.#drags.set(tune, next);
    const patch = kind.setLine(object, tune.line, next.src);
    if (gesture) gesture.update(object.id, patch);
    else this.store.update(object.id, patch as Partial<BoardObject>, 'Change a number');
  }

  /** Whether a number is still where somebody has seen it. */
  #isThere({ line, at, value }: Tune): boolean {
    return this.#world
      .tokens(line)
      .some((token) => token.k === 'number' && token.at[1] === at[1] && Math.abs(token.value ?? NaN) === Math.abs(value));
  }

  /** Whether anything on the board is up to chance. */
  get isRandom(): boolean {
    return this.#world.isRandom;
  }

  /** New random numbers, everywhere. */
  roll(): void {
    this.#world.roll();
  }

  // ——— in step with the board ———

  #follow(line: string): void {
    this.#revs.get(line);
  }

  #ask<T>(line: string, ask: () => T): T {
    this.#follow(line);
    const world = this.#world;
    // somebody waits for it
    if (world.hasTime) return ask();
    const now = this.#moving ? 'moving' : 'rest';
    const { patience } = world;
    try {
      return this.#share.run(IN_ALL[now], (left) => {
        world.patience = Math.max(0, Math.min(PATIENCE[now], left));
        return ask();
      });
    } finally {
      world.patience = patience;
      this.#late.begin();
    }
  }

  #hear(news: News): void {
    if (news.k === 'open') this.#readAll();
    if (news.k !== 'changes') return;
    const { changes } = news;
    // a drag, or a board running through its past
    const moves = this.store.busy || this.store.past !== null;
    if (moves && changes.some(({ after }) => after && findKind(after.type)?.lines)) {
      this.#hurry();
    }
    this.#world.batch(() => {
      if (changes.some(({ before, after }) => isIdea(before) || isIdea(after))) this.#ideas();
      for (const { id, after } of changes) this.#take(id, after);
    });
  }

  /** A number is moving: quick answers now, the rest when it stops. */
  #hurry(): void {
    this.#world.quick = this.#moving = true;
    clearTimeout(this.#rest);
    this.#rest = setTimeout(() => {
      this.#world.quick = this.#moving = false;
      this.#late.begin();
    }, AT_REST);
  }

  #readAll(): void {
    this.#world.batch(() => {
      this.#world.clear();
      this.#owners.clear();
      this.#lines.clear();
      this.#ideas();
      for (const [id, object] of this.store.objects) this.#take(id, object);
    });
  }

  #ideas(): void {
    const ideas = [...this.store.objects.values()].filter(isIdea);
    this.#world.setIdeas(ideas.map(({ id, idea }) => ({ id, parent: idea })));
  }

  /** The lines of an object as they are now. */
  #take(id: string, object: BoardObject | null): void {
    const lines = (object && findKind(object.type)?.lines?.(object)) ?? [];
    const before = this.#lines.get(id) ?? [];
    if (!lines.length && !before.length) return;
    const now = lines.map((line) => line.id);
    for (const line of before) {
      if (now.includes(line) || this.#owners.get(line) !== id) continue;
      this.#world.delete(line);
      this.#owners.delete(line);
    }
    if (now.length) this.#lines.set(id, now);
    else this.#lines.delete(id);
    if (!object) return;
    const { idea, x, y } = object;
    for (const line of lines) {
      this.#owners.set(line.id, id);
      this.#world.set({ ...line, owner: id, idea, at: { x, y } });
    }
  }
}
