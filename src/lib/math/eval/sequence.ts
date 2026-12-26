import { children, flatName, walk, type Index, type Node, type Statement } from '../ast';
import { tick } from '../clock';
import { alone } from '../num/calculus';
import { MathError, NotFound, type Value } from '../value';
import type { Line } from '../world-types';
import { placeIn, type RunningAxis } from './axis';
import { mix, type Code } from './code';
import type { Compiler } from './compile';
import type { Bound, Entry, Kept, Locals, Run } from './entry';
import { Trouble, withName, type Env, type Host } from './frame';
import type { World } from './world';

/**
 * Sequences: `a_n = 1/n^2` has a formula for every `n`, and in `x_{n+1} = x_n + v_n dt` each term is
 * built from the ones before. Several can be built from each other, like a place and a speed. Then
 * they are worked out together, one step after the other.
 */

type Rule = Extract<Statement, { k: 'recur' }>;

interface Names {
  lookup(name: string, from: Line): Entry | undefined;
}

/** A sequence whose definition mentions another one, or itself. */
interface Mention {
  /** What it is called there. */
  base: string;
  of: Entry;
  /** `x_{n+c}`: that `c`. Unknown for `x_{2n}`. */
  offset?: number;
  /** Whether it takes part in every term. In `F_n = {n < 2: 1, F_{n-1} + F_{n-2}}` it does not. */
  always: boolean;
}

export const ruleOf = (entry: Entry | undefined): Rule | undefined =>
  entry?.st.k === 'recur' ? entry.st : undefined;

/** `x_n` is called `x`. */
const nameOf = (entry: Entry): string => entry.name!.slice(0, -1);
const termName = (name: string, k: number): string => (k < 0 ? `${name}_{${k}}` : `${name}_${k}`);

/** Not everything in here is always worked out, or not for this `n`. */
const NOT_ALWAYS = new Set<Node['k']>(['cases', 'when', 'big', 'fun', 'int', 'lim', 'deriv', 'logic']);

function mentionsIn(entry: Entry, names: Names): Mention[] {
  const rule = ruleOf(entry);
  const found: Mention[] = [];
  if (!rule) return found;
  const visit = (node: Node, always: boolean): void => {
    if (node.k === 'index') {
      const of = sequenceAt(node, entry.line, names);
      if (of) found.push({ base: flatName(node.of)!, of, offset: offsetOf(node.sub[0], rule.index), always });
    }
    const inside = always && !NOT_ALWAYS.has(node.k);
    for (const child of children(node)) visit(child, inside);
  };
  visit(rule.body, true);
  return found;
}

/** The sequence that `a_n` is a term of. */
function sequenceAt(node: Index, line: Line, names: Names): Entry | undefined {
  const label = flatName(node);
  const base = flatName(node.of);
  if (base === null || (label !== null && names.lookup(label, line))) return undefined;
  const of = names.lookup(`${base}_`, line);
  return ruleOf(of) && of;
}

/** Built-in functions of whole numbers: which of their inputs, and the first one that makes sense. */
const OF_WHOLE = new Map<string, readonly (number | undefined)[]>([
  ['binom', [0, 0]],
  ['poisson', [0]],
  ['choose', [undefined, 0]],
  ['isprime', [1]],
  ['gcd', [1, 1]],
  ['lcm', [1, 1]]
]);

/**
 * Where counting with `n` begins in `a_n + b_{n+1}` or `Σ_{k=1}^n a_k` when no line says it.
 * Undefined when nothing in there is counted with `n`.
 */
export function countedFrom(written: Node, n: string, line: Line, names: Names): number | undefined {
  let start: number | undefined;
  const from = (first: number, offset: number | undefined): void => {
    if (offset !== undefined) start = Math.max(start ?? -Infinity, first - offset);
  };
  walk(written, (node) => {
    if (node.k === 'index') {
      const of = sequenceAt(node, line, names);
      if (of) from(firstTerm(of), offsetOf(node.sub[0], n));
    } else if (node.k === 'big' && node.to && flatName(node.to) === n) {
      from(node.from?.k === 'num' ? node.from.v : 1, 0);
    } else if (node.k === 'call') {
      const name = flatName(node.f);
      const inputs = name === null || names.lookup(name, line) ? undefined : OF_WHOLE.get(name);
      inputs?.forEach((first, k) => {
        if (first !== undefined && node.args[k]) from(first, offsetOf(node.args[k], n));
      });
    }
  });
  return start;
}

