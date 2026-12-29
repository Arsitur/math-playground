import { isTauriApp, syncDiskToLocal } from './autosave';
import { Cell } from './cell';
import { board, vault } from './current.svelte';
import {
  applyRemoteTombstone,
  deleteBoard,
  exportBoard,
  exportBoardForSync,
  listBoards,
  upsertSyncedBoard
} from './library';
import { pictureBlob } from './pictures';
import {
  configureLiveSync,
  liveSync,
  startDesktopLiveListener,
  startLiveEventStream,
  stopDesktopLiveListener,
  stopLiveEventStream
} from './live-sync';
import { listTombstones, pruneTombstones, type Tombstone } from './tombstones';

/** Clock-skew tolerance shared between TS sync diff, library upsert, and Rust sync server. */
export const SKEW_MS = 100;

export const SYNC_TOKEN_STORAGE_KEY = 'math-playground:sync-token';
export const SYNC_ORIGIN_STORAGE_KEY = 'math-playground:sync-origin';
export const SYNC_LAST_SYNCED_KEY = 'math-playground:sync-last-synced';
const SYNC_KEY = 'math-playground:lan-sync';

const BACKOFF_MS = [5_000, 10_000, 20_000, 40_000, 60_000] as const;
const AUTH_EXPIRED_MESSAGE = 'Pairing token expired or invalid — rescan the QR code on your PC.';

export interface SyncBoardMeta {
  id: string;
  name: string;
  changed: number;
}

export interface SyncTombstoneAction {
  id: string;
  deletedAt: number;
  origin?: string;
}

export interface SyncDiff {
  pull: string[];
  push: string[];
  deleteLocal: SyncTombstoneAction[];
  deleteRemote: SyncTombstoneAction[];
  conflicts: string[];
}

export interface SyncServerInfo {
  running: boolean;
  url: string | null;
  lanIp: string | null;
  port: number | null;
  token?: string | null;
  pairCode?: string | null;
}

export interface SyncConflict {
  id: string;
  conflictCopyId: string;
  name: string;
  localChanged: number;
  remoteChanged: number;
}

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'error' | 'conflict' | 'auth-expired';

export interface SyncUpdatedEvent {
  id: string;
  op: 'put' | 'delete';
  changed: number;
}

export interface SyncTransport {
  fetch(input: string, init?: RequestInit): Promise<Response>;
  readStorage?(key: string): string | null;
  writeStorage?(key: string, value: string): void;
  removeStorage?(key: string): void;
  onConflict?(conflict: SyncConflict): void;
}

function latestTombstoneMap(list: readonly Tombstone[]): Map<string, Tombstone> {
  const map = new Map<string, Tombstone>();
  for (const t of list) {
    if (!t || typeof t.id !== 'string' || !Number.isFinite(t.deletedAt)) continue;
    const prev = map.get(t.id);
    if (!prev || t.deletedAt > prev.deletedAt) {
      map.set(t.id, t);
    }
  }
  return map;
}

/**
 * Pure bidirectional Sync v2 diff supporting tombstones, clock-skew tolerance,
 * and three-way conflict detection via `lastSyncedMap`.
 */
export function planSyncDiff(
  local: readonly SyncBoardMeta[],
  remote: readonly SyncBoardMeta[],
  localTombstones: readonly Tombstone[] = [],
  remoteTombstones: readonly Tombstone[] = [],
  lastSyncedMap?: ReadonlyMap<string, number>
): SyncDiff {
  const localMap = new Map(local.map((b) => [b.id, b]));
  const remoteMap = new Map(remote.map((b) => [b.id, b]));
  const localTombMap = latestTombstoneMap(localTombstones);
  const remoteTombMap = latestTombstoneMap(remoteTombstones);

  const ids = new Set<string>([
    ...localMap.keys(),
    ...remoteMap.keys(),
    ...localTombMap.keys(),
    ...remoteTombMap.keys()
  ]);

  const pull: string[] = [];
  const push: string[] = [];
  const deleteLocal: SyncTombstoneAction[] = [];
  const deleteRemote: SyncTombstoneAction[] = [];
  const conflicts: string[] = [];

  for (const id of ids) {
    const l = localMap.get(id);
    const r = remoteMap.get(id);
    const lt = localTombMap.get(id);
    const rt = remoteTombMap.get(id);

    if (l && r) {
      const rtBeatsBoth =
        rt !== undefined &&
        rt.deletedAt >= l.changed - SKEW_MS &&
        rt.deletedAt >= r.changed - SKEW_MS;
      const ltBeatsBoth =
        lt !== undefined &&
        lt.deletedAt >= l.changed - SKEW_MS &&
        lt.deletedAt >= r.changed - SKEW_MS;

      if (rtBeatsBoth && (!lt || rt.deletedAt >= lt.deletedAt)) {
        deleteLocal.push({
          id,
          deletedAt: rt.deletedAt,
          ...(rt.origin !== undefined ? { origin: rt.origin } : {})
        });
        continue;
      }
      if (ltBeatsBoth) {
        deleteRemote.push({
          id,
          deletedAt: lt.deletedAt,
          ...(lt.origin !== undefined ? { origin: lt.origin } : {})
        });
        continue;
      }

      const base = lastSyncedMap?.get(id);
      if (base !== undefined) {
        const localDirty = l.changed > base + SKEW_MS;
        const remoteDirty = r.changed > base + SKEW_MS;
        if (localDirty && remoteDirty) {
          conflicts.push(id);
        } else if (remoteDirty) {
          pull.push(id);
        } else if (localDirty) {
          push.push(id);
        }
      } else {
        if (r.changed > l.changed + SKEW_MS) {
          pull.push(id);
        } else if (l.changed > r.changed + SKEW_MS) {
          push.push(id);
        }
      }
      continue;
    }

    if (r && !l) {
      if (lt && r.changed <= lt.deletedAt + SKEW_MS) {
        deleteRemote.push({
          id,
          deletedAt: lt.deletedAt,
          ...(lt.origin !== undefined ? { origin: lt.origin } : {})
        });
      } else {
        pull.push(id);
      }
      continue;
    }

    if (l && !r) {
      if (rt && l.changed <= rt.deletedAt + SKEW_MS) {
        deleteLocal.push({
          id,
          deletedAt: rt.deletedAt,
          ...(rt.origin !== undefined ? { origin: rt.origin } : {})
        });
      } else {
        push.push(id);
      }
    }
  }

  return { pull, push, deleteLocal, deleteRemote, conflicts };
}

