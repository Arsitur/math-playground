import { tick } from '../clock';
import { settle } from '../num/total';
import type { Value } from '../value';
import { sizeOf, type RunningAxis } from './axis';
import type { Entry, Locals, Run } from './entry';

/**
 * A compiled expression.
 *
 * `run` works for every kind of value. When the whole thing is known to be plain arithmetic there
 * is also `js`, the same computation as JavaScript text, which is what makes a sum over 300 000
 * pieces follow a finger. The two must always agree; `tests/unit/eval/fast.test.ts` checks it.
 */
export interface Code {
  run: Run;
  /** Running quantities it varies over. */
  axes: readonly RunningAxis[];
  /** Slots of the frame it reads from outside. Slots it only uses internally do not count. */
  reads: readonly number[];
  /** Names on the board it follows, and who defines them (null: nobody yet). */
  on: ReadonlyMap<string, Entry | null>;
  js?: Js;
  /** Known without running anything. */
  known?: number;
}

export interface Js {
  /** Statements to run first. */
  pre: string;
  /** An expression. */
  out: string;
  /** Set when `out` is true or false. */
  bool?: boolean;
}

const NONE: readonly never[] = [];
const NOTHING: ReadonlyMap<string, Entry | null> = new Map();

export const constant = (value: Value): Code => ({
  run: () => value,
  axes: NONE,
  reads: NONE,
  on: NOTHING
});

/** A new expression made out of others: it varies over whatever they vary over. */
export function mix(parts: readonly Code[], run: Run, js?: Js): Code {
  return {
    run,
    axes: union(parts.map((p) => p.axes)),
    reads: union(parts.map((p) => p.reads)),
    on: together(parts.map((p) => p.on)),
    js
  };
}

export function union<T>(sets: readonly (readonly T[])[]): readonly T[] {
  let all: readonly T[] = NONE;
  for (const set of sets) {
    if (set.length === 0 || set === all) continue;
    if (all.length === 0) {
      all = set;
      continue;
    }
    const fresh = set.filter((item) => !all.includes(item));
    if (fresh.length) all = [...all, ...fresh];
  }
  return all;
}

export function together(
  maps: readonly ReadonlyMap<string, Entry | null>[]
): ReadonlyMap<string, Entry | null> {
  const full = maps.filter((m) => m.size > 0);
  if (full.length === 0) return NOTHING;
  if (full.length === 1 || full.every((m) => m === full[0])) return full[0];
  const all = new Map(full[0]);
  for (let i = 1; i < full.length; i++) for (const [name, entry] of full[i]) all.set(name, entry);
  return all;
}

/** Collects what the JavaScript text of one entry refers to, and turns text into functions. */
export class Writer {
  private readonly pool: unknown[] = [];
  private readonly names = new Map<unknown, string>();
  private readonly axisTags = new Map<RunningAxis, number>();
  private temps = 0;
  /** False while something the text relies on is not a plain number. Then `run` is used. */
  readonly numeric = { ok: false };

  /** A name for something from outside: an entry, a function, a number that may be dragged. */
  hold(thing: unknown): string {
    let name = this.names.get(thing);
    if (name === undefined) {
      name = `p${this.pool.length}`;
      this.pool.push(thing);
      this.names.set(thing, name);
    }
    return name;
  }

  temp(): string {
    return `t${this.temps++}`;
  }

  number(x: number): Js {
    // numbers someone may drag stay out of the text, so the engine keeps what it has learned
    const plain = Number.isInteger(x) && Math.abs(x) < 1000 && !Object.is(x, -0);
    return { pre: '', out: plain ? (x < 0 ? `(${x})` : String(x)) : this.hold(x) };
  }

  /** Makes sure `out` can be written twice without being worked out twice. */
  once(js: Js): Js {
    if (/^[\w.]+$/.test(js.out)) return js;
    const t = this.temp();
    return { ...js, pre: `${js.pre}const ${t}=${js.out};`, out: t };
  }

  private tag(ax: RunningAxis): number {
    let tag = this.axisTags.get(ax);
    if (tag === undefined) this.axisTags.set(ax, (tag = this.axisTags.size));
    return tag;
  }

  /** The value of a running quantity at the member being looked at. */
  at(ax: RunningAxis): string {
    return `x${this.tag(ax)}`;
  }

  /** Where the current member of `axes` is in a packed family. */
  place(axes: readonly RunningAxis[]): string {
    let text = '';
    for (const ax of axes) {
      const i = `i${this.tag(ax)}`;
      text = text ? `(${text})*${this.hold(ax)}.n+${i}` : i;
    }
    return text;
  }

