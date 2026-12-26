import { children, COUNTING, flatName, sym, walk, type CmpOp, type Node } from '../ast';
import { tick } from '../clock';
import { builtin } from '../names';
import { alone } from '../num/calculus';
import { chose } from '../num/choices';
import { truthy } from '../num/ops';
import { Total } from '../num/total';
import { isList, isMatrix, isVector, MathError, type Value } from '../value';
import { everyMember, isBorrowed, layAxis, newAxis, type RunningAxis } from './axis';
import { mix, spread, type Code, type Js } from './code';
import type { Compiler } from './compile';
import type { Entry, Kept, Locals } from './entry';
import { throughName, withName, type Env, type Folded, type Frame } from './frame';
import { newPile, pileText, type FoldKind } from './pile';
import { commonPlaces, countersIn, entriesOf, placesOf } from './places';
import { plainNumber } from './values';

/**
 * Adding up, and everything else that turns many values into one.
 *
 * `Σ x² dx` goes through every piece of whatever runs inside it. What is under the Σ says which
 * quantities to go through (`Σ_x`), which pieces to take (`Σ_{t<T}`), or which list to count
 * through (`Σ_i w_i x_i`).
 */

type Order = '<' | '<=' | '>' | '>=';

/** A running quantity to go through, and the part of it to take. */
interface Loop {
  entry: Entry;
  axis: RunningAxis;
  /** Cuts the interval into pieces first, when its ends or its step depend on something here. */
  lay?: { ends: Code[]; go: (...ends: number[]) => void };
  cuts: { op: Order; limit: Code }[];
}

/** A name that takes the value of every entry, or of every place in a list. */
interface Member {
  slot: number;
  uses: Code[];
  values(v: Locals): readonly Value[];
}

export function fold(
  c: Compiler,
  kind: string,
  body: Node,
  over: readonly Node[] | undefined,
  env: Env
): Code {
  const how = kind as FoldKind;
  const asked = whatToFold(c, body, over ?? [], env);
  const { inside } = asked;
  const first = c.code(body, inside);

  // Σ without anything under it takes all that runs in what it adds
  const running = runningIn(c, body, first, inside);
  const targets = over ? asked.pick(running) : running;
  if (!targets.length && !asked.members.length) return how === 'list' ? first : collapse(c, how, body, first, env);

  const folded = new Map<Entry, Folded>(env.folded);
  const loops = targets.map((entry): Loop => {
    const follows = c.follows(c.use(entry).on, env);
    const axis = follows ? newAxis(entry, entry.name!) : (env.folded.get(entry)?.axis ?? entry.axis!);
    folded.set(entry, { axis, base: env.level });
    return { entry, axis, lay: follows ? layOut(c, entry, axis, env) : undefined, cuts: [] };
  });
  const deep: Env = { ...inside, folded };
  const same = env.level === 0 && loops.every((l) => !l.lay);
  const value = same ? first : c.code(body, deep);

  const slots = asked.members.map((m) => m.slot);
  const conditions: Code[] = [];
  for (const item of asked.conditions) {
    if (!cutOff(c, item, loops, slots, deep)) conditions.push(c.code(item, deep));
  }

  const parts = [
    value,
    ...conditions,
    ...loops.flatMap((l) => [...(l.lay?.ends ?? []), ...l.cuts.map((cut) => cut.limit)]),
    ...asked.members.flatMap((m) => m.uses)
  ];
  const quick =
    how === 'sum' && loops.length === 1 && !conditions.length && !slots.length
      ? runningTotal(c, loops[0], value, env.frame)
      : undefined;
  const code = mix(
    parts,
    quick?.run ?? ((v) => gather(c, how, loops, asked.members, conditions, value, v)),
    quick ? quick.js : slots.length ? undefined : gatherText(c, how, loops, conditions, value)
  );

  // the result no longer depends on where in x we are, but it does on how x is cut
  const on = new Map(code.on);
  for (const { entry } of loops) on.delete(entry.name!);
  for (const { entry } of loops) for (const [name, by] of c.use(entry).on) on.set(name, by);
  const axes = code.axes.filter((ax) => !loops.some((l) => l.axis === ax));
  return c.keep(c.without(slots, { ...code, axes, on }), env.frame);
}

// ------------------------------------------------------------------ what to go through

interface Asked {
  /** The names under the Σ that stand for entries, already bound. */
  inside: Env;
  members: Member[];
  conditions: Node[];
  /** Which of the quantities that run in the body are meant. */
  pick(running: readonly Entry[]): Entry[];
}

