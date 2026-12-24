import { board, live } from '../../board/current.svelte';
import { areaOf, contains } from '../../board/geometry';
import { isIdea } from '../../board/ideas';
import type { Point } from '../../board/types';
import { builtin, CONSTANTS } from '../../math/names';
import { nameLatex } from '../../math/parse';
import { findKind } from '../registry';

/** What a network is called when nobody has said. */
const USUAL = 'N';

/** Names of the inputs: `x, y` for two of them. */
export const inputNames = (inputs: number): string[] =>
  inputs <= 3
    ? ['x', 'y', 'z'].slice(0, inputs)
    : Array.from({ length: inputs }, (_, k) => `x_${k + 1}`);

/** `N(x, y)` in LaTeX. */
export const headOf = (name: string, inputs: number): string =>
  `${nameLatex(name)}(${inputNames(inputs).map(nameLatex).join(', ')})`;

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

/** `N`, or `N_2` when there is one already, or `N_3` … */
export function freeName(at: Point, like: string = USUAL): string {
  const taken = namesNear(at);
  const [base] = like.split('_');
  let name = like;
  for (let k = 2; taken.has(name) || promised.has(name); k++) name = `${base}_${k}`;
  promised.add(name);
  queueMicrotask(() => promised.clear());
  return name;
}

/** Why a network cannot be called this, or null when it can. */
export function problemWith(name: string, taken: ReadonlySet<string>): string | null {
  if (!/^\p{L}+(_[\p{L}\d]+)?$/u.test(name)) {
    return 'A name is made of letters, with an index if you like: N, or N_2.';
  }
  if (builtin(name) || CONSTANTS.has(name)) return `${name} already means something else.`;
  if (taken.has(name)) return `There already is another ${name} here.`;
  return null;
}