  /**
   * Runs `inside` for every member, or for a part of them. `i` on the axis itself is kept in step
   * for the functions that are called on the way.
   */
  loop(ax: RunningAxis, inside: string, part?: { lo: string; hi: string }): string {
    const k = this.tag(ax);
    const a = this.hold(ax);
    const all = this.temp();
    const before = this.temp();
    return (
      `{const ${all}=${a}.values,${before}=${a}.i;` +
      `for(let i${k}=${part?.lo ?? 0};i${k}<${part?.hi ?? `${a}.n`};i${k}++){` +
      // a single loop can go on for seconds
      `if((i${k}&1023)===1023)${this.hold(tick)}(1024);` +
      `${a}.i=i${k};const x${k}=${all}[i${k}];${inside}}${a}.i=${before};}`
    );
  }

  /** `(numbers) => number` */
  build(params: readonly number[], axes: readonly RunningAxis[], js: Js): NumberFn | undefined {
    const head = axes
      .map((ax) => {
        const k = this.tag(ax);
        const a = this.hold(ax);
        return `const i${k}=${a}.i,x${k}=${a}.values[i${k}];`;
      })
      .join('');
    const args = params.map((slot) => `v${slot}`).join();
    return this.make(`return function(${args}){${head}${js.pre}return ${js.out}}`) as NumberFn | undefined;
  }

  /** `(out) => void`: works out every member of a family. */
  filler(axes: readonly RunningAxis[], js: Js): ((out: Float64Array) => void) | undefined {
    const each = `${js.pre}out[at++]=${js.out};`;
    const text = [...axes].reverse().reduce((inside, ax) => this.loop(ax, inside), each);
    return this.make(`return function(out){let at=0;${text}}`) as ((out: Float64Array) => void) | undefined;
  }

  private make(text: string): unknown {
    if (!speed.on) return undefined;
    const holds = this.pool.map((_, k) => `const p${k}=P[${k}];`).join('');
    const whole = holds + text;
    let factory = factories.get(whole);
    if (factory) {
      // Promote cache hit to most-recently-used position in ES Map iteration order.
      factories.delete(whole);
      factories.set(whole, factory);
    } else {
      try {
        // The text is assembled here from numbers and generated names, never from what was typed.
        factory = new Function('P', whole) as (pool: unknown[]) => unknown;
      } catch {
        speed.on = false;
        this.numeric.ok = false;
        return undefined;
      }
      if (factories.size >= MAX_FACTORIES) {
        const oldest = factories.keys().next().value;
        if (oldest !== undefined) factories.delete(oldest);
      }
      factories.set(whole, factory);
    }
    return factory(this.pool);
  }
}

/** Returns false when the host blocks dynamic `new Function` (for example under strict CSP). */
export function probeEvalAllowed(): boolean {
  try {
    new Function('return 1');
    return true;
  } catch {
    return false;
  }
}

/** Compiled text can be switched off, to check it against the plain version or to do without. */
export const speed = { on: true };

export type NumberFn = (...numbers: number[]) => number;

export const MAX_FACTORIES = 2000;

/** Same text, same function: dragging a number inside a formula does not compile anything. */
const factories = new Map<string, (pool: unknown[]) => unknown>();

/** Current number of cached compiled factories. */
export function factoryCacheSize(): number {
  return factories.size;
}

/** Clears the compiled factory cache (for tests). */
export function clearFactoryCacheForTests(): void {
  factories.clear();
}

/** `Total` as text: adding numbers without losing the small ones. */
export function addUp(w: Writer): { start: string; add: (x: string) => string; out: string } {
  const [s, c, m, x, a, t] = Array.from({ length: 6 }, () => w.temp());
  return {
    start: `let ${s}=0,${c}=0,${m}=0;`,
    add: (value) =>
      `{const ${x}=${value},${a}=Math.abs(${x}),${t}=${s}+${x};` +
      `${c}+=Math.abs(${s})>=${a}?(${s}-${t})+${x}:(${x}-${t})+${s};${s}=${t};${m}+=${a};}`,
    // once the total is infinite the correction is NaN
    out: `${w.hold(settle)}(${c}===${c}?${s}+${c}:${s},${m})`
  };
}

/** Every member of a family, packed when they are all numbers. */
export function spread(
  axes: readonly RunningAxis[],
  run: Run,
  frame: Locals,
  fill: ((out: Float64Array) => void) | undefined,
  everyMember: (axes: readonly RunningAxis[], visit: (at: number) => void) => void
): Float64Array | Value[] {
  const total = sizeOf(axes);
  const packed = new Float64Array(total);
  if (fill) {
    fill(packed);
    return packed;
  }
  let loose: Value[] | undefined;
  everyMember(axes, (at) => {
    const x = run(frame);
    if (loose) loose[at] = x;
    else if (typeof x === 'number') packed[at] = x;
    else {
      loose = Array.from(packed.subarray(0, at));
      loose[at] = x;
    }
  });
  return loose ?? packed;
}
