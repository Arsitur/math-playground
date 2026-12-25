/**
 * The border between the board and the math.
 *
 * The board hands every line of math to the world. The world keeps them all consistent and
 * answers questions about each: what is it worth, what does it depend on, what does it look like.
 */

import type { Span } from './ast';
import type { Matrix, Shape, Value } from './value';

/** One line of math, wherever it lives on the board. */
export interface Line {
  id: string;
  /** The board object that contains it (a note, a plane, a table …). */
  owner: string;
  /** The idea that object belongs to, or null on the open board. Each idea has its own names. */
  idea: string | null;
  /** Where the owner is. Decides which of two equal candidates is closer. */
  at: { x: number; y: number };
  /** Position inside the owner. */
  order: number;
  /** LaTeX. */
  src: string;
  /** Palette name given by the user. Everything that uses the name inherits it. */
  color?: string;
  /**
   * Set for lines typed inside a plane or a space: the names of its axes. There `y = x^2` is a
   * curve, not a definition of `y`.
   */
  coords?: readonly string[];
  /**
   * Shows the line with this id: for as long as there is one, this is only another place to look at
   * it, and `src` is a copy. When the original is gone, this becomes a line like any other.
   */
  ref?: string;
  /**
   * What the function in `src` does, when no formula says it: then `src` is only its head, as in
   * `N(x, y)`. Another machine in its place is like another value: nothing is read again.
   */
  fn?: Machine;
}

/** A function that no formula describes, such as a network that has learned something. */
export interface Machine {
  /** One number, or as many as there are outputs. Never throws. */
  run(...inputs: number[]): number | readonly number[];
  /** How many numbers come out. */
  outputs: number;
}

/** Someone's idea, nested or not. `parent` is the idea around it. */
export interface Idea {
  id: string;
  parent: string | null;
}

export type LineState =
  | 'empty'
  /** Still being typed. Show nothing. */
  | 'incomplete'
  /** Fine, but it mentions names that have no value yet. */
  | 'open'
  | 'error'
  | 'ok';

/** What the world has to say about a line. */
export interface Reading {
  id: string;
  /** Goes up every time any of this may have changed. */
  rev: number;
  state: LineState;
  problem?: Problem;
  /** One per statement; almost always exactly one. */
  parts: Part[];
  /**
   * What it says now takes longer to work out than there was time for. This is what it said
   * before, or else only what it is about, and the rest comes as soon as nobody does anything.
   */
  late?: true;
}

/** What a name means in an idea that cannot be seen from where it is used. */
export interface Elsewhere {
  /** The line that says so, and the idea it is in. */
  line: string;
  idea: string;
  /** The definition, as it could be written here as well. */
  latex: string;
}

export interface Problem {
  /** For the person who wrote the line. A sentence, no jargon. */
  message: string;
  at?: Span;
  /** Names without a value, in order of appearance. */
  missing?: string[];
}

export interface Part {
  kind:
    /** `a = 2` */
    | 'number'
    /** `x = 0 -> 3` */
    | 'running'
    /** `f(x) = …` */
    | 'function'
    /** `a_n = …`, `x_{n+1} = …` */
    | 'sequence'
    /** any other definition: `v = (1,2)`, `s = sum …` */
    | 'definition'
    | 'expression'
    | 'claim'
    /** `dx -> 0` */
    | 'drive';
  name?: string;
  params?: string[];
  /** Set when the line is just a number that can be dragged. */
  tune?: Tune;
  /** The running quantities it depends on. Empty: a single value. */
  axes: Axis[];
  /** The value when there are no axes. */
  value?: Value;
  /** All the values when there are. */
  family?: Family;
  /** Total of a family of numbers, or how much all of its shapes measure together. */
  total?: { value: number; what: 'sum' | 'volume' | 'area' | 'length' };
  /** LaTeX of an exact or symbolic form: `\frac{256}{3}`, `3x^2`. */
  exact?: string;
  /**
   * How a single value comes about, written out in names: `3t^2 + 3t\,dt + dt^2` for `ds/dt`. To be
   * shown before the value.
   */
  formula?: string;
  /** "Looks like ln 2": a hint, never a proof. */
  hint?: Hint;
  verdict?: Verdict;
  /** `drive`: which line it drives and where to. */
  drive?: { line: string; name: string; to: number };
  /** Remarks worth showing quietly: "0.2 left over", "uses dx = 0.01". */
  notes?: string[];
  /** Chance has a say in it: rolling again gives something else. */
  random?: true;
}

/** A number written in some line that can be changed by dragging. */
export interface Tune {
  line: string;
  /** Where the number is in that line's source, sign included. */
  at: Span;
  value: number;
}

export interface Axis {
  /** The line that defines the running quantity. */
  line: string;
  name: string;
  from: number;
  to: number;
  /** Always positive. */
  step: number;
  /** One entry per piece: left edges, or every number when counting. */
  values: Float64Array;
  /** Counts whole numbers, both ends included. */
  counting: boolean;
}

export interface Family {
  axes: Axis[];
  /** How many members along each axis. */
  dims: number[];
  /** Last axis fastest. Numbers are packed; anything else is one `Value` per member. */
  data: Float64Array | Value[];
}

export interface Hint {
  latex: string;
  /** Plain words: "ln 2", "n(n+1)/2". */
  text: string;
}

