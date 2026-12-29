import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryVault } from '../../../src/lib/board/vault';
import type { BoardFile } from '../../../src/lib/board/types';
import { writeFile } from '../../../src/lib/board/persist';
import { getTombstone, putTombstone } from '../../../src/lib/board/tombstones';

const mockState = vi.hoisted(() => ({
  vault: null as unknown as MemoryVault,
  board: {
    id: 'other-open',
    loaded: false,
    name: 'Other',
    finish: vi.fn(),
    file: vi.fn(),
    watch: vi.fn(),
    log: { steps: [] as unknown[] }
  },
  keeper: {
    drop: vi.fn(),
    tell: vi.fn(),
    flush: vi.fn(async () => true)
  },
  openBoard: vi.fn(async (_id: string) => {}),
  newBoard: vi.fn(async () => 'fresh-id'),
  removeBoardFromDisk: vi.fn(async (_id: string, _deletedAt?: number) => {})
}));

vi.mock('../../../src/lib/board/current.svelte', () => ({
  get vault() {
    return mockState.vault;
  },
  get board() {
    return mockState.board;
  },
  get keeper() {
    return mockState.keeper;
  },
  openBoard: (id: string) => mockState.openBoard(id),
  newBoard: () => mockState.newBoard()
}));

vi.mock('../../../src/lib/board/autosave', () => ({
  isTauriApp: () => false,
  syncDiskToLocal: vi.fn(async () => {}),
  removeBoardFromDisk: (id: string, deletedAt?: number) =>
    mockState.removeBoardFromDisk(id, deletedAt)
}));

import { listBoards } from '../../../src/lib/board/library';
import { setLiveConnectedForTest } from '../../../src/lib/board/live-sync';
import {
  configureSyncSessionForTest,
  extractSyncTokenFromHash,
  initLanSync,
  lanSync,
  pairWithCode,
  planSyncDiff,
  resetLanSyncForTest,
  resolveConflict,
  setSyncTransport,
  SKEW_MS,
  SYNC_TOKEN_STORAGE_KEY,
  syncNow,
  type SyncConflict,
  type SyncTransport
} from '../../../src/lib/board/sync';

interface ServerBoard {
  id: string;
  name: string;
  changed: number;
  raw: string;
}

class MockSyncServer {
  boards = new Map<string, ServerBoard>();
  tombstones = new Map<string, { id: string; deletedAt: number; origin?: string }>();
  token = 'test-secret-token-64hex';
  requests: Array<{ method: string; url: string; headers: Headers }> = [];
  forceStatusOnce: number | null = null;
  force409OnPut = false;

  putBoard(id: string, name: string, changed: number, made = 1000): void {
    const raw = JSON.stringify({
      format: 'math-playground/board',
      v: 1,
      id,
      name,
      made,
      changed,
      camera: { x: 0, y: 0, z: 1 },
      pictures: {},
      objects: [],
      steps: []
    });
    this.boards.set(id, { id, name, changed, raw });
    this.tombstones.delete(id);
  }

  deleteBoard(id: string, deletedAt: number, origin = 'pc'): void {
    this.boards.delete(id);
    this.tombstones.set(id, { id, deletedAt, origin });
  }

