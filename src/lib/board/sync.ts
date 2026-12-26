import { isTauriApp } from './autosave';
import { Cell } from './cell';
import { exportBoard, importBoards, listBoards } from './library';

export interface SyncBoardMeta {
  id: string;
  name: string;
  changed: number;
}

export interface SyncDiff {
  pull: string[];
  push: string[];
}

/** Pure bidirectional diff: pulls newer remote boards, pushes newer local boards. */
export function planSyncDiff(
  local: readonly SyncBoardMeta[],
  remote: readonly SyncBoardMeta[]
): SyncDiff {
  const localMap = new Map(local.map((b) => [b.id, b]));
  const remoteMap = new Map(remote.map((b) => [b.id, b]));
  const pull: string[] = [];
  const push: string[] = [];

  for (const r of remote) {
    const l = localMap.get(r.id);
    if (!l || r.changed > l.changed + 100) pull.push(r.id);
  }
  for (const l of local) {
    const r = remoteMap.get(l.id);
    if (!r || l.changed > r.changed + 100) push.push(l.id);
  }
  return { pull, push };
}

export interface SyncServerInfo {
  running: boolean;
  url: string | null;
  lanIp: string | null;
  port: number | null;
}

const connectedCell = new Cell(false);
const serverRunningCell = new Cell(false);
const serverUrlCell = new Cell<string | null>(null);
const lastSyncCell = new Cell<number | null>(null);
const syncingCell = new Cell(false);
const errorCell = new Cell<string | null>(null);

export const lanSync = {
  /** True in a browser (e.g. iPad) connected to a desktop app's Wi-Fi sync server. */
  get connected(): boolean {
    return connectedCell.get();
  },
  /** True in the desktop app while its built-in LAN server is active. */
  get serverRunning(): boolean {
    return serverRunningCell.get();
  },
  get serverUrl(): string | null {
    return serverUrlCell.get();
  },
  get lastSync(): number | null {
    return lastSyncCell.get();
  },
  get syncing(): boolean {
    return syncingCell.get();
  },
  get error(): string | null {
    return errorCell.get();
  }
};

let pollTimer: ReturnType<typeof setInterval> | undefined;
let unlistenTauri: (() => void) | null = null;
const SYNC_KEY = 'math-playground:lan-sync';

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

/** Starts the built-in Wi-Fi sync & web server inside the Tauri desktop app. */
export async function startSyncServer(dir: string): Promise<SyncServerInfo | null> {
  if (!isTauriApp()) return null;
  try {
    const info = await tauriInvoke<{ running: boolean; url: string; lan_ip: string; port: number }>(
      'sync_server_start',
      { dir }
    );
    serverRunningCell.set(info.running);
    serverUrlCell.set(info.url || null);
    errorCell.set(null);
    try {
      localStorage.setItem(SYNC_KEY, '1');
    } catch {}
    if (!unlistenTauri) {
      const { listen } = await import('@tauri-apps/api/event');
      unlistenTauri = await listen('sync-updated', () => {
        void pullFromDesktopDisk(dir);
      });
    }
    return {
      running: info.running,
      url: info.url,
      lanIp: info.lan_ip,
      port: info.port
    };
  } catch (problem) {
    errorCell.set(problem instanceof Error ? problem.message : String(problem));
    return null;
  }
}

/** Stops the built-in Wi-Fi sync server inside the Tauri desktop app. */
export async function stopSyncServer(): Promise<void> {
  if (!isTauriApp()) return;
  try {
    await tauriInvoke('sync_server_stop');
  } finally {
    serverRunningCell.set(false);
    serverUrlCell.set(null);
    try {
      localStorage.setItem(SYNC_KEY, '0');
    } catch {}
  }
}

/** Desktop side: imports any board updated on disk by a connected iPad. */
async function pullFromDesktopDisk(dir: string): Promise<void> {
  try {
    const files = await tauriInvoke<string[]>('autosave_read_all', { dir });
    for (const text of files) {
      try {
        await importBoards(new Blob([text], { type: 'application/json' }));
      } catch {
        // Skip invalid files.
      }
    }
    lastSyncCell.set(Date.now());
  } catch {
    // Non-fatal.
  }
}

/** Bidirectional sync over HTTP when running in a browser served by the desktop app. */
export async function syncNow(): Promise<boolean> {
  if (syncingCell.get()) return false;
  if (isTauriApp()) return false;
  if (!connectedCell.get()) return false;
  syncingCell.set(true);
  errorCell.set(null);
  try {
    const listRes = await fetch('./api/sync/boards', { cache: 'no-store' });
    if (!listRes.ok) throw new Error('Sync server unreachable.');
    const remote = (await listRes.json()) as SyncBoardMeta[];
    const localCards = await listBoards();
    const local = localCards.map((c) => ({ id: c.id, name: c.name, changed: c.changed }));
    const { pull, push } = planSyncDiff(local, remote);

    for (const id of pull) {
      const res = await fetch(`./api/sync/board/${encodeURIComponent(id)}`, { cache: 'no-store' });
      if (!res.ok) continue;
      const text = await res.text();
      await importBoards(new Blob([text], { type: 'application/json' }));
    }
    for (const id of push) {
      const exported = await exportBoard(id);
      const text = await exported.content.text();
      await fetch(`./api/sync/board/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: text
      });
    }
    lastSyncCell.set(Date.now());
    return true;
  } catch (problem) {
    errorCell.set(problem instanceof Error ? problem.message : String(problem));
    return false;
  } finally {
    syncingCell.set(false);
  }
}

/**
 * Probes for a PC LAN sync server on startup (silent no-op on static web hosts),
 * or auto-starts the desktop server if the user previously turned it on.
 */
export async function initLanSync(getDiskDir?: () => string | null): Promise<void> {
  if (isTauriApp()) {
    try {
      const status = await tauriInvoke<{
        running: boolean;
        url: string;
        lan_ip: string;
        port: number;
      }>('sync_server_status');
      serverRunningCell.set(status.running);
      serverUrlCell.set(status.running ? status.url : null);
      if (!status.running && localStorage.getItem(SYNC_KEY) === '1') {
        const dir = getDiskDir?.();
        if (dir) await startSyncServer(dir);
      }
    } catch {
      // Ignore if Tauri command not available yet.
    }
    return;
  }

  if (typeof window === 'undefined' || !/^https?:/i.test(window.location.href)) return;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1200);
    const res = await fetch('./api/sync/info', {
      cache: 'no-store',
      signal: controller.signal
    });
    clearTimeout(timer);
    if (!res.ok) return;
    const data = (await res.json()) as { ok?: boolean; app?: string };
    if (data?.ok && data.app === 'math-playground') {
      connectedCell.set(true);
      await syncNow();
      clearInterval(pollTimer);
      pollTimer = setInterval(() => void syncNow(), 5000);
    }
  } catch {
    // Normal on static hosting (GitHub Pages / Vite dev) — stay silent.
  }
}
