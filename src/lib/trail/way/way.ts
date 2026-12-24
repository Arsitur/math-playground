import type { Box } from '../../board/types';
import { note, Relations, telling, type Graph, type Reason, type Row, type Thing, type Why } from './graph';

/**
 * The way that led to something: what it was made from, what that was made from, and so on, in the
 * order in which it was made. Worked out from what is on the board. Pure.
 */

export interface Step {
  id: string;
  /** What it has to do with other steps, nearly always with earlier ones. */
  why: Why[];
  /** Nothing ties it to the rest. It was only made just before, close by. */
  guess: boolean;
}

/** A pause that is longer ends a sitting (ms). */
const SITTING = 40 * 60_000;
/** What is further away has probably nothing to do with it, in board units. */
const NEAR = 1400;
/** Guessing goes back so many times. */
const GUESSES = 4;
/** Nobody reads a longer way than this. */
const MOST = 99;

/** The way to `here`, which comes last. Always ends, also when threads run in circles. */
export function wayTo(here: string, graph: Graph): Step[] {
  if (!graph.things.has(here)) return [];
  const search = new Search(here, graph);
  search.visit({ id: here, lines: null, far: 0 });
  for (let i = 0; i < GUESSES && search.guess(); i++);
  return search.steps();
}

interface Visit {
  id: string;
  /** The lines that are of interest, or all of them. */
  lines: readonly string[] | null;
  /** Steps from here. */
  far: number;
  /** Only the frame of an idea is on the way, not what else is in it. */
  frame?: boolean;
}

class Search {
  readonly #relations: Relations;
  readonly #found = new Map<string, Step & { far: number }>();
  /** Ideas that stand for everything in them. */
  readonly #wholes = new Set<string>();
  readonly #seen = new Set<string>();
  #todo: Visit[] = [];
  #guessing = false;

  constructor(
    readonly here: string,
    readonly graph: Graph
  ) {
    this.#relations = new Relations(graph);
  }

  /** Goes there and to everything it came from, the closest first. */
  visit(first: Visit): void {
    this.#todo = [first];
    while (this.#todo.length > 0) {
      const now = this.#todo;
      this.#todo = [];
      for (const visit of now) this.#look(visit);
    }
  }

