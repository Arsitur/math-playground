import { get, set } from 'idb-keyval';
import { prefs } from '../theme/prefs.svelte';
import { Cell } from './cell';
import { diskFileName, matchesBoardFile } from './filename';
import { exportBoard, listBoards, onBoardDeleted, upsertSyncedBoard } from './library';
import type { Tombstone } from './tombstones';

export { diskFileName, matchesBoardFile };

/** Where boards are mirrored automatically outside IndexedDB. */
export type DiskMode = 'tauri' | 'web-folder' | 'browser-only';
export type DiskStatus = 'idle' | 'syncing' | 'synced' | 'error';

/** Minimal backend interface so sync logic can be tested cleanly in Node. */
export interface DiskBackend {
  write(id: string, filename: string, content: string): Promise<void>;
  remove(id: string, deletedAt?: number): Promise<void>;
  readAll(): Promise<string[]>;
  readOne?(id: string): Promise<string | null>;
  readPicture?(hash: string): Promise<Blob | null>;
  listTombstones?(): Promise<Tombstone[]>;
  openFolder?(): Promise<void>;
}

const WEB_HANDLE_KEY = 'math-playground:disk-handle';

/** True when running inside the Tauri 2 desktop shell. */
export const isTauriApp = (): boolean =>
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/** True when this browser supports picking a persistent local folder (Chrome / Edge). */
export const supportsWebFolder = (): boolean =>
  typeof window !== 'undefined' &&
  typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';

