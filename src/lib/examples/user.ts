import { board, keeper, newBoard, openBoard, vault } from '../board/current.svelte';
import { newId } from '../board/ids';
import { deleteBoard, listBoards } from '../board/library';
import { readWhole, writeFile } from '../board/persist';
import type { BoardObject } from '../board/types';
import type { Example } from './page';
import { registerExampleShelf } from './shelves';

const PREFIX = 'user-example/';
const keyOf = (id: string) => `${PREFIX}${id}`;

interface UserExampleRecord {
  id: string;
  title: string;
  topic: string;
  about: string;
  face: string;
  objects: BoardObject[];
  made: number;
}

let disposeShelf: (() => void) | null = null;
const records = new Map<string, UserExampleRecord>();

export const isUserExampleId = (id: string): boolean => id.startsWith('uex-');

function toExample(rec: UserExampleRecord): Example {
  return {
    id: rec.id,
    title: rec.title,
    topic: rec.topic || 'Saved board',
    about: rec.about || `${rec.objects.filter((o) => o.type !== 'thread').length} items`,
    face: rec.face || `\\text{${rec.title.slice(0, 14).replace(/[\\{}$%#&_]/g, '') || 'Example'}}`,
    draw(page) {
      page.objects.push(...structuredClone(rec.objects));
    }
  };
}

function refreshShelf(): void {
  disposeShelf?.();
  disposeShelf = null;
  if (records.size === 0) return;
  const list = [...records.values()].sort((a, b) => b.made - a.made).map(toExample);
  disposeShelf = registerExampleShelf('My examples', list);
}

/** Loads all user-saved examples from IndexedDB and registers the `My examples` shelf. */
export async function loadUserExamples(): Promise<void> {
  const { under } = await vault.read([], PREFIX);
  records.clear();
  for (const [, value] of under) {
    const rec = value as UserExampleRecord | undefined;
    if (rec && typeof rec.id === 'string' && Array.isArray(rec.objects)) {
      records.set(rec.id, rec);
    }
  }
  refreshShelf();
}

/** Copies or moves a board from Boards into the `My examples` shelf. */
export async function saveBoardAsExample(
  boardId: string,
  { removeBoard = false }: { removeBoard?: boolean } = {}
): Promise<string | null> {
  const whole =
    boardId === board.id && board.loaded
      ? (board.finish(), { file: board.file() })
      : await readWhole(vault, boardId);
  if (!whole) return null;

  const id = `uex-${newId()}`;
  const rec: UserExampleRecord = {
    id,
    title: whole.file.name || 'Untitled example',
    topic: 'Custom',
    about: `${whole.file.objects.filter((o) => o.type !== 'thread').length} items`,
    face: `\\text{${(whole.file.name || 'Example').slice(0, 16).replace(/[\\{}$%#&_]/g, '')}}`,
    objects: structuredClone(whole.file.objects),
    made: Date.now()
  };
  await vault.write({ put: [[keyOf(id), rec]] });
  records.set(id, rec);
  refreshShelf();

  if (removeBoard) {
    const cards = await listBoards();
    const exists = cards.some((c) => c.id === boardId);
    if (exists) await deleteBoard(boardId);
    else if (boardId === board.id && keeper.sandbox) await newBoard();
  }
  return id;
}

/** Deletes a user-created example from `My examples`. */
export async function deleteUserExample(id: string): Promise<void> {
  if (!isUserExampleId(id)) return;
  await vault.write({ drop: [keyOf(id)] });
  records.delete(id);
  refreshShelf();
}

/** Creates a real editable board copy from any example (built-in or user), optionally moving it. */
export async function duplicateExampleToBoards(
  exampleId: string,
  { removeExample = false, open = true }: { removeExample?: boolean; open?: boolean } = {}
): Promise<string | null> {
  const { drawn, findExample } = await import('.');
  const example = findExample(exampleId);
  if (!example) return null;
  const now = Date.now();
  const id = newId();
  const objects = drawn(example);
  const { w, h } = board.camera.screen;
  await writeFile(
    vault,
    {
      v: 1,
      id,
      name: example.title,
      made: now,
      changed: now,
      objects,
      camera: { x: Math.round(-w / 2), y: Math.round(-h / 2), z: 1 }
    },
    `From example ${example.title}`
  );
  keeper.tell({ k: 'listed' });

  if (removeExample && isUserExampleId(exampleId)) {
    await deleteUserExample(exampleId);
  }
  if (open) await openBoard(id);
  return id;
}