function whatToFold(c: Compiler, body: Node, over: readonly Node[], env: Env): Asked {
  const members: Member[] = [];
  const conditions: Node[] = [];
  const named: Entry[] = [];
  const byCondition: Node[] = [];
  let inside = env;

  const isFree = (name: string) => !env.names.has(name) && !c.host.lookup(name, env.line);
  const bind = (name: string, uses: Code[], values: Member['values']) => {
    const slot = env.frame.slot();
    inside = withName(inside, name, slot);
    members.push({ slot, uses, values });
  };
  /** `Σ_i w_i x_i`: `i` goes through as many places as the vectors have. */
  const count = (name: string): boolean => {
    const places = placesOf(c, body, name, env);
    if (!places.length) return false;
    bind(name, places.flatMap((p) => p.uses), (v) => commonPlaces(places, v));
    return true;
  };

  if (!over.length) countersIn(body).filter(isFree).forEach(count);
  for (const item of over) {
    const name = flatName(item);
    if (name !== null) {
      const entry = env.names.has(name) ? undefined : c.host.lookup(name, env.line);
      if (entry?.role === 'running') named.push(entry);
      // in Σ_i a_i Σ_i b_i every sum has an i of its own
      else if (!((isFree(name) || COUNTING.has(name)) && count(name))) throw notRunning(c, name, env);
      continue;
    }
    const element = item.k === 'cmp' && item.ops[0] === 'in' ? flatName(item.items[0]) : null;
    if (element !== null && item.k === 'cmp' && (isFree(element) || !runs(c, element, env))) {
      const [, from] = item.items;
      if (from.k === 'run') {
        throw new MathError(
          `Between two numbers there is no end of values. Let ${element} run first, ` +
            `like ${element} = 0 → 3, and it goes through them in steps.`
        );
      }
      const list = c.code(from, env);
      bind(element, [list], (v) => entriesOf(list.run(v)));
      continue;
    }
    for (const name of countersIn(body)) {
      if (isFree(name) && mentionsName(item, name) && !inside.names.has(name)) count(name);
    }
    byCondition.push(item);
    conditions.push(...split(item));
  }

  const pick = (running: readonly Entry[]): Entry[] => {
    const all = new Set(named);
    for (const item of byCondition) {
      const here = runningIn(c, item, c.code(item, inside), inside);
      if (here.some((e) => all.has(e))) continue;
      const chosen = choose(c, item, here, running, body, inside);
      if (!chosen.length && !members.length) throw notRunning(c, firstName(item) || 'x', env);
      for (const e of chosen) all.add(e);
    }
    return [...all];
  };
  return { inside, members, conditions, pick };
}

const runs = (c: Compiler, name: string, env: Env): boolean =>
  !env.names.has(name) && c.host.lookup(name, env.line)?.role === 'running';

/**
 * `Σ_{t<T} v(t) dt` adds over `t`, not over `T`, even when both run. What tells them apart: `t` is
 * in what is being added, with its `dt` next to it. For whole numbers, `Σ_{i<j}` means all pairs.
 */
function choose(
  c: Compiler,
  condition: Node,
  here: readonly Entry[],
  running: readonly Entry[],
  body: Node,
  env: Env
): Entry[] {
  const both = here.filter((e) => running.includes(e));
  if (both.length === 1) return both;
  if (both.length > 1) {
    const nudged = nudgesIn(body);
    const cut = both.filter((e) => nudged.has(`d${e.name}`));
    if (cut.length) return cut;
    if (both.every((e) => COUNTING.has(e.name!))) return both;
  }
  const among = both.length ? both : here;
  const sides = condition.k === 'cmp' ? condition.items : [condition];
  for (const side of sides) {
    const found = runningIn(c, side, c.code(side, env), env).filter((e) => among.includes(e));
    if (found.length) return found;
  }
  return [];
}

/** Everything that runs in an expression, including the `x` of a lonely `dx`. */
export function runningIn(c: Compiler, node: Node, code: Code, env: Env): Entry[] {
  const all = new Set(code.axes.map((ax) => ax.entry));
  for (const nudge of nudgesIn(node)) {
    const name = nudge.slice(1);
    if (env.names.has(nudge) || !runs(c, name, env)) continue;
    all.add(c.host.lookup(name, env.line)!);
  }
  return [...all];
}