/**
 * Extracts `sync=<token>` from a URL hash fragment and returns the cleaned hash
 * preserving any other hash route or parameters.
 */
export function extractSyncTokenFromHash(hash: string): { token: string | null; cleanHash: string } {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!raw) return { token: null, cleanHash: '' };

  const parts = raw.split('&');
  let token: string | null = null;
  const kept: string[] = [];

  for (const part of parts) {
    if (!part) continue;
    const eq = part.indexOf('=');
    const key = eq === -1 ? part : part.slice(0, eq);
    if (key === 'sync' && eq !== -1) {
      const value = part.slice(eq + 1).trim();
      try {
        const decoded = decodeURIComponent(value).trim();
        if (decoded) token = decoded;
      } catch {
        if (value) token = value;
      }
    } else {
      kept.push(part);
    }
  }

  return {
    token,
    cleanHash: kept.length > 0 ? `#${kept.join('&')}` : ''
  };
}

const connectedCell = new Cell(false);
const serverRunningCell = new Cell(false);
const serverUrlCell = new Cell<string | null>(null);
const pairCodeCell = new Cell<string | null>(null);
const lastSyncCell = new Cell<number | null>(null);
const syncingCell = new Cell(false);
const errorCell = new Cell<string | null>(null);
const authExpiredCell = new Cell(false);
const conflictsCell = new Cell<SyncConflict[]>([]);
const firewallSupportedCell = new Cell(false);
const firewallAllowedCell = new Cell<boolean | null>(null);

function deriveStatus(): SyncStatus {
  if (authExpiredCell.get()) return 'auth-expired';
  if (conflictsCell.get().length > 0) return 'conflict';
  if (syncingCell.get()) return 'syncing';
  if (errorCell.get()) return 'error';
  if (connectedCell.get() && lastSyncCell.get() !== null) return 'synced';
  return 'idle';
}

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
  get pairCode(): string | null {
    return pairCodeCell.get();
  },
  get lastSync(): number | null {
    return lastSyncCell.get();
  },
  get syncing(): boolean {
    return syncingCell.get();
  },
  get error(): string | null {
    return errorCell.get();
  },
  get authExpired(): boolean {
    return authExpiredCell.get();
  },
  get conflicts(): SyncConflict[] {
    return conflictsCell.get();
  },
  get firewallSupported(): boolean {
    return firewallSupportedCell.get();
  },
  get firewallAllowed(): boolean | null {
    return firewallAllowedCell.get();
  },
  get status(): SyncStatus {
    return deriveStatus();
  }
};

let pollTimer: ReturnType<typeof setTimeout> | undefined;
let backoffIndex = 0;
let unlistenTauri: (() => void) | null = null;
let activeToken: string | null = null;
let remoteOrigin: string | null = null;
let initialSyncDone = false;
const liveActivityAt = new Map<string, number>();
let lastSyncedMap = new Map<string, number>();
let customTransport: SyncTransport | null = null;
let conflictHandler: ((conflict: SyncConflict) => void) | null = null;
let activeTeardown: (() => void) | null = null;

const LIVE_QUIET_MS = 8_000;

function apiUrl(path: string): string {
  return remoteOrigin ? `${remoteOrigin}${path}` : `.${path}`;
}

function readRemoteOrigin(): string | null {
  if (remoteOrigin) return remoteOrigin;
  try {
    if (customTransport?.readStorage) {
      return customTransport.readStorage(SYNC_ORIGIN_STORAGE_KEY);
    }
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(SYNC_ORIGIN_STORAGE_KEY);
      if (saved && /^https?:\/\//i.test(saved)) return saved.replace(/\/+$/, '');
    }
  } catch {}
  return null;
}

