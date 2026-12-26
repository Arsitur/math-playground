import { board, keeper, newBoard, openBoard, vault } from './current.svelte';
import { fileName, NOT_A_BOARD, readBoards, together, writeBoard, type Imported } from './exchange';
import { newId } from './ids';
import { boardKey, cardKey, logPrefix, readWhole, writeFile, type Card, type Whole } from './persist';
import { keepPicture, pictureBlob, pictureKey } from './pictures';

/** Files larger than this are not opened. */
const HEAVIEST = 300 * 1024 * 1024;

/** All stored boards, the last changed first. */
export async function listBoards(): Promise<Card[]> {
  const { under } = await vault.read([], cardKey(''));
  return under
    .map(([, value]) => value as Card)
    .filter((c) => c !== null && typeof c === 'object' && typeof c.id === 'string')
    .sort((a, b) => b.changed - a.changed);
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
  await vault.write({
    drop: [cardKey(id), boardKey(id), ...pieces.map(([key]) => key), ...unused]
  });
  void import('./autosave').then((m) => m.removeBoardFromDisk(id));
  keeper.tell({ k: 'deleted', board: id });
  if (!open) return;
  const next = cards.find((c) => c.id !== id);
  if (next) await openBoard(next.id);
  else await newBoard();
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