/** The `dx`, `dt` … written in an expression, except inside a Σ or ∫ of its own. */
function nudgesIn(node: Node): Set<string> {
  const all = new Set<string>();
  walk(node, (n) => {
    if (n.k === 'sym' && n.name.length > 1 && n.name.startsWith('d')) all.add(n.name);
    if (n.k === 'int' || (n.k === 'big' && n.v === undefined)) return false;
    const name = n.k === 'call' ? flatName(n.f) : null;
    const how = name === null ? undefined : builtin(name)?.how;
    return how !== 'fold' && how !== 'scan' && how !== 'gather';
  });
  return all;
}

const mentionsName = (node: Node, name: string): boolean =>
  (node.k === 'sym' && node.name === name) || children(node).some((n) => mentionsName(n, name));

function firstName(node: Node): string {
  if (node.k === 'sym') return node.name;
  for (const child of children(node)) {
    const name = firstName(child);
    if (name) return name;
  }
  return '';
}

function notRunning(c: Compiler, name: string, env: Env): MathError {
  if (env.names.has(name)) return hidden(name);
  const example = COUNTING.has(name) ? `${name} = 1 → 10` : `${name} = 0 → 3`;
  const known = c.host.lookup(name, env.line);
  return new MathError(
    `${name} ${known ? 'is a single value' : 'does not run yet'}, so there is nothing to go through. ` +
      `Let it run, like ${example}.`
  );
}

const hidden = (name: string): MathError =>
  new MathError(
    `Here ${name} is an input, a single number, so nothing runs. Add over another letter: ` +
      `let t = 0 → 3 run and take the pieces with t < ${name}.`
  );

/** `a < x < b` is two conditions, and so is `x > a and x < b`. */
function split(node: Node): Node[] {
  if (node.k === 'logic' && node.op === 'and') return node.items.flatMap(split);
  if (node.k !== 'cmp') return [node];
  return node.ops.map((op, k) => ({
    k: 'cmp',
    ops: [op],
    items: [node.items[k], node.items[k + 1]],
    at: node.at
  }));
}

// ------------------------------------------------------------------ intervals and conditions

/** The interval of a quantity, cut again for the values its ends or its step have here. */
function layOut(c: Compiler, entry: Entry, axis: RunningAxis, env: Env): Loop['lay'] {
  const run = entry.body as Extract<Node, { k: 'run' }>;
  const there = throughName(env, entry.line);
  const step = `d${entry.name}`;
  const ends = [c.code(run.from, there), c.code(run.to, there)];
  if (there.names.has(step) || c.host.lookup(step, entry.line)) ends.push(c.code(sym(step), there));
  let last: number[] = [];
  return {
    ends,
    go: (...now) => {
      if (now.every((x, k) => x === last[k])) return;
      layAxis(axis, now[0], now[1], now[2]);
      last = now;
    }
  };
}

const ORDER: ReadonlySet<CmpOp> = new Set(['<', '<=', '>', '>=']);
const FLIPPED: Record<Order, Order> = { '<': '>', '<=': '>=', '>': '<', '>=': '<=' };

/**
 * `t < T` with `t` being added over: the pieces it leaves are next to each other, so it is enough
 * to find where they begin and end. Returns whether the condition was of that kind.
 */
function cutOff(
  c: Compiler,
  node: Node,
  loops: readonly Loop[],
  slots: readonly number[],
  env: Env
): boolean {
  if (node.k !== 'cmp' || node.ops.length !== 1 || !ORDER.has(node.ops[0])) return false;
  const op = node.ops[0] as Order;
  const [a, b] = node.items;
  for (const [mine, other, way] of [[a, b, op], [b, a, FLIPPED[op]]] as const) {
    const name = flatName(mine);
    if (name === null || env.names.has(name)) continue;
    const loop = loops.find((l) => l.entry === c.host.lookup(name, env.line));
    if (!loop) continue;
    const limit = c.code(other, env);
    if (limit.axes.some((ax) => loops.some((l) => l.axis === ax))) continue;
    if (limit.reads.some((slot) => slots.includes(slot))) continue;
    loop.cuts.push({ op: way, limit });
    return true;
  }
  return false;
}

/**
 * The members between two places that satisfy every cut. A value a hair away from the limit counts
 * as being on it: 0.1 + 0.2 is not less than 0.3 just because a computer cannot write them down.
 */