interface FileSystemDir {
  name: string;
  queryPermission?(opts: { mode: 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?(opts: { mode: 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>;
  getFileHandle(name: string, opts?: { create?: boolean }): Promise<{
    createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }>;
  }>;
  removeEntry(name: string): Promise<void>;
  entries(): AsyncIterable<[string, FileSystemHandle]>;
}

const modeCell = new Cell<DiskMode>('browser-only');
const folderCell = new Cell<string | null>(null);
const statusCell = new Cell<DiskStatus>('idle');
const lastSavedCell = new Cell<number | null>(null);
const errorCell = new Cell<string | null>(null);

/** Reactive view of automatic disk backup state. */
export const diskSync = {
  get mode(): DiskMode {
    return modeCell.get();
  },
  get folder(): string | null {
    return folderCell.get();
  },
  get status(): DiskStatus {
    return statusCell.get();
  },
  get lastSaved(): number | null {
    return lastSavedCell.get();
  },
  get error(): string | null {
    return errorCell.get();
  },
  get canChooseFolder(): boolean {
    return isTauriApp() || supportsWebFolder();
  }
};

/** Coalesces rapid saves per board id so we never overlap writes for the same file. */
export function createSyncQueue(run: (id: string) => Promise<void>) {
  const running = new Set<string>();
  const again = new Set<string>();

  return async function enqueue(id: string): Promise<void> {
    if (running.has(id)) {
      again.add(id);
      return;
    }
    running.add(id);
    try {
      do {
        again.delete(id);
        await run(id);
      } while (again.has(id));
    } finally {
      running.delete(id);
    }
  };
}

let activeBackend: DiskBackend | null = null;
let initialized = false;

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

function makeTauriBackend(): DiskBackend {
  return {
    async write(id, filename, content) {
      await tauriInvoke('autosave_write', { id, filename, content });
    },
    async remove(id, deletedAt) {
      await tauriInvoke('autosave_delete', {
        id,
        ...(deletedAt !== undefined ? { deletedAt } : {})
      });
    },
    async readAll() {
      return tauriInvoke<string[]>('autosave_read_all');
    },
    async readOne(id) {
      return tauriInvoke<string | null>('autosave_read_one', { id });
    },
    async readPicture(hash) {
      const res = await tauriInvoke<[string, number[]] | null>('autosave_read_picture', { hash });
      if (!res) return null;
      return new Blob([new Uint8Array(res[1])], { type: res[0] });
    },
    async listTombstones() {
      return tauriInvoke<Tombstone[]>('autosave_list_tombstones');
    },
    async openFolder() {
      await tauriInvoke('autosave_open_folder');
    }
  };
}

function makeWebBackend(handle: FileSystemDir): DiskBackend {
  async function ensurePermission(): Promise<boolean> {
    if (!handle.queryPermission) return true;
    const now = await handle.queryPermission({ mode: 'readwrite' });
    if (now === 'granted') return true;
    if (!handle.requestPermission) return false;
    return (await handle.requestPermission({ mode: 'readwrite' })) === 'granted';
  }
  return {
    async write(id, filename, content) {
      if (!(await ensurePermission())) throw new Error('Folder permission was denied.');
      // Clean up any old file matching this id after a rename.
      for await (const [entryName, entry] of handle.entries()) {
        if (entry.kind === 'file' && entryName !== filename && matchesBoardFile(entryName, id)) {
          await handle.removeEntry(entryName).catch(() => {});
        }
      }
      const file = await handle.getFileHandle(filename, { create: true });
      const stream = await file.createWritable();
      await stream.write(content);
      await stream.close();
    },
    async remove(id) {
      if (!(await ensurePermission())) return;
      for await (const [entryName, entry] of handle.entries()) {
        if (entry.kind === 'file' && matchesBoardFile(entryName, id)) {
          await handle.removeEntry(entryName).catch(() => {});
        }
      }
    },
    async readAll() {
      if (!(await ensurePermission())) return [];
      const texts: string[] = [];
      for await (const [entryName, entry] of handle.entries()) {
        if (entry.kind !== 'file' || !entryName.endsWith('.board.json')) continue;
        const f = await (entry as FileSystemFileHandle).getFile();
        texts.push(await f.text());
      }
      return texts;
    },
    async readOne(id) {
      if (!(await ensurePermission())) return null;
      for await (const [entryName, entry] of handle.entries()) {
        if (entry.kind === 'file' && matchesBoardFile(entryName, id)) {
          const f = await (entry as FileSystemFileHandle).getFile();
          return f.text();
        }
      }
      return null;
    }
  };
}

/** Reads a single board JSON file from the configured disk folder in O(1) when supported. */
export async function readDiskBoard(id: string): Promise<string | null> {
  if (!activeBackend) return null;
  if (activeBackend.readOne) {
    return activeBackend.readOne(id);
  }
  const files = await activeBackend.readAll();
  for (const text of files) {
    try {
      const parsed = JSON.parse(text) as { id?: unknown };
      if (parsed?.id === id) return text;
    } catch {
      // Skip damaged files.
    }
  }
  return null;
}

/** Lists persisted deletion tombstones from the configured disk folder. */
export async function listDiskTombstones(): Promise<Tombstone[]> {
  if (!activeBackend?.listTombstones) return [];
  try {
    return await activeBackend.listTombstones();
  } catch {
    return [];
  }
}

/** Sets up automatic disk sync on app launch and restores boards if browser storage is empty. */
export async function initAutoSave(): Promise<void> {
  if (initialized) return;
  initialized = true;
  onBoardDeleted((id) => {
    void removeBoardFromDisk(id);
  });

  if (isTauriApp()) {
    modeCell.set('tauri');
    try {
      const dir = await tauriInvoke<string>('autosave_get_dir');
      activeBackend = makeTauriBackend();
      folderCell.set(dir);
      statusCell.set('synced');
      await restoreIfEmpty();
    } catch (problem) {
      statusCell.set('error');
      errorCell.set(problem instanceof Error ? problem.message : String(problem));
    }
    return;
  }

  if (supportsWebFolder()) {
    try {
      const handle = (await get(WEB_HANDLE_KEY)) as FileSystemDir | undefined;
      if (handle) {
        const perm = await handle.queryPermission?.({ mode: 'readwrite' });
        if (perm === 'granted') {
          modeCell.set('web-folder');
          folderCell.set(handle.name);
          activeBackend = makeWebBackend(handle);
          statusCell.set('synced');
          await restoreIfEmpty();
        }
      }
    } catch {
      // Permission expired or unavailable — stay safely in browser-only IndexedDB mode.
    }
  }
}

/** Imports one board or all boards from the disk folder into IndexedDB preserving IDs. */
export async function syncDiskToLocal(id?: string): Promise<void> {
  if (!activeBackend) return;
  const resolvePicture = activeBackend.readPicture
    ? (hash: string) => activeBackend!.readPicture!(hash)
    : undefined;
  if (id !== undefined) {
    const text = await readDiskBoard(id);
    if (!text) return;
    await upsertSyncedBoard(text, { expectedId: id, resolvePicture });
    return;
  }
  const files = await activeBackend.readAll();
  for (const text of files) {
    try {
      await upsertSyncedBoard(text, { resolvePicture });
    } catch {
      // Skip damaged or unrelated files without blocking startup.
    }
  }
}

/** Restores `.board.json` files from the disk folder when IndexedDB has zero boards yet. */
async function restoreIfEmpty(): Promise<void> {
  if (!activeBackend) return;
  const existing = await listBoards();
  if (existing.length > 0) return;
  await syncDiskToLocal();
}

const queuedSync = createSyncQueue(async (id) => {
  if (!activeBackend) return;
  statusCell.set('syncing');
  errorCell.set(null);
  try {
    const exported = await exportBoard(id);
    const text = await exported.content.text();
    const cards = await listBoards();
    const name = cards.find((c) => c.id === id)?.name ?? exported.name.replace(/\.board\.json$/, '');
    await activeBackend.write(id, diskFileName(name, id), text);
    lastSavedCell.set(Date.now());
    statusCell.set('synced');
  } catch (problem) {
    statusCell.set('error');
    errorCell.set(problem instanceof Error ? problem.message : String(problem));
  }
});

const pendingTimers = new Map<string, ReturnType<typeof setTimeout>>();

/** Mirrors a saved board to disk after a calm debounce delay (`prefs.diskSyncDelayMs`). */
export async function syncBoardToDisk(id: string): Promise<void> {
  if (!activeBackend) return;
  const old = pendingTimers.get(id);
  if (old) clearTimeout(old);
  const delay = prefs.diskSyncDelayMs ?? 3000;
  pendingTimers.set(
    id,
    setTimeout(() => {
      pendingTimers.delete(id);
      void queuedSync(id);
    }, delay)
  );
}

/** Immediately writes any debounced board backups (called when hiding/closing the app). */
export function flushDiskSync(): void {
  if (!activeBackend) return;
  for (const [id, timer] of pendingTimers) {
    clearTimeout(timer);
    pendingTimers.delete(id);
    void queuedSync(id);
  }
}

/** Deletes a board's mirrored `.board.json` file from disk. */
export async function removeBoardFromDisk(id: string, deletedAt?: number): Promise<void> {
  const pending = pendingTimers.get(id);
  if (pending) {
    clearTimeout(pending);
    pendingTimers.delete(id);
  }
  if (!activeBackend) return;
  try {
    await activeBackend.remove(id, deletedAt);
  } catch {
    // Non-fatal: primary IndexedDB delete already succeeded.
  }
}

/** Backs up every board in IndexedDB to the currently configured disk folder. */
export async function syncAllBoardsToDisk(): Promise<void> {
  if (!activeBackend) return;
  const cards = await listBoards();
  for (const card of cards) await queuedSync(card.id);
}

/** Lets the user pick a local folder for automatic board backups. Returns true if chosen. */
export async function chooseSaveFolder(): Promise<boolean> {
  if (isTauriApp()) {
    const selected = await tauriInvoke<string | null>('autosave_choose_folder');
    if (typeof selected !== 'string' || !selected) return false;
    modeCell.set('tauri');
    folderCell.set(selected);
    activeBackend = makeTauriBackend();
    await syncAllBoardsToDisk();
    return true;
  }

  if (supportsWebFolder()) {
    const picker = (window as unknown as {
      showDirectoryPicker: (opts: { mode: 'readwrite' }) => Promise<FileSystemDir>;
    }).showDirectoryPicker;
    const handle = await picker({ mode: 'readwrite' });
    await set(WEB_HANDLE_KEY, handle);
    modeCell.set('web-folder');
    folderCell.set(handle.name);
    activeBackend = makeWebBackend(handle);
    await syncAllBoardsToDisk();
    return true;
  }

  return false;
}

/** Opens the active auto-save folder in the OS file manager (desktop app only). */
export async function openSaveFolder(): Promise<void> {
  await activeBackend?.openFolder?.();
}
