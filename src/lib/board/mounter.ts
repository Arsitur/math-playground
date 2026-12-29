import { findKind } from '../objects/registry';
import { Cell } from './cell';
import { centreOf, contains, distance, encloses, grow, overlaps } from './geometry';
import type { BoardStore, News } from './store.svelte';
import type { BoardObject, Box } from './types';

/** How far outside the screen objects are kept ready, as a part of the screen's size. */
const AHEAD = 0.3;
/** How far away they are given up again. */
const BEHIND = 0.9;
/** What a frame in which objects come or go may take in all, painting included (ms). */
const FRAME = 12;
/** Of which this long for making new ones. Showing them takes the browser about as long again. */
const MAKING = 4;
/**
 * After one that took longer, nothing comes or goes for this many times what was too much. On a
 * full board any change to the page has its price, however small it is, and bringing fewer in
 * every frame would only make every frame slow.
 */
const REST = 3;
/** With nothing moving nobody sees a frame that takes this many times as long. */
const STILL = 2;
/** On a board that was just opened, nobody minds the wait but everybody the gaps. */
const OPENING = 12;
/** How many leave in one frame. Zooming out, hundreds become too small at the same moment. */
const LEAVING = 20;
/** How many objects there is room for on a shelf. */
const SHELF = 32;
/** Smaller than this on screen nothing can be told apart, in CSS pixels. */
const TINY = 5;
/** Writing smaller than this is grey lines anyway. */
const TINY_TEXT = 3.2;

/**
 * Some of the objects that are on the page. When one comes, everything beside it is looked at
 * again, by Svelte and by the browser. That should not be everything there is.
 */
export class Shelf {
  readonly #ids = new Cell<readonly string[]>([]);

  /** Reactive. */
  get ids(): readonly string[] {
    return this.#ids.get();
  }
  set ids(ids: readonly string[]) {
    this.#ids.set(ids);
  }
}

/**
 * Decides which objects have a component on the page: what is on screen and a bit around it,
 * plus the one being edited. While it moves, new ones come a few at a time.
 */
export class Mounter {
  readonly #shelves = new Cell<readonly Shelf[]>([]);
  /** The shelf of each object that is on one. */
  readonly #home = new Map<string, Shelf>();
  #far: BoardObject[] = [];
  /** The view all this was worked out for, or null when it has to be done again. */
  #for: { view: Box; z: number } | null = null;
  #waiting = false;
  #changed = false;
  /** How many times the usual time the last frame was allowed. */
  #share = 1;
  /** Until this moment nothing comes or goes, unless everything stands still. */
  #resting = 0;

  constructor(readonly board: BoardStore) {}

  /** The objects that have a component, by their ids and in no particular order. Reactive. */
  get shelves(): readonly Shelf[] {
    return this.#shelves.get();
  }

  /** Objects that are only hinted at: too small to see, or not on the page yet. */
  get far(): readonly BoardObject[] {
    return this.#far;
  }

  /** Follows changes to the board. New objects are on the page at once. */
  hear(news: News): void {
    if (news.k === 'open') {
      this.#for = null;
      this.#home.clear();
      this.#shelves.set([]);
      return;
    }
    if (news.k !== 'changes') return;
    const region = this.#around(AHEAD);
    const fresh: string[] = [];
    const gone: string[] = [];
    for (const { id, before, after } of news.changes) {
      if (!after) gone.push(id);
      else if (!before && this.#mountable(after) && overlaps(after, region)) {
        if (fresh.length < 40 && !this.#tiny(after)) fresh.push(id);
      }
      if (!before || !after || moved(before, after)) this.#for = null;
    }
    this.#take(gone);
    this.#put(fresh);
  }

  /** Makes sure an object is on the page, wherever it is. */
  include(id: string): void {
    const object = this.board.objects.get(id);
    if (!object || !this.#mountable(object) || this.#home.has(id)) return;
    this.#put([id]);
    this.#for = null;
  }

  /** Does one frame's worth of work. `flush` puts what is on the shelves on the page. */
  update(flush: () => void): void {
    this.#changed = false;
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
    if (camera.moving && performance.now() < this.#resting) {
      this.#waiting = true;
      flush();
      return;
    }
    const near = this.#around(AHEAD);
    const wide = this.#around(BEHIND);
    const shown = this.#home;
    const gone = new Set(shown.keys());
    const missing: BoardObject[] = [];
    const far: BoardObject[] = [];
    this.#share = shown.size === 0 ? OPENING : camera.moving ? 1 : STILL;
    const candidates = new Set(board.mountableIds);
    if (board.inside !== null) candidates.add(board.inside);
    for (const id of candidates) {
      const o = board.objects.get(id);
      if (!o || !this.#mountable(o)) continue;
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
    const leaving = new Set([...gone].slice(0, LEAVING * this.#share));
    this.#take(leaving);
    flush();

    let added = 0;
    if (missing.length > 0) {
      const middle = centreOf(camera.view);
      const { view } = camera;
      const rank = (o: BoardObject) =>
        (overlaps(o, view) ? 0 : 1e9) + (contains(o, middle) ? 0 : distance(centreOf(o), middle));
      missing.sort((a, b) => rank(a) - rank(b));
      const end = performance.now() + MAKING * this.#share;
      do {
        this.#put([missing[added++].id]);
        flush();
      } while (added < missing.length && performance.now() < end);
    }
    this.#changed = added > 0 || leaving.size > 0;
    this.#waiting = added < missing.length || leaving.size < gone.size;
    // the ones that still have to leave are there to be seen, and need no stand-in
    const absent = far.filter((o) => !gone.has(o.id) || leaving.has(o.id));
    this.#far = [...absent, ...missing.slice(added)];
  }

  /** Whether anything came or went in the last frame. */
  get changed(): boolean {
    return this.#changed;
  }

  /** Tells how long that frame took in all, painting included. */
  took(ms: number): void {
    this.#resting = performance.now() + REST * Math.max(0, ms - FRAME * this.#share);
  }

  /** True when there are still objects to put on the page. */
  get waiting(): boolean {
    return this.#waiting;
  }

  #put(ids: readonly string[]): void {
    const fresh = ids.filter((id) => !this.#home.has(id));
    while (fresh.length > 0) {
      let shelf = this.#shelves.get().find((s) => s.ids.length < SHELF);
      if (!shelf) {
        shelf = new Shelf();
        this.#shelves.set([...this.#shelves.get(), shelf]);
      }
      const some = fresh.splice(0, SHELF - shelf.ids.length);
      shelf.ids = [...shelf.ids, ...some];
      for (const id of some) this.#home.set(id, shelf);
    }
  }

  #take(ids: Iterable<string>): void {
    const touched = new Set<Shelf>();
    for (const id of ids) {
      const shelf = this.#home.get(id);
      if (!shelf) continue;
      touched.add(shelf);
      this.#home.delete(id);
    }
    // the others stay in the order they are in, or all of them would be taken out and put back
    for (const shelf of touched) shelf.ids = shelf.ids.filter((id) => this.#home.has(id));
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
