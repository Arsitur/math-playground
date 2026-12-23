import { FORMAT, migrate } from './persist';
import type { BoardFile } from './types';
import { readCamera, readName, readObjects, readTime } from './validate';

/** A board as one file: everything on it, pictures included, but not how it came to be. */
interface Exported {
  format: typeof MARK;
  v: number;
  name: string;
  made: number;
  changed: number;
  camera: BoardFile['camera'];
  objects: BoardFile['objects'];
  /** Pictures as data addresses, by the id the objects use. */
  pictures: Record<string, string>;
}
const MARK = 'math-playground/board';

export const NOT_A_BOARD =
  'This file is not a board. Choose one that was exported here; its name ends in .board.json.';

export type Pictures = Pick<ReadonlyMap<string, Blob>, 'get'>;

/** Writes a board as text. Pictures that are missing from the store are left out. */
export async function writeBoard(
  file: BoardFile,
  picture: (id: string) => Promise<Blob | null>
): Promise<string> {
  const pictures: Record<string, string> = {};
  for (const o of file.objects) {
    if (o.type !== 'image' || pictures[o.picture]) continue;
    const blob = await picture(o.picture);
    if (blob) pictures[o.picture] = await dataAddress(blob);
  }
  const { name, made, changed, camera, objects } = file;
  const exported: Exported = {
    format: MARK,
    v: FORMAT,
    name,
    made,
    changed,
    camera,
    objects,
    pictures
  };
  return JSON.stringify(exported);
}

export interface Imported {
  file: Omit<BoardFile, 'id'>;
  /** How many objects could not be read. */
  left: number;
  pictures: Map<string, Blob>;
}

/** Reads what `writeBoard` wrote, or anything else, and then throws a sentence to show. */
export function readBoard(text: string, now: number): Imported {
  let raw: Partial<Exported> | null;
  try {
    raw = JSON.parse(text) as Partial<Exported> | null;
  } catch {
    throw new Error(NOT_A_BOARD);
  }
  if (typeof raw !== 'object' || raw === null || raw.format !== MARK) throw new Error(NOT_A_BOARD);
  if (!Number.isInteger(raw.v) || raw.v! < 1 || !Array.isArray(raw.objects)) {
    throw new Error('This board file is damaged and cannot be read.');
  }
  if (raw.v! > FORMAT) {
    throw new Error('This board was made with a newer version. Reload this page and try again.');
  }
  const migrated = migrate(raw, raw.v!) as Partial<Exported>;
  const { objects, left } = readObjects(migrated.objects);
  if (objects.length === 0 && left > 0) {
    throw new Error('This board file is damaged and cannot be read.');
  }
  const pictures = new Map<string, Blob>();
  for (const o of objects) {
    if (o.type !== 'image' || pictures.has(o.picture)) continue;
    const all = migrated.pictures;
    const address = all && Object.hasOwn(all, o.picture) ? all[o.picture] : null;
    const blob = typeof address === 'string' ? fromDataAddress(address) : null;
    if (blob) pictures.set(o.picture, blob);
  }
  return {
    file: {
      v: 1,
      name: readName(migrated.name) ?? 'Imported board',
      made: readTime(migrated.made) ?? now,
      changed: now,
      objects,
      camera: readCamera(migrated.camera) ?? { x: 0, y: 0, z: 1 }
    },
    left,
    pictures
  };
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