export interface Verdict {
  /**
   * - `true` / `false`: nothing is left open, both sides are known
   * - `always`: holds for every value of the open names
   * - `sometimes`: holds for some
   * - `never`
   * - `limit`: false as it stands, and true in the end: the gap closes as the pieces get smaller
   * - `unknown`: could not tell
   */
  is: 'true' | 'false' | 'always' | 'sometimes' | 'never' | 'limit' | 'unknown';
  /** How sure: both sides reduce to the same formula, or it held at every point tried. */
  by?: 'proof' | 'test' | 'value' | 'rounding';
  /** One short sentence. */
  say: string;
  /** Where it holds, when there is one open name. */
  solutions?: { name: string; at: number[]; exact?: string[] };
  /** Where it fails. */
  counter?: { at: Record<string, number>; left: number; right: number };
}

/** Which one of many: the curve for the third of ten values of `a`. */
export interface Member {
  i: number;
  n: number;
  /** The values that make it this one. */
  at: Record<string, number>;
}

interface Drawn {
  /** When it is one of a family. */
  member?: Member;
  /** Another way to draw the same thing. Only shown when somebody asks for it. */
  other?: true;
  /** Where something else ends, like an area. Anything that is there in its own right is on top. */
  edge?: true;
}

export type Relation = '=' | '<' | '<=' | '>' | '>=';

/**
 * Something to draw. A line can produce several.
 *
 * Every function here takes and gives plain numbers, NaN where it is not defined, and never throws.
 * It reads the board as it is at that moment: ask for the views again when the line changes.
 */
export type View = Drawn &
  (
    | /** y = f(x), or x = f(y) when `along` is 'y'. */ {
        k: 'curve';
        along: 'x' | 'y';
        f: (u: number) => number;
        /** The name of the input. */
        name: string;
      }
    /** What an integral adds up: the space between the curve and the axis. */
    | {
        k: 'area';
        along: 'x' | 'y';
        f: (u: number) => number;
        from: number;
        to: number;
        name: string;
      }
    /** The path of a point. */
    | {
        k: 'trace';
        f: (t: number) => readonly number[];
        domain: [number, number];
        name: string;
      }
    /** F(x, y) compared with 0. It is the difference of two sides, and `size` tells how large they are. */
    | {
        k: 'implicit';
        f: (x: number, y: number) => number;
        op: Relation;
        size?: (x: number, y: number) => number;
      }
    /** The same in space: the surface where F(x, y, z) is 0. */
    | { k: 'solid'; f: (x: number, y: number, z: number) => number; op: Relation }
    /** A number at every point: a map of colours on a plane, a surface in space. */
    | { k: 'height'; f: (x: number, y: number) => number }
    /** A surface drawn by two numbers. */
    | {
        k: 'sheet';
        f: (u: number, v: number) => readonly number[];
        u: [number, number];
        v: [number, number];
        names: [string, string];
      }
    /** An arrow at every point. */
    | { k: 'field'; f: (...at: number[]) => readonly number[] }
    /** dy/dx = F(x, y) */
    | { k: 'slopes'; f: (x: number, y: number) => number }
    /** Moves the whole plane, or all of space. `m` when it is linear. */
    | {
        k: 'map';
        f: (...at: number[]) => readonly number[];
        m?: Matrix;
        /** For a product: the matrices, in the order in which they act. */
        steps?: Matrix[];
      }
    | { k: 'shapes'; n: number; at: (i: number) => Shape; axes: Axis[] }
    /**
     * Numbers over one running quantity: (x_i, y_i). When nobody has said where a sequence stops,
     * `more` gives the terms that are not among them.
     */
    | {
        k: 'dots';
        along: 'x' | 'y';
        x: Float64Array;
        y: Float64Array;
        axis: Axis;
        more?: (n: number) => number;
      }
    /**
     * `f(x) dx`: strips of width `step` standing at `x`, with the given heights. In a histogram the
     * height is how many values there are over a strip, and its area means nothing.
     */
    | { k: 'strips'; along: 'x' | 'y'; x: Float64Array; h: Float64Array; axis: Axis; counts?: true }
    /**
     * Numbers over two running quantities, second one fastest. `solid` when each is a piece of
     * something, as in `f(x, y) dx dy`: then `h` is how tall it stands.
     */
    | { k: 'cells'; x: Axis; y: Axis; h: Float64Array; solid: boolean }
    /** The pieces of a running quantity on its own axis. */
    | { k: 'ticks'; axis: Axis }
    | { k: 'number'; value: number }
    | { k: 'grid'; m: Matrix }
  );

export type ViewOf<K extends View['k']> = Extract<View, { k: K }>;

/** A number that moves together with one coordinate of a point. */
export interface Grip extends Tune {
  /** Where on the axis the number is 0. Missing: at 0. */
  zero?: number;
}

/** A drawn point (or an edge) that can be dragged, and which numbers move with it. */
export interface Handle {
  at: readonly number[];
  x?: Grip;
  y?: Grip;
  z?: Grip;
  /** A corner, a middle or an end of something larger: nothing is drawn right there. */
  part?: true;
}

/** A name or a number in the source of a line, for colouring and for dragging numbers. */
export interface Token {
  at: Span;
  k: 'name' | 'number';
  /** The line that defines the name, when it is defined on the board. */
  ref?: string;
  /** Palette colour inherited from the definition. */
  color?: string;
  value?: number;
}

/** What a quantity does as one number goes to zero. */
export interface Sweep {
  /** The nudge being shrunk. */
  name: string;
  rows: { nudge: number; value: number }[];
  /** What it settles on, if it settles. */
  limit?: number;
  hint?: Hint;
}
