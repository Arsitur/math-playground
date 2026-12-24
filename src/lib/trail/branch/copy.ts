import { copiesOf, gathered } from '../../board/copies';
import { boundsOf, grow } from '../../board/geometry';
import { isIdea } from '../../board/ideas';
import { newId } from '../../board/ids';
import type { Draft } from '../../board/store.svelte';
import type { BoardObject, Box, IdeaObject, PlaneObject, Point } from '../../board/types';
import { findKind } from '../../objects/registry';
import { inTheWay, placeFor } from './place';
import { branchOfAll, homeOfAll, rootsOf, wholeOf } from './whole';

/** Room between the things in a branch and its frame, as around any other new idea. */
const PAD = 32;
/** The title of an idea stands on its frame, so high. */
const TITLE = 40;

/** Everything that a branch adds to the board. */
export interface Branch {
  /** What it is a copy of: an object on the board. */
  from: string;
  /** Around everything that was copied. */
  source: Box;
  /** The idea that is the branch, and the things in it, back to front. */
  frame: Draft & Box & { id: string };
  held: Draft[];
  lines: [was: string, is: string][];
}

/** Copies of these things for trying something else, in a frame next to them. */
export function branchOf(
  ids: readonly string[],
  order: readonly string[],
  objects: ReadonlyMap<string, BoardObject>
): Branch | null {
  const chosen = ids.filter((id) => (objects.get(id)?.type ?? 'thread') !== 'thread');
  if (chosen.length === 0) return null;

  let whole = wholeOf(chosen, objects);
  const only = chosen.length === 1 ? objects.get(chosen[0]) : undefined;
  const idea = isIdea(only) ? only.id : branchOfAll(whole, objects);
  if (idea !== null) whole = wholeOf([idea], objects);

  const roots = rootsOf(whole, objects);
  const from = idea ?? mainOf(chosen, whole, objects);
  const loose = boundsOf(roots.filter((o) => o.id !== idea));
  const source = boundsOf(
    [idea === null ? null : objects.get(idea)!, loose && grow(loose, PAD)].filter((b) => b !== null)
  )!;

  const home = homeOfAll(roots);
  const at = placeFor({
    from: source,
    size: source,
    others: othersThan(whole, source, objects),
    earlier: earlierBranches(whole, objects),
    around: ideasAround(home, objects)
  });

  const originals = gathered([...whole], order, objects);
  const by: Point = { x: at.x - source.x, y: at.y - source.y };
  const copies = untied(copiesOf(originals, by), originals);
  const box: Box = { ...at, w: source.w, h: source.h };
  const twin = idea === null ? -1 : originals.findIndex((o) => o.id === idea);
  const frame = (
    twin < 0 ? newFrame(box) : { ...copies[twin], ...box, ...freshMood(copies[twin] as IdeaObject) }
  ) as Branch['frame'];
  frame.idea = home;

  return {
    from,
    source,
    frame,
    held: copies
      .filter((_, i) => i !== twin)
      .map((o) => (o.type !== 'thread' && o.idea === null ? { ...o, idea: frame.id } : o)),
    lines: pairsOf(originals, copies)
  };
}

/** Of several things, the one that the others were most likely made from. */
function mainOf(
  chosen: readonly string[],
  whole: ReadonlySet<string>,
  objects: ReadonlyMap<string, BoardObject>
): string {
  const all = [...chosen, ...whole];
  const written = all.find((id) => {
    const o = objects.get(id)!;
    return o.type === 'note' && (findKind('note')?.lines?.(o).length ?? 0) > 0;
  });
  return written ?? all[0];
}

/** Where nothing may be put, with the titles of the ideas. */
const othersThan = (
  whole: ReadonlySet<string>,
  source: Box,
  objects: ReadonlyMap<string, BoardObject>
): Box[] =>
  [...objects.values()]
    .filter((o) => !whole.has(o.id) && inTheWay(o, source))
    .map(({ type, x, y, w, h }) =>
      type === 'idea' ? { x, y: y - TITLE, w, h: h + TITLE } : { x, y, w, h }
    );

function earlierBranches(
  whole: ReadonlySet<string>,
  objects: ReadonlyMap<string, BoardObject>
): Box[] {
  return [...objects.values()].flatMap((o) => {
    if (o.type !== 'thread' || o.kind !== 'branch' || !whole.has(o.a) || whole.has(o.b)) return [];
    return objects.get(o.b) ?? [];
  });
}

/** The idea it will be in and those around that one, each with what is not in it. */
function ideasAround(
  home: string | null,
  objects: ReadonlyMap<string, BoardObject>
): { idea: IdeaObject; outside: BoardObject[] }[] {
  const around = [];
  for (let at = home; at !== null; ) {
    const idea = objects.get(at);
    if (!isIdea(idea)) break;
    const outside = [...objects.values()].filter((o) => o.type !== 'thread' && o.idea === idea.idea);
    around.push({ idea, outside: outside.filter((o) => o.id !== idea.id) });
    at = idea.idea;
  }
  return around;
}

const newFrame = (box: Box): object => ({
  ...findKind('idea')!.create!(box, box),
  title: 'What if…',
  id: newId()
});

/** What was found out about the original is not true of the copy as well. An open question is. */
const freshMood = ({ mood }: IdeaObject): Pick<IdeaObject, 'mood'> => ({
  mood: mood === 'question' ? mood : 'none'
});

/** Each line that was copied, with its copy. Rows that only show a line have none of their own. */
function pairsOf(originals: readonly BoardObject[], copies: readonly Draft[]): Branch['lines'] {
  return originals.flatMap((o, i) => {
    const kind = findKind(o.type);
    const is = kind?.lines?.(copies[i] as BoardObject) ?? [];
    return (kind?.lines?.(o) ?? []).flatMap(({ id, ref }, k): Branch['lines'] =>
      ref === undefined && is[k] ? [[id, is[k].id]] : []
    );
  });
}

/**
 * Planes that share a range with one that stays behind would move it along. The copies are only
 * tied to one another.
 */
function untied(copies: readonly Draft[], originals: readonly BoardObject[]): Draft[] {
  const names = new Map<string, string>();
  const stays = new Set(originals.flatMap((o) => (o.type === 'plane' ? Object.values(o.tie ?? {}) : [])));
  return copies.map((copy) => {
    const { tie } = copy as PlaneObject;
    if (copy.type !== 'plane' || !tie) return copy;
    const fresh = Object.entries(tie).map(([key, name]) => {
      if (!stays.has(name)) return [key, name];
      if (!names.has(name)) names.set(name, newId());
      return [key, names.get(name)!];
    });
    return { ...copy, tie: Object.fromEntries(fresh) as PlaneObject['tie'] };
  });
}
