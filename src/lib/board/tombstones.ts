import type { Vault } from './vault';

export interface Tombstone {
  id: string;
  deletedAt: number;
  origin?: string;
}

export const TOMBSTONE_PREFIX = 'tombstone/';
export const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export const tombstoneKey = (id: string): string => `${TOMBSTONE_PREFIX}${id}`;

function isTombstone(value: unknown): value is Tombstone {
  return (
    value !== null &&
    typeof value === 'object' &&
    typeof (value as Tombstone).id === 'string' &&
    typeof (value as Tombstone).deletedAt === 'number' &&
    Number.isFinite((value as Tombstone).deletedAt)
  );
}

/** Lists all stored deletion tombstones. */
export async function listTombstones(v: Vault): Promise<Tombstone[]> {
  const { under } = await v.read([], TOMBSTONE_PREFIX);
  return under.map(([, value]) => value).filter(isTombstone);
}

/** Reads the tombstone for a board id, or null if none exists. */
export async function getTombstone(v: Vault, id: string): Promise<Tombstone | null> {
  const { values } = await v.read([tombstoneKey(id)]);
  return isTombstone(values[0]) ? values[0] : null;
}

/** Writes or updates a deletion tombstone for a board id. */
export async function putTombstone(
  v: Vault,
  id: string,
  deletedAt = Date.now(),
  origin?: string
): Promise<Tombstone> {
  const record: Tombstone = {
    id,
    deletedAt,
    ...(origin !== undefined ? { origin } : {})
  };
  await v.write({ put: [[tombstoneKey(id), record]] });
  return record;
}

/** Removes the tombstone for a board id. */
export async function removeTombstone(v: Vault, id: string): Promise<void> {
  await v.write({ drop: [tombstoneKey(id)] });
}

/** Keeps only tombstones within the 30-day TTL window. */
export function pruneTombstones(list: readonly Tombstone[], now = Date.now()): Tombstone[] {
  return list.filter((t) => now - t.deletedAt <= TOMBSTONE_TTL_MS);
}
