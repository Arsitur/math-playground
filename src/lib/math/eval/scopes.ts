import type { Idea, Line } from '../world-types';
import type { Entry } from './entry';

/**
 * Who can see whose names.
 *
 * From the inside out: the same note, the same idea, the ideas around it, the open board. Among
 * equals, the one closest on the board.
 */
export class Scopes {
  private parents = new Map<string, string | null>();
  /** How many lines of an idea define each word. */
  private readonly words = new Map<string | null, Map<string, number>>();
  private readonly visible = new Map<string | null, ReadonlySet<string>>();

  /** Returns whether anything is different now. */
  setIdeas(ideas: Iterable<Idea>): boolean {
    const now = new Map<string, string | null>();
    for (const { id, parent } of ideas) now.set(id, parent);
    const same =
      now.size === this.parents.size && [...now].every(([id, p]) => this.parents.get(id) === p);
    if (same) return false;
    this.parents = now;
    this.visible.clear();
    return true;
  }

  /** The idea itself, the ones around it, and the open board. */
  private outwards(idea: string | null): (string | null)[] {
    const all: (string | null)[] = [];
    let at = idea;
    while (at !== null && !all.includes(at)) {
      all.push(at);
      at = this.parents.get(at) ?? null;
    }
    all.push(null);
    return all;
  }

  /** Whether names defined in `there` can be used in `here`. */
  sees(here: string | null, there: string | null): boolean {
    return this.outwards(here).includes(there);
  }

  nearest(all: Iterable<Entry>, from: Line): Entry | undefined {
    const levels = this.outwards(from.idea);
    let best: Entry | undefined;
    let bestLevel = Infinity;
    let bestWay = Infinity;
    for (const entry of all) {
      if (entry.rival) continue;
      const { line } = entry;
      const level = line.owner === from.owner ? -1 : levels.indexOf(line.idea);
      if (level < 0 && line.owner !== from.owner) continue;
      const way = Math.hypot(line.at.x - from.at.x, line.at.y - from.at.y);
      const closer = level < bestLevel || (level === bestLevel && way < bestWay);
      const tie = best && level === bestLevel && way === bestWay && entry.id < best.id;
      if (!closer && !tie) continue;
      best = entry;
      bestLevel = level;
      bestWay = way;
    }
    return best;
  }

  wordsFor(idea: string | null): ReadonlySet<string> {
    let set = this.visible.get(idea);
    if (!set) {
      const all = this.outwards(idea).flatMap((i) => [...(this.words.get(i)?.keys() ?? [])]);
      this.visible.set(idea, (set = new Set(all)));
    }
    return set;
  }

  /** Returns the words that have just appeared or disappeared. */
  replaceWords(idea: string | null, before: readonly string[], now: readonly string[]): string[] {
    let count = this.words.get(idea);
    if (!count) this.words.set(idea, (count = new Map()));
    const had = new Set(count.keys());
    for (const word of before) {
      const left = (count.get(word) ?? 1) - 1;
      if (left) count.set(word, left);
      else count.delete(word);
    }
    for (const word of now) count.set(word, (count.get(word) ?? 0) + 1);
    const changed = [...new Set([...before, ...now])].filter((w) => had.has(w) !== count.has(w));
    if (changed.length) this.visible.clear();
    return changed;
  }
}
