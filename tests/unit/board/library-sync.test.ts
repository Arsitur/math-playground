import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryVault } from '../../../src/lib/board/vault';
import type { BoardFile } from '../../../src/lib/board/types';
import { cardKey, readWhole, writeFile, type Card } from '../../../src/lib/board/persist';
import { getTombstone, putTombstone } from '../../../src/lib/board/tombstones';
import { pictureKey } from '../../../src/lib/board/pictures';

const mockState = vi.hoisted(() => {
  return {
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
    removeBoardFromDisk: vi.fn(async (_id: string) => {})
  };
});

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
  removeBoardFromDisk: (id: string) => mockState.removeBoardFromDisk(id)
}));

import {
  applyRemoteTombstone,
  deleteBoard,
  importBoards,
  listBoards,
  upsertSyncedBoard
} from '../../../src/lib/board/library';

function makeBoardJson(opts: {
  id?: string;
  name?: string;
  made?: number;
  changed?: number;
}): string {
  return JSON.stringify({
    format: 'math-playground/board',
    v: 1,
    ...(opts.id !== undefined ? { id: opts.id } : {}),
    name: opts.name ?? 'Synced Board',
    made: opts.made ?? 1000,
    changed: opts.changed ?? 2000,
    camera: { x: 0, y: 0, z: 1 },
    pictures: {},
    objects: [],
    steps: []
  });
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

describe('library sync operations', () => {
  beforeEach(() => {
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

  it('upsertSyncedBoard preserves exact id and remote timestamps with zero duplicates across pulls', async () => {
    const raw = makeBoardJson({ name: 'Calculus', made: 1111, changed: 2222 });
    const first = await upsertSyncedBoard(raw, { expectedId: 'board_alpha' });
    expect(first).toEqual({ status: 'created', id: 'board_alpha' });

    const updatedRaw = makeBoardJson({ name: 'Calculus v2', made: 1111, changed: 3333 });
    const second = await upsertSyncedBoard(updatedRaw, { expectedId: 'board_alpha' });
    expect(second).toEqual({ status: 'updated', id: 'board_alpha' });

    const cards = await listBoards();
    expect(cards).toHaveLength(1);
    expect(cards[0].id).toBe('board_alpha');
    expect(cards[0].name).toBe('Calculus v2');
    expect(cards[0].made).toBe(1111);
    expect(cards[0].changed).toBe(3333);
    expect(mockState.keeper.tell).toHaveBeenCalledWith({ k: 'listed' });
  });

  it('upsertSyncedBoard uses embedded id when expectedId is omitted and throws if missing', async () => {
    const withId = makeBoardJson({ id: 'embedded-1', name: 'Embedded' });
    const outcome = await upsertSyncedBoard(withId);
    expect(outcome).toEqual({ status: 'created', id: 'embedded-1' });
    expect((await listBoards()).map((c) => c.id)).toEqual(['embedded-1']);

    const withoutId = makeBoardJson({ name: 'No Id' });
    await expect(upsertSyncedBoard(withoutId)).rejects.toThrow();
  });

  it('upsertSyncedBoard drops keeper and reloads when updating the currently open board', async () => {
    const file = makeBoardFile({ id: 'open-1', name: 'Before', made: 100, changed: 200 });
    await writeFile(mockState.vault, file, 'Init');
    mockState.board.id = 'open-1';
    mockState.board.loaded = true;
    mockState.board.file.mockReturnValue(file);

    const outcome = await upsertSyncedBoard(
      makeBoardJson({ name: 'After', made: 100, changed: 500 }),
      { expectedId: 'open-1' }
    );
    expect(outcome).toEqual({ status: 'updated', id: 'open-1' });
    expect(mockState.keeper.drop).toHaveBeenCalledTimes(1);
    expect(mockState.openBoard).toHaveBeenCalledWith('open-1');
  });

  it('deleteBoard writes a tombstone atomically and drops only unused pictures', async () => {
    await writeFile(mockState.vault, makeBoardFile({ id: 'b1', name: 'One' }), 'Init');
    await writeFile(mockState.vault, makeBoardFile({ id: 'b2', name: 'Two' }), 'Init');
    const card1 = (await mockState.vault.read([cardKey('b1')])).values[0] as Card;
    const card2 = (await mockState.vault.read([cardKey('b2')])).values[0] as Card;
    await mockState.vault.write({
      put: [
        [cardKey('b1'), { ...card1, pictures: ['pic-shared', 'pic-only-b1'] }],
        [cardKey('b2'), { ...card2, pictures: ['pic-shared'] }],
        [pictureKey('pic-shared'), { type: 'image/png', bytes: new ArrayBuffer(1) }],
        [pictureKey('pic-only-b1'), { type: 'image/png', bytes: new ArrayBuffer(1) }]
      ]
    });

    await deleteBoard('b1');

    const tombstone = await getTombstone(mockState.vault, 'b1');
    expect(tombstone?.id).toBe('b1');
    expect(typeof tombstone?.deletedAt).toBe('number');
    expect((await readWhole(mockState.vault, 'b1'))).toBeNull();
    expect((await mockState.vault.read([pictureKey('pic-only-b1')])).values[0]).toBeUndefined();
    expect((await mockState.vault.read([pictureKey('pic-shared')])).values[0]).toBeDefined();
    expect(mockState.keeper.tell).toHaveBeenCalledWith({ k: 'deleted', board: 'b1' });
  });

  it('tombstone wins over older remote board and newer remote edit resurrects and clears tombstone', async () => {
    await putTombstone(mockState.vault, 't1', 5000, 'tablet');

    const older = await upsertSyncedBoard(
      makeBoardJson({ name: 'Stale', made: 1000, changed: 4850 }),
      { expectedId: 't1' }
    );
    expect(older).toEqual({ status: 'skipped-tombstone', id: 't1' });
    expect(await listBoards()).toHaveLength(0);
    expect(await getTombstone(mockState.vault, 't1')).not.toBeNull();

    const newer = await upsertSyncedBoard(
      makeBoardJson({ name: 'Resurrected', made: 1000, changed: 5500 }),
      { expectedId: 't1' }
    );
    expect(newer).toEqual({ status: 'created', id: 't1' });
    expect(await getTombstone(mockState.vault, 't1')).toBeNull();
    expect((await listBoards()).map((c) => c.name)).toEqual(['Resurrected']);
  });

  it('applyRemoteTombstone deletes older/absent boards, skips newer local edits, and switches away if open', async () => {
    await writeFile(mockState.vault, makeBoardFile({ id: 'keep', name: 'Keep', changed: 9000 }), 'Init');
    await writeFile(mockState.vault, makeBoardFile({ id: 'drop', name: 'Drop', changed: 2000 }), 'Init');

    expect(await applyRemoteTombstone('keep', 8800, 'desktop')).toBe('skipped');
    expect((await mockState.vault.read([cardKey('keep')])).values[0]).toBeDefined();

    mockState.board.id = 'drop';
    mockState.board.loaded = true;
    mockState.board.file.mockReturnValue(makeBoardFile({ id: 'drop', name: 'Drop', changed: 2000 }));

    expect(await applyRemoteTombstone('drop', 2050, 'desktop')).toBe('deleted');
    expect(await getTombstone(mockState.vault, 'drop')).toEqual({
      id: 'drop',
      deletedAt: 2050,
      origin: 'desktop'
    });
    expect((await mockState.vault.read([cardKey('drop')])).values[0]).toBeUndefined();
    expect(mockState.keeper.drop).toHaveBeenCalledTimes(1);
    expect(mockState.openBoard).toHaveBeenCalledWith('keep');
  });

  it('applyRemoteTombstone preserves a newer existing tombstone timestamp', async () => {
    await putTombstone(mockState.vault, 'gone', 9000, 'local');
    expect(await applyRemoteTombstone('gone', 4000, 'remote')).toBe('deleted');
    expect(await getTombstone(mockState.vault, 'gone')).toEqual({
      id: 'gone',
      deletedAt: 9000,
      origin: 'local'
    });
  });

  it('supports onConflict: reject and keep-both', async () => {
    await writeFile(
      mockState.vault,
      makeBoardFile({ id: 'c1', name: 'Original', made: 100, changed: 5000 }),
      'Init'
    );

    const rejected = await upsertSyncedBoard(
      makeBoardJson({ name: 'Remote', made: 100, changed: 6000 }),
      { expectedId: 'c1', baseChanged: 4000, onConflict: 'reject' }
    );
    expect(rejected).toEqual({ status: 'conflict', id: 'c1' });
    expect((await listBoards())[0].name).toBe('Original');

    const kept = await upsertSyncedBoard(
      makeBoardJson({ name: 'Remote', made: 100, changed: 6000 }),
      { expectedId: 'c1', baseChanged: 4000, onConflict: 'keep-both' }
    );
    expect(kept.status).toBe('updated');
    if (kept.status !== 'updated') throw new Error('Expected updated outcome');
    expect(kept.id).toBe('c1');
    expect(kept.conflictCopyId).toBeTruthy();
    expect(kept.conflictCopyId).not.toBe('c1');

    const cards = await listBoards();
    expect(cards).toHaveLength(2);
    expect(cards.find((c) => c.id === 'c1')?.name).toBe('Remote');
    expect(cards.find((c) => c.id === kept.conflictCopyId)?.name).toBe('Original (conflict copy)');
  });

  it('importBoards keeps assigning fresh ids for user imports', async () => {
    const blob = new Blob([makeBoardJson({ id: 'should-not-reuse', name: 'Imported' })], {
      type: 'application/json'
    });
    const res = await importBoards(blob);
    expect(res.boards).toHaveLength(1);
    expect(res.boards[0].id).not.toBe('should-not-reuse');
  });

  it('writeFile drops stale higher-numbered log chunks when overwriting with fewer steps', async () => {
    const id = 'stale-log-board';
    await mockState.vault.write({
      put: [
        [`log/${id}/000000`, '["old0"]'],
        [`log/${id}/000001`, '["old1"]'],
        [`log/${id}/000002`, '["old2"]']
      ]
    });

    await writeFile(mockState.vault, makeBoardFile({ id, name: 'Trimmed', changed: 3000 }), 'Sync', []);

    const { under } = await mockState.vault.read([], `log/${id}/`);
    const keys = under.map(([k]) => k);
    expect(keys).toEqual([`log/${id}/000000`]);
  });
});