  /**
   * Adds what somebody made last before all of this, close to it and in the same sitting. False
   * when there is nothing like that.
   */
  guess(): boolean {
    const first = this.steps()[0];
    const thing = this.#thing(first.id);
    const held = this.#wholes.has(first.id) ? this.#relations.contents(first.id) : [];
    const began = held.reduce((time, o) => Math.min(time, o.born), thing.born);
    let best: Thing | null = null;
    for (const other of this.graph.things.values()) {
      if (!other.tells || other.born >= began || other.born < began - SITTING) continue;
      if (best && other.born <= best.born) continue;
      if (gapBetween(thing, other) > NEAR || this.#isKnown(other.id)) continue;
      best = other;
    }
    if (!best || this.#found.size >= MOST) return false;
    this.#guessing = true;
    this.visit({ id: this.#relations.whole(best.id), lines: null, far: this.#found.size });
    return true;
  }

  /** What was found, in the order in which it was made. */
  steps(): Step[] {
    const all = [...this.#found.values()];
    for (const step of all) step.why = telling(step.why).filter(({ from }) => this.#found.has(from));
    // a frame may have been drawn later around something that others had already come from
    const time = new Map(all.map(({ id }) => [id, this.#thing(id).born]));
    for (let i = 0, changed = true; changed && i < all.length; i++) {
      changed = false;
      for (const { id, why } of all) {
        for (const { from, how } of why) {
          if (how === 'holds' || !this.#thing(from).isIdea || time.get(from)! < time.get(id)!) continue;
          if (id === this.here) continue;
          time.set(from, time.get(id)! - 0.5);
          changed = true;
        }
      }
    }
    return all
      .sort((a, b) => {
        if (a.id === this.here || b.id === this.here) return a.id === this.here ? 1 : -1;
        return time.get(a.id)! - time.get(b.id)! || b.far - a.far;
      })
      .map(({ id, why, guess }) => ({ id, why, guess }));
  }

  #thing(id: string): Thing {
    return this.graph.things.get(id)!;
  }

  #isKnown(id: string): boolean {
    if (this.#found.has(id) || this.#found.has(this.#relations.whole(id))) return true;
    for (const idea of this.#relations.around(id)) if (this.#wholes.has(idea.id)) return true;
    return false;
  }

  #look({ id, lines, far, frame }: Visit): void {
    const thing = this.#thing(id);
    const isNew = !this.#found.has(id);
    if (isNew) {
      if (this.#found.size >= MOST) return;
      this.#found.set(id, { id, why: [], guess: this.#guessing, far });
      this.#followTies(id, id);
      // the ideas around it that came from somewhere brought it along
      for (const idea of this.#relations.around(id)) {
        if (this.#relations.into(idea.id).length > 0) {
          this.#follow(id, idea.id, { how: 'in' }, { lines: [], frame: true });
        }
      }
    }
    this.#followLines(id, lines ?? this.graph.linesOf(id).map((line) => line.id));
    if (!thing.isIdea || frame || this.#wholes.has(id)) return;
    this.#wholes.add(id);
    for (const other of this.#relations.contents(id)) {
      const own = id === this.here && this.#relations.whole(other.id) !== id;
      if (!own) {
        this.#followTies(id, other.id);
        this.#followLines(id, this.graph.linesOf(other.id).map((line) => line.id));
      } else if (other.idea === id && (other.tells || other.isIdea)) {
        // how an idea came together is told by what is in it
        this.#follow(id, other.id, { how: 'holds' }, { lines: null });
      }
    }
  }

  /** `to` came from `from`, so that one is on the way as well. */
  #follow(to: string, from: string, reason: Reason, next: Omit<Visit, 'id' | 'far'>): void {
    const id = from === this.here ? from : this.#relations.whole(from);
    if (!this.graph.things.has(id) || this.#stands(to, id)) return;
    const { why, far } = this.#found.get(to)!;
    note(why, id, reason);
    this.#todo.push({ ...next, id, far: far + 1 });
  }

  /** What is in an idea that stands for it is no other step. */
  #stands(to: string, id: string): boolean {
    return to === id || (this.#wholes.has(to) && to !== this.here && this.#relations.isIn(id, to));
  }

  /** The threads that lead to `id`, which is `to` or something in it. */
  #followTies(to: string, id: string): void {
    for (const { a, kind, label, lines } of this.#relations.into(id)) {
      if (kind === 'link') this.#follow(to, a, { how: 'link', label }, { lines: null });
      else if (kind === 'view') {
        const shown = this.graph
          .linesOf(id)
          .flatMap(({ ref }) => (ref !== undefined && this.graph.ownerOf(ref) === a ? [ref] : []));
        this.#follow(to, a, { how: 'shows', lines: shown }, { lines: shown.length > 0 ? shown : null });
      } else {
        this.#follow(to, a, { how: 'branch' }, { lines: null });
        // several things may have been copied at once
        const beside = new Set(lines?.map(([was]) => this.graph.ownerOf(was)));
        for (const owner of beside) {
          if (owner === undefined || owner === a) continue;
          const isRoot = this.graph.things.get(owner)?.idea === this.#thing(a).idea;
          if (isRoot && !this.#thing(a).isIdea) this.#follow(to, owner, { how: 'branch' }, { lines: null });
        }
      }
    }
  }

  /** What these lines are built on, and what that is built on for as long as it is in `to`. */
  #followLines(to: string, lines: readonly string[]): void {
    const wanted = [...lines];
    for (let line = wanted.pop(); line !== undefined; line = wanted.pop()) {
      const key = `${to} ${line}`;
      if (this.#seen.has(key)) continue;
      this.#seen.add(key);
      const { ref } = this.#rowOf(line);
      const sources = ref === undefined ? this.#relations.sources(line) : [ref];
      for (const source of sources) {
        const owner = this.graph.ownerOf(source);
        if (owner === undefined) continue;
        if (owner === to || (this.#wholes.has(to) && this.#relations.isIn(owner, to))) wanted.push(source);
        else {
          const how = ref === undefined ? 'uses' : 'shows';
          this.#follow(to, owner, { how, lines: [source] }, { lines: [source] });
        }
      }
    }
  }

  #rowOf(line: string): Row {
    const owner = this.graph.ownerOf(line);
    const row = owner && this.graph.linesOf(owner).find(({ id }) => id === line);
    return row || { id: line };
  }
}

/** The empty space between two boxes. */
function gapBetween(a: Box, b: Box): number {
  const dx = Math.max(0, b.x - a.x - a.w, a.x - b.x - b.w);
  const dy = Math.max(0, b.y - a.y - a.h, a.y - b.y - b.h);
  return Math.hypot(dx, dy);
}

export interface Next {
  id: string;
  why: Why;
}

/** What came of something, one step on. In the order in which it was made. */
export function thenFrom(here: string, graph: Graph): Next[] {
  const thing = graph.things.get(here);
  if (!thing) return [];
  const relations = new Relations(graph);
  const mine = new Set([here]);
  if (thing.isIdea) for (const other of relations.contents(here)) mine.add(other.id);
  const isMine = (line: string) => mine.has(graph.ownerOf(line) ?? '');

  const after = new Map<string, Why[]>();
  const add = (to: string, reason: Reason) => {
    const id = relations.whole(to);
    if (mine.has(to) || mine.has(id) || !graph.things.has(id)) return;
    if (!after.has(id)) after.set(id, []);
    note(after.get(id)!, here, reason);
  };

  for (const { a, b, kind, label } of graph.ties) {
    if (!mine.has(a)) continue;
    if (kind === 'link') add(b, { how: 'link', label });
    else if (kind === 'branch') add(b, { how: 'branch' });
    else add(b, { how: 'shows', lines: [] });
  }
  const used = new Set<string>();
  for (const id of mine) {
    for (const { id: line, ref } of graph.linesOf(id)) if (ref === undefined) used.add(line);
  }
  for (const id of graph.things.keys()) {
    if (mine.has(id)) continue;
    for (const { id: line, ref } of graph.linesOf(id)) {
      if (ref === undefined) {
        const lines = relations.sources(line).filter((source) => used.has(source));
        if (lines.length > 0) add(id, { how: 'uses', lines });
      } else if (isMine(ref)) add(id, { how: 'shows', lines: [ref] });
    }
  }
  return [...after]
    .map(([id, why]) => ({ id, why: telling(why)[0] }))
    .sort((a, b) => graph.things.get(a.id)!.born - graph.things.get(b.id)!.born);
}
