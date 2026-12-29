import { prefs } from '../theme/prefs.svelte';
import { isTauriApp } from './autosave';
import { ZOOM_MAX } from './camera.svelte';
import { Cell } from './cell';
import { board, keeper } from './current.svelte';
import { boundsOf } from './geometry';
import { newId } from './ids';
import type { News } from './store.svelte';
import { surface } from './surface';
import type { BoardObject, Box, InkObject } from './types';
import { readObject } from './validate';

const COALESCE_MS = 40;
const PREVIEW_THROTTLE_MS = 60;
const PREVIEW_EXPIRE_MS = 1500;
const SSE_RECONNECT_MS = 2000;
const FOLLOW_THROTTLE_MS = 220;
const FOLLOW_FLIGHT_MS = 280;
const FOLLOW_FALLBACK_PAD = 120;

export interface LiveDeltaPayload {
  op: 'patch' | 'name' | 'preview';
  boardId: string;
  sender: string;
  seq?: number;
  changed?: number;
  upsert?: BoardObject[];
  remove?: string[];
  name?: string;
  ink?: InkObject | null;
  view?: Box;
}

export interface LiveSyncHooks {
  isConnected: () => boolean;
  isServerRunning: () => boolean;
  isAuthExpired: () => boolean;
  getToken: () => string | null;
  onAuthExpired: () => void;
  onRemoteBoardChanged: (boardId: string, changed: number) => void;
  onLiveSyncSent?: (boardId: string, changed: number) => void;
  apiUrl?: (path: string) => string;
  fetch?: (input: string, init?: RequestInit) => Promise<Response>;
  invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

const CLIENT_ID = newId();
const connectedCell = new Cell(false);
const lastEventAtCell = new Cell<number | null>(null);

export const liveSync = {
  /** True when live delta streaming is active (SSE open on iPad or LAN server running on PC). */
  get connected(): boolean {
    return connectedCell.get();
  },
  get lastEventAt(): number | null {
    return lastEventAtCell.get();
  },
  get clientId(): string {
    return CLIENT_ID;
  }
};

let hooks: LiveSyncHooks | null = null;
let stopBoardWatch: (() => void) | null = null;
let unlistenTauriLive: (() => void) | null = null;
let eventSource: EventSource | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
let lastSeq = 0;
let lastEpoch: string | null = null;
let sseStopped = true;

// Outgoing batching state
let coalesceTimer: ReturnType<typeof setTimeout> | undefined;
let pendingBoardId: string | null = null;
const pendingUpsert = new Map<string, BoardObject>();
const pendingRemove = new Set<string>();
let pendingName: string | undefined;

// Preview throttling & expiry
let lastPreviewSentAt = 0;
let lastFollowAt = 0;
let queuedPreview: InkObject | null | undefined;
let previewTimer: ReturnType<typeof setTimeout> | undefined;
const previewExpiryTimers = new Map<string, ReturnType<typeof setTimeout>>();

async function defaultInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

function sendJson(boardId: string, payload: LiveDeltaPayload): void {
  if (!hooks) return;
  const body = JSON.stringify(payload);
  if (isTauriApp() && hooks.isServerRunning()) {
    const invokeFn = hooks.invoke ?? defaultInvoke;
    void invokeFn('sync_live_broadcast', { payload: body }).catch(() => {
      // Non-fatal: periodic disk/LAN sync remains authoritative.
    });
    return;
  }
  if (!hooks.isConnected() || hooks.isAuthExpired()) return;
  const token = hooks.getToken();
  const fetchFn = hooks.fetch ?? fetch;
  const path = `/api/sync/live/${encodeURIComponent(boardId)}`;
  const url = hooks.apiUrl ? hooks.apiUrl(path) : `.${path}`;
  void fetchFn(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { 'X-Sync-Token': token } : {})
    },
    body
  })
    .then((res) => {
      if (res.status === 401) {
        hooks?.onAuthExpired();
      } else if (res.ok && payload.op !== 'preview') {
        hooks?.onLiveSyncSent?.(boardId, payload.changed ?? Date.now());
      }
    })
    .catch(() => {
      // Transient LAN hiccup — Sync v2 catches up automatically.
    });
}

function clearPending(): void {
  clearTimeout(coalesceTimer);
  coalesceTimer = undefined;
  pendingBoardId = null;
  pendingUpsert.clear();
  pendingRemove.clear();
  pendingName = undefined;
}

