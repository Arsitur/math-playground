import { SvelteMap } from 'svelte/reactivity';
import { inkBounds } from '../objects/ink/stroke';
import { findKind } from '../objects/registry';
import { CameraState } from './camera.svelte';
import { Cell } from './cell';
import { orderDiff, patched, reorder, same, sameDeep, shifted, type Change } from './changes';
import { boundsOf, contains, centreOf } from './geometry';
import { homeOf, isIdea, withContents } from './ideas';
import { newId } from './ids';
import { join, Log, type Joins, type Step } from './log';
import { SpatialGrid } from './spatial-grid';
import { isIPad } from '../ui/keys';
import type { BoardFile, BoardObject, Color, IdeaObject, ObjectType, Point } from './types';
import { readObject } from './validate';

export type { Change, Snapshot } from './changes';
export type { Log, Step } from './log';

type Unmade<T> = T extends BoardObject
  ? Omit<T, 'id' | 'idea' | 'born'> & Partial<Pick<T, 'id' | 'idea' | 'born'>>
  : never;

/** An object that is not on the board yet. `id`, `idea` and `born` are filled in when missing. */
export type Draft = Unmade<BoardObject>;

/**
 * `place:<type>` or `place:<type>/<how>` puts a new object of that kind on the board, as in
 * `place:note/math`. Tools added with `registerTool` bring their own names.
 */
export type ToolName =
  | 'select'
  | 'hand'
  | 'pen'
  | 'marker'
  | 'eraser'
  | 'line'
  | 'arrow'
  | 'rect'
  | 'ellipse'
  | 'lasso'
  | `place:${string}`
  | (string & {});

/** Many small changes that become one undo step. */
export interface Gesture {
  update(id: string, patch: object): void;
  add(draft: Draft, keep?: boolean): string;
  remove(ids: string[]): void;
  commit(): void;
  /** Puts everything back. */
  cancel(): void;
  /**
   * False once it was committed or cancelled, also when undo ended it from outside. From then on
   * nothing it is asked to do has any effect.
   */
  readonly open: boolean;
}

export type News =
  /** Objects changed, one entry for each. Also comes in the middle of a gesture. */
  | { k: 'changes'; changes: readonly Change[] }
  /** A change is finished and in the log. Comes after the `changes` it was made of. */
  | { k: 'step' }
  /** Another board was opened, or this one was loaded again: read everything anew. */
  | { k: 'open' }
  | { k: 'name' };

/** What a tool writes with. */
export class Ink {
  readonly #color: Cell<Color>;
  readonly #size: Cell<number>;

  constructor(color: Color, size: number) {
    this.#color = new Cell(color);
    this.#size = new Cell(size);
  }
  get color(): Color {
    return this.#color.get();
  }
  set color(color: Color) {
    this.#color.set(color);
  }
  get size(): number {
    return this.#size.get();
  }
  set size(size: number) {
    this.#size.set(size);
  }
}

/** Something that is changing the board, until it is recorded as one step. */
interface Writer {
  label: string;
  /** The keys it changed on each object, or null when it made or removed the object itself. */
  touched: Map<string, Set<string> | null>;
  /** Objects it sent to the front or the back. */
  moved: Set<string>;
  /** Copies that stay in the idea they came with, wherever they lie. */
  kept: Set<string>;
  /** Copied ideas, which do not take in what was already there. */
  shy: Set<string>;
  /** What was selected when it started. */
  selection: readonly string[];
}

/** One step back, or forward again. */
interface Entry {
  label: string;
  changes: Change[];
  selection: readonly [before: readonly string[], after: readonly string[]];
  /** Entries with the same key join when they follow each other quickly. */
  joins: string | null;
  at: number;
}

const UNDO_LIMIT = 1000;
/** Repeated small changes of the same kind (typing, nudging) within this time undo together. */
const UNDO_BURST = 1000;

const BOX = ['x', 'y', 'w', 'h'] as const;

/**
 * The open board: its objects, their order, what is selected, which tool is active, and the way
 * back. Objects are immutable; a change replaces the object.
 */
export class BoardStore {
  /** Everything that ever happened here. */
  readonly log = new Log();
  readonly camera = new CameraState();
  /** Spatial index over non-thread objects (`inkBounds` for ink, box for all others). */
  readonly spatial = new SpatialGrid(256);

  readonly #id = new Cell('');
  readonly #name = new Cell('');
  readonly #loaded = new Cell(false);
  #made = 0;
  #changed = 0;
  #edits = 0;

  /** The objects themselves, for reading without following. */
  readonly #objects = new Map<string, BoardObject>();
  /** Non-ink, non-thread objects tracked separately so `Mounter` never scans 16k ink strokes. */
  readonly #mountableIds = new Set<string>();
  /** The same for components: whoever reads one object reruns only when that object changes. */
  readonly #shown = new SvelteMap<string, BoardObject>();
  readonly #order = new Cell<readonly string[]>([]);
  #orderIndex = new Map<string, number>();
  #orderIndexDirty = true;
  #applyingRemote = false;