function writeRemoteOrigin(origin: string | null): void {
  const clean = origin ? origin.replace(/\/+$/, '') : null;
  remoteOrigin = clean;
  try {
    if (clean) {
      if (customTransport?.writeStorage) {
        customTransport.writeStorage(SYNC_ORIGIN_STORAGE_KEY, clean);
      } else if (typeof localStorage !== 'undefined') {
        localStorage.setItem(SYNC_ORIGIN_STORAGE_KEY, clean);
      }
    } else if (customTransport?.removeStorage) {
      customTransport.removeStorage(SYNC_ORIGIN_STORAGE_KEY);
    } else if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(SYNC_ORIGIN_STORAGE_KEY);
    }
  } catch {}
}

function doFetch(input: string, init?: RequestInit): Promise<Response> {
  if (customTransport) return customTransport.fetch(input, init);
  return fetch(input, init);
}

function readSessionToken(): string | null {
  if (activeToken) return activeToken;
  try {
    if (customTransport?.readStorage) {
      return customTransport.readStorage(SYNC_TOKEN_STORAGE_KEY);
    }
    if (typeof sessionStorage !== 'undefined') {
      const sessionVal = sessionStorage.getItem(SYNC_TOKEN_STORAGE_KEY);
      if (sessionVal) return sessionVal;
    }
    // Persist across launches for iPad "Add to Home Screen" standalone PWA mode.
    if (typeof localStorage !== 'undefined') {
      const localVal = localStorage.getItem(SYNC_TOKEN_STORAGE_KEY);
      if (localVal) return localVal;
    }
  } catch {}
  return null;
}

function writeSessionToken(token: string | null): void {
  activeToken = token;
  try {
    if (token) {
      if (customTransport?.writeStorage) {
        customTransport.writeStorage(SYNC_TOKEN_STORAGE_KEY, token);
      } else {
        if (typeof sessionStorage !== 'undefined') {
          sessionStorage.setItem(SYNC_TOKEN_STORAGE_KEY, token);
        }
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(SYNC_TOKEN_STORAGE_KEY, token);
        }
      }
    } else if (customTransport?.removeStorage) {
      customTransport.removeStorage(SYNC_TOKEN_STORAGE_KEY);
    } else {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.removeItem(SYNC_TOKEN_STORAGE_KEY);
      }
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(SYNC_TOKEN_STORAGE_KEY);
      }
    }
  } catch {}
}

function loadLastSyncedMap(): void {
  try {
    const raw = customTransport?.readStorage
      ? customTransport.readStorage(SYNC_LAST_SYNCED_KEY)
      : typeof localStorage !== 'undefined'
        ? localStorage.getItem(SYNC_LAST_SYNCED_KEY)
        : null;
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const next = new Map<string, number>();
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isFinite(v)) next.set(k, v);
    }
    lastSyncedMap = next;
  } catch {}
}

function saveLastSyncedMap(): void {
  try {
    const serialized = JSON.stringify(Object.fromEntries(lastSyncedMap));
    if (customTransport?.writeStorage) {
      customTransport.writeStorage(SYNC_LAST_SYNCED_KEY, serialized);
    } else if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SYNC_LAST_SYNCED_KEY, serialized);
    }
  } catch {}
}

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const token = readSessionToken();
  return {
    ...(token ? { 'X-Sync-Token': token } : {}),
    ...extra
  };
}

function stopPollTimer(): void {
  if (pollTimer !== undefined) {
    clearTimeout(pollTimer);
    pollTimer = undefined;
  }
}

function isPageVisible(): boolean {
  return typeof document === 'undefined' || document.visibilityState === 'visible';
}

function scheduleNextPoll(): void {
  stopPollTimer();
  if (!connectedCell.get() || authExpiredCell.get()) return;
  if (!isPageVisible()) return;
  const delay = BACKOFF_MS[Math.min(backoffIndex, BACKOFF_MS.length - 1)];
  pollTimer = setTimeout(() => {
    pollTimer = undefined;
    if (!connectedCell.get() || authExpiredCell.get() || !isPageVisible()) return;
    void syncNow().finally(() => scheduleNextPoll());
  }, delay);
}

function handleAuthExpired(): void {
  authExpiredCell.set(true);
  errorCell.set(AUTH_EXPIRED_MESSAGE);
  writeSessionToken(null);
  stopPollTimer();
  stopLiveEventStream();
}

function advanceLastSynced(boardId: string, changed: number): void {
  const prev = lastSyncedMap.get(boardId) ?? 0;
  if (changed > prev) {
    lastSyncedMap.set(boardId, changed);
    saveLastSyncedMap();
  }
}

function wireLiveSync(): void {
  configureLiveSync({
    isConnected: () => connectedCell.get(),
    isServerRunning: () => serverRunningCell.get(),
    isAuthExpired: () => authExpiredCell.get(),
    getToken: readSessionToken,
    onAuthExpired: handleAuthExpired,
    onRemoteBoardChanged: (boardId, changed) => {
      liveActivityAt.set(boardId, Date.now());
      advanceLastSynced(boardId, changed);
      lastSyncCell.set(Date.now());
    },
    onLiveSyncSent: (boardId, _changed) => {
      // Do NOT advance `lastSyncedMap` here: if the peer is viewing another board,
      // the delta is not persisted there yet and `syncNow()` must still push it.
      liveActivityAt.set(boardId, Date.now());
      lastSyncCell.set(Date.now());
    },
    apiUrl,
    fetch: (input, init) => doFetch(input, init)
  });
}