function currentView(): Box | undefined {
  if (board.camera.screen.w <= 1 || board.camera.screen.h <= 1) return undefined;
  const v = board.camera.view;
  if (
    !Number.isFinite(v.x) ||
    !Number.isFinite(v.y) ||
    !Number.isFinite(v.w) ||
    !Number.isFinite(v.h) ||
    v.w <= 0 ||
    v.h <= 0
  ) {
    return undefined;
  }
  return { x: v.x, y: v.y, w: v.w, h: v.h };
}

function validBox(raw: unknown): Box | null {
  if (!raw || typeof raw !== 'object') return null;
  const b = raw as Partial<Box>;
  if (
    typeof b.x !== 'number' ||
    typeof b.y !== 'number' ||
    typeof b.w !== 'number' ||
    typeof b.h !== 'number' ||
    !Number.isFinite(b.x) ||
    !Number.isFinite(b.y) ||
    !Number.isFinite(b.w) ||
    !Number.isFinite(b.h) ||
    b.w <= 0 ||
    b.h <= 0
  ) {
    return null;
  }
  return { x: b.x, y: b.y, w: b.w, h: b.h };
}

function followRemoteView(
  view: unknown,
  fallbackObjects: readonly BoardObject[] | undefined,
  force: boolean
): void {
  if (!prefs.syncFollowCamera || board.busy) return;
  if (board.camera.screen.w <= 1 || board.camera.screen.h <= 1) return;

  const sentView = validBox(view);
  let targetBox: Box | null = sentView;
  if (!targetBox && fallbackObjects && fallbackObjects.length > 0) {
    const raw = boundsOf(fallbackObjects.filter((o) => o && o.type !== 'thread'));
    if (raw) {
      targetBox = {
        x: raw.x - FOLLOW_FALLBACK_PAD,
        y: raw.y - FOLLOW_FALLBACK_PAD,
        w: raw.w + FOLLOW_FALLBACK_PAD * 2,
        h: raw.h + FOLLOW_FALLBACK_PAD * 2
      };
    }
  }
  if (!targetBox) return;

  const target = board.camera.framing(
    targetBox,
    sentView ? ZOOM_MAX : 1.5,
    sentView ? { top: 0, right: 0, bottom: 0, left: 0 } : board.camera.room
  );
  const cur = board.camera.now;
  const curView = board.camera.view;
  const dx = Math.abs(
    curView.x + curView.w / 2 - (targetBox.x + targetBox.w / 2)
  ) * target.z;
  const dy = Math.abs(
    curView.y + curView.h / 2 - (targetBox.y + targetBox.h / 2)
  ) * target.z;
  const zr = Math.abs(target.z / cur.z - 1);
  if (dx < 18 && dy < 18 && zr < 0.04) return;

  const now = performance.now();
  if (!force && now - lastFollowAt < FOLLOW_THROTTLE_MS) return;
  lastFollowAt = now;
  board.camera.fly(target, FOLLOW_FLIGHT_MS);
}

function flushOutgoing(): void {
  clearTimeout(coalesceTimer);
  coalesceTimer = undefined;
  const boardId = pendingBoardId;
  if (!boardId) return;

  const upsert = [...pendingUpsert.values()];
  const remove = [...pendingRemove];
  const name = pendingName;
  pendingBoardId = null;
  pendingUpsert.clear();
  pendingRemove.clear();
  pendingName = undefined;

  const changed = (board.id === boardId ? board.file().changed : 0) || Date.now();
  const view = currentView();
  if (upsert.length > 0 || remove.length > 0) {
    sendJson(boardId, {
      op: 'patch',
      boardId,
      sender: CLIENT_ID,
      changed,
      ...(upsert.length > 0 ? { upsert } : {}),
      ...(remove.length > 0 ? { remove } : {}),
      ...(name !== undefined ? { name } : {}),
      ...(view ? { view } : {})
    });
    return;
  }
  if (name !== undefined) {
    sendJson(boardId, {
      op: 'name',
      boardId,
      sender: CLIENT_ID,
      changed,
      name
    });
  }
}

function scheduleFlush(): void {
  if (coalesceTimer !== undefined) return;
  coalesceTimer = setTimeout(flushOutgoing, COALESCE_MS);
}

function isLiveActive(): boolean {
  if (!hooks) return false;
  if (isTauriApp()) return hooks.isServerRunning();
  return hooks.isConnected() && !hooks.isAuthExpired();
}

