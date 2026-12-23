import { flatName, type Index, type Node } from '../ast';
import { entry as entryOf } from '../num/ops';
import { MathError, type Value } from '../value';
import { placeIn, type RunningAxis } from './axis';
import { mix, type Code } from './code';
import { change } from './change';
import type { Compiler } from './compile';
import type { Entry, Kept, Locals, Run } from './entry';
import { Trouble, withName, type Env } from './frame';
import { looksBack } from './unfold';

/**
 * `x_1`, `v_max`, `A_{1,2}`, `x_{n+1}`: a name with a label, an entry of a vector, or a term of a
 * sequence, in this order.
 */
export function index(c: Compiler, node: Index, env: Env): Code {
  const label = flatName(node);
  if (label !== null && (env.names.has(label) || c.host.lookup(label, env.line))) {
    return c.name(label, env);
  }
  const base = flatName(node.of);
  const [sub] = node.sub;
  const single = node.sub.length === 1;
  if (single && env.self && base === env.self.name) return earlier(c, env.self, sub, env);

  if (base !== null && !env.names.has(base)) {
    const sequence = single ? c.host.lookup(`${base}_`, env.line) : undefined;
    if (sequence) return c.invoke(c.procOf(sequence, env), [c.code(sub, env)], env);

    const entry = c.host.lookup(base, env.line);
    if (label !== null) {
      if (label.startsWith('d')) {
        const moved = change(c, label.slice(1), env);
        if (moved) return moved;
      }
      if (!entry && sub.k === 'sym' && env.names.has(sub.name)) {
        // i counts something: either a_1, a_2 … are written out, or it is a that is missing
        return numbered(c, base, sub, env) ?? c.open(base, env);
      }
      const plain = !entry || entry.role === 'number' || entry.role === 'running';
      if (plain || isJustLabel(c, sub, env)) return c.open(label, env);
    } else if (!entry) {
      return (single ? numbered(c, base, sub, env) : undefined) ?? c.open(base, env);
    }
  }
  const of = c.code(node.of, env);
  const at = node.sub.map((n) => c.code(n, env));
  const runs = at.map((a) => a.run);
  return mix([of, ...at], (v) => {
    const places = runs.map((r) => r(v));
    return entryOf(of.run(v), places);
  });
}

/** `a_i` when `a_1 = 3`, `a_2 = 5`, `a_3 = 8` are lines of their own. */
function numbered(c: Compiler, base: string, sub: Node, env: Env): Code | undefined {
  const given = [...c.host.starts(base, env.line)];
  if (!given.length) return undefined;
  const at = c.code(sub, env);
  const all = given.map(([k, entry]) => [k, c.defined(entry, env)] as const);
  const runs = new Map(all.map(([k, code]) => [k, code.run]));
  return mix([at, ...all.map(([, code]) => code)], (v) => {
    const k = at.run(v);
    return (typeof k === 'number' ? runs.get(k)?.(v) : undefined) ?? NaN;
  });
}

/** The `max` of `v_max`, as opposed to the `n` of `v_n`. */
function isJustLabel(c: Compiler, sub: Node, env: Env): boolean {
  if (sub.k === 'num') return false;
  if (sub.k !== 'sym') return true;
  return sub.name.length > 1 && !env.names.has(sub.name) && !c.host.lookup(sub.name, env.line);
}

/**
 * The terms worked out so far. Asking for `x_1`, `x_2`, `x_3` in turn must not start over every
 * time.
 */
class KeptTerms implements Kept {
  private by = new Map<number, Value[]>();
  private last: readonly Value[] = [];
  private readonly place: () => number;

  constructor(
    axes: readonly RunningAxis[],
    /** Slots whose values the terms depend on. */
    private readonly outside: readonly number[]
  ) {
    this.place = axes.length ? placeIn(axes) : () => 0;
  }

  at(v: Locals): Value[] {
    const { outside } = this;
    if (outside.some((slot, k) => this.last[k] !== v[slot])) {
      this.by.clear();
      this.last = outside.map((slot) => v[slot]);
    }
    const where = this.place();
    let known = this.by.get(where);
    if (!known) this.by.set(where, (known = []));
    return known;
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

/** The definition of a sequence, as a function of `n`, which is in `slot`. */
export function terms(c: Compiler, entry: Entry, env: Env, slot: number): Code {
  const { index: n, shift, body } = entry.st as Extract<Entry['st'], { k: 'recur' }>;
  const name = entry.name!.slice(0, -1);
  const starts = [...c.host.starts(name, entry.line)].map(
    ([k, start]) => [k, c.defined(start, { ...env, line: entry.line })] as const
  );
  const start = new Map(starts.map(([k, code]) => [k, code.run]));
  const inside = withName(env, n, slot);

  if (!looksBack(body, name)) {
    const formula = c.code(body, inside);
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
    return c.without([slot], mix([formula, ...starts.map(([, code]) => code)], run, text));
  }

  if (!starts.length) {
    throw new Trouble(
      `Each ${name} is built from the one before, so it needs a first one. ` +
        `Add a line like ${name}_0 = 1.`,
      entry.st.at
    );
  }
  const memo = env.frame.slot();
  const first = Math.min(...start.keys());
  const known = `…${name}`;
  const step = c.code(body, {
    ...withName(inside, known, memo),
    self: { name, known, first }
  });
  const all = mix([step, ...starts.map(([, code]) => code)], () => NaN);
  const store = new KeptTerms(
    all.axes,
    all.reads.filter((k) => k !== slot && k !== memo)
  );
  c.kept.push(store);

  const run: Run = (v) => {
    const k = v[slot];
    if (typeof k !== 'number' || !Number.isInteger(k) || k < first) return NaN;
    const sofar = store.at(v);
    const at = k - first;
    if (at < sofar.length) return sofar[at];
    if (at > FARTHEST_TERM) {
      throw new MathError(`${name}_${k} is too far away to get there step by step.`);
    }
    c.host.spend(at - sofar.length);
    v[memo] = sofar as unknown as Value;
    for (let j = first + sofar.length; j <= k; j++) {
      const given = start.get(j);
      v[slot] = j - shift;
      sofar.push(given ? given(v) : step.run(v));
    }
    return sofar[at];
  };
  return c.without([slot, memo], { ...all, run });
}

/** `x_{n-1}` inside the definition of `x`. */
function earlier(c: Compiler, self: NonNullable<Env['self']>, sub: Node, env: Env): Code {
  const { name, known, first } = self;
  const at = c.code(sub, env);
  const { slot } = env.names.get(known)!;
  return mix([at, c.local(slot)], (v) => {
    const k = at.run(v);
    if (typeof k !== 'number' || !Number.isInteger(k) || k < first) return NaN;
    const sofar = v[slot] as unknown as readonly Value[];
    if (k - first < sofar.length) return sofar[k - first];
    throw new MathError(`${name}_${k} is not known yet at that point. Use only earlier terms.`);
  });
}