function notifyConflict(conflict: SyncConflict): void {
  conflictHandler?.(conflict);
  customTransport?.onConflict?.(conflict);
}

/** Registers a UI callback invoked when a sync conflict copy is created. */
export function setSyncConflictHandler(handler: ((conflict: SyncConflict) => void) | null): void {
  conflictHandler = handler;
}

/** Injects a custom transport (used by integration tests). */
export function setSyncTransport(transport: SyncTransport | null): void {
  customTransport = transport;
}

/** Configures sync session state directly (used by integration tests). */
export function configureSyncSessionForTest(opts: {
  connected?: boolean;
  token?: string | null;
  initialSyncDone?: boolean;
  lastSynced?: ReadonlyMap<string, number> | Record<string, number>;
}): void {
  if (opts.connected !== undefined) connectedCell.set(opts.connected);
  if (opts.token !== undefined) writeSessionToken(opts.token);
  if (opts.initialSyncDone !== undefined) initialSyncDone = opts.initialSyncDone;
  if (opts.lastSynced !== undefined) {
    lastSyncedMap =
      opts.lastSynced instanceof Map
        ? new Map(opts.lastSynced)
        : new Map(Object.entries(opts.lastSynced));
  }
}

/** Resets all LAN sync module state (used by unit/integration tests). */
export function resetLanSyncForTest(): void {
  activeTeardown?.();
  activeTeardown = null;
  stopPollTimer();
  stopLiveEventStream();
  stopDesktopLiveListener();
  unlistenTauri?.();
  unlistenTauri = null;
  backoffIndex = 0;
  customTransport = null;
  conflictHandler = null;
  activeToken = null;
  remoteOrigin = null;
  initialSyncDone = false;
  liveActivityAt.clear();
  lastSyncedMap = new Map();
  connectedCell.set(false);
  serverRunningCell.set(false);
  serverUrlCell.set(null);
  pairCodeCell.set(null);
  lastSyncCell.set(null);
  syncingCell.set(false);
  errorCell.set(null);
  authExpiredCell.set(false);
  conflictsCell.set([]);
}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

function mapServerInfo(info: {
  running: boolean;
  url: string;
  lan_ip: string;
  port: number;
  token?: string;
  pair_code?: string;
}): SyncServerInfo {
  return {
    running: info.running,
    url: info.url || null,
    lanIp: info.lan_ip || null,
    port: info.port || null,
    token: info.token ?? null,
    pairCode: info.pair_code || null
  };
}

async function ensureSyncUpdatedListener(): Promise<void> {
  if (unlistenTauri) return;
  const { listen } = await import('@tauri-apps/api/event');
  unlistenTauri = await listen<SyncUpdatedEvent>('sync-updated', (event) => {
    void handleSyncUpdatedEvent(event.payload);
  });
}

async function handleSyncUpdatedEvent(payload: SyncUpdatedEvent): Promise<void> {
  if (!payload || typeof payload.id !== 'string') return;
  try {
    if (payload.op === 'delete') {
      await applyRemoteTombstone(payload.id, payload.changed, 'sync');
      lastSyncCell.set(Date.now());
    } else if (payload.op === 'put') {
      await syncDiskToLocal(payload.id);
      lastSyncCell.set(Date.now());
    }
  } catch {
    // Non-fatal: next explicit sync or open will pick it up.
  }
}

/** Checks whether Windows Firewall allows inbound LAN sync on port 5180–5195. */
export async function checkFirewallStatus(): Promise<{ supported: boolean; allowed: boolean } | null> {
  if (!isTauriApp()) return null;
  try {
    const res = await tauriInvoke<{ supported: boolean; allowed: boolean; rule_name: string }>(
      'sync_firewall_status'
    );
    firewallSupportedCell.set(res.supported);
    firewallAllowedCell.set(res.allowed);
    return { supported: res.supported, allowed: res.allowed };
  } catch {
    return null;
  }
}

/** Opens the Windows UAC prompt once to add the inbound LAN sync firewall rule (TCP 5180–5195 Private). */
export async function allowFirewallAccess(): Promise<boolean> {
  if (!isTauriApp()) return false;
  try {
    const res = await tauriInvoke<{ supported: boolean; allowed: boolean; rule_name: string }>(
      'sync_firewall_allow'
    );
    firewallSupportedCell.set(res.supported);
    firewallAllowedCell.set(res.allowed);
    errorCell.set(null);
    return res.allowed;
  } catch (problem) {
    errorCell.set(problem instanceof Error ? problem.message : String(problem));
    return false;
  }
}

async function fetchRemotePicture(hash: string): Promise<Blob | null> {
  try {
    const res = await doFetch(apiUrl(`/api/sync/picture/${encodeURIComponent(hash)}`), {
      cache: 'no-store',
      headers: authHeaders()
    });
    if (res.status === 401) {
      handleAuthExpired();
      return null;
    }
    if (!res.ok) return null;
    return await res.blob();
  } catch {
    return null;
  }
}