function handleBoardNews(news: News): void {
  if (!isLiveActive() || board.applyingRemote || !board.loaded || keeper.sandbox) return;
  if (news.k === 'open') {
    clearPending();
    return;
  }
  if (news.k === 'name') {
    if (pendingBoardId && pendingBoardId !== board.id) flushOutgoing();
    pendingBoardId = board.id;
    pendingName = board.name;
    scheduleFlush();
    return;
  }
  if (news.k !== 'changes') return;

  if (pendingBoardId && pendingBoardId !== board.id) flushOutgoing();
  pendingBoardId = board.id;
  for (const { id, after } of news.changes) {
    if (after) {
      pendingRemove.delete(id);
      pendingUpsert.set(id, after);
    } else {
      pendingUpsert.delete(id);
      pendingRemove.add(id);
    }
  }
  if (pendingUpsert.size > 0 || pendingRemove.size > 0 || pendingName !== undefined) {
    scheduleFlush();
  }
}

function ensureBoardWatch(): void {
  if (stopBoardWatch) return;
  stopBoardWatch = board.watch(handleBoardNews);
}

function clearPreviewExpiry(sender: string): void {
  const prev = previewExpiryTimers.get(sender);
  if (prev !== undefined) {
    clearTimeout(prev);
    previewExpiryTimers.delete(sender);
  }
}

function setRemotePreview(sender: string, ink: InkObject | null): void {
  clearPreviewExpiry(sender);
  surface()?.setRemoteLive(sender, ink);
  if (ink) {
    const timer = setTimeout(() => {
      previewExpiryTimers.delete(sender);
      surface()?.setRemoteLive(sender, null);
    }, PREVIEW_EXPIRE_MS);
    previewExpiryTimers.set(sender, timer);
  }
}

/** Broadcasts an in-progress ink stroke preview (~60 ms throttle; immediate on clear). */
export function emitLivePreview(ink: InkObject | null): void {
  if (!isLiveActive() || !board.loaded || keeper.sandbox) return;
  if (ink === null) {
    clearTimeout(previewTimer);
    previewTimer = undefined;
    queuedPreview = undefined;
    lastPreviewSentAt = 0;
    sendJson(board.id, {
      op: 'preview',
      boardId: board.id,
      sender: CLIENT_ID,
      ink: null
    });
    return;
  }
  const now = performance.now();
  if (now - lastPreviewSentAt >= PREVIEW_THROTTLE_MS) {
    lastPreviewSentAt = now;
    queuedPreview = undefined;
    const view = currentView();
    sendJson(board.id, {
      op: 'preview',
      boardId: board.id,
      sender: CLIENT_ID,
      ink,
      ...(view ? { view } : {})
    });
    return;
  }
  queuedPreview = ink;
  if (previewTimer === undefined) {
    const wait = Math.max(10, PREVIEW_THROTTLE_MS - (now - lastPreviewSentAt));
    previewTimer = setTimeout(() => {
      previewTimer = undefined;
      const next = queuedPreview;
      queuedPreview = undefined;
      if (next !== undefined) emitLivePreview(next);
    }, wait);
  }
}

/** Applies a live delta event received from SSE or Tauri IPC. */
export function handleIncomingLiveDelta(raw: unknown): void {
  if (!raw || typeof raw !== 'object') return;
  const delta = raw as Partial<LiveDeltaPayload>;
  if (typeof delta.seq === 'number' && Number.isFinite(delta.seq) && delta.seq > lastSeq) {
    lastSeq = delta.seq;
  }
  if (typeof delta.sender !== 'string' || delta.sender === CLIENT_ID) return;
  if (typeof delta.boardId !== 'string') return;
  if (delta.boardId !== board.id) return;

  lastEventAtCell.set(Date.now());

  if (delta.op === 'preview') {
    if (delta.ink === null || delta.ink === undefined) {
      setRemotePreview(delta.sender, null);
      return;
    }
    const valid = readObject({ ...(delta.ink as unknown as Record<string, unknown>), id: 'preview1', idea: null, born: 0 });
    if (valid && valid.type === 'ink') {
      setRemotePreview(delta.sender, { ...valid, id: '' });
      followRemoteView(delta.view, [valid], false);
    }
    return;
  }

  if (delta.op === 'patch' || delta.op === 'name') {
    setRemotePreview(delta.sender, null);
    const applied = board.applyRemoteDelta({
      upsert: delta.upsert,
      remove: delta.remove,
      name: delta.name,
      changed: delta.changed
    });
    if (applied) {
      const changed =
        typeof delta.changed === 'number' && Number.isFinite(delta.changed)
          ? delta.changed
          : Date.now();
      hooks?.onRemoteBoardChanged(delta.boardId, changed);
      if (delta.op === 'patch') {
        followRemoteView(delta.view, delta.upsert, true);
      }
    }
  }
}