  readonly #open = new Set<Gesture>();
  readonly #writers = new Set<Writer>();
  #back: Entry[] = [];
  #forward: Entry[] = [];
  readonly #canUndo = new Cell(false);
  readonly #canRedo = new Cell(false);
  readonly #past = new Cell<number | null>(null);
  readonly #looking = new Cell<((id: string | null) => void) | null>(null);

  readonly #selection = new Cell<readonly string[]>([]);
  readonly #inside = new Cell<string | null>(null);
  readonly #insideAt = new Cell<Point | null>(null);
  readonly #tool = new Cell<ToolName>(isIPad() ? 'pen' : 'select');

  /** Each tool remembers its own colour and size. */
  readonly inks = {
    pen: new Ink('ink', 3),
    marker: new Ink('yellow', 22),
    eraser: new Ink('ink', 18),
    shape: new Ink('ink', 2),
    note: new Ink('ink', 22)
  };

  readonly #listeners = new Set<(news: News) => void>();
  #depth = 0;
  #news = new Map<string, { before: BoardObject | null; after: BoardObject | null }>();
  #orderTold: readonly string[] = [];
  #stepped = false;

  // ——— reading ———

  /** Id of the open board; empty before the first one is opened. */
  get id(): string {
    return this.#id.get();
  }
  get name(): string {
    return this.#name.get();
  }
  set name(name: string) {
    if (name === this.#name.get()) return;
    this.#name.set(name);
    this.#changed = Date.now();
    this.#edits++;
    this.#say({ k: 'name' });
  }
  get loaded(): boolean {
    return this.#loaded.get();
  }
  /** Goes up with every finished change and new name, so that saving knows what it has missed. */
  get edits(): number {
    return this.#edits;
  }
  /** Back to front. */
  get order(): readonly string[] {
    return this.#order.get();
  }
  /** Zero-based z-order index of an object, or -1 if absent. */
  orderIndex(id: string): number {
    if (this.#orderIndexDirty) {
      const next = new Map<string, number>();
      const order = this.#order.get();
      for (let i = 0; i < order.length; i++) next.set(order[i], i);
      this.#orderIndex = next;
      this.#orderIndexDirty = false;
    }
    return this.#orderIndex.get(id) ?? -1;
  }
  /** One object. An effect that reads it reruns only when this object changes. */
  get(id: string): BoardObject | undefined {
    return this.#shown.get(id);
  }
  /** All objects, back to front. Follows every one of them: use `objects` where that is not needed. */
  list(): BoardObject[] {
    return this.#order.get().map((id) => this.#shown.get(id)!);
  }
  /** All objects by id, without following them. For tools, painting and saving. */
  get objects(): ReadonlyMap<string, BoardObject> {
    return this.#objects;
  }
  /** Ids of objects that mount DOM components (everything except `ink` and `thread`). */
  get mountableIds(): ReadonlySet<string> {
    return this.#mountableIds;
  }
  /** True while applying a live delta received from another paired device. */
  get applyingRemote(): boolean {
    return this.#applyingRemote;
  }

  /**
   * Calls `listen` after every change with what changed, right away and before anything is drawn.
   * Returns how to stop.
   */
  watch(listen: (news: News) => void): () => void {
    this.#listeners.add(listen);
    return () => this.#listeners.delete(listen);
  }

  // ——— changing ———

  /** Puts new objects on top of the others and returns their ids. */
  add(
    draft: Draft | readonly Draft[],
    how: {
      select?: boolean;
      label?: string;
      /**
       * For copies: objects that name an idea stay in it wherever they lie, and new ideas do not
       * take in what was already there.
       */
      keep?: boolean;
    } = {}
  ): string[] {
    const drafts = Array.isArray(draft) ? (draft as readonly Draft[]) : [draft as Draft];
    if (this.#frozen() || drafts.length === 0) return [];
    const label = how.label ?? `Add ${this.#nameThem(drafts.map((d) => d.type))}`;
    const writer = this.#writer(label);
    return this.batch(() => {
      const ids = this.#make(writer, drafts, how.keep ?? false);
      if (how.select) this.select(ids);
      this.#commit(writer);
      return ids;
    });
  }

  /** Changes some keys of an object. A key set to `undefined` is removed. */
  update<T extends BoardObject>(id: string, patch: Partial<T>, label?: string): void {
    const object = this.#objects.get(id);
    if (this.#frozen() || !object) return;
    const writer = this.#writer(label ?? `Change ${this.#nameThem([object.type])}`);
    this.batch(() => {
      this.#write(writer, id, patch);
      const keys = writer.touched.get(id);
      if (!keys) return;
      this.#commit(writer, { joins: `${writer.label} ${id} ${[...keys].sort()}` });
    });
  }

  /**
   * An object found out its own size: its text reflowed, its content grew. Kept, but nothing that
   * undo would stop at. Differences too small to see are ignored.
   */
  measured(id: string, size: { w?: number; h?: number }): void {
    const object = this.#objects.get(id);
    if (this.#frozen() || !object) return;
    const patch: { w?: number; h?: number } = {};
    if (size.w !== undefined && Math.abs(size.w - object.w) >= 0.5) patch.w = size.w;
    if (size.h !== undefined && Math.abs(size.h - object.h) >= 0.5) patch.h = size.h;
    const writer = this.#writer('Fit');
    this.batch(() => {
      this.#write(writer, id, patch);
      if (writer.touched.size > 0) this.#commit(writer, { quiet: true });
    });
  }

  /** Deletes objects, what the ideas among them hold, and the threads that led to them. */
  remove(ids: readonly string[], label?: string): void {
    if (this.#frozen()) return;
    const all = this.#withRest(ids);
    if (all.size === 0) return;
    const main = ids.map((id) => this.#objects.get(id)).filter((o) => o !== undefined);
    const writer = this.#writer(label ?? `Delete ${this.#nameThem(main.map((o) => o.type))}`);
    this.batch(() => {
      this.#drop(writer, all);
      this.#commit(writer);
    });
  }

  arrange(ids: readonly string[], to: 'front' | 'back'): void {
    if (this.#frozen()) return;
    const chosen = new Set(ids.filter((id) => this.#objects.has(id)));
    const order = this.#order.get();
    const those = order.filter((id) => chosen.has(id));
    const others = order.filter((id) => !chosen.has(id));
    const next = to === 'front' ? [...others, ...those] : [...those, ...others];
    if (next.every((id, i) => id === order[i])) return;
    const writer = this.#writer(to === 'front' ? 'Bring to front' : 'Send to back');
    this.batch(() => {
      this.#setOrder(next);
      for (const id of those) writer.moved.add(id);
      this.#commit(writer);
    });
  }

  /** Puts a new idea around these objects and returns its id. */
  wrap(ids: readonly string[]): string | null {
    const boxes = ids
      .map((id) => this.#objects.get(id))
      .filter((o) => o !== undefined && o.type !== 'thread');
    const box = boundsOf(boxes as BoardObject[]);
    const kind = findKind('idea');
    if (!box || !kind?.create) return null;
    const pad = 32;
    const draft = kind.create(box, {
      x: box.x - pad,
      y: box.y - pad,
      w: box.w + 2 * pad,
      h: box.h + 2 * pad
    }) as Draft;
    return this.add(draft, { select: true, label: 'Wrap in an idea' })[0] ?? null;
  }

  /** Takes the frame of an idea away and leaves what it held where it was. */
  unwrap(id: string): void {
    if (this.#frozen() || !isIdea(this.#objects.get(id))) return;
    const objects = [...this.#objects.values()];
    const held = objects.filter((o) => o.idea === id).map((o) => o.id);
    const threads = objects.filter((o) => o.type === 'thread' && (o.a === id || o.b === id));
    const writer = this.#writer('Unwrap idea');
    this.batch(() => {
      this.#drop(writer, new Set([id, ...threads.map((o) => o.id)]));
      this.select(held);
      this.#commit(writer);
    });
  }

  /** Many small changes that become one undo step. Several can be going on at once. */
  gesture(label: string, how: { joins?: string } = {}): Gesture {
    const writer = this.#writer(label);
    let open = !this.#frozen();
    const gesture: Gesture = {
      get open() {
        return open;
      },
      update: (id, patch) => {
        if (open) this.batch(() => this.#write(writer, id, patch));
      },
      add: (draft, keep) => {
        if (!open) return '';
        return this.batch(() => this.#make(writer, [draft], keep ?? false)[0]);
      },
      remove: (ids) => {
        if (open) this.batch(() => this.#drop(writer, this.#withRest(ids)));
      },
      commit: () => {
        if (!open) return;
        open = false;
        this.#open.delete(gesture);
        this.batch(() => this.#commit(writer, { joins: how.joins }));
      },
      cancel: () => {
        if (!open) return;
        open = false;
        this.#open.delete(gesture);
        this.batch(() => this.#putBack(writer));
      }
    };
    if (open) {
      this.#open.add(gesture);
      this.#writers.add(writer);
    }
    return gesture;
  }

  /** True while something is being dragged, drawn or animated. */
  get busy(): boolean {
    return this.#open.size > 0;
  }

  /** Records what is going on as if it had just ended. */
  finish(): void {
    for (const gesture of [...this.#open]) gesture.commit();
  }

  /** Tells whoever watches only once, after all of `work`. For changing many objects in one go. */
  batch<T>(work: () => T): T {
    this.#depth++;
    try {
      return work();
    } finally {
      if (--this.#depth === 0) this.#tell();
    }
  }

  // ——— back and forth ———

  get canUndo(): boolean {
    return this.#canUndo.get();
  }
  get canRedo(): boolean {
    return this.#canRedo.get();
  }

  /** Takes back the last change, which is whatever is being dragged right now, if anything. */
  undo(): void {
    if (this.#frozen()) return;
    this.finish();
    // a new note without its first words cannot be seen, so it goes along with them
    do {
      const entry = this.#back.pop();
      if (!entry) return;
      // one that never got any is not worth bringing back
      if (this.#forward.length > 0 || !this.#blank(entry)) this.#forward.push(entry);
      this.#replay(entry, 0);
    } while (this.#unseen(this.#back.at(-1)));
  }

  redo(): void {
    if (this.#frozen()) return;
    this.finish();
    do {
      const entry = this.#forward.pop();
      if (!entry) return;
      this.#back.push(entry);
      this.#replay(entry, 1);
    } while (this.#unseen(this.#back.at(-1)));
  }

  /** The object, if all this did was to put down something to write in that is still empty. */
  #blank(entry: Entry): BoardObject | null {
    if (entry.changes.length !== 1) return null;
    const [{ id, before }] = entry.changes;
    const object = before === null ? this.#objects.get(id) : undefined;
    if (!object) return null;
    const kind = findKind(object.type);
    return kind?.resize === 'width' && kind.words?.(object).trim() === '' ? object : null;
  }

  /** An empty one is only seen by whoever has the caret in there. */
  #unseen(entry: Entry | undefined): boolean {
    const blank = entry && this.#blank(entry);
    return !!blank && this.#inside.get() !== blank.id;
  }

  /** The step being shown while looking at the past, or null in the present. */
  get past(): number | null {
    return this.#past.get();
  }

  /**
   * Shows the board as it was after the first `n` steps of the log; null returns to the present.
   * Nothing is lost, and nothing can be changed until then.
   */
  travel(n: number | null): void {
    if (n === null && this.#past.get() === null) return;
    if (this.#past.get() === null) {
      this.finish();
      this.leave();
      this.select([]);
    }
    const to = n === null ? this.log.now : this.log.at(n);
    this.batch(() => {
      for (const id of [...this.#objects.keys()]) if (!to.objects.has(id)) this.#put(id, null);
      for (const [id, object] of to.objects) this.#put(id, object);
      this.#setOrder(to.order);
    });
    this.#past.set(n);
  }

  /**
   * Set while the board is only looked at, as a stage for something else: every pointer moves the
   * paper, nothing on it can be touched, and a tap is handed over here with what it hit.
   */
  get looking(): ((id: string | null) => void) | null {
    return this.#looking.get();
  }
  set looking(tap: ((id: string | null) => void) | null) {
    if (tap === this.#looking.get()) return;
    if (tap) {
      this.finish();
      this.leave();
      this.select([]);
      this.tool = 'select';
    }
    this.#looking.set(tap);
  }

  /** True while nothing can be touched: the board is as it was once, or is only looked at. */
  get still(): boolean {
    return this.past !== null || this.looking !== null;
  }

  /** Makes the past being shown the present. One step, which undo takes back. */
  restore(label = 'Go back to an earlier board'): void {
    const n = this.#past.get();
    if (n === null) return;
    const { objects, order } = this.log.at(n);
    this.travel(null);
    this.become(
      order.map((id) => objects.get(id)!),
      label
    );
  }

  /**
   * Applies a live sync delta from another paired device without pushing onto the local undo stack,
   * and without disturbing camera, selection, active tool, or focused editor.
   */
  applyRemoteDelta(delta: {
    upsert?: readonly unknown[];
    remove?: readonly string[];
    name?: string;
    changed?: number;
  }): boolean {
    if (this.#frozen() || !this.#loaded.get()) return false;
    const validUpserts: BoardObject[] = [];
    if (Array.isArray(delta.upsert)) {
      for (const raw of delta.upsert) {
        const obj = readObject(raw);
        if (obj) validUpserts.push(obj);
      }
    }
    const removeSet = new Set(
      Array.isArray(delta.remove) ? delta.remove.filter((id): id is string => typeof id === 'string') : []
    );
    const hasNameChange = typeof delta.name === 'string' && delta.name !== this.#name.get();
    if (validUpserts.length === 0 && removeSet.size === 0 && !hasNameChange) return false;

    this.#applyingRemote = true;
    try {
      let touched = false;
      this.batch(() => {
        const after = new Map<string, BoardObject | null>();
        const prevOrder = this.#order.get();
        const added: string[] = [];
        for (const id of removeSet) {
          if (!this.#objects.has(id)) continue;
          this.#put(id, null);
          after.set(id, null);
          touched = true;
        }
        for (const obj of validUpserts) {
          const isNew = !this.#objects.has(obj.id);
          this.#put(obj.id, obj);
          after.set(obj.id, obj);
          if (isNew) added.push(obj.id);
          touched = true;
        }
        if (removeSet.size > 0 || added.length > 0) {
          const nextOrder =
            removeSet.size > 0 ? prevOrder.filter((id) => !removeSet.has(id)) : [...prevOrder];
          if (added.length > 0) nextOrder.push(...added);
          if (removeSet.size === 0 && !this.#orderIndexDirty && added.length > 0) {
            for (let i = 0; i < added.length; i++) {
              this.#orderIndex.set(added[i], prevOrder.length + i);
            }
            this.#order.set(nextOrder);
          } else {
            this.#setOrder(nextOrder);
          }
        }
        if (touched) {
          const changes = this.log.diff(after, this.#order.get());
          if (changes.length > 0) this.log.record('Live sync', changes, 'always');
        }
        if (hasNameChange && typeof delta.name === 'string') {
          this.#name.set(delta.name);
          this.#say({ k: 'name' });
          touched = true;
        }
        if (touched) {
          const nextChanged =
            typeof delta.changed === 'number' && Number.isFinite(delta.changed)
              ? Math.max(this.#changed, delta.changed)
              : Date.now();
          this.#touch(nextChanged);
        }
      });
      return touched;
    } finally {
      this.#applyingRemote = false;
    }
  }

  /** Turns the board into exactly these objects, back to front, in one step. */
  become(objects: readonly BoardObject[], label: string, undoable = true): void {
    if (this.#frozen()) return;
    this.finish();
    const order = objects.map((o) => o.id);
    const after = new Map<string, BoardObject | null>(objects.map((o) => [o.id, o]));
    for (const id of this.#objects.keys()) if (!after.has(id)) after.set(id, null);
    const changes = this.log.diff(after, order);
    if (changes.length === 0) return;
    this.batch(() => {
      for (const c of changes) this.#put(c.id, c.after);
      this.#setOrder(order);
      this.log.record(label, changes, 'never');
      const at = Date.now();
      this.#touch(at);
      if (undoable) this.#remember({ label, changes, selection: [[], []], joins: null, at });
    });
  }

  // ——— selection ———

  /** Ids of what is selected, in the order it was selected. */
  get selection(): readonly string[] {
    return this.#selection.get();
  }

  select(ids: readonly string[]): void {
    const next = [...new Set(ids)].filter((id) => this.#objects.has(id));
    const inside = this.#inside.get();
    if (inside !== null && !(next.length === 1 && next[0] === inside)) this.leave();
    const now = this.#selection.get();
    if (next.length === now.length && next.every((id, i) => id === now[i])) return;
    this.#selection.set(next);
  }

  toggle(id: string): void {
    const now = this.#selection.get();
    this.select(now.includes(id) ? now.filter((s) => s !== id) : [...now, id]);
  }

  /** The object being worked on from inside: a note being written, a plane being explored. */
  get inside(): string | null {
    return this.#inside.get();
  }
  /** Where it was entered, in board units, or null when it was not with a pointer. */
  get insideAt(): Point | null {
    return this.#insideAt.get();
  }

  enter(id: string, at?: Point): void {
    const object = this.#objects.get(id);
    if (this.#frozen() || !object || !findKind(object.type)?.inside) return;
    this.select([id]);
    this.#insideAt.set(at ?? null);
    this.#inside.set(id);
  }

  leave(): void {
    if (this.#inside.get() === null) return;
    this.#inside.set(null);
    this.#insideAt.set(null);
  }

  // ——— tools ———

  get tool(): ToolName {
    return this.#tool.get();
  }
  set tool(tool: ToolName) {
    if (tool === this.#tool.get()) return;
    this.leave();
    if (tool !== 'select' && tool !== 'hand') this.select([]);
    this.#tool.set(tool);
  }

  /** What the active tool writes with. Its `color` and `size` can be set. */
  get pen(): Ink {
    return this.inks[inkOf(this.#tool.get())];
  }
  set pen(ink: { color: Color; size: number }) {
    const mine = this.pen;
    mine.color = ink.color;
    mine.size = ink.size;
  }

  // ——— opening and saving ———

  /**
   * Shows another board. `steps` is its log; whatever they do not account for becomes a step of
   * its own, so that playing the log always gives this board.
   */
  open(file: BoardFile, steps: readonly Step[] = []): void {
    this.travel(null);
    for (const gesture of [...this.#open]) gesture.cancel();
    this.leave();
    this.#selection.set([]);
    this.log.load(steps);

    const after = new Map<string, BoardObject | null>();
    for (const object of file.objects) {
      const known = this.log.now.objects.get(object.id);
      after.set(object.id, known && sameDeep(known, object) ? known : object);
    }
    for (const id of this.log.now.objects.keys()) if (!after.has(id)) after.set(id, null);
    const order = file.objects.map((o) => o.id);
    this.log.record('Open', this.log.diff(after, order), 'never', file.changed || Date.now());

    this.#id.set(file.id);
    this.#name.set(file.name);
    this.#made = file.made;
    this.#changed = file.changed;
    this.#objects.clear();
    this.#mountableIds.clear();
    this.spatial.clear();
    for (const [id, object] of this.log.now.objects) {
      this.#objects.set(id, object);
      if (object.type !== 'thread') {
        this.spatial.insert(id, object.type === 'ink' ? inkBounds(object) : object);
        if (object.type !== 'ink') this.#mountableIds.add(id);
      }
    }
    for (const id of [...this.#shown.keys()]) if (!this.#objects.has(id)) this.#shown.delete(id);
    for (const [id, object] of this.#objects) this.#shown.set(id, object);
    this.#setOrder(this.log.now.order);
    this.#orderTold = this.log.now.order;
    this.#news.clear();
    this.#back = [];
    this.#forward = [];
    this.#count();
    this.camera.place(file.camera);
    this.#loaded.set(true);
    this.#say({ k: 'open' });
  }

  /** The board as it is saved: everything finished, without what is still being dragged. */
  file(): BoardFile {
    const { objects, order } = this.log.now;
    const { x, y, z } = this.camera.now;
    return {
      v: 1,
      id: this.#id.get(),
      name: this.#name.get(),
      made: this.#made,
      changed: this.#changed,
      objects: order.map((id) => objects.get(id)!),
      camera: { x, y, z }
    };
  }

  // ——— inside ———

  #frozen(): boolean {
    return this.#past.get() !== null;
  }

  #writer(label: string): Writer {
    return {
      label,
      touched: new Map(),
      moved: new Set(),
      kept: new Set(),
      shy: new Set(),
      selection: this.#selection.get()
    };
  }

  #make(writer: Writer, drafts: readonly Draft[], keep: boolean): string[] {
    const born = Date.now();
    const made = drafts.map((draft): BoardObject => {
      const id = draft.id && !this.#objects.has(draft.id) ? draft.id : newId();
      return { ...draft, id, idea: draft.idea ?? null, born: draft.born ?? born } as BoardObject;
    });
    const ids = made.map((o) => o.id);
    for (const object of made) {
      this.#put(object.id, object);
      writer.touched.set(object.id, null);
      if (keep && object.idea !== null) writer.kept.add(object.id);
      if (keep && object.type === 'idea') writer.shy.add(object.id);
    }
    const prevOrder = this.#order.get();
    const nextOrder = [...prevOrder, ...ids];
    if (!this.#orderIndexDirty) {
      for (let i = 0; i < ids.length; i++) this.#orderIndex.set(ids[i], prevOrder.length + i);
      this.#order.set(nextOrder);
    } else {
      this.#setOrder(nextOrder);
    }
    return ids;
  }

  #write(writer: Writer, id: string, patch: object): void {
    const now = this.#objects.get(id);
    if (!now) return;
    const bag = now as unknown as Record<string, unknown>;
    const real: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(patch)) {
      if (key === 'id' || key === 'type' || Object.is(bag[key], value)) continue;
      // a box that is not a number could never be found on the board again
      if ((BOX as readonly string[]).includes(key) && !Number.isFinite(value)) continue;
      real[key] = value;
    }
    const keys = Object.keys(real);
    if (keys.length === 0) return;
    const touched = writer.touched.get(id);
    if (touched === undefined) writer.touched.set(id, new Set(keys));
    else if (touched) for (const key of keys) touched.add(key);
    this.#put(id, patched(now, real));
  }

  #drop(writer: Writer, ids: ReadonlySet<string>): void {
    for (const id of ids) {
      if (!this.#objects.has(id)) continue;
      this.#put(id, null);
      writer.touched.set(id, null);
    }
    this.#setOrder(this.#order.get().filter((id) => !ids.has(id)));
  }

  #setOrder(next: readonly string[]): void {
    this.#order.set(next);
    this.#orderIndexDirty = true;
  }

  /** The only place where an object changes. Its place in the order is up to the caller. */
  #put(id: string, object: BoardObject | null): void {
    const before = this.#objects.get(id) ?? null;
    if (before === object) return;
    if (object) {
      this.#objects.set(id, object);
      this.#shown.set(id, object);
      if (object.type === 'thread') {
        this.spatial.remove(id);
        this.#mountableIds.delete(id);
      } else {
        this.spatial.update(id, object.type === 'ink' ? inkBounds(object) : object);
        if (object.type === 'ink') this.#mountableIds.delete(id);
        else this.#mountableIds.add(id);
      }
    } else {
      this.#objects.delete(id);
      this.#shown.delete(id);
      this.#mountableIds.delete(id);
      this.spatial.remove(id);
      if (this.#inside.get() === id) this.leave();
      const selection = this.#selection.get();
      if (selection.includes(id)) this.#selection.set(selection.filter((s) => s !== id));
    }
    const news = this.#news.get(id);
    if (news) news.after = object;
    else this.#news.set(id, { before, after: object });
  }

  #tell(): void {
    const order = this.#order.get();
    const places = orderDiff(this.#orderTold, order);
    const changes: Change[] = [];
    for (const [id, { before, after }] of this.#news) {
      if (before === after) continue;
      const index = places.get(id);
      places.delete(id);
      changes.push(index ? { id, before, after, index } : { id, before, after });
    }
    for (const [id, index] of places) {
      const object = this.#objects.get(id) ?? null;
      if (object) changes.push({ id, before: object, after: object, index });
    }
    this.#orderTold = order;
    this.#news.clear();
    if (changes.length > 0) this.#say({ k: 'changes', changes });
    if (this.#stepped) {
      this.#stepped = false;
      this.#say({ k: 'step' });
    }
  }

  #say(news: News): void {
    for (const listen of [...this.#listeners]) listen(news);
  }

  /** Turns what a writer did into a step of the log and, unless it is quiet, into one of undo. */
  #commit(writer: Writer, how: { quiet?: boolean; joins?: string } = {}): void {
    this.#writers.delete(writer);
    if (!how.quiet) this.#settle(writer);
    const known = this.log.now;

    const after = new Map<string, BoardObject | null>();
    const placed = new Set(writer.moved);
    for (const [id, keys] of writer.touched) {
      const is = this.#objects.get(id) ?? null;
      const was = known.objects.get(id) ?? null;
      if (keys === null) {
        after.set(id, is);
        placed.add(id);
      } else if (is && was) {
        after.set(id, partly(was, is, keys));
      }
      // otherwise a gesture that is still going on made it or took it away, and will record it
    }
    for (const id of placed) {
      // sent to the front while another gesture is still making it: that one records it
      if (!after.has(id) && !known.objects.has(id)) placed.delete(id);
    }

    const order = placed.size > 0 ? this.#knownOrder(after, placed) : known.order;
    const changes = this.log.diff(after, order);
    if (changes.length === 0) return;
    const joins: Joins = how.quiet ? 'always' : 'burst';
    this.log.record(writer.label, changes, joins);
    if (how.quiet) return;
    const at = Date.now();
    this.#touch(at);
    this.#remember({
      label: writer.label,
      changes,
      selection: [writer.selection, this.#selection.get()],
      joins: how.joins ?? null,
      at
    });
  }

  /** The order for the log, which does not know yet what other gestures are making or removing. */
  #knownOrder(
    after: ReadonlyMap<string, BoardObject | null>,
    placed: ReadonlySet<string>
  ): readonly string[] {
    const now = this.#order.get();
    if (this.#writers.size === 0) return now;
    const order = this.log.now.order.filter((id) => !placed.has(id) && after.get(id) !== null);
    now.forEach((id, i) => {
      if (!placed.has(id)) return;
      let before = i - 1;
      while (before >= 0 && !order.includes(now[before])) before--;
      order.splice(before < 0 ? 0 : order.indexOf(now[before]) + 1, 0, id);
    });
    return order;
  }

  /** Undoes a writer that never got recorded: its keys go back to what the log says. */
  #putBack(writer: Writer): void {
    this.#writers.delete(writer);
    const known = this.log.now;
    const back: string[] = [];
    for (const [id, keys] of writer.touched) {
      const was = known.objects.get(id) ?? null;
      const is = this.#objects.get(id);
      if (keys === null) {
        if (was && !is) back.push(id);
        this.#put(id, was);
      } else if (is && was) {
        this.#put(id, partly(is, was, keys));
      }
    }
    let order = this.#order.get().filter((id) => this.#objects.has(id));
    if (back.length > 0) {
      order = [...order];
      const places = new Map(known.order.map((id, i) => [id, i]));
      for (const id of back.sort((a, b) => places.get(a)! - places.get(b)!)) {
        let before = places.get(id)! - 1;
        while (before >= 0 && !order.includes(known.order[before])) before--;
        order.splice(before < 0 ? 0 : order.indexOf(known.order[before]) + 1, 0, id);
      }
    }
    if (order.length !== this.#order.get().length || back.length > 0) this.#setOrder(order);
    this.select(writer.selection);
  }

  /** Gives everything that was made or moved the idea it now lies in. */
  #settle(writer: Writer): void {
    const settled = new Set<string>();
    const reshaped: IdeaObject[] = [];
    const gone = new Set<string>();
    for (const [id, keys] of writer.touched) {
      const object = this.#objects.get(id);
      if (!object) gone.add(id);
      else if (keys === null || BOX.some((k) => keys.has(k))) {
        settled.add(id);
        const shape = keys === null || keys.has('w') || keys.has('h');
        if (isIdea(object) && shape && !writer.shy.has(id)) reshaped.push(object);
      }
    }
    if (settled.size === 0 && gone.size === 0) return;
    const ideas = [...this.#objects.values()].filter(isIdea);

    for (const id of settled) {
      if (writer.kept.has(id)) continue;
      const object = this.#objects.get(id)!;
      const now = object.idea === null ? undefined : this.#objects.get(object.idea);
      // carried along with its idea, maybe over another one: it still belongs where it did
      if (isIdea(now) && settled.has(now.id) && contains(now, centreOf(object))) continue;
      this.#write(writer, id, { idea: homeOf(object, ideas) });
    }
    if (reshaped.length === 0 && gone.size === 0) return;
    for (const object of [...this.#objects.values()]) {
      if (settled.has(object.id)) continue;
      const at = centreOf(object);
      const affected =
        (object.idea !== null && gone.has(object.idea)) ||
        reshaped.some((idea) => object.idea === idea.id || contains(idea, at));
      if (affected) this.#write(writer, object.id, { idea: homeOf(object, ideas) });
    }
  }

  #touch(at: number): void {
    this.#changed = at;
    this.#edits++;
    this.#stepped = true;
  }

  #remember(entry: Entry): void {
    const last = this.#back.at(-1);
    if (
      last &&
      entry.joins !== null &&
      last.joins === entry.joins &&
      this.#forward.length === 0 &&
      entry.at - last.at < UNDO_BURST
    ) {
      const changes = join(last.changes, entry.changes);
      this.#back.pop();
      if (changes.length > 0) {
        this.#back.push({ ...entry, changes, selection: [last.selection[0], entry.selection[1]] });
      }
    } else {
      this.#back.push(entry);
      if (this.#back.length > UNDO_LIMIT) this.#back.shift();
    }
    this.#forward = [];
    this.#count();
  }

  #replay(entry: Entry, side: 0 | 1): void {
    this.batch(() => {
      for (const c of entry.changes) {
        const from = side ? c.before : c.after;
        const to = side ? c.after : c.before;
        const now = this.#objects.get(c.id);
        if (!to || !from) this.#put(c.id, to);
        else if (now) this.#put(c.id, shifted(now, from, to));
      }
      this.#setOrder(reorder(this.#order.get(), entry.changes, side));
      const after = new Map(entry.changes.map((c) => [c.id, this.#objects.get(c.id) ?? null]));
      const label = `${side ? 'Redo' : 'Undo'}: ${entry.label}`;
      this.log.record(label, this.log.diff(after, this.#order.get()), 'never');
      this.#touch(Date.now());
      if (this.#tool.get() === 'select') this.select(entry.selection[side]);
      this.#count();
    });
  }

  #count(): void {
    this.#canUndo.set(this.#back.length > 0);
    this.#canRedo.set(this.#forward.length > 0);
  }

  /** The given objects, what the ideas among them hold, and the threads tied to any of those. */
  #withRest(ids: readonly string[]): Set<string> {
    const there = ids.filter((id) => this.#objects.has(id));
    const all = withContents(there, this.#objects.values());
    for (const o of this.#objects.values()) {
      if (o.type === 'thread' && (all.has(o.a) || all.has(o.b))) all.add(o.id);
    }
    return all;
  }

  /** "note", "3 notes", "5 objects" */
  #nameThem(types: readonly ObjectType[]): string {
    const label = (findKind(types[0])?.label ?? types[0]).toLowerCase();
    if (types.length === 1) return label;
    const alike = types.every((t) => t === types[0]);
    return `${types.length} ${alike && !label.endsWith('s') ? `${label}s` : 'objects'}`;
  }
}

/** `was` with these keys taken from `is`. */
function partly(was: BoardObject, is: BoardObject, keys: ReadonlySet<string>): BoardObject {
  const source = is as unknown as Record<string, unknown>;
  const next = patched(was, Object.fromEntries([...keys].map((k) => [k, source[k]])));
  return same(next, is) ? is : same(next, was) ? was : next;
}

function inkOf(tool: ToolName): keyof BoardStore['inks'] {
  if (tool === 'marker') return 'marker';
  if (tool === 'eraser') return 'eraser';
  if (tool === 'line' || tool === 'arrow' || tool === 'rect' || tool === 'ellipse') return 'shape';
  return 'pen';
}