async function uploadMissingPictures(pictureIds: readonly string[]): Promise<boolean> {
  for (const hash of pictureIds) {
    if (!/^[0-9a-f]{32}$/.test(hash)) continue;
    const headRes = await doFetch(apiUrl(`/api/sync/picture/${encodeURIComponent(hash)}`), {
      method: 'HEAD',
      headers: authHeaders()
    });
    if (headRes.status === 401) {
      handleAuthExpired();
      return false;
    }
    if (headRes.ok) continue;
    const blob = await pictureBlob(hash);
    if (!blob) continue;
    const putRes = await doFetch(apiUrl(`/api/sync/picture/${encodeURIComponent(hash)}`), {
      method: 'PUT',
      headers: authHeaders({ 'Content-Type': blob.type || 'image/png' }),
      body: blob
    });
    if (putRes.status === 401) {
      handleAuthExpired();
      return false;
    }
  }
  return true;
}

/** Starts the built-in Wi-Fi sync & web server inside the Tauri desktop app. */
export async function startSyncServer(): Promise<SyncServerInfo | null> {
  if (!isTauriApp()) return null;
  try {
    const info = await tauriInvoke<{
      running: boolean;
      url: string;
      lan_ip: string;
      port: number;
      token?: string;
      pair_code?: string;
    }>('sync_server_start');
    serverRunningCell.set(info.running);
    serverUrlCell.set(info.url || null);
    pairCodeCell.set(info.pair_code || null);
    errorCell.set(null);
    try {
      localStorage.setItem(SYNC_KEY, '1');
    } catch {}
    await ensureSyncUpdatedListener();
    wireLiveSync();
    await startDesktopLiveListener();
    void checkFirewallStatus();
    return mapServerInfo(info);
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
    pairCodeCell.set(null);
    stopDesktopLiveListener();
    if (unlistenTauri) {
      unlistenTauri();
      unlistenTauri = null;
    }
    try {
      localStorage.setItem(SYNC_KEY, '0');
    } catch {}
  }
}

/** Rotates the desktop LAN sync pairing token without restarting the HTTP listener. */
export async function regenerateSyncToken(): Promise<SyncServerInfo | null> {
  if (!isTauriApp()) return null;
  try {
    const info = await tauriInvoke<{
      running: boolean;
      url: string;
      lan_ip: string;
      port: number;
      token?: string;
      pair_code?: string;
    }>('sync_server_regenerate_token');
    serverRunningCell.set(info.running);
    serverUrlCell.set(info.url || null);
    pairCodeCell.set(info.pair_code || null);
    errorCell.set(null);
    return mapServerInfo(info);
  } catch (problem) {
    errorCell.set(problem instanceof Error ? problem.message : String(problem));
    return null;
  }
}

function readChangedFromJson(raw: string, fallback: number): number {
  try {
    const parsed = JSON.parse(raw) as { changed?: unknown };
    return typeof parsed?.changed === 'number' && Number.isFinite(parsed.changed)
      ? parsed.changed
      : fallback;
  } catch {
    return fallback;
  }
}

function parseBoardsPayload(data: unknown): {
  boards: SyncBoardMeta[];
  tombstones: Tombstone[];
} {
  if (Array.isArray(data)) {
    return { boards: data as SyncBoardMeta[], tombstones: [] };
  }
  const obj = data as { boards?: unknown; tombstones?: unknown };
  return {
    boards: Array.isArray(obj?.boards) ? (obj.boards as SyncBoardMeta[]) : [],
    tombstones: Array.isArray(obj?.tombstones) ? (obj.tombstones as Tombstone[]) : []
  };
}

/**
 * Resolves a conflicting edit cleanly in place using last-write-wins timestamp comparison.
 * Never creates duplicate `(conflict copy)` boards.
 */
async function resolveConflictInPlace(
  id: string,
  localCard: SyncBoardMeta,
  remoteChangedHint?: number
): Promise<boolean> {
  const res = await doFetch(apiUrl(`/api/sync/board/${encodeURIComponent(id)}`), {
    cache: 'no-store',
    headers: authHeaders({ 'X-Sync-Pictures': 'refs' })
  });
  if (res.status === 401) {
    handleAuthExpired();
    return false;
  }
  if (!res.ok) return true;

  const remoteText = await res.text();
  const remoteChanged = readChangedFromJson(remoteText, remoteChangedHint ?? 0);

  if (localCard.changed >= remoteChanged) {
    const { text, pictureIds } = await exportBoardForSync(id);
    if (!(await uploadMissingPictures(pictureIds))) return false;
    const putRes = await doFetch(apiUrl(`/api/sync/board/${encodeURIComponent(id)}`), {
      method: 'PUT',
      headers: authHeaders({
        'Content-Type': 'application/json',
        'X-Base-Changed': String(remoteChanged)
      }),
      body: text
    });
    if (putRes.status === 401) {
      handleAuthExpired();
      return false;
    }
    if (putRes.ok) {
      lastSyncedMap.set(id, readChangedFromJson(text, localCard.changed));
      return true;
    }
  }

  const outcome = await upsertSyncedBoard(remoteText, {
    expectedId: id,
    resolvePicture: fetchRemotePicture
  });
  if (
    (outcome.status === 'created' || outcome.status === 'updated') &&
    (outcome.missingPictures ?? 0) === 0
  ) {
    lastSyncedMap.set(id, remoteChanged);
  }
  return true;
}