/** Configures hooks used by live sync (called once from `sync.ts`). */
export function configureLiveSync(nextHooks: LiveSyncHooks): void {
  hooks = nextHooks;
  ensureBoardWatch();
}

/** Starts listening for incoming iPad live deltas inside the desktop Tauri app. */
export async function startDesktopLiveListener(): Promise<void> {
  ensureBoardWatch();
  connectedCell.set(true);
  if (unlistenTauriLive || !isTauriApp()) return;
  try {
    const { listen } = await import('@tauri-apps/api/event');
    unlistenTauriLive = await listen<unknown>('sync-live-delta', (event) => {
      handleIncomingLiveDelta(event.payload);
    });
  } catch {
    // Running in non-Tauri environment or listener unavailable.
  }
}

/** Stops the desktop live delta listener. */
export function stopDesktopLiveListener(): void {
  connectedCell.set(false);
  if (unlistenTauriLive) {
    unlistenTauriLive();
    unlistenTauriLive = null;
  }
  clearAllPreviews();
}

function clearAllPreviews(): void {
  for (const [sender, timer] of previewExpiryTimers) {
    clearTimeout(timer);
    surface()?.setRemoteLive(sender, null);
  }
  previewExpiryTimers.clear();
}

function openEventStream(): void {
  if (sseStopped || !hooks || typeof EventSource === 'undefined') return;
  if (hooks.isAuthExpired() || !hooks.isConnected()) return;
  const token = hooks.getToken();
  if (!token) return;

  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }

  const path = `/api/sync/events?token=${encodeURIComponent(token)}&since=${lastSeq}`;
  const url = hooks.apiUrl ? hooks.apiUrl(path) : `.${path}`;
  const es = new EventSource(url);
  eventSource = es;

  es.onopen = () => {
    connectedCell.set(true);
  };
  es.addEventListener('hello', (ev) => {
    try {
      const data = JSON.parse((ev as MessageEvent<string>).data) as { epoch?: unknown; seq?: unknown };
      if (typeof data.epoch === 'string') {
        if (lastEpoch !== null && data.epoch !== lastEpoch) {
          lastSeq = typeof data.seq === 'number' && Number.isFinite(data.seq) ? data.seq : 0;
        }
        lastEpoch = data.epoch;
      }
    } catch {
      // Ignore malformed hello frame.
    }
  });
  es.addEventListener('delta', (ev) => {
    const msg = ev as MessageEvent<string>;
    if (msg.lastEventId) {
      const parsedId = Number(msg.lastEventId);
      if (Number.isFinite(parsedId) && parsedId > lastSeq) lastSeq = parsedId;
    }
    try {
      handleIncomingLiveDelta(JSON.parse(msg.data));
    } catch {
      // Ignore malformed SSE frame.
    }
  });
  es.onerror = () => {
    if (eventSource === es) {
      es.close();
      eventSource = null;
    }
    connectedCell.set(false);
    if (sseStopped || hooks?.isAuthExpired()) return;
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(openEventStream, SSE_RECONNECT_MS);
  };
}

/** Opens the SSE live delta stream on paired web/iPad clients. */
export function startLiveEventStream(): void {
  ensureBoardWatch();
  sseStopped = false;
  clearTimeout(reconnectTimer);
  openEventStream();
}

/** Closes the SSE live delta stream and stops reconnect attempts. */
export function stopLiveEventStream(): void {
  sseStopped = true;
  clearTimeout(reconnectTimer);
  reconnectTimer = undefined;
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
  connectedCell.set(false);
  clearPending();
  clearAllPreviews();
}

/** Flushes pending outgoing live deltas immediately (for tests). */
export function flushLiveSyncForTest(): void {
  flushOutgoing();
}

/** Forces liveSync.connected state directly (for unit tests). */
export function setLiveConnectedForTest(value: boolean): void {
  connectedCell.set(value);
}

/** Resets live sync state (for tests). */
export function resetLiveSyncForTest(): void {
  stopLiveEventStream();
  stopDesktopLiveListener();
  stopBoardWatch?.();
  stopBoardWatch = null;
  clearTimeout(previewTimer);
  previewTimer = undefined;
  queuedPreview = undefined;
  lastPreviewSentAt = 0;
  lastFollowAt = 0;
  lastSeq = 0;
  lastEpoch = null;
  lastEventAtCell.set(null);
  hooks = null;
}
