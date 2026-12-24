import { isIdea } from '../../board/ideas';
import type { BoardObject, IdeaObject } from '../../board/types';
import { findKind } from '../../objects/registry';
import { excerpt, type Piece } from '../../ui/excerpt';
import { fuzzy } from '../../ui/fuzzy';
import { headingOf } from '../glimpse';

/** All ideas of a board in one list. Pure. */

export type Mood = IdeaObject['mood'];

export interface Entry {
  id: string;
  /** What it is called, formulas between dollars. Empty when nobody has named it. */
  title: string;
  /** Null for a note that starts with a heading, which cannot be marked. */
  mood: Mood | null;
  /** The first formula in it, between dollars, or null. */
  formula: string | null;
  born: number;
  /** In how many others it lies. */
  depth: number;
  /** The title of the one that it lies in, or null. */
  within: string | null;
  /** What is said in it, line by line. What is in an idea inside of it belongs to that one. */
  words: readonly string[];
}

export interface Index {
  /** Each one is followed by those that lie in it. Otherwise in the order they were made. */
  entries: readonly Entry[];
  /** Notes that are in no idea and have no heading. */
  loose: readonly string[];
}

/** What there is to know about a thing by itself. Objects never change, so once is enough. */
interface Own {
  heading: string | null;
  words: readonly string[];
  /** The first line of math that was written in it, and not only shown. */
  formula: string | null;
}
const known = new WeakMap<BoardObject, Own>();

function ownOf(object: BoardObject): Own {
  let own = known.get(object);
  if (!own) {
    const kind = findKind(object.type);
    const words = (kind?.words?.(object) ?? '')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    const line = kind?.lines?.(object).find(({ ref, src }) => ref === undefined && src.trim());
    own = { heading: headingOf(object), words, formula: line ? `$${line.src.trim()}$` : null };
    known.set(object, own);
  }
  return own;
}

export function indexOf(objects: Iterable<BoardObject>): Index {
  /** What lies in each idea, by its id. Null: on the open board. */
  const held = new Map<string | null, BoardObject[]>();
  const all = [...objects].filter((o) => o.type !== 'thread' && o.type !== 'ink');
  const ids = new Set(all.map((o) => o.id));
  for (const o of all) {
    // an idea that is not there cannot hold anything
    const home = o.idea !== null && ids.has(o.idea) ? o.idea : null;
    const siblings = held.get(home);
    if (siblings) siblings.push(o);
    else held.set(home, [o]);
  }
  for (const list of held.values()) list.sort((a, b) => a.born - b.born);

  const entries: Entry[] = [];
  const loose: string[] = [];
  const seen = new Set<string>();

  const visit = (o: BoardObject, depth: number, within: string | null): void => {
    const own = ownOf(o);
    if (!isIdea(o)) {
      if (own.heading !== null) {
        const { heading: title, words, formula } = own;
        entries.push({ id: o.id, title, mood: null, formula, born: o.born, depth, within, words });
      } else if (depth === 0 && o.type === 'note' && own.words.length > 0) loose.push(o.id);
      return;
    }
    if (seen.has(o.id)) return;
    seen.add(o.id);
    const inside = held.get(o.id) ?? [];
    const plain = inside.filter((i) => !isIdea(i) && ownOf(i).heading === null).map(ownOf);
    const title = o.title.trim();
    entries.push({
      id: o.id,
      title,
      mood: o.mood,
      formula: inside.map((i) => ownOf(i).formula).find((formula) => formula !== null) ?? null,
      born: o.born,
      depth,
      within,
      words: [title, ...plain.flatMap(({ words }) => words)].filter(Boolean)
    });
    for (const i of inside) visit(i, depth + 1, title || null);
  };
  for (const o of held.get(null) ?? []) visit(o, 0, null);
  return { entries, loose };
}

/** How many ideas are marked with each mood. */
export function countMoods(entries: readonly Entry[]): Map<Mood, number> {
  const counts = new Map<Mood, number>();
  for (const { mood } of entries) {
    if (mood !== null) counts.set(mood, (counts.get(mood) ?? 0) + 1);
  }
  return counts;
}

export interface Found {
  entry: Entry;
  title: Piece[];
  /** The line below the title: the one that was found, or else the first formula. */
  line: Piece[] | null;
  score: number;
}

/** A line that only has the letters somewhere is not what was meant. */
const WEAKEST = 8;

/** Those that fit what was typed, the best first. All of them, in their order, for nothing. */
export function searchIn(entries: readonly Entry[], query: string): Found[] {
  if (!query.trim()) {
    return entries.map((entry) => {
      const { title, formula } = entry;
      const isSaid = formula === null || title.includes(formula);
      return { entry, title: excerpt(title, []), line: isSaid ? null : excerpt(formula, []), score: 0 };
    });
  }
  return entries
    .flatMap((entry): Found[] => {
      const { title, words, formula } = entry;
      const named = title ? fuzzy(query, title) : null;
      if (named && named.score >= WEAKEST) {
        const line = formula !== null && !title.includes(formula) ? excerpt(formula, []) : null;
        return [{ entry, title: excerpt(title, named.at), line, score: named.score + 20 }];
      }
      let best: Found | null = null;
      for (const text of words) {
        const match = fuzzy(query, text);
        if (!match || match.score < WEAKEST || (best && best.score >= match.score)) continue;
        best = { entry, title: excerpt(title, []), line: excerpt(text, match.at), score: match.score };
      }
      return best ? [best] : [];
    })
    .sort((a, b) => b.score - a.score);
}