/**
 * Resolves a recorded sync conflict:
 * - `'keep-pc'`: keep the remote (PC) version at `boardId` and drop the local conflict copy.
 * - `'keep-ipad'`: promote the local conflict copy onto `boardId`, bump its timestamp, push it, and drop the copy.
 * - `'keep-both'`: keep both boards as independent boards and dismiss the conflict entry.
 */
export async function resolveConflict(
  boardId: string,
  choice: 'keep-pc' | 'keep-ipad' | 'keep-both'
): Promise<void> {
  const entry = conflictsCell.get().find((c) => c.id === boardId);
  if (!entry) return;

  if (choice === 'keep-pc') {
    await deleteBoard(entry.conflictCopyId);
    lastSyncedMap.set(entry.id, entry.remoteChanged);
    saveLastSyncedMap();
  } else if (choice === 'keep-ipad') {
    const exported = await exportBoard(entry.conflictCopyId);
    const raw = await exported.content.text();
    const bumpedChanged = Math.max(Date.now(), entry.localChanged, entry.remoteChanged) + 1;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const restoredName =
      typeof parsed.name === 'string'
        ? parsed.name.replace(/ \(conflict copy\)$/, '')
        : entry.name;
    const updatedJson = JSON.stringify({
      ...parsed,
      id: entry.id,
      name: restoredName,
      changed: bumpedChanged
    });

    await upsertSyncedBoard(updatedJson, { expectedId: entry.id });
    if (connectedCell.get() && !authExpiredCell.get()) {
      const res = await doFetch(apiUrl(`/api/sync/board/${encodeURIComponent(entry.id)}`), {
        method: 'PUT',
        headers: authHeaders({
          'Content-Type': 'application/json',
          'X-Base-Changed': String(entry.remoteChanged)
        }),
        body: updatedJson
      });
      if (res.status === 401) {
        handleAuthExpired();
      } else if (res.ok) {
        lastSyncedMap.set(entry.id, bumpedChanged);
        saveLastSyncedMap();
      }
    }
    await deleteBoard(entry.conflictCopyId);
  }

  conflictsCell.set(conflictsCell.get().filter((c) => c.id !== boardId));
}