/** Whether terms far away take that many steps to reach: those that are built from each other. */
export function isStepwise(entry: Entry, seen = new Set<Entry>()): boolean {
  if (seen.has(entry)) return false;
  seen.add(entry);
  return !!entry.bound?.begins || [...entry.deps].some((dep) => isStepwise(dep, seen));
}

/** The 1 of `n + 1`. */
function offsetOf(sub: Node, index: string): number | undefined {
  if (sub.k === 'sym') return sub.name === index ? 0 : undefined;
  if (sub.k !== 'bin' || (sub.op !== '+' && sub.op !== '-')) return undefined;
  const [a, b] = [sub.a, sub.b];
  if (b.k === 'num' && a.k === 'sym' && a.name === index) return sub.op === '+' ? b.v : -b.v;
  return a.k === 'num' && b.k === 'sym' && b.name === index && sub.op === '+' ? a.v : undefined;
}

/**
 * The sequences that are built from each other, this one first: whatever it is built on, as long as
 * that is built on this one again. Empty for a sequence with a formula of its own.
 */
export function circleOf(entry: Entry, names: Names): Entry[] {
  const next = new Map<Entry, Entry[]>();
  const after = (from: Entry): Entry[] => {
    let all = next.get(from);
    if (!all) next.set(from, (all = mentionsIn(from, names).map(({ of }) => of)));
    return all;
  };
  const reach = (from: Entry): Set<Entry> => {
    const seen = new Set<Entry>();
    const todo = [...after(from)];
    for (let at = todo.pop(); at; at = todo.pop()) {
      if (seen.has(at)) continue;
      seen.add(at);
      todo.push(...after(at));
    }
    return seen;
  };
  const all = reach(entry);
  if (!all.has(entry)) return [];
  return [entry, ...[...all].filter((other) => other !== entry && reach(other).has(entry))];
}

/** One of the sequences that are worked out together. */
interface Member {
  entry: Entry;
  rule: Rule;
  mentions: readonly Mention[];
  /** The terms that somebody gave. */
  starts: ReadonlyMap<number, Entry>;
  /** Its first term. */
  first: number;
}

function membersOf(entry: Entry, host: Host): Member[] {
  const members = circleOf(entry, host).map((other): Member => {
    const starts = host.starts(nameOf(other), other.line);
    const mentions = mentionsIn(other, host);
    // F_n = {n < 2: 1, F_{n-1} + F_{n-2}} says itself how it begins
    const begins = mentions.every(({ always }) => !always) ? 0 : -Infinity;
    const first = starts.size ? Math.min(...starts.keys()) : begins;
    return { entry: other, rule: ruleOf(other)!, mentions, starts, first };
  });
  const memberOf = (other: Entry) => members.find((m) => m.entry === other);

  // a_n = -sin(x_n) begins where x does, and a_{n+1} = -sin(x_n) one later
  const open = members.filter(({ first }) => first === -Infinity);
  for (let isDone = !open.length, round = 0; !isDone; round++) {
    isDone = true;
    for (const member of open) {
      const { mentions, rule, first } = member;
      for (const { of, offset = Infinity } of mentions.filter(({ always }) => always)) {
        const other = memberOf(of)?.first ?? -Infinity;
        member.first = Math.max(member.first, other + rule.shift - offset);
      }
      if (member.first !== first) isDone = false;
    }
    // each of them waits for the other
    if (round > open.length) for (const member of open) member.first = -Infinity;
    if (round > open.length) break;
  }

  for (const { entry: at, rule, mentions, starts, first } of members) {
    const name = nameOf(at);
    const trouble = (message: string) =>
      at === entry
        ? new Trouble(message, rule.at)
        : new Trouble(`${name} does not work yet.`, undefined, at, name);
    if (!starts.size && mentions.some(({ of, always }) => of === at && always)) {
      throw trouble(
        `Each ${name} is built from the one before, so it needs a first one. ` +
          `Add a line like ${name}_0 = 1.`
      );
    }
    if (first === -Infinity) {
      const names = members.map((member) => nameOf(member.entry)).sort();
      throw new Trouble(
        `${names.slice(0, -1).join(', ')} and ${names.at(-1)} are built from each other, so they ` +
          `need something to begin with. Add a line like ${names[0]}_0 = 1.`,
        rule.at
      );
    }
    if (!starts.size) continue;
    const { next } = beginning(first, starts);
    for (const { of, offset, always } of mentions) {
      if (!always || offset === undefined) continue;
      const needed = next - rule.shift + offset;
      if (needed >= (memberOf(of)?.first ?? -Infinity)) continue;
      const [here, there] = [termName(name, next), termName(nameOf(of), needed)];
      throw trouble(
        `${here} is built from ${there}, which nobody has given. ` +
          `Add a line like ${of === at ? here : there} = 1.`
      );
    }
  }
  return members;
}