  createTransport(storage = new Map<string, string>(), onConflict?: (c: SyncConflict) => void): SyncTransport {
    return {
      fetch: async (input: string, init?: RequestInit) => {
        const method = (init?.method ?? 'GET').toUpperCase();
        const headers = new Headers(init?.headers);
        this.requests.push({ method, url: input, headers });

        if (this.forceStatusOnce !== null) {
          const code = this.forceStatusOnce;
          this.forceStatusOnce = null;
          return new Response(JSON.stringify({ error: 'forced' }), { status: code });
        }

        if (input === './api/sync/info') {
          return new Response(
            JSON.stringify({ ok: true, app: 'math-playground', version: '1.0.0', authRequired: true }),
            { status: 200 }
          );
        }

        const provided = headers.get('X-Sync-Token') ?? '';
        if (provided !== this.token) {
          return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 });
        }

        if (input === './api/sync/boards' && method === 'GET') {
          return new Response(
            JSON.stringify({
              boards: [...this.boards.values()].map(({ id, name, changed }) => ({ id, name, changed })),
              tombstones: [...this.tombstones.values()]
            }),
            { status: 200 }
          );
        }

        if (input.startsWith('./api/sync/board/')) {
          const id = decodeURIComponent(input.slice('./api/sync/board/'.length));
          if (method === 'GET') {
            const b = this.boards.get(id);
            if (!b) return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
            return new Response(b.raw, { status: 200 });
          }

          if (method === 'PUT') {
            const text = String(init?.body ?? '');
            const parsed = JSON.parse(text) as { name?: string; changed?: number };
            const incomingChanged = typeof parsed.changed === 'number' ? parsed.changed : Date.now();
            const existing = this.boards.get(id);
            const baseHeader = headers.get('X-Base-Changed');

            if (this.force409OnPut && existing) {
              this.force409OnPut = false;
              return new Response(
                JSON.stringify({
                  error: 'conflict',
                  remoteChanged: existing.changed,
                  remoteName: existing.name
                }),
                { status: 409 }
              );
            }

            if (baseHeader !== null && existing) {
              const base = Number(baseHeader);
              if (
                Math.abs(existing.changed - base) > SKEW_MS &&
                Math.abs(existing.changed - incomingChanged) > 0
              ) {
                return new Response(
                  JSON.stringify({
                    error: 'conflict',
                    remoteChanged: existing.changed,
                    remoteName: existing.name
                  }),
                  { status: 409 }
                );
              }
            }

            this.boards.set(id, {
              id,
              name: parsed.name ?? 'Untitled',
              changed: incomingChanged,
              raw: text
            });
            const tomb = this.tombstones.get(id);
            if (tomb && incomingChanged > tomb.deletedAt) this.tombstones.delete(id);
            return new Response(JSON.stringify({ ok: true, id, changed: incomingChanged }), {
              status: 200
            });
          }

          if (method === 'DELETE') {
            const deletedAt = Number(headers.get('X-Deleted-At')) || Date.now();
            this.boards.delete(id);
            this.tombstones.set(id, { id, deletedAt, origin: 'sync' });
            return new Response(JSON.stringify({ ok: true }), { status: 200 });
          }
        }

        return new Response('not found', { status: 404 });
      },
      readStorage: (key) => storage.get(key) ?? null,
      writeStorage: (key, value) => {
        storage.set(key, value);
      },
      removeStorage: (key) => {
        storage.delete(key);
      },
      onConflict
    };
  }
}

function makeBoardFile(overrides: Partial<BoardFile> = {}): BoardFile {
  return {
    v: 1,
    id: 'local-1',
    name: 'Local Board',
    made: 1000,
    changed: 2000,
    camera: { x: 0, y: 0, z: 1 },
    objects: [],
    ...overrides
  };
}

