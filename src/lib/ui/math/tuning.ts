import { board, live } from '../../board/current.svelte';
import type { Gesture } from '../../board/store.svelte';
import { kindOf } from '../../objects/registry';
import { retune, type Grip } from './grip';

/** Where the source of a line is kept while one of its numbers moves. */
export interface Source {
  /** As it is right now. Undefined when the line is gone. */
  read(): string | undefined;
  write(src: string): void;
  /** Everything written since the last time becomes one step of undo. */
  commit(): void;
}

/**
 * A number in a line while it is being dragged, slid or played. Follows it as the source around
 * it changes, and lets go as soon as somebody else changes the line, with undo for example.
 */
export class Tuner {
  #src: string;
  #grip: Grip;

  constructor(
    src: string,
    grip: Grip,
    readonly source: Source
  ) {
    this.#src = src;
    this.#grip = grip;
  }

  get value(): number {
    return this.#grip.value;
  }

  /**
   * Writes another number, with this many digits after the point. False when the line is no
   * longer what it was, and nothing was written.
   */
  set(value: number, decimals: number): boolean {
    if (this.source.read() !== this.#src) return false;
    const next = retune(this.#src, this.#grip, value, decimals);
    this.#grip = next.grip;
    if (next.src !== this.#src) {
      this.#src = next.src;
      this.source.write(next.src);
    }
    return true;
  }

  end(): void {
    this.source.commit();
  }
}

/** The source of a line wherever on the board it lives. Undefined when it is not on the board. */
export function onBoard(line: string): Source | undefined {
  const owner = live.whereIs(line) ?? ownerOf(line);
  if (!owner) return undefined;
  let gesture: Gesture | null = null;
  return {
    read: () => sourceIn(owner, line),
    write(src) {
      const object = board.objects.get(owner);
      const { setLine } = object ? kindOf(object) : {};
      if (!object || !setLine) return;
      if (!gesture?.open) gesture = board.gesture('Change a number');
      gesture.update(owner, setLine(object, line, src));
    },
    commit() {
      gesture?.commit();
      gesture = null;
    }
  };
}

function sourceIn(owner: string, line: string): string | undefined {
  const object = board.objects.get(owner);
  return object && kindOf(object).lines?.(object).find((l) => l.id === line)?.src;
}

function ownerOf(line: string): string | undefined {
  for (const id of board.objects.keys()) if (sourceIn(id, line) !== undefined) return id;
  return undefined;
}
