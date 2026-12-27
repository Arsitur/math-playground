import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearFactoryCacheForTests,
  factoryCacheSize,
  MAX_FACTORIES,
  Writer
} from '../../../src/lib/math/eval/code';

function compile(expr: string): ((x: number) => number) | undefined {
  const w = new Writer();
  w.numeric.ok = true;
  return w.build([0], [], { pre: '', out: expr }) as ((x: number) => number) | undefined;
}

describe('Writer.make LRU factory cache', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    clearFactoryCacheForTests();
  });

  it('caps cache size at MAX_FACTORIES without clearing the entire cache', () => {
    clearFactoryCacheForTests();
    expect(MAX_FACTORIES).toBe(2000);

    for (let i = 0; i < MAX_FACTORIES + 25; i++) {
      const fn = compile(`v0 + ${i}`);
      expect(fn?.(10)).toBe(10 + i);
    }
    expect(factoryCacheSize()).toBe(MAX_FACTORIES);
  });

  it('evicts the least-recently-used entry and keeps promoted hits cached', () => {
    clearFactoryCacheForTests();
    const origFunction = globalThis.Function;
    let compilations = 0;
    vi.spyOn(globalThis, 'Function').mockImplementation(function (...args: string[]) {
      compilations++;
      return new origFunction(...args);
    } as unknown as typeof Function);

    // Fill cache completely: entry 0 is oldest, entry MAX_FACTORIES - 1 is newest.
    for (let i = 0; i < MAX_FACTORIES; i++) {
      compile(`v0 + ${i}`);
    }
    expect(compilations).toBe(MAX_FACTORIES);
    expect(factoryCacheSize()).toBe(MAX_FACTORIES);

    // Hit entry 0 to promote it to most-recently-used.
    compile('v0 + 0');
    expect(compilations).toBe(MAX_FACTORIES);

    // Inserting one new entry must evict entry 1 (now oldest), NOT entry 0.
    compile(`v0 + ${MAX_FACTORIES}`);
    expect(compilations).toBe(MAX_FACTORIES + 1);
    expect(factoryCacheSize()).toBe(MAX_FACTORIES);

    // Entry 0 should still be a cache hit (no recompilation).
    compile('v0 + 0');
    expect(compilations).toBe(MAX_FACTORIES + 1);

    // Entry 1 was evicted, so calling it again must recompile it.
    compile('v0 + 1');
    expect(compilations).toBe(MAX_FACTORIES + 2);
    expect(factoryCacheSize()).toBe(MAX_FACTORIES);
  });

  it('clears cleanly via clearFactoryCacheForTests', () => {
    compile('v0 * 2');
    expect(factoryCacheSize()).toBeGreaterThan(0);
    clearFactoryCacheForTests();
    expect(factoryCacheSize()).toBe(0);
  });
});
