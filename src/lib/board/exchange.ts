import { writeObject, writeStep } from './codec';
import type { Step } from './log';
import { readPast } from './past';
import { FORMAT, migrate, picturesOf, type Whole } from './persist';
import type { BoardFile } from './types';
import { readCamera, readName, readObjects, readTime } from './validate';

/** A board as one file: everything on it, and how it came to be. */
interface Exported {
  format: typeof BOARD;
  v: number;
  name: string;
  made: number;
  changed: number;
  camera: BoardFile['camera'];
  /** Pictures as data addresses, by the id the objects use. */
  pictures: Record<string, string>;
  objects: BoardFile['objects'];
  /** Files from the first days have none. */
  steps?: unknown[];
}
/** Several of these in one file. */
interface Collection {
  format: typeof BOARDS;
  v: number;
  boards: Exported[];
}
const BOARD = 'math-playground/board';
const BOARDS = 'math-playground/boards';

export const NOT_A_BOARD =
  'This file is not a board. Choose one that was exported here; its name ends in .board.json or .boards.json.';
const DAMAGED = 'This board file is damaged and cannot be read.';

export type Pictures = Pick<ReadonlyMap<string, Blob>, 'get'>;

/** Writes a board as text. Pictures that are missing from the store are left out. */
export async function writeBoard(
  whole: Whole,
  picture: (id: string) => Promise<Blob | null>,
  opts?: { pictureRefsOnly?: boolean }
): Promise<string> {
  const pictures: Record<string, string> = {};
  for (const id of picturesOf(whole.file.objects, whole.steps)) {
    if (opts?.pictureRefsOnly) {
      pictures[id] = `ref:${id}`;
    } else {
      const blob = await picture(id);
      if (blob) pictures[id] = await dataAddress(blob);
    }
  }
  const { name, made, changed, camera, objects } = whole.file;
  const head = { format: BOARD, v: FORMAT, name, made, changed, camera, pictures };
  // objects and steps have been turned into text already, when the board was saved
  const lists = [
    `"objects":[${objects.map(writeObject).join(',')}]`,
    `"steps":[${whole.steps.map(writeStep).join(',')}]`
  ];
  return `${JSON.stringify(head).slice(0, -1)},${lists.join(',')}}`;
}

/** Several boards as one file, given as text each. In pieces, which may be long together. */
export function together(boards: readonly string[]): string[] {
  const head = JSON.stringify({ format: BOARDS, v: FORMAT }).slice(0, -1);
  return [`${head},"boards":[`, ...boards.flatMap((b, i) => (i > 0 ? [',', b] : [b])), ']}'];
}

export interface Imported {
  file: Omit<BoardFile, 'id'>;
  /** Null when there is something in the file that should be its history and cannot be read. */
  steps: Step[] | null;
  /** How many objects could not be read. */
  left: number;
  pictures: Map<string, Blob>;
  /** Picture hashes referenced via `"ref:<hash>"` for out-of-band binary sync. */
  pictureRefs: string[];
}
export interface Collected {
  boards: Imported[];
  /** Whether the file was made to hold several. */
  several: boolean;
  /** How many boards could not be read. */
  left: number;
}

/** Reads what was written here, or anything else, and then throws a sentence to show. */
export function readBoards(text: string, now: number): Collected {
  let raw: Partial<Exported | Collection> | null;
  try {
    raw = JSON.parse(text) as typeof raw;
  } catch {
    throw new Error(NOT_A_BOARD);
  }
  if (typeof raw !== 'object' || raw === null) throw new Error(NOT_A_BOARD);
  if (raw.format === BOARD) return { boards: [readBoard(raw, now)], several: false, left: 0 };
  if (raw.format !== BOARDS) throw new Error(NOT_A_BOARD);
  if (!Array.isArray(raw.boards)) throw new Error(DAMAGED);
  const boards: Imported[] = [];
  let problem: unknown = null;
  for (const one of raw.boards) {
    try {
      boards.push(readBoard(one, now));
    } catch (p) {
      problem ??= p;
    }
  }
  if (boards.length === 0 && problem) throw problem;
  return { boards, several: true, left: raw.boards.length - boards.length };
}

function readBoard(raw: Partial<Exported> | null, now: number): Imported {
  if (typeof raw !== 'object' || raw === null || !Number.isInteger(raw.v) || raw.v! < 1) {
    throw new Error(DAMAGED);
  }
  if (raw.v! > FORMAT) {
    throw new Error('This board was made with a newer version. Reload this page and try again.');
  }
  if (!Array.isArray(raw.objects)) throw new Error(DAMAGED);
  const migrated = migrate(raw, raw.v!) as Partial<Exported>;
  const { objects, left } = readObjects(migrated.objects);
  if (objects.length === 0 && left > 0) throw new Error(DAMAGED);
  const file = {
    v: 1 as const,
    name: readName(migrated.name) ?? 'Imported board',
    made: readTime(migrated.made) ?? now,
    changed: readTime(migrated.changed) ?? now,
    objects,
    camera: readCamera(migrated.camera) ?? { x: 0, y: 0, z: 1 }
  };
  // steps are only understood as they are written today
  const steps = raw.steps === undefined ? [] : raw.v === FORMAT ? readPast(raw.steps) : null;
  const pictures = new Map<string, Blob>();
  const pictureRefs: string[] = [];
  for (const id of picturesOf(objects, steps ?? [])) {
    const all = migrated.pictures;
    const address = all && Object.hasOwn(all, id) ? all[id] : null;
    if (typeof address === 'string' && address.startsWith('ref:')) {
      const refHash = address.slice(4).trim().toLowerCase();
      if (/^[0-9a-f]{32}$/.test(refHash)) pictureRefs.push(refHash);
      continue;
    }
    const blob = typeof address === 'string' ? fromDataAddress(address) : null;
    if (blob) pictures.set(id, blob);
  }
  return { file, steps, left, pictures, pictureRefs };
}

async function dataAddress(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  // in pieces, because a function takes only so many arguments
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return `data:${blob.type};base64,${btoa(binary)}`;
}

/** Only pictures, and only kinds that cannot carry scripts. */
function fromDataAddress(address: string): Blob | null {
  const match = /^data:(image\/(?:png|jpeg|webp|gif|avif));base64,/.exec(address);
  if (!match) return null;
  try {
    const binary = atob(address.slice(match[0].length));
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return new Blob([bytes], { type: match[1] });
  } catch {
    return null;
  }
}

/** A name for the file that every system accepts. */
export function fileName(name: string): string {
  const safe = name
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .slice(0, 80);
  return `${safe || 'Board'}.board.json`;
}