/** Bidirectional Sync v2 round-trip over HTTP when connected to a desktop LAN server. */
export async function syncNow(): Promise<boolean> {
  if (syncingCell.get()) return false;
  if (isTauriApp() && !remoteOrigin && !customTransport) return false;
  if (!connectedCell.get()) return false;
  if (authExpiredCell.get()) return false;

  syncingCell.set(true);
  errorCell.set(null);

  try {
    const listRes = await doFetch(apiUrl('/api/sync/boards'), {
      cache: 'no-store',
      headers: authHeaders()
    });
    if (listRes.status === 401) {
      handleAuthExpired();
      return false;
    }
    if (!listRes.ok) {
      throw new Error('Sync server unreachable.');
    }

    const { boards: remote, tombstones: remoteTombstones } = parseBoardsPayload(
      await listRes.json()
    );
    const localCards = await listBoards();
    const local: SyncBoardMeta[] = localCards.map((c) => ({
      id: c.id,
      name: c.name,
      changed: c.changed
    }));
    const localMap = new Map(local.map((b) => [b.id, b]));
    const remoteMap = new Map(remote.map((b) => [b.id, b]));
    const localTombstones = pruneTombstones(await listTombstones(vault));

    const diff = planSyncDiff(local, remote, localTombstones, remoteTombstones, lastSyncedMap);
    const unresolvedCopyIds = new Set(conflictsCell.get().map((c) => c.conflictCopyId));
    const liveOpenBoardId =
      initialSyncDone && liveSync.connected && board.loaded ? board.id : null;

    // Apply remote deletions first.
    for (const del of diff.deleteLocal) {
      await applyRemoteTombstone(del.id, del.deletedAt, del.origin ?? 'sync');
      lastSyncedMap.delete(del.id);
    }

    // Propagate local deletions to server.
    for (const del of diff.deleteRemote) {
      const res = await doFetch(apiUrl(`/api/sync/board/${encodeURIComponent(del.id)}`), {
        method: 'DELETE',
        headers: authHeaders({ 'X-Deleted-At': String(del.deletedAt) })
      });
      if (res.status === 401) {
        handleAuthExpired();
        return false;
      }
      if (res.ok) {
        lastSyncedMap.delete(del.id);
      }
    }

    // Handle 3-way conflicts detected from lastSyncedMap.
    for (const id of diff.conflicts) {
      if (id === liveOpenBoardId) {
        // Live SSE + POST is authoritative for the open board; never fork false conflict copies while writing.
        const maxChanged = Math.max(
          localMap.get(id)?.changed ?? 0,
          remoteMap.get(id)?.changed ?? 0
        );
        if (maxChanged > 0) lastSyncedMap.set(id, maxChanged);
        continue;
      }
      const localCard = localMap.get(id);
      if (!localCard) continue;
      const ok = await resolveConflictInPlace(id, localCard, remoteMap.get(id)?.changed);
      if (!ok) return false;
    }

    // Pull missing or newer remote boards in place (zero duplicates, out-of-band binary pictures).
    for (const id of diff.pull) {
      if (id === liveOpenBoardId && Date.now() - (liveActivityAt.get(id) ?? 0) < LIVE_QUIET_MS) {
        // Actively writing via SSE; wait until quiet before doing a full pull reconciliation.
        continue;
      }
      const res = await doFetch(apiUrl(`/api/sync/board/${encodeURIComponent(id)}`), {
        cache: 'no-store',
        headers: authHeaders({ 'X-Sync-Pictures': 'refs' })
      });
      if (res.status === 401) {
        handleAuthExpired();
        return false;
      }
      if (!res.ok) continue;
      const text = await res.text();
      const outcome = await upsertSyncedBoard(text, {
        expectedId: id,
        resolvePicture: fetchRemotePicture
      });
      if (
        (outcome.status === 'created' || outcome.status === 'updated') &&
        (outcome.missingPictures ?? 0) === 0
      ) {
        const remoteChanged = readChangedFromJson(text, remoteMap.get(id)?.changed ?? Date.now());
        lastSyncedMap.set(id, remoteChanged);
      }
    }

    // Push missing or newer local boards with optimistic base version check + binary picture dedup.
    for (const id of diff.push) {
      if (unresolvedCopyIds.has(id)) continue;
      const localCard = localMap.get(id);
      if (!localCard) continue;

      const remoteMeta = remoteMap.get(id);
      if (id === liveOpenBoardId) {
        const recentLive = Date.now() - (liveActivityAt.get(id) ?? 0) < LIVE_QUIET_MS;
        const remoteCaughtUp = Boolean(
          remoteMeta && remoteMeta.changed >= localCard.changed - SKEW_MS
        );
        if (recentLive || remoteCaughtUp) {
          lastSyncedMap.set(id, Math.max(localCard.changed, remoteMeta?.changed ?? 0));
          continue;
        }
      }

      const { text, pictureIds } = await exportBoardForSync(id);
      if (!(await uploadMissingPictures(pictureIds))) return false;
      const baseChanged =
        id === liveOpenBoardId
          ? (remoteMeta?.changed ?? lastSyncedMap.get(id))
          : (lastSyncedMap.get(id) ?? remoteMeta?.changed);

      const res = await doFetch(apiUrl(`/api/sync/board/${encodeURIComponent(id)}`), {
        method: 'PUT',
        headers: authHeaders({
          'Content-Type': 'application/json',
          ...(baseChanged !== undefined ? { 'X-Base-Changed': String(baseChanged) } : {})
        }),
        body: text
      });
      if (res.status === 401) {
        handleAuthExpired();
        return false;
      }
      if (res.status === 409) {
        if (id === liveOpenBoardId) {
          lastSyncedMap.set(id, Math.max(localCard.changed, remoteMeta?.changed ?? 0));
          continue;
        }
        let remoteChangedHint: number | undefined;
        try {
          const body = (await res.json()) as { remoteChanged?: unknown };
          if (typeof body.remoteChanged === 'number') remoteChangedHint = body.remoteChanged;
        } catch {}
        const ok = await resolveConflictInPlace(id, localCard, remoteChangedHint);
        if (!ok) return false;
        continue;
      }
      if (res.ok) {
        lastSyncedMap.set(id, readChangedFromJson(text, localCard.changed));
      }
    }

    saveLastSyncedMap();
    initialSyncDone = true;
    lastSyncCell.set(Date.now());
    backoffIndex = 0;
    return true;
  } catch (problem) {
    errorCell.set(problem instanceof Error ? problem.message : String(problem));
    backoffIndex = Math.min(backoffIndex + 1, BACKOFF_MS.length - 1);
    return false;
  } finally {
    syncingCell.set(false);
  }
}

/**
 * Pairs this browser / iPad Home Screen app with the PC desktop server using its 6-digit code.
 * Stores the persistent pairing token in both `localStorage` and `sessionStorage`.
 */
export async function pairWithCode(code: string): Promise<boolean> {
  const digits = code.replace(/[\s-]+/g, '');
  if (!/^\d{6}$/.test(digits)) {
    errorCell.set('Enter the 6-digit code shown on your PC.');
    return false;
  }
  errorCell.set(null);
  try {
    const res = await doFetch(apiUrl('/api/sync/pair'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: digits })
    });
    if (!res.ok) {
      let message = 'Invalid pairing code.';
      try {
        const body = (await res.json()) as { error?: unknown };
        if (typeof body.error === 'string' && body.error.trim()) message = body.error;
      } catch {}
      errorCell.set(message);
      return false;
    }
    const data = (await res.json()) as { ok?: boolean; token?: unknown };
    if (!data?.ok || typeof data.token !== 'string' || !data.token) {
      errorCell.set('Pairing response was missing its token.');
      return false;
    }
    writeSessionToken(data.token);
    authExpiredCell.set(false);
    errorCell.set(null);
    initialSyncDone = false;
    connectedCell.set(true);
    wireLiveSync();
    startLiveEventStream();
    await syncNow();
    scheduleNextPoll();
    return true;
  } catch (problem) {
    errorCell.set(problem instanceof Error ? problem.message : String(problem));
    return false;
  }
}

