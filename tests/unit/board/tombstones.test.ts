import { describe, expect, it } from 'vitest';
import {
  TOMBSTONE_PREFIX,
  TOMBSTONE_TTL_MS,
  getTombstone,
  listTombstones,
  pruneTombstones,
  putTombstone,
  removeTombstone,
  tombstoneKey
} from '../../../src/lib/board/tombstones';
import { MemoryVault } from '../../../src/lib/board/vault';

describe('tombstones', () => {
  it('builds prefixed keys', () => {
    expect(TOMBSTONE_PREFIX).toBe('tombstone/');
    expect(tombstoneKey('abc123')).toBe('tombstone/abc123');
  });

  it('supports put, get, list, and remove on MemoryVault', async () => {
    const vault = new MemoryVault();
    expect(await getTombstone(vault, 'b1')).toBeNull();
    expect(await listTombstones(vault)).toEqual([]);

    const saved = await putTombstone(vault, 'b1', 1000, 'desktop');
    expect(saved).toEqual({ id: 'b1', deletedAt: 1000, origin: 'desktop' });
    await putTombstone(vault, 'b2', 2000);

    expect(await getTombstone(vault, 'b1')).toEqual(saved);
    expect(await getTombstone(vault, 'b2')).toEqual({ id: 'b2', deletedAt: 2000 });

    const all = await listTombstones(vault);
    expect(all.map((t) => t.id)).toEqual(['b1', 'b2']);

    await removeTombstone(vault, 'b1');
    expect(await getTombstone(vault, 'b1')).toBeNull();
    expect((await listTombstones(vault)).map((t) => t.id)).toEqual(['b2']);
  });

  it('ignores malformed records when listing or reading', async () => {
    const vault = new MemoryVault();
    await vault.write({
      put: [
        [tombstoneKey('bad1'), { id: 'bad1', deletedAt: 'nope' }],
        [tombstoneKey('bad2'), null],
        [tombstoneKey('ok'), { id: 'ok', deletedAt: 500 }]
      ]
    });
    expect(await getTombstone(vault, 'bad1')).toBeNull();
    expect(await listTombstones(vault)).toEqual([{ id: 'ok', deletedAt: 500 }]);
  });

  it('prunes tombstones older than the 30-day TTL', () => {
    const now = 1_800_000_000_000;
    const list = [
      { id: 'fresh', deletedAt: now - 1000 },
      { id: 'exact', deletedAt: now - TOMBSTONE_TTL_MS },
      { id: 'expired', deletedAt: now - TOMBSTONE_TTL_MS - 1 }
    ];
    expect(pruneTombstones(list, now).map((t) => t.id)).toEqual(['fresh', 'exact']);
  });
});