function span(ax: RunningAxis, ops: readonly Order[], limits: readonly number[]): [number, number] {
  let lo = 0;
  let hi = ax.n;
  const slack = 1e-9 * ax.step;
  for (let k = 0; k < ops.length; k++) {
    const limit = limits[k];
    if (Number.isNaN(limit)) return [0, 0];
    const below = ops[k][0] === '<';
    const edge = ops[k] === '<' || ops[k] === '>=' ? limit - slack : limit + slack;
    const takes = (x: number) =>
      ops[k] === '<' ? x < edge : ops[k] === '<=' ? x <= edge : ops[k] === '>' ? x > edge : x >= edge;
    const first = below === ax.stride >= 0;
    let from = 0;
    let to = ax.n;
    while (from < to) {
      const middle = (from + to) >> 1;
      if (takes(ax.values[middle]) === first) from = middle + 1;
      else to = middle;
    }
    if (first) hi = Math.min(hi, from);
    else lo = Math.max(lo, from);
  }
  return [chose(lo), chose(Math.max(lo, hi))];
}

const spanHere = ({ axis, cuts }: Loop, v: Locals): [number, number] =>
  span(
    axis,
    cuts.map((cut) => cut.op),
    cuts.map((cut) => plainNumber(cut.limit.run(v)))
  );

// ------------------------------------------------------------------ going through

/** How much longer a piece takes when it is not compiled. */
const SLOW = 8;

function gather(
  c: Compiler,
  kind: FoldKind,
  loops: readonly Loop[],
  members: readonly Member[],
  conditions: readonly Code[],
  body: Code,
  v: Locals
): Value {
  const pile = newPile(kind);
  const visit = () => {
    for (const condition of conditions) if (!truthy(condition.run(v))) return;
    pile.add(body.run(v));
  };
  const throughMembers = (k: number): void => {
    if (k === members.length) return visit();
    const { slot } = members[k];
    const values = members[k].values(v);
    c.host.spend(SLOW * values.length);
    for (const x of values) {
      tick();
      v[slot] = x;
      throughMembers(k + 1);
    }
  };
  const throughLoops = (k: number): void => {
    if (k === loops.length) return throughMembers(0);
    const loop = loops[k];
    const { axis: ax } = loop;
    loop.lay?.go(...loop.lay.ends.map((end) => plainNumber(end.run(v))));
    const [lo, hi] = spanHere(loop, v);
    c.host.spend(SLOW * (hi - lo));
    const before = ax.i;
    try {
      for (let i = lo; i < hi; i++) {
        tick();
        ax.i = i;
        throughLoops(k + 1);
      }
    } finally {
      ax.i = before;
    }
  };
  throughLoops(0);
  return pile.total;
}

const isPlain = (code: Code): boolean => code.js !== undefined && !code.js.bool;

/** The same as one stretch of JavaScript, when everything in it is plain arithmetic. */
function gatherText(
  c: Compiler,
  kind: FoldKind,
  loops: readonly Loop[],
  conditions: readonly Code[],
  body: Code
): Js | undefined {
  const { w } = c;
  if (!isPlain(body) || !conditions.every((x) => x.js?.bool)) return undefined;
  if (!loops.every((l) => l.cuts.every((cut) => isPlain(cut.limit)))) return undefined;
  if (!loops.every((l) => l.lay?.ends.every(isPlain) ?? true)) return undefined;
  const pile = pileText(kind, w);
  if (!pile) return undefined;

  let text = `${body.js!.pre}${pile.add(body.js!.out)}`;
  for (const { js } of [...conditions].reverse()) text = `${js!.pre}if(${js!.out}){${text}}`;
  for (const loop of [...loops].reverse()) {
    const ax = w.hold(loop.axis);
    let ready = '';
    if (loop.lay) {
      const { ends, go } = loop.lay;
      ready = `${ends.map((e) => e.js!.pre).join('')}${w.hold(go)}(${ends.map((e) => e.js!.out)});`;
    }
    let part: { lo: string; hi: string } | undefined;
    if (loop.cuts.length) {
      const t = w.temp();
      const { pre, out } = spanText(c, loop);
      ready += `${pre}const ${t}=${out};`;
      part = { lo: `${t}[0]`, hi: `${t}[1]` };
    }
    const n = part ? `${part.hi}-${part.lo}` : `${ax}.n`;
    text = `${ready}${w.hold(c.host)}.spend(${n});${w.loop(loop.axis, text, part)}`;
  }
  return { pre: `${pile.start}{${text}}`, out: pile.out };
}