/**
 * Connects a native iPadOS app or browser to a PC desktop sync server using the full pairing URL
 * (`http://<ip>:<port>/#sync=<token>`).
 */
export async function connectToLanUrl(rawUrl: string): Promise<boolean> {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      errorCell.set('Enter a valid http:// sync link from your PC.');
      return false;
    }
    const { token } = extractSyncTokenFromHash(parsed.hash);
    if (!token) {
      errorCell.set('Pairing link is missing its #sync= token.');
      return false;
    }
    const origin = parsed.origin;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    const res = await doFetch(`${origin}/api/sync/info`, {
      cache: 'no-store',
      signal: controller.signal
    });
    clearTimeout(timer);
    if (!res.ok) {
      errorCell.set('Could not reach PC sync server at that address.');
      return false;
    }
    const data = (await res.json()) as { ok?: boolean; app?: string };
    if (!data?.ok || data.app !== 'math-playground') {
      errorCell.set('That address is not running Math Playground sync.');
      return false;
    }
    writeRemoteOrigin(origin);
    writeSessionToken(token);
    authExpiredCell.set(false);
    errorCell.set(null);
    initialSyncDone = false;
    connectedCell.set(true);
    wireLiveSync();
    startLiveEventStream();
    await syncNow();
    scheduleNextPoll();
    return true;
  } catch (problem) {
    errorCell.set(problem instanceof Error ? problem.message : String(problem));
    return false;
  }
}

/**
 * Probes for a PC LAN sync server on startup (silent no-op on static web hosts),
 * strips any `#sync=<token>` fragment into storage, or auto-starts the
 * desktop server if the user previously turned it on.
 * Returns a teardown function that stops polling and removes listeners.
 */
export async function initLanSync(): Promise<() => void> {
  activeTeardown?.();
  let disposed = false;

  const teardown = () => {
    if (disposed) return;
    disposed = true;
    stopPollTimer();
    stopLiveEventStream();
    stopDesktopLiveListener();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
    if (unlistenTauri) {
      unlistenTauri();
      unlistenTauri = null;
    }
    if (activeTeardown === teardown) {
      activeTeardown = null;
    }
  };
  activeTeardown = teardown;

  const onVisibilityChange = () => {
    if (disposed || !connectedCell.get() || authExpiredCell.get()) return;
    if (isPageVisible()) {
      void syncNow().finally(() => scheduleNextPoll());
    } else {
      stopPollTimer();
    }
  };

  if (isTauriApp() && !customTransport) {
    try {
      const status = await tauriInvoke<{
        running: boolean;
        url: string;
        lan_ip: string;
        port: number;
        token?: string;
        pair_code?: string;
      }>('sync_server_status');
      if (disposed) return teardown;
      serverRunningCell.set(status.running);
      serverUrlCell.set(status.running ? status.url : null);
      pairCodeCell.set(status.pair_code || null);
      if (status.running) {
        await ensureSyncUpdatedListener();
        wireLiveSync();
        await startDesktopLiveListener();
      } else if (localStorage.getItem(SYNC_KEY) === '1') {
        await startSyncServer();
      }
    } catch {
      // Ignore if Tauri command not available yet.
    }
    return teardown;
  }

  if (typeof window !== 'undefined' && window.location.hash) {
    const { token, cleanHash } = extractSyncTokenFromHash(window.location.hash);
    if (token) {
      writeSessionToken(token);
      authExpiredCell.set(false);
      errorCell.set(null);
      try {
        window.history.replaceState(
          null,
          '',
          `${window.location.pathname}${window.location.search}${cleanHash}`
        );
      } catch {}
    }
  }

  loadLastSyncedMap();
  remoteOrigin = readRemoteOrigin();

  if (
    !customTransport &&
    !remoteOrigin &&
    (typeof window === 'undefined' || !/^https?:/i.test(window.location.href))
  ) {
    return teardown;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1200);
    const res = await doFetch(apiUrl('/api/sync/info'), {
      cache: 'no-store',
      signal: controller.signal
    });
    clearTimeout(timer);
    if (!res.ok || disposed) return teardown;
    const data = (await res.json()) as { ok?: boolean; app?: string };
    if (data?.ok && data.app === 'math-playground' && !disposed) {
      connectedCell.set(true);
      wireLiveSync();
      startLiveEventStream();
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', onVisibilityChange);
      }
      await syncNow();
      if (!disposed) scheduleNextPoll();
    }
  } catch {
    // Normal on static hosting (GitHub Pages / Vite dev) — stay silent.
  }

  return teardown;
}
