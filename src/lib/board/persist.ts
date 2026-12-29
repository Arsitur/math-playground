import { Cell } from './cell';
import { replay, sameDeep, type Snapshot } from './changes';
import { readObject, readSteps, writeObject, writeStep } from './codec';
import { newId } from './ids';
import { Log, type Step } from './log';
import { merge } from './merge';
import { sketchOf, type Sketch } from './sketch';
import type { BoardStore } from './store.svelte';
import type { BoardFile, BoardObject, Camera } from './types';
import { readPinned, readTags } from './validate';
import type { Vault } from './vault';

/*
 * What is kept for each board:
 *
 *   card/<id>        name, times, camera and a sketch: all that the list of boards needs
 *   board/<id>       the objects, as of some step of the log
 *   log/<id>/<n>     the log, in pieces; saving a change only rewrites the last one
 *   picture/<hash>   pictures, shared between boards (see pictures.ts)
 *
 * The objects are the end of the log, so on a large board they are written again only now and
 * then: after a stroke, one small piece of the log is enough to lose nothing.
 */

export const FORMAT = 1;

/**
 * How to read boards that were saved in an older format: `MIGRATIONS[n]` turns a file of version
 * `n` into one of version `n + 1`. When `BoardFile.v` goes up, add the function that gets there.
 */
export const MIGRATIONS: Readonly<Record<number, (file: unknown) => unknown>> = {};

export function migrate(file: unknown, from: number): unknown {
  for (let v = from; v < FORMAT; v++) file = MIGRATIONS[v](file);
  return file;
}

export interface Card {
  v: number;
  id: string;
  name: string;
  made: number;
  changed: number;
  camera: Camera;
  /** New with every save. Two windows with the same board notice each other by it. */
  mark: string;
  /** How many steps the log has. */
  steps: number;
  /** How many objects there are. */
  count: number;
  /** Every picture that the board or its past mentions. */
  pictures: string[];
  sketch: Sketch;
  /** Optional pin flag; omitted when unpinned. */
  pinned?: boolean;
  /** Optional organization tags; omitted when empty. */
  tags?: string[];
}

type BoardMeta = { pinned?: true; tags?: string[] };

function metaFrom(source?: { pinned?: unknown; tags?: unknown } | null): BoardMeta {
  if (!source) return {};
  const pinned = readPinned(source.pinned);
  const tags = readTags(source.tags);
  return {
    ...(pinned ? { pinned } : {}),
    ...(tags ? { tags } : {})
  };
}
/** A board with its history: everything there is about it, except for the pictures. */
export interface Whole {
  file: BoardFile;
  /** From the empty board to the objects in the file. None when nobody knows how it came to be. */
  steps: readonly Step[];
}
interface BoardRecord {
  v: number;
  /** The step of the log after which the board looked like this. */
  steps: number;
  objects: string[];
}
interface LogRecord {
  from: number;
  steps: string[];
}
/** Changes that may not have reached the database before the page was closed. */
interface Rescue {
  /** The save these changes come after, and the one that was trying to store them. */
  after: string | null;
  mark: string;
  card: Pick<Card, 'name' | 'made' | 'changed' | 'camera'>;
  from: number;
  steps: string[];
}

/** What other windows are told. */
export type Word =
  | { k: 'saved'; board: string; mark: string }
  | { k: 'deleted'; board: string }
  | { k: 'listed' };

export const cardKey = (id: string) => `card/${id}`;
export const boardKey = (id: string) => `board/${id}`;
export const logPrefix = (id: string) => `log/${id}/`;
const logKey = (id: string, n: number) => `${logPrefix(id)}${String(n).padStart(6, '0')}`;
const rescueKey = (id: string) => `math-playground:rescue:${id}`;

/** Pause after the last change, and the longest a change waits while others keep coming. */
const PAUSE = 300;
const LONGEST = 2000;
/** Size at which a piece of the log is full, in characters. */
const PIECE = 64_000;
/** Boards up to this size are written whole every time. */
const SMALL = 250_000;

