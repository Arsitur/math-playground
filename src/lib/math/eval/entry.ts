import type { CmpOp, Node, Statement } from '../ast';
import type { Value } from '../value';
import type { Line, Tune, Verdict } from '../world-types';
import type { RunningAxis } from './axis';
import type { Code } from './code';
import { Pace } from '../pace';

export type Role =
  /** `a = 2`: a literal number, the kind that can be dragged. */
  | 'number'
  /** `x = 0 -> 3` */
  | 'running'
  /** `f(x) = …` */
  | 'function'
  /** `a_n = …`, `x_{n+1} = …` */
  | 'sequence'
  /** any other definition */
  | 'value'
  /** an equation to check */
  | 'claim'
  /** an equation typed inside a plane, which draws: `y = x^2`, `x^2 + y^2 < 4`, `dy/dx = y` */
  | 'relation'
  | 'show'
  | 'drive';

/** Values of the names local to one evaluation: parameters, sum indices, names without a value. */
export type Locals = Value[];
export type Run = (v: Locals) => Value;

/** Something that can be run once the names it needs are in its slots. */
export interface Proc {
  run: Run;
  /** How many slots it works with. The first `arity` are the parameters. */
  size: number;
  arity: number;
  /** Names without a value of their own, to be supplied by whoever runs it, and their slots. */
  needs: ReadonlyMap<string, number>;
  /** Names that whoever runs it has taken over, and their slots. */
  given?: ReadonlyMap<string, number>;
  /** Slots it reads from whoever runs it. Not every input has to matter. */
  reads: readonly number[];
  /** Running quantities it varies over. */
  axes: readonly RunningAxis[];
  /**
   * Names it follows, directly or through others, and who defines them (null: nobody yet).
   */
  on: ReadonlyMap<string, Entry | null>;
  /**
   * The same over plain numbers, compiled. Takes the parameters, then `given`, then `needs`, in
   * order. Only to be used while `numeric.ok`.
   */
  go?: (...numbers: number[]) => number;
  /** Whether everything the compiled version relies on really is a plain number right now. */
  numeric: { ok: boolean };
  /**
   * Set while a definition refers to itself: the slots every call hands on to the next one. Each
   * call then counts as work, so that a recursion without an end is noticed.
   */
  again?: readonly number[];
}

/** What a statement means once every name in it has been looked up. */
export interface Bound extends Proc {
  /** Pieces of work that do not depend on any local: done once, kept until something changes. */
  kept: Kept[];
  /** Nudges used as plain numbers in a ratio such as `df/dx`, and how to read them now. */
  nudges: ReadonlyMap<string, () => number>;
  /** Names that move when everything is nudged, as in `df`. */
  moving: ReadonlySet<string>;
  /** Names that could be nudged as well, but nobody says so. */
  still: ReadonlySet<string>;
  /** What `∂L/∂w` holds still although it follows `w`. */
  held: ReadonlySet<string>;
  /** Functions in it that nobody has written yet. */
  unwritten: ReadonlySet<string>;
  /**
   * For an equation: what stands on each side of the signs. `run` then gives left minus right,
   * so that it can be drawn where that is zero.
   */
  sides?: Sides;
  /** For `y = x^2` inside a plane: the axis it gives, as a function of all of them. */
  graph?: { of: string; proc: Proc };
  /** For `dy/dx = F(x, y)`: that F. */
  slope?: Proc;
  /** For a sequence that begins somewhere: its first term, and the first that is worked out. */
  begins?: { first: number; next: number };
  /** For a running quantity: its ends, and its step if somebody gave one. */
  interval?: { from: Run; to: Run; step?: Run };
  /** Something in it is random, so working it out twice gives two different answers. */
  chancy: boolean;
  /** Works out every member of the family at once. Only to be used while `numeric.ok`. */
  fill?: (out: Float64Array) => void;
  /** Settles `numeric`. Called once the dependencies are up to date. */
  check(): void;
}

/** An equation, or a chain of them. */
export interface Sides {
  ops: readonly CmpOp[];
  items: Code[];
  nodes: readonly Node[];
  /** Names that stand for anything in it. */
  forAll: readonly string[];
}

/** Something worked out once and remembered until what it depends on changes. */
export interface Kept {
  /** Forgets it. What comes back puts it in place again, for "what if" questions. */
  clear(): () => void;
}

/**
 * One statement on the board, with everything worked out about it so far.
 *
 * `bound` lasts until a name it mentions starts to mean something else. The value lasts until a
 * value it depends on changes, so dragging `dx` never compiles anything again.
 */
export class Entry {
  role: Role = 'show';
  /** What it defines for others. Unset for claims, relations and plain expressions. */
  name: string | undefined;
  /** The name it would define if nobody nearby had done so before. */
  says: string | undefined;
  /** For a repeated definition: the one that counts. */
  rival: Entry | undefined;
  /** For a relation: the names of the axes it is about. */
  coords: readonly string[] | undefined;
  /** For a claim: names that stand for anything here, even if the board gives them a value. */
  forAll: readonly string[] = [];

  bound: Bound | undefined;
  /** The same with some names left open, for questions like "what if dx were smaller". */
  readonly asking = new Map<string, Bound>();
  /** What it is made of, when that is worth looking at by itself. */
  readonly asides = new Map<string, Entry>();
  /** Why it could not be bound. */
  failure: Error | undefined;
  binding = false;
  /** For a claim that is only true in the end: how it gets there, in words. */
  inTheEnd: string | undefined;
  /** For a claim with functions that nobody has written: what holds for all of them. */
  always: Verdict | undefined;
  /** Whether an `I` without a value in this equation is the identity matrix. */
  hasIdentity = false;
  /** Everything it reads, known even when binding failed halfway. */
  readonly deps = new Set<Entry>();
  readonly users = new Set<Entry>();

  /** `value`, `num`, `data`, `axis` and `error` are up to date. */
  fresh = false;
  /** How long it takes to work them out. */
  pace = new Pace();
  /** Which time it was tried the last time, of those when somebody went on with what is late. */
  round = 0;
  /** Nobody waited until it had a value. */
  isHopeless = false;
  /** Why it has no value: it could not be bound, or could not be worked out. */
  error: Error | undefined;
  value: Value = NaN;
  /** The value when it is a plain number, otherwise NaN. */
  num = NaN;
  /** One value per member, last axis fastest, when it depends on running quantities. */
  data: Float64Array | Value[] | undefined;
  /** For running quantities. Stable identity: compiled code holds on to it. */
  axis: RunningAxis | undefined;
  tune: Tune | undefined;

  constructor(
    /** `<line>/<part>` */
    readonly id: string,
    public line: Line,
    public st: Statement
  ) {}

  get body(): Node | undefined {
    if (!('body' in this.st)) return undefined;
    const body = this.st.body;
    return this.st.k === 'define' && !this.st.params && body.k === 'fun' ? body.body : body;
  }

  get params(): readonly string[] {
    if (this.st.k !== 'define') return [];
    if (this.st.params) return this.st.params;
    return this.st.body.k === 'fun' ? this.st.body.params : [];
  }

  /** Names somebody still has to give a value before this can be worked out. */
  get missing(): readonly string[] {
    return this.bound ? [...this.bound.needs.keys()] : [];
  }
}
