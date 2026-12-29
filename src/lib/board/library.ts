import { board, keeper, newBoard, openBoard, vault } from './current.svelte';
import { fileName, NOT_A_BOARD, readBoards, together, writeBoard, type Imported } from './exchange';
import { ID_SHAPE, newId } from './ids';
import { boardKey, cardKey, logPrefix, picturesOf, readWhole, writeFile, type Card, type Whole } from './persist';
import { keepPicture, pictureBlob, pictureKey } from './pictures';
import { getTombstone, removeTombstone, tombstoneKey, type Tombstone } from './tombstones';
import { sanitizeTags as cleanTags } from './validate';

/** Cleans board tags: trims, collapses whitespace, caps length/count, case-insensitively dedupes. */
export function sanitizeTags(tags: readonly string[]): string[] {
  return cleanTags(tags);
}

/** Files larger than this are not opened. */
const HEAVIEST = 300 * 1024 * 1024;

const deleteListeners = new Set<(id: string) => void>();

/** Registers a listener invoked after a board is deleted from IndexedDB. Returns an unsubscribe function. */
export function onBoardDeleted(handler: (id: string) => void): () => void {
  deleteListeners.add(handler);
  return () => deleteListeners.delete(handler);
}

/** All stored boards, pinned first, then the last changed first. */
export async function listBoards(): Promise<Card[]> {
  const { under } = await vault.read([], cardKey(''));
  return under
    .map(([, value]) => value as Card)
    .filter((c) => c !== null && typeof c === 'object' && typeof c.id === 'string')
    .sort((a, b) => (b.pinned === true ? 1 : 0) - (a.pinned === true ? 1 : 0) || b.changed - a.changed);
}

/** A board, wherever it is: the open one with everything on it, or a stored one. */
async function wholeOf(id: string): Promise<Whole | null> {
  if (id === board.id && board.loaded) {
    board.finish();
    return { file: board.file(), steps: board.log.steps };
  }
  return readWhole(vault, id);
}

export async function renameBoard(id: string, name: string): Promise<void> {
  if (id === board.id) {
    board.name = name;
    // so that the list shows it at once
    await keeper.flush();
    return;
  }
  const { values } = await vault.read([cardKey(id)]);
  const card = values[0] as Card | undefined;
  if (!card) return;
  const { mark } = card;
  const guard = { key: cardKey(id), ok: (c: unknown) => (c as Card | undefined)?.mark === mark };
  const renamed = { ...card, name, changed: Date.now(), mark: newId() };
  await vault.write({ put: [[cardKey(id), renamed]], guard });
  keeper.tell({ k: 'saved', board: id, mark: renamed.mark });
}

async function updateCardMeta(
  id: string,
  transform: (card: Card) => Card
): Promise<Card | null> {
  if (id === board.id && board.loaded) {
    await keeper.flush();
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    const { values } = await vault.read([cardKey(id)]);
    const card = values[0] as Card | undefined;
    if (!card) return null;
    const { mark } = card;
    const guard = { key: cardKey(id), ok: (c: unknown) => (c as Card | undefined)?.mark === mark };
    const updated: Card = { ...transform(card), mark: newId() };
    const ok = await vault.write({ put: [[cardKey(id), updated]], guard });
    if (ok) {
      keeper.tell({ k: 'listed' });
      return updated;
    }
  }
  return null;
}

/** Toggles whether a board is pinned at the top of the list. Returns the new pinned state. */
export async function togglePinBoard(id: string): Promise<boolean> {
  const updated = await updateCardMeta(id, (card) => {
    const next = card.pinned !== true;
    const rest = { ...card };
    if (next) rest.pinned = true;
    else delete rest.pinned;
    return rest;
  });
  return updated?.pinned === true;
}

/** Replaces a board's tags with a sanitized list and returns the saved tags. */
export async function setBoardTags(id: string, tags: readonly string[]): Promise<string[]> {
  const cleaned = sanitizeTags(tags);
  const updated = await updateCardMeta(id, (card) => {
    const rest = { ...card };
    if (cleaned.length > 0) rest.tags = cleaned;
    else delete rest.tags;
    return rest;
  });
  return updated?.tags ?? [];
}