export type Status =
  | 'saved'
  /** There are changes that will be saved in a moment. */
  | 'waiting'
  | 'failed';

/** The few things of the browser that saving needs; tests bring their own. */
export interface Surroundings {
  vault: Vault;
  /** Survives a page that is closed at once. */
  notes: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  channel: Pick<BroadcastChannel, 'postMessage' | 'addEventListener'> | null;
}

/**
 * Keeps the open board saved. Watches the store, writes shortly after every change, tries again
 * when that fails, and brings in what other windows did to the same board.
 */
export class Keeper {
  readonly #status = new Cell<Status>('saved');
  readonly #untouched = new Cell(false);
  readonly #sandbox = new Cell(false);
  readonly #problem = new Cell<string | null>(null);
  readonly #vault: Vault;
  readonly #notes: Surroundings['notes'];
  readonly #channel: Surroundings['channel'];

  /** The card as it is stored; null when nothing of this board is stored yet. */
  #card: Card | null = null;
  /** Optional pin/tag metadata preserved across saves even when `board.file()` omits it. */
  #meta: BoardMeta = {};
  /** The board, its name and its log as they are stored. */
  #base: Snapshot = { objects: new Map(), order: [] };
  #baseSteps: readonly Step[] = [];
  /** `board.edits` when it was stored. */
  #baseEdits = 0;
  /** Where each piece of the log starts, and how many pieces there are in the database. */
  #pieces: readonly number[] = [];
  #storedPieces = 0;
  /** Characters the stored board takes, and those added to the log since it was written. */
  #weight = 0;
  #since = 0;
  #pictures = new Set<string>();

  #timer: ReturnType<typeof setTimeout> | undefined;
  #cameraTimer: ReturnType<typeof setTimeout> | undefined;
  #waitingSince = 0;
  #attempts = 0;
  #running: Promise<boolean> | null = null;
  /** Another window saved this board, and this one has not caught up. */
  #behind = false;
  #asked = false;
  /** Called when another window deleted the open board. */
  onDeleted: (() => void) | null = null;
  /** Called right after this board finishes saving locally. */
  onSaved: ((id: string) => void) | null = null;
  /** Called when any board was saved, renamed or deleted, here or elsewhere. */
  onListed: (() => void) | null = null;