/** Where a sequence starts: at the earliest term there is, otherwise at 1. */
export const firstTerm = (entry: Entry): number => entry.bound?.begins?.first ?? 1;

/** How far `n` goes on the board. Undefined when nobody says, and then a sequence goes on. */
export function lastTerm(world: World, entry: Entry, n: string): number | undefined {
  const counter = world.lookup(n, entry.line);
  if (!counter?.axis) return undefined;
  world.settle(counter);
  world.follow(entry, counter);
  return counter.error ? undefined : Math.max(counter.axis.from, counter.axis.to);
}

/** How far sequences that are built from each other have been worked out. */
export interface Progress {
  readonly known: readonly Value[][];
  /** Those that are being worked out right now. */
  readonly busy: boolean[];
  v: Locals;
}

/** What earlier terms are called inside the definition of a sequence. */
export interface Self {
  /** The name under which the progress is kept. Nobody can type it. */
  known: string;
  terms: ReadonlyMap<string, Term>;
}
type Term = (sofar: Progress, k: number) => Value;

/**
 * The terms worked out so far. Asking for `x_1`, `x_2`, `x_3` in turn must not start over every
 * time.
 */
class KeptTerms implements Kept {
  private by = new Map<number, Progress>();
  private last: readonly Value[] = [];
  private readonly place: () => number;

  constructor(
    axes: readonly RunningAxis[],
    /** Slots whose values the terms depend on. */
    private readonly outside: readonly number[],
    /** How many sequences there are. */
    private readonly many: number
  ) {
    this.place = axes.length ? placeIn(axes) : () => 0;
  }

  at(v: Locals): Progress {
    const { outside, many } = this;
    if (outside.some((slot, k) => this.last[k] !== v[slot])) {
      this.by.clear();
      this.last = outside.map((slot) => v[slot]);
    }
    const where = this.place();
    let sofar = this.by.get(where);
    if (!sofar) {
      const known = Array.from({ length: many }, (): Value[] => []);
      this.by.set(where, (sofar = { known, busy: known.map(() => false), v }));
    }
    sofar.v = v;
    return sofar;
  }

  clear(): () => void {
    const { by, last } = this;
    this.by = new Map();
    return () => {
      this.by = by;
      this.last = last;
    };
  }
}

const FARTHEST_TERM = 1e6;

type Terms = { code: Code } & Pick<Bound, 'begins'>;

/** The definition of a sequence, as a function of its index, which is in `slot`. */
export function terms(c: Compiler, entry: Entry, env: Env, slot: number): Terms {
  const members = membersOf(entry, c.host);
  return members.length ? stepByStep(c, members, env, slot) : byFormula(c, entry, env, slot);
}

const givenTerms = (c: Compiler, starts: ReadonlyMap<number, Entry>, env: Env, line: Line) =>
  [...starts].map(([k, start]) => [k, c.defined(start, { ...env, line })] as const);

/** The earliest term, and the first one that nobody has given. */
function beginning(first: number, starts: ReadonlyMap<number, unknown>): NonNullable<Bound['begins']> {
  let next = first;
  while (starts.has(next)) next++;
  return { first, next };
}

