import { board, live } from '../board/current.svelte';
import { areaOf, contains } from '../board/geometry';
import { isIdea } from '../board/ideas';
import type { Point } from '../board/types';
import { builtin, CONSTANTS } from '../math/names';
import { findKind } from './registry';

/** The ideas around a place, and the open board. Names in these can be seen from there. */
export function ideasAround(at: Point): Set<string | null> {
  const [home] = [...board.objects.values()]
    .filter(isIdea)
    .filter((idea) => contains(idea, at))
    .sort((a, b) => areaOf(a) - areaOf(b));
  const all = new Set<string | null>();
  let id: string | null = home?.id ?? null;
  while (id !== null && !all.has(id)) {
    all.add(id);
    id = board.objects.get(id)?.idea ?? null;
  }
  return all.add(null);
}

/** Every name that means something at a place on the board, but not those of one object. */
export function namesNear(at: Point, except?: string): Set<string> {
  const ideas = ideasAround(at);
  const names = new Set<string>();
  for (const object of board.objects.values()) {
    if (object.id === except || !ideas.has(object.idea)) continue;
    for (const { id } of findKind(object.type)?.lines?.(object) ?? []) {
      for (const { name } of live.read(id).parts) if (name) names.add(name);
    }
  }
  return names;
}

/** Names given to copies a moment ago, which are not on the board yet. */
const promised = new Set<string>();

/** The first of these that nobody uses, or `N_2` when there is an `N` already, or `N_3` … */
export function freeName(at: Point, ...like: readonly string[]): string {
  const taken = namesNear(at);
  const isFree = (name: string) =>
    !taken.has(name) && !promised.has(name) && !builtin(name) && !CONSTANTS.has(name);
  let name = like.find(isFree);
  if (name === undefined) {
    const [base] = like[0].split('_');
    let k = 2;
    while (!isFree(`${base}_${k}`)) k++;
    name = `${base}_${k}`;
  }
  promised.add(name);
  queueMicrotask(() => promised.clear());
  return name;
}
