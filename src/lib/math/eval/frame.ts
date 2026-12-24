import type { Span } from '../ast';
import { MathError } from '../value';
import type { Line } from '../world-types';
import type { RunningAxis } from './axis';
import type { Bound, Entry } from './entry';

/** What compiled code needs from the world around it. */
export interface Host {
  /** Who defines `name`, as seen from a line. */
  lookup(name: string, from: Line): Entry | undefined;
  /** The given terms of a sequence: `x_0`, `x_1` … */
  starts(name: string, from: Line): ReadonlyMap<number, Entry>;
  /** What another entry means. Throws when it does not mean anything (yet). */
  bind(entry: Entry): Bound;
  random(): number;
  /** Counts work done, and stops what would freeze the page. */
  spend(work: number): void;
}

/** A mistake, and where it is in the source. */
export class Trouble extends MathError {
  constructor(
    message: string,
    readonly at?: Span,
    /** Set when the real problem is on another line. */
    readonly from?: Entry,
    /** The name through which it got here. */
    readonly through?: string
  ) {
    super(message);
  }
}

/** Where the values of names live while a piece of code runs. */
export class Frame {
  size = 0;
  /** Names nobody has given a value, and the slots where whoever runs this has to put one. */
  readonly needs = new Map<string, number>();

  slot(): number {
    return this.size++;
  }

  need(name: string): number {
    let slot = this.needs.get(name);
    if (slot === undefined) this.needs.set(name, (slot = this.slot()));
    return slot;
  }
}

export interface Local {
  slot: number;
  /** The level it was bound at. Nudging only moves what was there before the nudge. */
  base: number;
  /**
   * Does not reach into the definitions mentioned: they are held fixed, as in `∂s/∂x`. What the
   * name meant before that is kept under `behind(name)`, and is what they see.
   */
  shallow?: boolean;
  /** An input: it can be handed a vector or a matrix, which a formula does not expect. */
  any?: boolean;
}

/** Nobody can type this name. */
export const behind = (name: string): string => `${name}°`;

/** A running quantity that an enclosing Σ goes through. */
export interface Folded {
  axis: RunningAxis;
  base: number;
}

/** Everything the meaning of an expression depends on besides the expression. */
export interface Env {
  /** Names are looked up from here. */
  line: Line;
  frame: Frame;
  names: ReadonlyMap<string, Local>;
  /** 0: things as they are. 1: with every nudge applied once. */
  level: number;
  folded: ReadonlyMap<Entry, Folded>;
  /** When set, only this running quantity moves: the step to the next member. */
  only?: Entry;
  /** Names whose nudge nobody has given, but which move all the same: `dx` is left open. */
  opened?: ReadonlySet<string>;
  /** Inside the definition of a sequence: the name under which its earlier terms are kept. */
  self?: { name: string; known: string; first: number };
}

export function withName(env: Env, name: string, slot: number, shallow?: boolean): Env {
  const names = new Map(env.names);
  const before = names.get(name);
  if (!shallow) names.delete(behind(name));
  else if (before && !before.shallow) names.set(behind(name), before);
  return { ...env, names: names.set(name, { slot, base: env.level, shallow }) };
}

/** The same for an input of a function. */
export function withInput(env: Env, name: string, slot: number): Env {
  const inside = withName(env, name, slot);
  const names = new Map(inside.names);
  return { ...inside, names: names.set(name, { slot, base: env.level, any: true }) };
}

/** What a name that has been taken over here means inside the definitions that are used. */
export function reaching(env: Env, name: string): Local | undefined {
  const local = env.names.get(name);
  return local?.shallow ? env.names.get(behind(name)) : local;
}

/** The same place, with every nudge taken away. */
export function atRest(env: Env): Env {
  if (env.level === 0) return env;
  const down = <K, T>(all: ReadonlyMap<K, T>) =>
    new Map([...all].map(([key, x]) => [key, { ...x, base: 0 }]));
  return { ...env, level: 0, names: down(env.names), folded: down(env.folded) };
}

/** The view from inside another definition: what is held fixed here does not reach there. */
export function throughName(env: Env, line: Line): Env {
  const held = [...env.names].filter(([, local]) => local.shallow).map(([name]) => name);
  if (!held.length) return { ...env, line, self: undefined };
  const names = new Map(env.names);
  for (const name of held) {
    const before = names.get(behind(name));
    names.delete(behind(name));
    if (before) names.set(name, before);
    else names.delete(name);
  }
  return { ...env, line, names, self: undefined };
}
