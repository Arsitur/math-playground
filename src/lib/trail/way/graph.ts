import type { Box } from '../../board/types';

/** What is on a board, seen as things that came from one another. */

export interface Thing extends Box {
  id: string;
  born: number;
  /** The idea it lies in. */
  idea: string | null;
  isIdea: boolean;
  /** It can stand for a thought. A stroke or a frame alone cannot. */
  tells: boolean;
}

export interface Tie {
  a: string;
  b: string;
  kind: 'view' | 'branch' | 'link';
  label: string;
  /** Of a branch: the lines that were copied, each with its copy. */
  lines?: readonly (readonly [was: string, is: string])[];
}

/** A line of math in a thing. `ref`: the thing only shows that line from somewhere else. */
export interface Row {
  id: string;
  ref?: string;
}

export interface Graph {
  things: ReadonlyMap<string, Thing>;
  ties: readonly Tie[];
  linesOf(thing: string): readonly Row[];
  /** The lines that a line is built on. */
  sources(line: string): readonly string[];
  ownerOf(line: string): string | undefined;
}

/** What one thing has to do with another one that it came from. */
export type Reason =
  /** It draws these lines. */
  | { how: 'shows'; lines: string[] }
  /** It uses names from these lines. */
  | { how: 'uses'; lines: string[] }
  | { how: 'branch' }
  | { how: 'link'; label: string }
  /** It is an idea with the other one in it. */
  | { how: 'holds' }
  /** It lies in the other one, which is an idea. */
  | { how: 'in' };

export type Why = Reason & { from: string };

/** The most telling first. */
const RANK: Readonly<Record<Reason['how'], number>> = {
  link: 0,
  branch: 1,
  shows: 2,
  uses: 3,
  holds: 4,
  in: 5
};

/** Adds a reason to those that are known, or its lines to the one that says the same. */
export function note(why: Why[], from: string, reason: Reason): void {
  const known = why.find((w) => w.from === from && w.how === reason.how);
  if (!known) why.push({ ...reason, from });
  else if ('lines' in known && 'lines' in reason) {
    known.lines = [...new Set([...known.lines, ...reason.lines])];
  }
}

/** For each thing it came from, the reason that says most. */
export function telling(why: readonly Why[]): Why[] {
  const best = new Map<string, Why>();
  for (const w of why) {
    const known = best.get(w.from);
    if (!known || RANK[w.how] < RANK[known.how]) best.set(w.from, w);
  }
  return [...best.values()];
}

/** Copies are made in one go, but not all in the same instant (ms). */
const AT_ONCE = 100;

/** Questions about a graph that both ways through it ask. */
export class Relations {
  readonly #into: ReadonlyMap<string, readonly Tie[]>;
  readonly #inside: ReadonlyMap<string | null, readonly Thing[]>;
  readonly #originals = new Map<string, string>();

  constructor(readonly graph: Graph) {
    this.#into = grouped(graph.ties, (tie) => tie.b);
    this.#inside = grouped(graph.things.values(), (thing) => thing.idea);
    for (const { lines } of graph.ties) for (const [was, is] of lines ?? []) this.#originals.set(is, was);
  }

  /** The threads that lead to a thing. */
  into(id: string): readonly Tie[] {
    return this.#into.get(id) ?? [];
  }

  /** The ideas around a thing, the innermost first. */
  *around(id: string): Generator<Thing> {
    const { things } = this.graph;
    for (let at = things.get(id)?.idea ?? null; at !== null; ) {
      const idea = things.get(at);
      if (!idea) return;
      yield idea;
      at = idea.idea;
    }
  }

  /** Whether something is an idea or lies in it. */
  isIn(id: string, idea: string): boolean {
    if (id === idea) return true;
    for (const around of this.around(id)) if (around.id === idea) return true;
    return false;
  }

  /** Everything in an idea, however deep. */
  contents(idea: string): Thing[] {
    const all: Thing[] = [];
    const todo = [idea];
    for (let at = todo.pop(); at !== undefined; at = todo.pop()) {
      for (const thing of this.#inside.get(at) ?? []) {
        all.push(thing);
        if (thing.isIdea) todo.push(thing.id);
      }
    }
    return all;
  }

  /**
   * What was copied into a branch has no way of its own: the branch stands for it. Gives the
   * outermost branch that something was copied along with, or else the thing itself.
   */
  whole(id: string): string {
    const thing = this.graph.things.get(id);
    let whole = id;
    for (const idea of this.around(id)) {
      const together = Math.abs(idea.born - thing!.born) < AT_ONCE;
      if (together && this.into(idea.id).some((tie) => tie.kind === 'branch')) whole = idea.id;
    }
    return whole;
  }

  /**
   * What a line is built on. For a line in a branch only what is different there: the rest is told
   * by the one it was copied from.
   */
  sources(line: string): readonly string[] {
    const sources = this.graph.sources(line);
    const original = this.#originals.get(line);
    if (original === undefined) return sources;
    const known = new Set(this.graph.sources(original));
    return sources.filter((source) => !known.has(source));
  }
}

export function grouped<K, V>(all: Iterable<V>, keyOf: (value: V) => K): Map<K, V[]> {
  const groups = new Map<K, V[]>();
  for (const value of all) {
    const key = keyOf(value);
    const group = groups.get(key);
    if (group) group.push(value);
    else groups.set(key, [value]);
  }
  return groups;
}