  constructor(
    readonly board: BoardStore,
    around: Surroundings
  ) {
    this.#vault = around.vault;
    this.#notes = around.notes;
    this.#channel = around.channel;
    board.watch((news) => {
      if (news.k === 'step' || news.k === 'name') this.#soon();
    });
    board.camera.onRest(() => {
      clearTimeout(this.#cameraTimer);
      this.#cameraTimer = setTimeout(() => this.#keepCamera(), 1000);
    });
    this.#channel?.addEventListener('message', (e) => this.#hear((e as MessageEvent<Word>).data));
  }

  /** Reactive. */
  get status(): Status {
    return this.#status.get();
  }
  /** What went wrong and what to do, while saving fails. Reactive. */
  get problem(): string | null {
    return this.#problem.get();
  }

  /** Nothing has happened on this board since it was started, and nothing of it is stored. Reactive. */
  get untouched(): boolean {
    return this.#untouched.get();
  }

  /** Ephemeral example sandbox: edits stay in memory and never clutter Boards. Reactive. */
  get sandbox(): boolean {
    return this.#sandbox.get();
  }

  /** Promotes the current sandbox example into a real saved board inside Boards. */
  async promoteToBoard(): Promise<boolean> {
    if (!this.#sandbox.get()) return true;
    this.#sandbox.set(false);
    this.#untouched.set(false);
    return this.#run();
  }

  /** Opens a stored board. False when there is none with this id. */
  async open(id: string): Promise<boolean> {
    this.#sandbox.set(false);
    const stored = await readStored(this.#vault, id);
    if (!stored) return false;
    this.#take(stored);
    this.#applyRescue(id, stored);
    return true;
  }

  /** Starts a board that is not stored anywhere until something happens on it (or never, in sandbox). */
  start(file: BoardFile, { sandbox = false }: { sandbox?: boolean } = {}): void {
    this.board.open(file);
    this.#nothingStored();
    this.#meta = metaFrom(file);
    this.#baseEdits = this.board.edits;
    this.#pictures = new Set();
    this.#sandbox.set(sandbox);
    this.#untouched.set(true);
    this.#settle();
    if (sandbox) return;
    const end = { objects: new Map(), order: [] };
    this.#applyRescue(file.id, { card: null, steps: [], end });
  }

  #nothingStored(): void {
    this.#card = null;
    this.#meta = {};
    this.#base = { objects: new Map(), order: [] };
    this.#baseSteps = [];
    this.#pieces = [];
    this.#storedPieces = 0;
    this.#weight = 0;
    this.#since = 0;
    this.#behind = false;
  }

  /** Saves what is not saved yet, now. False when that did not work. */
  async flush(): Promise<boolean> {
    if (this.#sandbox.get()) return true;
    if (this.#running) await this.#running;
    clearTimeout(this.#timer);
    if (!this.#dirty) return true;
    return this.#run();
  }

  /**
   * The page is being hidden or closed: there may be no later. The database usually still gets
   * it; a copy in the browser's simple storage, which cannot be cut short, covers the rest.
   */
  hide(): void {
    if (this.#sandbox.get()) return;
    this.board.finish();
    if (!this.#dirty) {
      this.#keepCamera();
      return;
    }
    clearTimeout(this.#timer);
    const mark = newId();
    this.#keepRescue(mark);
    // with changes from another window still to come in, writing now would erase them
    if (!this.#behind) void this.#save(mark, true);
    else this.#soon();
  }

  /** Forgets the open board without saving it, because it is being deleted. */
  drop(): void {
    clearTimeout(this.#timer);
    this.#baseSteps = this.board.log.steps;
    this.#baseEdits = this.board.edits;
    this.#forgetRescue(this.board.id);
    this.#settle();
  }

  tell(word: Word): void {
    this.#channel?.postMessage(word);
    this.onListed?.();
  }

  get #dirty(): boolean {
    return this.board.loaded && this.board.edits !== this.#baseEdits;
  }

  #soon(): void {
    if (this.#sandbox.get() || !this.#dirty) return;
    this.#untouched.set(false);
    // while saving fails, the next try is already planned
    if (this.#status.get() === 'failed') return;
    const now = Date.now();
    if (this.#status.get() === 'saved') {
      this.#status.set('waiting');
      this.#waitingSince = now;
    }
    const wait = Math.min(PAUSE, Math.max(0, this.#waitingSince + LONGEST - now));
    this.#later(wait);
  }

  #later(wait: number): void {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.#run(), wait);
  }

  /** One save at a time; whatever changes meanwhile is saved right after. */
  async #run(): Promise<boolean> {
    if (this.#running) return this.#running;
    if (this.#behind) {
      await this.#catchUp();
      if (this.#behind) {
        this.#later(500);
        return false;
      }
    }
    if (!this.#dirty) {
      this.#settle();
      return true;
    }
    this.#running = this.#save(newId(), false);
    const ok = await this.#running;
    this.#running = null;
    if (ok) {
      if (this.#dirty) {
        this.#waitingSince = Date.now();
        this.#later(PAUSE);
      } else this.#settle();
    }
    return ok;
  }

  #settle(): void {
    clearTimeout(this.#timer);
    this.#attempts = 0;
    this.#problem.set(null);
    this.#status.set('saved');
  }

  async #save(mark: string, leaving: boolean): Promise<boolean> {
    const { board } = this;
    const id = board.id;
    const file = board.file();
    const edits = board.edits;
    const steps = board.log.steps;
    const { objects, order } = board.log.now;

    // steps are immutable and only the last one can have been extended since
    let from = Math.min(steps.length, this.#baseSteps.length);
    while (from > 0 && steps[from - 1] !== this.#baseSteps[from - 1]) from--;
    let piece = this.#pieces.findLastIndex((start) => start <= from);
    if (piece < 0) piece = 0;
    const records = inPieces(steps, this.#pieces[piece] ?? 0);
    const pieces = [...this.#pieces.slice(0, piece), ...records.map((r) => r.from)];
    const put: [string, unknown][] = records.map((r, n) => [logKey(id, piece + n), r]);
    const added = steps.slice(from).reduce((sum, step) => sum + writeStep(step).length, 0);
    const drop: string[] = [];
    for (let n = pieces.length; n < this.#storedPieces; n++) drop.push(logKey(id, n));

    for (const o of file.objects) if (o.type === 'image') this.#pictures.add(o.picture);
    const meta = metaFrom(this.#card ?? this.#meta);
    const card: Card = {
      v: FORMAT,
      id,
      name: file.name,
      made: file.made,
      changed: file.changed,
      camera: file.camera,
      mark,
      steps: steps.length,
      count: file.objects.length,
      pictures: [...this.#pictures],
      sketch: sketchOf(file.objects),
      ...meta
    };
    put.push([cardKey(id), card]);

    let weight = this.#weight;
    let since = this.#since + added;
    if (this.#card === null || weight < SMALL || since > weight / 3) {
      const texts = file.objects.map(writeObject);
      put.push([boardKey(id), { v: FORMAT, steps: steps.length, objects: texts } as BoardRecord]);
      weight = texts.reduce((sum, t) => sum + t.length, 0);
      since = 0;
    }

    const expected = this.#card?.mark ?? null;
    const guard = {
      key: cardKey(id),
      ok: (found: unknown) => ((found as Card | undefined)?.mark ?? null) === expected
    };
    // the store goes on while this is being written: remember what is in it, not what is there now
    const base = { objects: new Map(objects), order };
    try {
      const ok = await this.#vault.write(leaving ? { put, drop } : { put, drop, guard });
      if (board.id !== id) return true;
      if (!ok) return this.#conflict();
      this.#card = card;
      this.#base = base;
      this.#baseSteps = steps;
      this.#baseEdits = edits;
      this.#pieces = pieces;
      this.#storedPieces = pieces.length;
      this.#weight = weight;
      this.#since = since;
      this.#forgetRescue(id);
      if (!this.#dirty) this.#settle();
      this.tell({ k: 'saved', board: id, mark });
      this.onSaved?.(id);
      this.#askToStay();
      return true;
    } catch (problem) {
      if (board.id === id) this.#failed(problem);
      return false;
    }
  }

  #failed(problem: unknown): void {
    this.#attempts++;
    this.#status.set('failed');
    const name =
      typeof problem === 'object' && problem !== null && 'name' in problem
        ? String((problem as { name?: unknown }).name ?? '')
        : '';
    const message =
      typeof problem === 'object' && problem !== null && 'message' in problem
        ? String((problem as { message?: unknown }).message ?? '')
        : '';
    const full =
      name === 'QuotaExceededError' || /QuotaExceeded|quota.*exceed/i.test(message);
    this.#problem.set(
      full
        ? 'Browser storage is full — export or delete old boards to keep saving.'
        : 'Your last changes are not saved yet. Trying again. Export the board to be safe.'
    );
    this.#later(Math.min(1000 * 2 ** (this.#attempts - 1), 30_000));
  }

  /** The stored board is not the one this window started from. */
  async #conflict(): Promise<boolean> {
    this.#behind = true;
    await this.#catchUp();
    if (this.#behind) {
      this.#later(500);
      return false;
    }
    return this.#dirty ? this.#save(newId(), false) : true;
  }

  #hear(word: Word): void {
    this.onListed?.();
    if (word.k === 'listed' || word.board !== this.board.id || !this.board.loaded) return;
    if (word.k === 'deleted') {
      if (this.#dirty) this.#nothingStored();
      else this.onDeleted?.();
      return;
    }
    if (word.mark === this.#card?.mark) return;
    this.#behind = true;
    void this.#catchUp().then(() => {
      if (this.#behind) this.#later(500);
      else if (this.#dirty) this.#soon();
    });
  }

  /** Loads what another window saved, unless something is being edited here right now. */
  async #catchUp(): Promise<void> {
    const { board } = this;
    const quiet = () => !board.busy && board.inside === null && board.past === null;
    if (!quiet()) return;
    const id = board.id;
    let stored: Stored | null;
    try {
      stored = await readStored(this.#vault, id);
    } catch {
      return;
    }
    if (board.id !== id || !quiet()) return;
    this.#behind = false;
    if (!stored) {
      // deleted elsewhere while there are changes here: those are worth keeping
      this.#nothingStored();
      return;
    }
    if (stored.card.mark === this.#card?.mark) return;
    const mine = this.#dirty ? this.#copyOfNow() : null;
    const later = board.file().changed > stored.card.changed;
    const base = this.#base;
    const name = this.#dirty && board.name !== this.#card?.name ? board.name : null;
    const camera = board.camera.now;
    const selection = board.selection;
    this.#take(stored);
    board.camera.place(camera);
    if (mine) {
      board.become(merge(base, mine, stored.end, later), 'Bring together two windows', false);
    }
    if (name !== null) board.name = name;
    board.select(selection);
  }

  #copyOfNow(): Snapshot {
    const { objects, order } = this.board.log.now;
    return { objects: new Map(objects), order };
  }

  /** Puts a stored board in the store and remembers that this is what is stored. */
  #take(stored: Stored): void {
    const { card, steps, end, record } = stored;
    const meta = metaFrom(card);
    this.board.open(
      {
        v: 1,
        id: card.id,
        name: card.name,
        made: card.made,
        changed: card.changed,
        objects: end.order.map((id) => end.objects.get(id)!),
        camera: card.camera,
        ...meta
      },
      steps
    );
    this.#card = card;
    this.#meta = meta;
    this.#base = end;
    this.#baseSteps = steps.length > 0 ? this.board.log.steps.slice(0, steps.length) : [];
    this.#baseEdits = this.board.edits;
    this.#pieces = stored.pieces;
    this.#storedPieces = stored.storedPieces;
    this.#weight = record ? record.objects.reduce((sum, t) => sum + t.length, 0) : 0;
    this.#since = 0;
    this.#pictures = new Set(card.pictures);
    this.#behind = false;
    this.#untouched.set(false);
    this.#settle();
  }

  #keepRescue(mark: string): void {
    const { board } = this;
    const steps = board.log.steps;
    let from = Math.min(steps.length, this.#baseSteps.length);
    while (from > 0 && steps[from - 1] !== this.#baseSteps[from - 1]) from--;
    const { name, made, changed, camera } = board.file();
    const rescue: Rescue = {
      after: this.#card?.mark ?? null,
      mark,
      card: { name, made, changed, camera },
      from,
      steps: steps.slice(from).map(writeStep)
    };
    try {
      this.#notes?.setItem(rescueKey(board.id), JSON.stringify(rescue));
    } catch {
      // too much for the simple storage: the database is on its own, as it nearly always can be
    }
  }

  #forgetRescue(id: string): void {
    try {
      this.#notes?.removeItem(rescueKey(id));
    } catch {
      // storage is forbidden: then nothing was kept there either
    }
  }

  /** Brings back changes whose save was cut short when the page was last closed. */
  #applyRescue(id: string, stored: Pick<Stored, 'steps' | 'end'> & { card: Card | null }): void {
    let rescue: Rescue | null = null;
    try {
      const text = this.#notes?.getItem(rescueKey(id));
      rescue = text ? (JSON.parse(text) as Rescue) : null;
      if (!rescue) return;
      if (stored.card?.mark === rescue.mark) return this.#forgetRescue(id);
      if (stored.steps.length < rescue.from) return this.#forgetRescue(id);
      // some of it may have made it after all
      const known = stored.steps.map(writeStep);
      let from = rescue.from;
      while (from < known.length && known[from] === rescue.steps[from - rescue.from]) from++;
      const base = new Log();
      base.load(readSteps(known.slice(0, from)));
      const mine = new Log();
      mine.load(readSteps([...known.slice(0, rescue.from), ...rescue.steps]));
      const later = rescue.card.changed > (stored.card?.changed ?? 0);
      const both = merge(base.now, mine.now, stored.end, later);
      this.board.become(both, 'Bring back unsaved changes', false);
      if (later) this.board.name = rescue.card.name;
      if (!this.#dirty) this.#forgetRescue(id);
    } catch {
      // whatever was in there does not fit this board
      this.#forgetRescue(id);
    }
  }

  /** Where the person was looking is remembered, but it is not a change to the board. */
  #keepCamera(): void {
    if (this.#sandbox.get()) return;
    clearTimeout(this.#cameraTimer);
    const old = this.#card;
    const now = this.board.camera.now;
    if (!old || old.id !== this.board.id || this.#dirty || this.#running) return;
    if (old.camera.x === now.x && old.camera.y === now.y && old.camera.z === now.z) return;
    const card = { ...old, camera: { x: now.x, y: now.y, z: now.z } };
    const guard = { key: cardKey(card.id), ok: (c: unknown) => (c as Card)?.mark === old.mark };
    this.#vault.write({ put: [[cardKey(card.id), card]], guard }).then(
      (ok) => {
        if (ok && this.#card === old) this.#card = card;
      },
      () => {
        // it is only the camera, and the next change to the board saves it too
      }
    );
  }

  /** Asks the browser not to clear this away when it runs out of space. */
  #askToStay(): void {
    if (this.#asked) return;
    this.#asked = true;
    if (typeof navigator !== 'undefined') void navigator.storage?.persist?.().catch(() => false);
  }
}

/** Every picture that something on a board shows, or once showed. */
export function picturesOf(objects: Iterable<BoardObject>, steps: Iterable<Step>): Set<string> {
  const all = new Set<string>();
  const look = (o: BoardObject | null) => {
    if (o?.type === 'image') all.add(o.picture);
  };
  for (const object of objects) look(object);
  for (const { changes } of steps) for (const { after } of changes) look(after);
  return all;
}

/** The log from a step on, in pieces that are quick to write. There is always at least one. */
function inPieces(steps: readonly Step[], from: number): LogRecord[] {
  const pieces: LogRecord[] = [];
  let i = from;
  do {
    const piece: LogRecord = { from: i, steps: [] };
    for (let size = 0; i < steps.length && size < PIECE; i++) {
      const text = writeStep(steps[i]);
      piece.steps.push(text);
      size += text.length;
    }
    pieces.push(piece);
  } while (i < steps.length);
  return pieces;
}

async function readStored(vault: Vault, id: string): Promise<Stored | null> {
  const { values, under } = await vault.read([cardKey(id), boardKey(id)], logPrefix(id));
  const card = values[0] as Card | undefined;
  const record = values[1] as BoardRecord | undefined;
  if (!card) return null;
  const pieces = under.map(([, value]) => value as LogRecord);
  let steps: Step[] = [];
  let whole = false;
  if (card.v === FORMAT) {
    try {
      const texts = pieces.flatMap((p) => p.steps);
      steps = readSteps(texts);
      whole = texts.length === card.steps;
    } catch {
      steps = [];
    }
  }
  let end: Snapshot;
  if (whole) {
    const log = new Log();
    log.load(steps);
    end = log.now;
  } else {
    // the history cannot be read, or is older than the format: go on from the objects alone
    steps = [];
    const raw = {
      v: record?.v ?? FORMAT,
      objects: (record?.objects ?? []).map(readObject)
    };
    const file = migrate(raw, raw.v) as typeof raw;
    end = {
      objects: new Map(file.objects.map((o) => [o.id, o])),
      order: file.objects.map((o) => o.id)
    };
  }
  const starts = whole ? pieces.map((p) => p.from) : [];
  // counted by the last one, because in a damaged log some may be missing
  const last = under.at(-1)?.[0].slice(logPrefix(id).length);
  const storedPieces = last === undefined ? 0 : Number(last) + 1;
  return { card, steps, end, pieces: starts, storedPieces, record };
}

/** A board that is not open, as it is stored, with its history. */
export async function readWhole(vault: Vault, id: string): Promise<Whole | null> {
  const stored = await readStored(vault, id);
  if (!stored) return null;
  const { card, end, steps } = stored;
  const { name, made, changed, camera } = card;
  const objects = end.order.map((id) => end.objects.get(id)!);
  return { file: { v: 1, id, name, made, changed, objects, camera, ...metaFrom(card) }, steps };
}

export const readFile = async (vault: Vault, id: string): Promise<BoardFile | null> =>
  (await readWhole(vault, id))?.file ?? null;

/**
 * What is on a board that is not open, back to front. Quicker than `readFile` where only that
 * matters: of the past it reads just what came after the objects were last stored.
 */
export async function readObjects(vault: Vault, id: string): Promise<BoardObject[]> {
  const { values, under } = await vault.read([cardKey(id), boardKey(id)], logPrefix(id));
  const card = values[0] as Card | undefined;
  const record = values[1] as BoardRecord | undefined;
  if (card?.v === FORMAT && record?.v === FORMAT) {
    try {
      const texts = under.flatMap(([, piece]) => (piece as LogRecord).steps);
      if (texts.length === card.steps) {
        const stored = record.objects.map(readObject);
        const objects = new Map(stored.map((o) => [o.id, o]));
        let order: readonly string[] = stored.map((o) => o.id);
        for (const { changes } of readSteps(texts.slice(record.steps), objects)) {
          order = replay(objects, order, changes);
        }
        return order.map((id) => objects.get(id)!);
      }
    } catch {
      // whatever is wrong with it, the long way knows how to go on
    }
  }
  return (await readFile(vault, id))?.objects ?? [];
}

/**
 * Stores a whole board. Whatever is on it and does not follow from its history, which is
 * everything when it has none, becomes one more step with this label.
 */
export async function writeFile(
  vault: Vault,
  file: BoardFile,
  label: string,
  past: readonly Step[] = []
): Promise<void> {
  const log = new Log();
  log.load(past);
  const { id, name, made, changed, camera } = file;
  const known = new Map(log.now.objects);
  const objects = file.objects.map((o) => {
    const mine = known.get(o.id);
    return mine && sameDeep(mine, o) ? mine : o;
  });
  const all = new Map<string, BoardObject | null>([...known.keys()].map((id) => [id, null]));
  for (const o of objects) all.set(o.id, o);
  log.record(label, log.diff(all, objects.map((o) => o.id)), 'never', changed);
  const { steps } = log;
  const pictures = picturesOf(objects, steps);
  const existing =
    file.pinned === undefined || file.tags === undefined
      ? ((await vault.read([cardKey(id)])).values[0] as Card | undefined)
      : undefined;
  const pinned = file.pinned !== undefined ? readPinned(file.pinned) : readPinned(existing?.pinned);
  const tags = file.tags !== undefined ? readTags(file.tags) : readTags(existing?.tags);
  const card: Card = {
    v: FORMAT,
    id,
    name,
    made,
    changed,
    camera,
    mark: newId(),
    steps: steps.length,
    count: objects.length,
    pictures: [...pictures],
    sketch: sketchOf(objects),
    ...(pinned ? { pinned } : {}),
    ...(tags ? { tags } : {})
  };
  const newPieces = inPieces(steps, 0).map((piece, n) => [logKey(id, n), piece] as const);
  const newKeys = new Set(newPieces.map(([k]) => k));
  const { under: oldLogs } = await vault.read([], logPrefix(id));
  const staleKeys = oldLogs.map(([k]) => k).filter((k) => !newKeys.has(k));
  await vault.write({
    put: [
      [cardKey(id), card],
      [
        boardKey(id),
        { v: FORMAT, steps: steps.length, objects: objects.map(writeObject) } as BoardRecord
      ],
      ...newPieces
    ],
    ...(staleKeys.length > 0 ? { drop: staleKeys } : {})
  });
}

interface Stored {
  card: Card;
  steps: Step[];
  /** The board at the end of the log. */
  end: Snapshot;
  /** Where each piece of the log starts; none when the log could not be read. */
  pieces: number[];
  storedPieces: number;
  record?: BoardRecord;
}