function spanText(c: Compiler, { axis, cuts }: Loop): Js {
  const { w } = c;
  const ops = w.hold(cuts.map((cut) => cut.op));
  const limits = cuts.map((cut) => cut.limit.js!.out).join();
  return {
    pre: cuts.map((cut) => cut.limit.js!.pre).join(''),
    out: `${w.hold(span)}(${w.hold(axis)},${ops},[${limits}])`
  };
}

/**
 * `s(T) = Σ_{t<T} v(t) dt` for every `T` at once: the pieces are the same each time, only how many
 * of them are taken changes. Adding them up once is enough.
 */
function runningTotal(
  c: Compiler,
  loop: Loop,
  body: Code,
  frame: Frame
): Pick<Code, 'run' | 'js'> | undefined {
  const { axis, cuts, lay } = loop;
  if (!cuts.length || lay || isBorrowed(axis)) return undefined;
  if (body.reads.length || body.axes.some((ax) => ax !== axis)) return undefined;
  const js = isPlain(body) ? body.js! : undefined;
  let fill: ((out: Float64Array) => void) | undefined;
  const totals = new KeptTotals(() => {
    c.host.spend(axis.n);
    const fast = js && c.w.numeric.ok ? (fill ??= c.w.filler([axis], js)) : undefined;
    return spread([axis], body.run, new Array(frame.size), fast, everyMember);
  });
  c.kept.push(totals);
  const text = js && cuts.every((cut) => isPlain(cut.limit)) ? spanText(c, loop) : undefined;
  return {
    run: (v) => totals.between(...spanHere(loop, v)),
    js: text && { pre: text.pre, out: `${c.w.hold(totals)}.over(${text.out})` }
  };
}

class KeptTotals implements Kept {
  private pieces: Float64Array | Value[] | undefined;
  /** `upTo[k]`: the first k pieces together. */
  private upTo: Float64Array | undefined;

  constructor(private readonly work: () => Float64Array | Value[]) {}

  between(lo: number, hi: number): Value {
    this.pieces ??= alone(this.work);
    if (this.pieces instanceof Float64Array) return this.over([lo, hi]);
    const pile = newPile('sum');
    for (let k = lo; k < hi; k++) pile.add(this.pieces[k]);
    return pile.total;
  }

  over([lo, hi]: readonly [number, number]): number {
    const upTo = (this.upTo ??= this.addUp());
    return lo === 0 ? upTo[hi] : upTo[hi] - upTo[lo];
  }

  private addUp(): Float64Array {
    const pieces = (this.pieces ??= alone(this.work)) as Float64Array;
    const all = new Float64Array(pieces.length + 1);
    const sum = new Total();
    pieces.forEach((x, k) => {
      sum.add(x);
      all[k + 1] = sum.value;
    });
    return all;
  }

  clear(): () => void {
    const { pieces, upTo } = this;
    this.pieces = undefined;
    this.upTo = undefined;
    return () => {
      this.pieces = pieces;
      this.upTo = upTo;
    };
  }
}

/** Nothing runs in it. A list or a vector still has something to go through. */
function collapse(c: Compiler, kind: FoldKind, body: Node, code: Code, env: Env): Code {
  const taken = [...env.names.keys()].find(
    (name) => mentionsName(body, name) && c.host.lookup(name, env.line)?.role === 'running'
  );
  const single = singleValue(c, body, env);
  return mix([code], (v) => {
    const x = code.run(v);
    if (!isList(x) && !isVector(x) && !isMatrix(x)) {
      if (taken) throw hidden(taken);
      throw new MathError(
        single
          ? `${single} is a single value here, so there is only one piece. Let it run, like ${single} = 0 → 3.`
          : 'Nothing runs in here, so there is nothing to go through. Let something run, like x = 0 → 3.'
      );
    }
    const pile = newPile(kind);
    for (const item of entriesOf(x)) pile.add(item);
    return pile.total;
  });
}

/** The name that was most likely meant to run: the one with a nudge, or else the first number. */
function singleValue(c: Compiler, body: Node, env: Env): string | undefined {
  const isNumber = (name: string) => {
    if (env.names.has(name)) return false;
    const role = c.host.lookup(name, env.line)?.role;
    return role === 'number';
  };
  const nudged = [...nudgesIn(body)].map((d) => d.slice(1)).find(isNumber);
  if (nudged) return nudged;
  let found: string | undefined;
  walk(body, (n) => {
    if (n.k === 'sym' && !found && isNumber(n.name)) found = n.name;
  });
  return found;
}