/** Stores a copy next to the original and returns its id. The history stays with the original. */
export async function duplicateBoard(id: string): Promise<string | null> {
  const file = (await wholeOf(id))?.file;
  if (!file) return null;
  const now = Date.now();
  const copy = { ...file, id: newId(), name: copyName(file.name), made: now, changed: now };
  await writeFile(vault, copy, `Copy of ${file.name}`);
  keeper.tell({ k: 'listed' });
  return copy.id;
}

/** Stores a new board that starts as the open one was after `n` steps, and returns its id. */
export async function startFrom(n: number, name: string): Promise<string> {
  const { objects, order } = board.log.at(n);
  const now = Date.now();
  const start = { id: newId(), name, made: now, changed: now, objects: order.map((id) => objects.get(id)!) };
  await writeFile(vault, { ...board.file(), ...start }, `Start from ${board.name}`);
  keeper.tell({ k: 'listed' });
  return start.id;
}

/** "Chapter 8" → "Chapter 8 copy" → "Chapter 8 copy 2" */
export function copyName(name: string): string {
  const match = /^(.*) copy(?: (\d+))?$/.exec(name);
  if (!match) return `${name} copy`;
  return `${match[1]} copy ${Number(match[2] ?? 1) + 1}`;
}

/** Deletes a board for good, with its history and the pictures nobody else uses. */
export async function deleteBoard(id: string): Promise<void> {
  const open = id === board.id;
  const [{ under: pieces }, cards] = await Promise.all([
    vault.read([], logPrefix(id)),
    listBoards()
  ]);
  const mine = cards.find((c) => c.id === id)?.pictures ?? [];
  const others = new Set(cards.filter((c) => c.id !== id).flatMap((c) => c.pictures ?? []));
  const unused = mine.filter((picture) => !others.has(picture)).map(pictureKey);
  // nothing of it may be saved again after this
  if (open) keeper.drop();
  const tombstone: Tombstone = { id, deletedAt: Date.now() };
  await vault.write({
    put: [[tombstoneKey(id), tombstone]],
    drop: [cardKey(id), boardKey(id), ...pieces.map(([key]) => key), ...unused]
  });
  for (const handler of deleteListeners) handler(id);
  keeper.tell({ k: 'deleted', board: id });
  if (!open) return;
  const next = cards.find((c) => c.id !== id);
  if (next) await openBoard(next.id);
  else await newBoard();
}

export interface UpsertOptions {
  expectedId?: string;
  baseChanged?: number;
  onConflict?: 'keep-both' | 'reject';
  origin?: string;
  resolvePicture?: (hash: string) => Promise<Blob | null>;
}

export type UpsertOutcome =
  | { status: 'created'; id: string; conflictCopyId?: string; missingPictures?: number }
  | { status: 'updated'; id: string; conflictCopyId?: string; missingPictures?: number }
  | { status: 'skipped-tombstone'; id: string }
  | { status: 'conflict'; id: string };

/** Clock-skew tolerance matching sync diff logic. */
const CLOCK_SKEW_MS = 100;

