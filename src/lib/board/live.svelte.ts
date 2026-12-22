import type { Handle, Reading, Sweep, Token, Tune, View } from '../math/world-types';
import type { Value } from '../math/value';
import type { BoardStore, Gesture } from './store.svelte';

/**
 * Keeps the math in step with the board: hands every line to the world and makes the answers
 * reactive. (Being written; until then every line reads as empty.)
 */
export class Live {
  constructor(readonly store: BoardStore) {}

  read(line: string): Reading {
    return { id: line, rev: 0, state: 'empty', parts: [] };
  }
  view(_line: string): View[] {
    return [];
  }
  handles(_line: string): Handle[] {
    return [];
  }
  tokens(_line: string): Token[] {
    return [];
  }
  sources(_line: string): string[] {
    return [];
  }
  users(_line: string): string[] {
    return [];
  }
  whereIs(_line: string): string | undefined {
    return undefined;
  }
  tune(_t: Tune, _value: number, _gesture?: Gesture): void {}
  sweep(_line: string, _nudge?: string): Sweep | null {
    return null;
  }
  probe(_line: string, _given: Record<string, number>): Value | null {
    return null;
  }
}