function byFormula(c: Compiler, entry: Entry, env: Env, slot: number): Terms {
  const { index, shift, body } = ruleOf(entry)!;
  const starts = givenTerms(c, c.host.starts(nameOf(entry), entry.line), env, entry.line);
  const start = new Map(starts.map(([k, code]) => [k, code.run]));
  const formula = c.code(body, withName(env, index, slot));
  const run: Run = (v) => {
    const k = v[slot];
    if (typeof k !== 'number' || !Number.isInteger(k)) return NaN;
    const given = start.get(k);
    if (given) return given(v);
    v[slot] = k - shift;
    return formula.run(v);
  };
  const { js } = formula;
  const text =
    js && !js.bool && !starts.length && shift === 0
      ? { pre: js.pre, out: `(Number.isInteger(v${slot})?${js.out}:NaN)` }
      : undefined;
  const code = c.without([slot], mix([formula, ...starts.map(([, code]) => code)], run, text));
  if (start.size) return { code, begins: beginning(Math.min(...start.keys()), start) };
  // E_n = v_n^2/2 begins where v does
  const firsts = mentionsIn(entry, c.host).flatMap(({ of, offset }) => {
    const { first } = of.bound?.begins ?? {};
    return first === undefined || offset === undefined ? [] : [first + shift - offset];
  });
  return { code, begins: firsts.length ? beginning(Math.max(...firsts), start) : undefined };
}

function stepByStep(c: Compiler, members: readonly Member[], env: Env, slot: number): Terms {
  const { host } = c;
  const [{ entry, first, starts }] = members;
  const memo = env.frame.slot();
  const known = `…${nameOf(entry)}`;
  const slots = members.map((_, m) => (m ? env.frame.slot() : slot));
  const steps: Run[] = [];
  const given: Map<number, Run>[] = [];

  const reach = members.map(({ entry, rule, first }, m): Term => {
    const name = nameOf(entry);
    return (sofar, k) => {
      if (k < first) return NaN;
      const mine = sofar.known[m];
      const at = k - first;
      if (at < mine.length) return mine[at];
      if (sofar.busy[m]) {
        throw new MathError(`${termName(name, k)} is not known yet at that point. Use only earlier terms.`);
      }
      if (at > FARTHEST_TERM) {
        throw new NotFound(`${name}_${k} is too far away to get there step by step.`);
      }
      host.spend(at - mine.length);
      const { v } = sofar;
      sofar.busy[m] = true;
      for (let j = first + mine.length; j <= k; j++) {
        tick();
        const start = given[m].get(j);
        v[slots[m]] = j - rule.shift;
        mine.push(start ? start(v) : steps[m](v));
      }
      sofar.busy[m] = false;
      return mine[at];
    };
  });

  const codes = members.flatMap(({ entry: at, rule, mentions, starts }, m) => {
    const compile = (): Code[] => {
      const inside = withName({ ...env, line: at.line }, rule.index, slots[m]);
      const names = new Map(
        mentions.flatMap(({ base, of }) => {
          const which = members.findIndex((other) => other.entry === of);
          return which < 0 ? [] : [[base, reach[which]] as const];
        })
      );
      const step = c.code(rule.body, { ...withName(inside, known, memo), self: { known, terms: names } });
      const begin = givenTerms(c, starts, env, at.line);
      steps[m] = step.run;
      given[m] = new Map(begin.map(([k, code]) => [k, code.run]));
      return [step, ...begin.map(([, code]) => code)];
    };
    if (at === entry) return compile();
    try {
      entry.deps.add(at);
      at.users.add(entry);
      return c.within(at, compile);
    } catch (e) {
      if (!(e instanceof MathError)) throw e;
      throw new Trouble(`${nameOf(at)} does not work yet.`, undefined, at, nameOf(at));
    }
  });

  const all = mix(codes, () => NaN);
  const own = [...slots, memo];
  const store = new KeptTerms(all.axes, all.reads.filter((k) => !own.includes(k)), members.length);
  c.kept.push(store);
  const run: Run = (v) => {
    const k = v[slot];
    if (typeof k !== 'number' || !Number.isInteger(k) || k < first) return NaN;
    const sofar = store.at(v);
    if (k - first < sofar.known[0].length) return sofar.known[0][k - first];
    v[memo] = sofar as unknown as Value;
    try {
      return alone(() => reach[0](sofar, k));
    } catch (e) {
      sofar.busy.fill(false);
      throw e;
    }
  };
  return { code: c.without(own, { ...all, run }), begins: beginning(first, starts) };
}

/** `x_{n-1}` inside the definition of `x`, or of something that `x` is built from. */
export function earlier(c: Compiler, self: Self, term: Term, at: Code, env: Env): Code {
  const { slot } = env.names.get(self.known)!;
  return mix([at, c.local(slot)], (v) => {
    const k = at.run(v);
    if (typeof k !== 'number' || !Number.isInteger(k)) return NaN;
    return term(v[slot] as unknown as Progress, k);
  });
}
