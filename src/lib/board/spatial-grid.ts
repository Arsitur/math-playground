import { overlaps } from './geometry';
import type { Box } from './types';

interface Entry {
  box: Box;
  c0: number;
  c1: number;
  r0: number;
  r1: number;
  overflow: boolean;
  keys: string[];
}

/**
 * Uniform spatial hash grid for fast board region queries.
 *
 * Items covering more than `maxCellsPerItem` cells (or with non-finite/negative bounds) live in
 * an overflow bucket so giant objects never flood thousands of cells while remaining queryable.
 */
export class SpatialGrid {
  readonly cellSize: number;
  readonly maxCellsPerItem: number;
  readonly #cells = new Map<string, Set<string>>();
  readonly #overflow = new Set<string>();
  readonly #entries = new Map<string, Entry>();

  constructor(cellSize = 256, maxCellsPerItem = 64) {
    this.cellSize = cellSize;
    this.maxCellsPerItem = maxCellsPerItem;
  }

  get size(): number {
    return this.#entries.size;
  }

  insert(id: string, box: Box): void {
    this.update(id, box);
  }

  update(id: string, box: Box): void {
    const prev = this.#entries.get(id);
    const nextBox = { x: box.x, y: box.y, w: box.w, h: box.h };
    const finite =
      Number.isFinite(nextBox.x) &&
      Number.isFinite(nextBox.y) &&
      Number.isFinite(nextBox.w) &&
      Number.isFinite(nextBox.h) &&
      nextBox.w >= 0 &&
      nextBox.h >= 0;

    if (!finite) {
      if (prev?.overflow) {
        prev.box = nextBox;
        return;
      }
      if (prev) this.#detach(id, prev);
      this.#overflow.add(id);
      this.#entries.set(id, { box: nextBox, c0: 0, c1: 0, r0: 0, r1: 0, overflow: true, keys: [] });
      return;
    }

    const s = this.cellSize;
    const c0 = Math.floor(nextBox.x / s);
    const c1 = Math.floor((nextBox.x + nextBox.w) / s);
    const r0 = Math.floor(nextBox.y / s);
    const r1 = Math.floor((nextBox.y + nextBox.h) / s);
    const count = (c1 - c0 + 1) * (r1 - r0 + 1);
    const overflow = !Number.isFinite(count) || count > this.maxCellsPerItem;

    if (prev) {
      if (overflow && prev.overflow) {
        prev.box = nextBox;
        return;
      }
      if (
        !overflow &&
        !prev.overflow &&
        prev.c0 === c0 &&
        prev.c1 === c1 &&
        prev.r0 === r0 &&
        prev.r1 === r1
      ) {
        prev.box = nextBox;
        return;
      }
      this.#detach(id, prev);
    }

    if (overflow) {
      this.#overflow.add(id);
      this.#entries.set(id, { box: nextBox, c0, c1, r0, r1, overflow: true, keys: [] });
      return;
    }

    const keys: string[] = [];
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const key = `${c},${r}`;
        keys.push(key);
        let bucket = this.#cells.get(key);
        if (!bucket) {
          bucket = new Set();
          this.#cells.set(key, bucket);
        }
        bucket.add(id);
      }
    }
    this.#entries.set(id, { box: nextBox, c0, c1, r0, r1, overflow: false, keys });
  }

  remove(id: string): void {
    const prev = this.#entries.get(id);
    if (!prev) return;
    this.#detach(id, prev);
    this.#entries.delete(id);
  }

  clear(): void {
    this.#cells.clear();
    this.#overflow.clear();
    this.#entries.clear();
  }

  query(region: Box): Set<string> {
    const found = new Set<string>();
    if (this.#entries.size === 0) return found;

    const finite =
      Number.isFinite(region.x) &&
      Number.isFinite(region.y) &&
      Number.isFinite(region.w) &&
      Number.isFinite(region.h) &&
      region.w >= 0 &&
      region.h >= 0;

    if (!finite) {
      for (const id of this.#entries.keys()) found.add(id);
      return found;
    }

    const s = this.cellSize;
    const c0 = Math.floor(region.x / s);
    const c1 = Math.floor((region.x + region.w) / s);
    const r0 = Math.floor(region.y / s);
    const r1 = Math.floor((region.y + region.h) / s);
    const cellCount = (c1 - c0 + 1) * (r1 - r0 + 1);

    // Avoid walking millions of empty cells when zoomed far out.
    if (!Number.isFinite(cellCount) || cellCount > this.#entries.size) {
      for (const [id, entry] of this.#entries) {
        if (overlaps(entry.box, region)) found.add(id);
      }
      return found;
    }

    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const bucket = this.#cells.get(`${c},${r}`);
        if (!bucket) continue;
        for (const id of bucket) {
          if (found.has(id)) continue;
          const entry = this.#entries.get(id);
          if (entry && overlaps(entry.box, region)) found.add(id);
        }
      }
    }
    for (const id of this.#overflow) {
      const entry = this.#entries.get(id);
      if (entry && overlaps(entry.box, region)) found.add(id);
    }
    return found;
  }

  #detach(id: string, entry: Entry): void {
    if (entry.overflow) {
      this.#overflow.delete(id);
      return;
    }
    for (const key of entry.keys) {
      const bucket = this.#cells.get(key);
      if (!bucket) continue;
      bucket.delete(id);
      if (bucket.size === 0) this.#cells.delete(key);
    }
  }
}
