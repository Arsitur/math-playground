import { findKind } from '../objects/registry';
import { Cell } from './cell';
import { centreOf, contains, distance, encloses, grow, overlaps } from './geometry';
import type { BoardStore, News } from './store.svelte';
import type { BoardObject, Box } from './types';

/** How far outside the screen objects are kept ready, as a part of the screen's size. */
const AHEAD = 0.3;
/** How far away they are given up again. */
const BEHIND = 0.9;
/**
 * What a frame that brings new objects may take in all, painting included (ms). On a full board
 * most of it goes to the browser, however few there are, so bringing fewer would not be faster.
 */
const FRAME = 12;
/** Of which this long for making them. A few heavy ones use it up before their number does. */
const MAKING = 4;
/** With nothing moving nobody sees a frame that takes this many times as long. */
const STILL = 2;
/** On a board that was just opened, nobody minds the wait but everybody the gaps. */
const OPENING = 12;
/** How many are made before looking at the clock again. */
const GROUP = 3;
/** Smaller than this on screen nothing can be told apart, in CSS pixels. */
const TINY = 5;
/** Writing smaller than this is grey lines anyway. */
const TINY_TEXT = 3.2;

/**
 * Decides which objects have a component on the page: what is on screen and a bit around it,
 * plus the one being edited. While moving fast, new ones come in a few per frame.
 */
export class Mounter {
  readonly #shown = new Cell<readonly string[]>([]);
  #far: BoardObject[] = [];
  /** The view all this was worked out for, or null when it has to be done again. */
  #for: { view: Box; z: number } | null = null;
  #waiting = false;
  /** How many objects this device can take in one frame. Found out by trying. */
  #room = 6;
  #added = 0;
  /** How many times the usual time the last frame was allowed. */
  #share = 1;

  constructor(readonly board: BoardStore) {}

  /** Ids of the objects that have a component, in no particular order. Reactive. */
  get shown(): readonly string[] {
    return this.#shown.get();
  }

  /** Objects that are only hinted at: too small to see, or not on the page yet. */
  get far(): readonly BoardObject[] {
    return this.#far;
  }

  /** Follows changes to the board. New objects are on the page at once. */
  hear(news: News): void {
    if (news.k === 'open') {
      this.#for = null;
      this.#shown.set([]);
      return;
    }
    if (news.k !== 'changes') return;
    const region = this.#around(AHEAD);
    const fresh: string[] = [];
    let gone = false;
    for (const { id, before, after } of news.changes) {
      if (!after) gone = true;
      else if (!before && this.#mountable(after) && overlaps(after, region)) {
        if (fresh.length < 40 && !this.#tiny(after)) fresh.push(id);
      }
      if (!before || !after || moved(before, after)) this.#for = null;
    }
    if (!gone && fresh.length === 0) return;
    const { objects } = this.board;
    const kept = this.#shown.get().filter((id) => objects.has(id));
    const known = new Set(kept);
    this.#shown.set([...kept, ...fresh.filter((id) => !known.has(id))]);
  }

  /** Makes sure an object is on the page, wherever it is. */
  include(id: string): void {
    const object = this.board.objects.get(id);
    if (!object || !this.#mountable(object) || this.#shown.get().includes(id)) return;
    this.#shown.set([...this.#shown.get(), id]);
    this.#for = null;
  }

  /** Does one frame's worth of work. `flush` puts what is in `shown` on the page. */
  update(flush: () => void): void {
    this.#added = 0;
    const { board } = this;
    const { camera } = board;
    const done = this.#for;
    if (done && !this.#waiting) {
      const k = camera.z / done.z;
      const slack = Math.min(done.view.w, done.view.h) * AHEAD * 0.5;
      if (k > 0.8 && k < 1.25 && encloses(grow(done.view, slack), camera.view)) {
        flush();
        return;
      }
    }
    const near = this.#around(AHEAD);
    const wide = this.#around(BEHIND);
    const shown = new Set(this.#shown.get());
    const gone = new Set(shown);
    const missing: BoardObject[] = [];
    const far: BoardObject[] = [];
    for (const o of board.objects.values()) {
      if (!this.#mountable(o)) continue;
      const on = shown.has(o.id);
      if (o.id !== board.inside) {
        if (!overlaps(o, on ? wide : near)) continue;
        if (this.#tiny(o)) {
          far.push(o);
          continue;
        }
      }
      if (on) gone.delete(o.id);
      else missing.push(o);
    }

    this.#for = { view: camera.view, z: camera.z };
    // the others stay in the order they are in, or all of them would be taken out and put back
    if (gone.size > 0) this.#shown.set(this.#shown.get().filter((id) => !gone.has(id)));
    flush();

    if (missing.length > 0) {
      const middle = centreOf(camera.view);
      const { view } = camera;
      const rank = (o: BoardObject) =>
        (overlaps(o, view) ? 0 : 1e9) + (contains(o, middle) ? 0 : distance(centreOf(o), middle));
      missing.sort((a, b) => rank(a) - rank(b));
      this.#share = shown.size === 0 ? OPENING : camera.moving ? 1 : STILL;
      const most = Math.min(missing.length, Math.round(this.#room * this.#share));
      const end = performance.now() + MAKING * this.#share;
      do {
        const to = Math.min(this.#added + GROUP, most);
        const group = missing.slice(this.#added, to).map((o) => o.id);
        this.#shown.set([...this.#shown.get(), ...group]);
        flush();
        this.#added = to;
      } while (this.#added < most && performance.now() < end);
    }
    this.#waiting = this.#added < missing.length;
    this.#far = this.#waiting ? [...far, ...missing.slice(this.#added)] : far;
  }

  /** How many objects the last frame brought. */
  get added(): number {
    return this.#added;
  }

  /** Tells how long that frame took in all, painting included, so that the next ones fit. */
  took(ms: number): void {
    if (ms > FRAME * this.#share) this.#room = Math.max(3, this.#room * 0.7);
    else if (this.#added >= Math.round(this.#room * this.#share)) {
      this.#room = Math.min(40, this.#room + 1);
    }
  }

  /** True when there are still objects to put on the page. */
  get waiting(): boolean {
    return this.#waiting;
  }

  #mountable(o: BoardObject): boolean {
    return findKind(o.type)?.view !== undefined;
  }

  #tiny(o: BoardObject): boolean {
    const { z } = this.board.camera;
    if (o.type === 'idea') return false;
    if (o.type === 'note') return o.size * z < TINY_TEXT;
    return Math.max(o.w, o.h) * z < TINY;
  }

  /** The screen and a part of it on every side, in board units. */
  #around(part: number): Box {
    const { view } = this.board.camera;
    const by = Math.max(view.w, view.h) * part;
    return grow(view, by);
  }
}

const moved = (a: Box, b: Box): boolean =>
  a.x !== b.x || a.y !== b.y || a.w !== b.w || a.h !== b.h;