describe('planSyncDiff matrix', () => {
  it('pulls missing or newer remote boards and pushes missing or newer local boards with skew tolerance', () => {
    const local = [
      { id: 'only-local', name: 'L', changed: 1000 },
      { id: 'local-newer', name: 'LN', changed: 5000 },
      { id: 'remote-newer', name: 'RN', changed: 1000 },
      { id: 'same', name: 'S', changed: 2000 }
    ];
    const remote = [
      { id: 'only-remote', name: 'R', changed: 1000 },
      { id: 'local-newer', name: 'LN', changed: 2000 },
      { id: 'remote-newer', name: 'RN', changed: 4500 },
      { id: 'same', name: 'S', changed: 2000 + SKEW_MS / 2 }
    ];

    const diff = planSyncDiff(local, remote);
    expect(diff.pull.sort()).toEqual(['only-remote', 'remote-newer']);
    expect(diff.push.sort()).toEqual(['local-newer', 'only-local']);
    expect(diff.deleteLocal).toEqual([]);
    expect(diff.deleteRemote).toEqual([]);
    expect(diff.conflicts).toEqual([]);
  });

  it('propagates tombstones and lets newer edits beat older tombstones', () => {
    const local = [
      { id: 'del-local', name: 'DL', changed: 4000 },
      { id: 'local-resurrect', name: 'LR', changed: 6000 }
    ];
    const remote = [
      { id: 'del-remote', name: 'DR', changed: 4000 },
      { id: 'remote-resurrect', name: 'RR', changed: 6000 }
    ];
    const localTombs = [
      { id: 'del-remote', deletedAt: 4050, origin: 'ipad' },
      { id: 'remote-resurrect', deletedAt: 5000, origin: 'ipad' }
    ];
    const remoteTombs = [
      { id: 'del-local', deletedAt: 4050, origin: 'pc' },
      { id: 'local-resurrect', deletedAt: 5000, origin: 'pc' }
    ];

    const diff = planSyncDiff(local, remote, localTombs, remoteTombs);
    expect(diff.deleteLocal).toEqual([{ id: 'del-local', deletedAt: 4050, origin: 'pc' }]);
    expect(diff.deleteRemote).toEqual([{ id: 'del-remote', deletedAt: 4050, origin: 'ipad' }]);
    expect(diff.push).toEqual(['local-resurrect']);
    expect(diff.pull).toEqual(['remote-resurrect']);
  });

  it('detects both-changed conflicts using lastSyncedMap', () => {
    const local = [
      { id: 'both', name: 'B', changed: 3000 },
      { id: 'only-l', name: 'L', changed: 3000 },
      { id: 'only-r', name: 'R', changed: 2050 }
    ];
    const remote = [
      { id: 'both', name: 'B', changed: 3500 },
      { id: 'only-l', name: 'L', changed: 2050 },
      { id: 'only-r', name: 'R', changed: 3500 }
    ];
    const lastSynced = new Map([
      ['both', 2000],
      ['only-l', 2000],
      ['only-r', 2000]
    ]);

    const diff = planSyncDiff(local, remote, [], [], lastSynced);
    expect(diff.conflicts).toEqual(['both']);
    expect(diff.push).toEqual(['only-l']);
    expect(diff.pull).toEqual(['only-r']);
  });
});

describe('extractSyncTokenFromHash', () => {
  it('strips #sync=<token> and preserves other hash segments', () => {
    expect(extractSyncTokenFromHash('#sync=abc123')).toEqual({
      token: 'abc123',
      cleanHash: ''
    });
    expect(extractSyncTokenFromHash('#board=x&sync=tok%2B1&view=grid')).toEqual({
      token: 'tok+1',
      cleanHash: '#board=x&view=grid'
    });
    expect(extractSyncTokenFromHash('#board=x')).toEqual({
      token: null,
      cleanHash: '#board=x'
    });
    expect(extractSyncTokenFromHash('')).toEqual({
      token: null,
      cleanHash: ''
    });
  });
});