function readEmbeddedId(raw: string): string | undefined {
  try {
    const parsed = JSON.parse(raw) as { id?: unknown };
    return typeof parsed?.id === 'string' && ID_SHAPE.test(parsed.id) ? parsed.id : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Inserts or updates a synced board while preserving its exact id and remote timestamps.
 * Never generates a fresh id for the target board (conflict copies do get a fresh id).
 */
export async function upsertSyncedBoard(
  raw: string,
  opts?: UpsertOptions
): Promise<UpsertOutcome> {
  const read = readBoards(raw, Date.now());
  const one = read.boards[0];
  if (!one) throw new Error(NOT_A_BOARD);

  const id = opts?.expectedId ?? readEmbeddedId(raw);
  if (!id || !ID_SHAPE.test(id)) {
    throw new Error('Synced board is missing a valid id.');
  }

  const [{ values }, tombstone] = await Promise.all([
    vault.read([cardKey(id)]),
    getTombstone(vault, id)
  ]);
  const existing = values[0] as Card | undefined;
  const remoteChanged = one.file.changed;

  if (tombstone && tombstone.deletedAt > remoteChanged + CLOCK_SKEW_MS) {
    return { status: 'skipped-tombstone', id };
  }

  const open = id === board.id && board.loaded;
  const localChanged = open
    ? Math.max(existing?.changed ?? -1, board.file().changed)
    : (existing?.changed ?? -1);
  const hasConflict = Boolean(
    existing && localChanged > (opts?.baseChanged ?? -1) + CLOCK_SKEW_MS
  );

  if (opts?.onConflict === 'reject' && hasConflict) {
    return { status: 'conflict', id };
  }

  let conflictCopyId: string | undefined;
  if (opts?.onConflict === 'keep-both' && hasConflict) {
    const localWhole = await wholeOf(id);
    if (localWhole) {
      const copyId = newId();
      await writeFile(
        vault,
        {
          ...localWhole.file,
          id: copyId,
          name: `${localWhole.file.name} (conflict copy)`
        },
        `Conflict copy of ${localWhole.file.name}`,
        localWhole.steps
      );
      conflictCopyId = copyId;
    }
  }

  const savedCamera = open && board.camera ? { ...board.camera.now } : null;
  for (const picture of one.pictures.values()) await keepPicture(picture);
  let missingPictures = 0;
  if (one.pictureRefs.length > 0 && opts?.resolvePicture) {
    for (const hash of one.pictureRefs) {
      if (await pictureBlob(hash)) continue;
      const fetched = await opts.resolvePicture(hash);
      if (fetched) await keepPicture(fetched);
      else missingPictures++;
    }
  }
  if (open) keeper.drop();
  await writeFile(vault, { ...one.file, id }, 'Sync', one.steps ?? []);
  if (tombstone && remoteChanged > tombstone.deletedAt) {
    await removeTombstone(vault, id);
  }
  if (open) {
    await openBoard(id);
    if (savedCamera) board.camera.place(savedCamera);
  }
  keeper.tell({ k: 'listed' });

  return {
    status: existing ? 'updated' : 'created',
    id,
    ...(conflictCopyId ? { conflictCopyId } : {}),
    ...(missingPictures > 0 ? { missingPictures } : {})
  };
}

/**
 * Applies a remote deletion tombstone unless the local board has a newer edit
 * beyond the clock-skew tolerance window.
 */
export async function applyRemoteTombstone(
  id: string,
  deletedAt: number,
  origin?: string
): Promise<'deleted' | 'skipped'> {
  const open = id === board.id && board.loaded;
  const [{ values, under: pieces }, cards] = await Promise.all([
    vault.read([cardKey(id), tombstoneKey(id)], logPrefix(id)),
    listBoards()
  ]);
  const card = values[0] as Card | undefined;
  const existingTombstone =
    values[1] &&
    typeof values[1] === 'object' &&
    typeof (values[1] as Tombstone).deletedAt === 'number'
      ? (values[1] as Tombstone)
      : undefined;

  const localChanged = open
    ? Math.max(card?.changed ?? -1, board.file().changed)
    : (card?.changed ?? -1);
  if ((card || open) && localChanged > deletedAt + CLOCK_SKEW_MS) {
    return 'skipped';
  }

  const mine = card?.pictures ?? [];
  const others = new Set(cards.filter((c) => c.id !== id).flatMap((c) => c.pictures ?? []));
  const unused = mine.filter((picture) => !others.has(picture)).map(pictureKey);
  if (open) keeper.drop();

  const keepExisting = existingTombstone && existingTombstone.deletedAt > deletedAt;
  const tombstone: Tombstone = keepExisting
    ? existingTombstone
    : {
        id,
        deletedAt,
        ...(origin !== undefined ? { origin } : {})
      };
  await vault.write({
    put: [[tombstoneKey(id), tombstone]],
    drop: [cardKey(id), boardKey(id), ...pieces.map(([key]) => key), ...unused]
  });
  keeper.tell({ k: 'deleted', board: id });
  if (open) {
    const next = cards.find((c) => c.id !== id);
    if (next) await openBoard(next.id);
    else await newBoard();
  }
  return 'deleted';
}

export interface Exported {
  content: Blob;
  name: string;
}

/** A board as a file to keep or send, with a fitting name. */
export async function exportBoard(id: string): Promise<Exported> {
  const whole = await wholeOf(id);
  if (!whole) throw new Error('This board is not there any more.');
  const text = await writeBoard(whole, pictureBlob);
  return { content: new Blob([text], { type: 'application/json' }), name: fileName(whole.file.name) };
}

/** Lightweight board JSON using `"ref:<hash>"` placeholders so binary pictures sync out-of-band. */
export async function exportBoardForSync(
  id: string
): Promise<{ text: string; name: string; pictureIds: string[] }> {
  const whole = await wholeOf(id);
  if (!whole) throw new Error('This board is not there any more.');
  const pictureIds = [...picturesOf(whole.file.objects, whole.steps)].filter((pid) =>
    /^[0-9a-f]{32}$/.test(pid)
  );
  const text = await writeBoard(whole, pictureBlob, { pictureRefsOnly: true });
  return { text, name: fileName(whole.file.name), pictureIds };
}

/** All boards as one file. */
export async function exportBoards(): Promise<Exported & { count: number }> {
  await keeper.flush();
  const texts: string[] = [];
  for (const { id } of await listBoards()) {
    const whole = await wholeOf(id);
    if (whole) texts.push(await writeBoard(whole, pictureBlob));
  }
  if (texts.length === 0) throw new Error('There are no boards yet.');
  const day = new Date().toLocaleDateString('sv');
  return {
    content: new Blob(together(texts), { type: 'application/json' }),
    name: `Math playground ${day}.boards.json`,
    count: texts.length
  };
}

export interface ImportResult {
  /** What was stored under a new id. */
  boards: { id: string; name: string }[];
  /** Whether the file was made to hold several boards. */
  several: boolean;
  /** Boards that are here already, exactly like this. */
  known: number;
  /** What could not be read: whole boards, things on boards, and how many of them lost their past. */
  left: { boards: number; things: number; pasts: number };
}

/** Stores the boards in a file. Throws a plain sentence when there are none. */
export async function importBoards(from: Blob): Promise<ImportResult> {
  if (from.size > HEAVIEST) throw new Error('This file is too large to be a board.');
  let text: string;
  try {
    text = await from.text();
  } catch {
    throw new Error('This file could not be read. Try choosing it again.');
  }
  if (!text.trim()) throw new Error(NOT_A_BOARD);
  const read = readBoards(text, Date.now());
  const { several } = read;
  const result: ImportResult = {
    boards: [],
    several,
    known: 0,
    left: { boards: read.left, things: 0, pasts: 0 }
  };
  const cards = several ? await listBoards() : [];
  for (const one of read.boards) {
    const { name, made, changed } = one.file;
    if (cards.some((c) => c.name === name && c.made === made && c.changed === changed)) {
      result.known++;
      continue;
    }
    // one board that somebody opens belongs on top of the list, a whole collection keeps its order
    const file = several ? one.file : { ...one.file, changed: Date.now() };
    result.boards.push({ id: await store({ ...one, file }), name });
    result.left.things += one.left;
    if (!one.steps) result.left.pasts++;
  }
  keeper.tell({ k: 'listed' });
  return result;
}

async function store({ file, steps, pictures }: Imported): Promise<string> {
  // under the names that follow from what they show, so no file can put one in the place of another
  for (const picture of pictures.values()) await keepPicture(picture);
  const id = newId();
  await writeFile(vault, { ...file, id }, 'Import', steps ?? []);
  return id;
}
