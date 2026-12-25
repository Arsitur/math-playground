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
  /** For every idea: itself, the ones around it, and the open board. */
  private readonly ways = new Map<string | null, readonly (string | null)[]>();
  /** What gives a name a meaning, by the idea it is in. */
  private readonly names = new Map<string, Map<string | null, Set<Entry>>>();
  /** How many lines of an idea define each word. */
  private readonly words = new Map<string | null, Map<string, number>>();
  private readonly visible = new Map<string | null, ReadonlySet<string>>();

  /** Returns the ideas from which something else can be seen now. */
  setIdeas(ideas: Iterable<Idea>): ReadonlySet<string | null> {
    const now = new Map<string, string | null>();
    for (const { id, parent } of ideas) now.set(id, parent);
    const all = [...new Set([...this.parents.keys(), ...now.keys()])];
    const before = all.map((id) => String(this.outwards(id)));
    this.parents = now;
    this.ways.clear();
    const other = new Set(all.filter((id, i) => String(this.outwards(id)) !== before[i]));
    if (other.size) this.visible.clear();
    return other;
  }

  private outwards(idea: string | null): readonly (string | null)[] {
    const known = this.ways.get(idea);
    if (known) return known;
    const all: (string | null)[] = [];
    let at = idea;
    while (at !== null && !all.includes(at)) {
      all.push(at);
      at = this.parents.get(at) ?? null;
    }
    all.push(null);
    this.ways.set(idea, all);
    return all;
  }

  /** Whether names defined in `there` can be used in `here`. */
  sees(here: string | null, there: string | null): boolean {
    return this.outwards(here).includes(there);
  }

  define(name: string, entry: Entry): void {
    const { idea } = entry.line;
    let ideas = this.names.get(name);
    if (!ideas) this.names.set(name, (ideas = new Map()));
    let all = ideas.get(idea);
    if (!all) ideas.set(idea, (all = new Set()));
    all.add(entry);
  }

  undefine(name: string, entry: Entry): void {
    this.names.get(name)?.get(entry.line.idea)?.delete(entry);
  }

  /** Everything in the same note that defines a name. */
  together(name: string, { idea, owner }: Line): Entry[] {
    return [...(this.names.get(name)?.get(idea) ?? [])].filter((e) => e.line.owner === owner);
  }

  /** Whether there are several to choose from in an idea. Only then does it matter who is closer. */
  isChoice(name: string, idea: string | null): boolean {
    return (this.names.get(name)?.get(idea)?.size ?? 0) > 1;
  }

  nearest(name: string, from: Line): Entry | undefined {
    const ideas = this.names.get(name);
    if (!ideas) return undefined;
    for (const idea of this.outwards(from.idea)) {
      const best = closest(ideas.get(idea) ?? [], from);
      if (best) return best;
    }
    return undefined;
  }

  /** What gives a name a meaning where it cannot be seen from here: in another idea. */
  elsewhere(name: string, from: Line): Entry | undefined {
    const seen = this.outwards(from.idea);
    const all = [...(this.names.get(name) ?? [])].filter(([idea]) => !seen.includes(idea));
    return closest(all.flatMap(([, entries]) => [...entries]), from);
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

/** The closest on the board of some definitions of one name, and before all others one in the same note. */
function closest(entries: Iterable<Entry>, from: Line): Entry | undefined {
  let best: Entry | undefined;
  let bestWay = Infinity;
  for (const entry of entries) {
    if (entry.rival) continue;
    const { owner, at } = entry.line;
    if (owner === from.owner) return entry;
    // only to compare, so the square will do
    const way = (at.x - from.at.x) ** 2 + (at.y - from.at.y) ** 2;
    if (best && (way > bestWay || (way === bestWay && best.id < entry.id))) continue;
    best = entry;
    bestWay = way;
  }
  return best;
}