describe('Sync v2 round-trip integration', () => {
  beforeEach(() => {
    resetLanSyncForTest();
    mockState.vault = new MemoryVault();
    mockState.board.id = 'other-open';
    mockState.board.loaded = false;
    mockState.board.finish.mockClear();
    mockState.board.file.mockReset();
    mockState.board.log = { steps: [] };
    mockState.keeper.drop.mockClear();
    mockState.keeper.tell.mockClear();
    mockState.keeper.flush.mockClear();
    mockState.openBoard.mockClear();
    mockState.newBoard.mockClear();
    mockState.removeBoardFromDisk.mockClear();
  });

  it('pulls updated remote board in place with zero duplicates', async () => {
    const server = new MockSyncServer();
    const storage = new Map<string, string>();
    const now = Date.now();
    await writeFile(
      mockState.vault,
      makeBoardFile({ id: 'b1', name: 'Calculus v1', changed: now - 5000 }),
      'Init'
    );
    server.putBoard('b1', 'Calculus v2', now - 1000);

    setSyncTransport(server.createTransport(storage));
    configureSyncSessionForTest({ connected: true, token: server.token });

    expect(await syncNow()).toBe(true);
    const cards = await listBoards();
    expect(cards).toHaveLength(1);
    expect(cards[0].id).toBe('b1');
    expect(cards[0].name).toBe('Calculus v2');
    expect(lanSync.status).toBe('synced');
  });

  it('pushes local edits with X-Sync-Token and X-Base-Changed', async () => {
    const server = new MockSyncServer();
    const storage = new Map<string, string>();
    const now = Date.now();
    await writeFile(
      mockState.vault,
      makeBoardFile({ id: 'b2', name: 'Local Edit', changed: now - 1000 }),
      'Init'
    );
    server.putBoard('b2', 'Old Remote', now - 5000);

    setSyncTransport(server.createTransport(storage));
    configureSyncSessionForTest({
      connected: true,
      token: server.token,
      lastSynced: { b2: now - 5000 }
    });

    expect(await syncNow()).toBe(true);
    expect(server.boards.get('b2')?.name).toBe('Local Edit');
    const putReq = server.requests.find((r) => r.method === 'PUT' && r.url === './api/sync/board/b2');
    expect(putReq).toBeDefined();
    expect(putReq?.headers.get('X-Sync-Token')).toBe(server.token);
    expect(putReq?.headers.get('X-Base-Changed')).toBe(String(now - 5000));
  });

  it('propagates remote and local tombstones without resurrecting deleted boards', async () => {
    const server = new MockSyncServer();
    const storage = new Map<string, string>();
    const now = Date.now();

    // Remote deleted 'gone-remote', local deleted 'gone-local'.
    await writeFile(
      mockState.vault,
      makeBoardFile({ id: 'gone-remote', name: 'Gone Remote', changed: now - 5000 }),
      'Init'
    );
    server.deleteBoard('gone-remote', now - 2000, 'pc');

    server.putBoard('gone-local', 'Gone Local', now - 5000);
    await putTombstone(mockState.vault, 'gone-local', now - 2000, 'ipad');

    setSyncTransport(server.createTransport(storage));
    configureSyncSessionForTest({ connected: true, token: server.token });

    expect(await syncNow()).toBe(true);
    expect(await listBoards()).toHaveLength(0);
    expect(await getTombstone(mockState.vault, 'gone-remote')).not.toBeNull();
    expect(server.boards.has('gone-local')).toBe(false);
    expect(server.tombstones.has('gone-local')).toBe(true);

    // Second poll keeps both deleted.
    expect(await syncNow()).toBe(true);
    expect(await listBoards()).toHaveLength(0);
    expect(server.boards.size).toBe(0);
  });

  it('resolves 409 conflict in place via last-write-wins with zero duplicate conflict copies', async () => {
    const now = Date.now();

    // Case 1: local is newer -> local wins in place on both PC and iPad (still 1 board)
    {
      resetLanSyncForTest();
      mockState.vault = new MemoryVault();
      const server = new MockSyncServer();
      const storage = new Map<string, string>();
      const seenConflicts: SyncConflict[] = [];

      await writeFile(
        mockState.vault,
        makeBoardFile({ id: 'c1', name: 'iPad Version', changed: now - 1000 }),
        'Init'
      );
      server.putBoard('c1', 'PC Version', now - 2000);
      server.force409OnPut = true;

      setSyncTransport(server.createTransport(storage, (c) => seenConflicts.push(c)));
      configureSyncSessionForTest({
        connected: true,
        token: server.token,
        lastSynced: { c1: now - 2000 }
      });

      expect(await syncNow()).toBe(true);
      expect(seenConflicts).toHaveLength(0);
      expect(lanSync.conflicts).toHaveLength(0);
      const cards = await listBoards();
      expect(cards).toHaveLength(1);
      expect(cards[0].id).toBe('c1');
      expect(cards[0].name).toBe('iPad Version');
      expect(server.boards.get('c1')?.name).toBe('iPad Version');
    }

    // Case 2: remote is newer -> remote wins in place on local (still 1 board)
    {
      resetLanSyncForTest();
      mockState.vault = new MemoryVault();
      const server = new MockSyncServer();
      const storage = new Map<string, string>();
      const seenConflicts: SyncConflict[] = [];

      await writeFile(
        mockState.vault,
        makeBoardFile({ id: 'c1', name: 'Older iPad', changed: now - 3000 }),
        'Init'
      );
      server.putBoard('c1', 'Newer PC', now - 1000);
      server.force409OnPut = true;

      setSyncTransport(server.createTransport(storage, (c) => seenConflicts.push(c)));
      configureSyncSessionForTest({
        connected: true,
        token: server.token,
        lastSynced: { c1: now - 4000 }
      });

      expect(await syncNow()).toBe(true);
      expect(seenConflicts).toHaveLength(0);
      expect(lanSync.conflicts).toHaveLength(0);
      const cards = await listBoards();
      expect(cards).toHaveLength(1);
      expect(cards[0].id).toBe('c1');
      expect(cards[0].name).toBe('Newer PC');
    }
  });

  it('pairWithCode exchanges a valid 6-digit PIN for the persistent token and rejects bad codes', async () => {
    const server = new MockSyncServer();
    const storage = new Map<string, string>();
    const inner = server.createTransport(storage);

    setSyncTransport({
      ...inner,
      fetch: async (input, init) => {
        if (input === './api/sync/pair') {
          const body = JSON.parse(String(init?.body ?? '{}')) as { code?: string };
          if (body.code === '482917') {
            return new Response(JSON.stringify({ ok: true, token: server.token }), { status: 200 });
          }
          return new Response(JSON.stringify({ error: 'Invalid pairing code.' }), { status: 401 });
        }
        return inner.fetch(input, init);
      }
    });

    expect(await pairWithCode('000 000')).toBe(false);
    expect(lanSync.error).toContain('Invalid pairing code');
    expect(storage.get(SYNC_TOKEN_STORAGE_KEY)).toBeUndefined();

    expect(await pairWithCode('482 917')).toBe(true);
    expect(storage.get(SYNC_TOKEN_STORAGE_KEY)).toBe(server.token);
    expect(lanSync.connected).toBe(true);
    expect(lanSync.authExpired).toBe(false);
  });

  it('sets authExpired on 401 and stops retrying', async () => {
    const server = new MockSyncServer();
    const storage = new Map<string, string>();
    setSyncTransport(server.createTransport(storage));
    configureSyncSessionForTest({ connected: true, token: 'wrong-token' });

    expect(await syncNow()).toBe(false);
    expect(lanSync.authExpired).toBe(true);
    expect(lanSync.status).toBe('auth-expired');
    expect(lanSync.error).toContain('rescan the QR code');

    const countAfter401 = server.requests.length;
    expect(await syncNow()).toBe(false);
    expect(server.requests.length).toBe(countAfter401);
  });

  it('initLanSync extracts #sync=<token>, strips fragment with replaceState, and persists token', async () => {
    const server = new MockSyncServer();
    const storage = new Map<string, string>();
    const replaceState = vi.fn();

    const originalWindow = globalThis.window;
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        location: {
          href: `http://192.168.1.10:8080/?tab=1#board=abc&sync=${server.token}`,
          pathname: '/',
          search: '?tab=1',
          hash: `#board=abc&sync=${server.token}`
        },
        history: { replaceState }
      }
    });

    try {
      setSyncTransport(server.createTransport(storage));
      const teardown = await initLanSync();
      expect(storage.get(SYNC_TOKEN_STORAGE_KEY)).toBe(server.token);
      expect(replaceState).toHaveBeenCalledWith(null, '', '/?tab=1#board=abc');
      expect(lanSync.connected).toBe(true);
      teardown();
    } finally {
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: originalWindow
      });
    }
  });

  it('skips false conflicts on the open board while live sync is connected after initial sync', async () => {
    const server = new MockSyncServer();
    const storage = new Map<string, string>();
    const onConflict = vi.fn();

    await writeFile(
      mockState.vault,
      makeBoardFile({ id: 'live-open', name: 'Notes', changed: 3000 }),
      'Local edit',
      []
    );
    server.putBoard('live-open', 'Notes', 4000);

    const prevId = mockState.board.id;
    const prevLoaded = mockState.board.loaded;
    mockState.board.id = 'live-open';
    mockState.board.loaded = true;
    try {
      setSyncTransport(server.createTransport(storage, onConflict));
      configureSyncSessionForTest({
        connected: true,
        token: server.token,
        initialSyncDone: true,
        lastSynced: { 'live-open': 1000 }
      });
      setLiveConnectedForTest(true);

      const ok = await syncNow();
      expect(ok).toBe(true);
      expect(onConflict).not.toHaveBeenCalled();
      expect(lanSync.conflicts).toHaveLength(0);
      const cards = await listBoards();
      expect(cards).toHaveLength(1);
    } finally {
      setLiveConnectedForTest(false);
      mockState.board.id = prevId;
      mockState.board.loaded = prevLoaded;
    }
  });

  it('persists pairing token in localStorage fallback for standalone iPad PWA reloads', async () => {
    const server = new MockSyncServer();
    const localMap = new Map<string, string>();
    const sessionMap = new Map<string, string>();
    const origLocal = globalThis.localStorage;
    const origSession = globalThis.sessionStorage;

    const makeStorage = (m: Map<string, string>): Storage => ({
      get length() {
        return m.size;
      },
      clear: () => m.clear(),
      getItem: (k: string) => m.get(k) ?? null,
      key: (i: number) => [...m.keys()][i] ?? null,
      removeItem: (k: string) => {
        m.delete(k);
      },
      setItem: (k: string, v: string) => {
        m.set(k, v);
      }
    });

    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: makeStorage(localMap)
    });
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      value: makeStorage(sessionMap)
    });

    try {
      setSyncTransport({ fetch: server.createTransport().fetch });
      configureSyncSessionForTest({ connected: true, token: server.token });
      expect(sessionMap.get(SYNC_TOKEN_STORAGE_KEY)).toBe(server.token);
      expect(localMap.get(SYNC_TOKEN_STORAGE_KEY)).toBe(server.token);

      // Simulate fresh standalone PWA launch (sessionStorage wiped, localStorage kept).
      sessionMap.clear();
      resetLanSyncForTest();
      setSyncTransport({ fetch: server.createTransport().fetch });
      configureSyncSessionForTest({ connected: true });
      expect(await syncNow()).toBe(true);
    } finally {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: origLocal
      });
      Object.defineProperty(globalThis, 'sessionStorage', {
        configurable: true,
        value: origSession
      });
    }
  });

  it('syncs pictures out-of-band via /api/sync/picture/<hash> with HEAD dedup and ref placeholders', async () => {
    const hash = '0123456789abcdef0123456789abcdef';
    const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
    const serverPics = new Map<string, { type: string; bytes: Uint8Array }>();
    const serverBoards = new Map<string, string>();
    const calls: string[] = [];

    const picKey = `picture/${hash}`;
    await mockState.vault.write({
      put: [[picKey, { type: 'image/png', bytes: pngBytes.buffer.slice(0) }]]
    });

    await writeFile(
      mockState.vault,
      makeBoardFile({
        id: 'pic-board',
        name: 'Pictures',
        changed: 5000,
        objects: [
          {
            id: 'img1',
            type: 'image',
            idea: null,
            born: 1,
            x: 0,
            y: 0,
            w: 100,
            h: 80,
            picture: hash,
            of: [100, 80]
          } as unknown as BoardFile['objects'][number]
        ]
      }),
      'Add picture',
      []
    );

    const token = 't'.repeat(64);
    setSyncTransport({
      async fetch(url, init) {
        const method = init?.method ?? 'GET';
        calls.push(`${method} ${url}`);
        if (url.endsWith('/api/sync/boards')) {
          const boards = [...serverBoards.entries()].map(([id, text]) => {
            const p = JSON.parse(text) as { name: string; changed: number };
            return { id, name: p.name, changed: p.changed };
          });
          return new Response(JSON.stringify({ boards, tombstones: [] }), { status: 200 });
        }
        const picMatch = /\/api\/sync\/picture\/([0-9a-f]{32})$/.exec(url);
        if (picMatch) {
          const h = picMatch[1];
          if (method === 'HEAD') {
            return serverPics.has(h)
              ? new Response(null, { status: 200 })
              : new Response(null, { status: 404 });
          }
          if (method === 'PUT') {
            const body = init?.body as Blob;
            const buf = new Uint8Array(await body.arrayBuffer());
            const ct = new Headers(init?.headers).get('Content-Type') ?? 'image/png';
            serverPics.set(h, { type: ct, bytes: buf });
            return new Response(JSON.stringify({ ok: true, hash: h }), { status: 200 });
          }
          if (method === 'GET') {
            const kept = serverPics.get(h);
            if (!kept) return new Response('missing', { status: 404 });
            return new Response(kept.bytes.slice(0), {
              status: 200,
              headers: { 'Content-Type': kept.type }
            });
          }
        }
        const boardMatch = /\/api\/sync\/board\/([^/?]+)$/.exec(url);
        if (boardMatch) {
          const id = decodeURIComponent(boardMatch[1]);
          if (method === 'PUT') {
            serverBoards.set(id, String(init?.body ?? ''));
            return new Response(JSON.stringify({ ok: true, id }), { status: 200 });
          }
          if (method === 'GET') {
            const raw = serverBoards.get(id);
            return raw
              ? new Response(raw, { status: 200 })
              : new Response('missing', { status: 404 });
          }
        }
        return new Response('not found', { status: 404 });
      }
    });

    configureSyncSessionForTest({ connected: true, token });
    expect(await syncNow()).toBe(true);

    // First push uploads the missing picture once and sends ref:<hash> in board JSON.
    expect(calls.some((c) => c === `HEAD ./api/sync/picture/${hash}`)).toBe(true);
    expect(calls.some((c) => c === `PUT ./api/sync/picture/${hash}`)).toBe(true);
    const uploaded = JSON.parse(serverBoards.get('pic-board')!) as { pictures: Record<string, string> };
    expect(uploaded.pictures[hash]).toBe(`ref:${hash}`);

    // Second push when server already has the picture skips PUT via HEAD 200.
    calls.length = 0;
    await writeFile(
      mockState.vault,
      makeBoardFile({
        id: 'pic-board',
        name: 'Pictures v2',
        changed: 6000,
        objects: [
          {
            id: 'img1',
            type: 'image',
            idea: null,
            born: 1,
            x: 0,
            y: 0,
            w: 100,
            h: 80,
            picture: hash,
            of: [100, 80]
          } as unknown as BoardFile['objects'][number]
        ]
      }),
      'Rename',
      []
    );
    expect(await syncNow()).toBe(true);
    expect(calls.some((c) => c === `HEAD ./api/sync/picture/${hash}`)).toBe(true);
    expect(calls.some((c) => c === `PUT ./api/sync/picture/${hash}`)).toBe(false);

    // Pull when local already has the picture skips GET /api/sync/picture/<hash>.
    calls.length = 0;
    serverBoards.set(
      'pic-board',
      JSON.stringify({
        ...uploaded,
        name: 'From Server',
        changed: 9000
      })
    );
    expect(await syncNow()).toBe(true);
    expect(calls.some((c) => c === `GET ./api/sync/picture/${hash}`)).toBe(false);
  });
});
