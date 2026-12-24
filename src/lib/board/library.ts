import { board, keeper, newBoard, openBoard, vault } from './current.svelte';
import { fileName, NOT_A_BOARD, readBoard, writeBoard } from './exchange';
import { newId } from './ids';
import { boardKey, cardKey, logPrefix, readFile, writeFile, type Card } from './persist';
import { keepPicture, pictureBlob, pictureKey } from './pictures';
import type { BoardFile } from './types';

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

/** The board as a file, wherever it is: the open one with everything on it, or a stored one. */
async function fileOf(id: string): Promise<BoardFile | null> {
  if (id === board.id && board.loaded) {
    board.finish();
    return board.file();
  }
  return readFile(vault, id);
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
  const file = await fileOf(id);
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
  keeper.tell({ k: 'deleted', board: id });
  if (!open) return;
  const next = cards.find((c) => c.id !== id);
  if (next) await openBoard(next.id);
  else await newBoard();
}

/** A board as a file to keep or send, with a fitting name. */
export async function exportBoard(id: string): Promise<{ content: Blob; name: string }> {
  const file = await fileOf(id);
  if (!file) throw new Error('This board is not there any more.');
  const text = await writeBoard(file, pictureBlob);
  return { content: new Blob([text], { type: 'application/json' }), name: fileName(file.name) };
}

export interface ImportResult {
  id: string;
  name: string;
  /** How many things in the file could not be read. */
  left: number;
}

/** Stores the board in a file under a new id. Throws a plain sentence when it is not one. */
export async function importBoard(file: Blob): Promise<ImportResult> {
  if (file.size > HEAVIEST) throw new Error('This file is too large to be a board.');
  let text: string;
  try {
    text = await file.text();
  } catch {
    throw new Error('This file could not be read. Try choosing it again.');
  }
  if (!text.trim()) throw new Error(NOT_A_BOARD);
  const { file: read, left, pictures } = readBoard(text, Date.now());
  // pictures are stored under the name that follows from their content, whatever the file says
  const names = new Map<string, string>();
  for (const [name, blob] of pictures) names.set(name, await keepPicture(blob));
  const objects = read.objects.map((o) =>
    o.type === 'image' ? { ...o, picture: names.get(o.picture) ?? o.picture } : o
  );
  const id = newId();
  await writeFile(vault, { ...read, id, objects }, 'Import');
  keeper.tell({ k: 'listed' });
  return { id, name: read.name, left };
}
