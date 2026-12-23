import { board } from '../../board/current.svelte';
import type { BoardObject } from '../../board/types';
import { findKind } from '../../objects/registry';

/**
 * Names made of several letters that are defined on the board right now: `loss`, `cost`. While
 * such a name is typed, nothing inside it may turn into a sign.
 */
export function knownNames(): ReadonlySet<string> {
  const names = new Set<string>();
  for (const object of board.objects.values()) for (const name of namesIn(object)) names.add(name);
  return names;
}

const found = new WeakMap<BoardObject, readonly string[]>();

function namesIn(object: BoardObject): readonly string[] {
  let names = found.get(object);
  if (!names) {
    const lines = findKind(object.type)?.lines?.(object) ?? [];
    names = lines.flatMap(({ src }) => wordsDefined(src));
    found.set(object, names);
  }
  return names;
}

/** `loss=…`, `gain\left(x\right)=…`, `speed_{0}=…`, also after a comma. */
const DEFINES =
  /(?:^|,)\s*([A-Za-z]{2,})\s*(?:_(?:\{[^{}]*\}|\w))?\s*(?:\\left\((?:(?!\\right).)*\\right\)|\([^()]*\))?\s*(?:=|\\in(?![a-z]))/g;

export const wordsDefined = (latex: string): string[] =>
  [...latex.matchAll(DEFINES)].map((m) => m[1]);
