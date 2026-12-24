/**
 * What a line of math means, before any name has been looked up.
 *
 * The tree stays close to what was written so it can be printed back the way it was typed.
 * Nothing here depends on the board, on the DOM or on what is defined elsewhere.
 */

/** Character offsets into the source line: `src.slice(start, end)`. */
export type Span = readonly [start: number, end: number];

interface Placed {
  /** Where this came from in the source. Always set by the parser, absent on nodes built by code. */
  at?: Span;
}

export type Node =
  | Num
  | Sym
  | Str
  | Index
  | Neg
  | Bin
  | Call
  | Prime
  | Factorial
  | Bars
  | Vec
  | Mat
  | List
  | Dots
  | Run
  | Big
  | Integral
  | Deriv
  | Limit
  | Cases
  | When
  | Cmp
  | Logic
  | Fun
  | Hole;

/** `3`, `0.001`, `1e-3`. `raw` is the text as typed, so `0.10` can be printed back. */
export interface Num extends Placed {
  k: 'num';
  v: number;
  raw?: string;
}

/**
 * A name in canonical form:
 * - letters as typed: `x`, `loss`
 * - Greek without the backslash: `\alpha` is `alpha`; `\varepsilon` and `\epsilon` are both
 *   `epsilon`; `\varphi` and `\phi` are both `phi`; `\vartheta` is `theta`
 * - nudges glued together: `dx`, `d\theta` is `dtheta`, `ddf`
 * - constants: `pi`, `e`, `i`, `infinity`
 *
 * Subscripts are a separate `Index` node; `flatName` turns the simple ones into `v_max`.
 */
export interface Sym extends Placed {
  k: 'sym';
  name: string;
  /** The whole run of letters this was cut out of, when it was longer than the name itself. */
  run?: string;
}

/** `"text"` or `\text{…}` */
export interface Str extends Placed {
  k: 'str';
  s: string;
}

/** `x_1`, `v_{max}`, `x_{n+1}`, `A_{1,2}`. Whether it is a label or an entry is decided later. */
export interface Index extends Placed {
  k: 'index';
  of: Node;
  sub: Node[];
  maybe?: boolean;
}

export interface Neg extends Placed {
  k: 'neg';
  a: Node;
}

/**
 * `*` also covers writing two things next to each other (`quiet: true`).
 * `dot` is `\cdot`, `cross` is `\times`: ordinary multiplication for numbers, the two vector
 * products for vectors. `odot` is entry by entry.
 */
export type BinOp = '+' | '-' | '*' | '/' | '^' | 'dot' | 'cross' | 'odot' | 'mod';

export interface Bin extends Placed {
  k: 'bin';
  op: BinOp;
  a: Node;
  b: Node;
  quiet?: boolean;
  /**
   * What is in `b` stands in brackets right behind `a`: `(f + g)(2)`, which is a call when `a` is a
   * function. In `(f + g)(2)^2` only the base of `b` does.
   */
  brackets?: 'all' | 'base';
  /**
   * A sum that starts another sum, or a product that starts another product, in brackets of its
   * own: `(a + b) + c`. It is the same without them, but which two come first can be the point.
   */
  apart?: true;
  /** Of a power: see `Hanging`. */
  maybe?: boolean;
}

/**
 * `f(x)`, `\sin x`, `f'(x)` (then `f` is a `Prime`), `rect(x, 0, dx, y)`.
 *
 * `maybe` marks a name followed by parentheses that could just as well be a product:
 * `a(b + c)`. It is never set for built-in functions.
 */
export interface Call extends Placed {
  k: 'call';
  f: Node;
  args: Node[];
  maybe?: boolean;
}

/** `f'` is `{ a: f, n: 1 }`. */
export interface Prime extends Placed {
  k: 'prime';
  a: Node;
  n: number;
  maybe?: boolean;
}

export interface Factorial extends Placed {
  k: 'fact';
  a: Node;
  maybe?: boolean;
}

/**
 * What can stand right behind brackets. When those may be the brackets of a product, it has the
 * mark `maybe` like the call below it: `x(8 - x)^2` is `x · (8 - x)^2` when `x` is a number, and
 * `f(x)^2` is the square of `f(x)`. The same goes for `n(n - 1)!`. Without the mark it belongs to
 * all that is below it: `(x(8 - x))^2`.
 */
export type Hanging = Bin | Factorial | Index | Prime;

/** `|x|` is single, `\|v\|` is double. */
export interface Bars extends Placed {
  k: 'bars';
  double: boolean;
  a: Node;
}

/** `(a, b)`. `col` when it was written as a column, which is drawn as an arrow. */
export interface Vec extends Placed {
  k: 'vec';
  items: Node[];
  col?: boolean;
}

/** `[1, 2; 3, 4]` or a matrix environment with more than one column. */
export interface Mat extends Placed {
  k: 'mat';
  rows: Node[][];
}

/** `[1, 4, 9]` */
export interface List extends Placed {
  k: 'list';
  items: Node[];
}

/** `[0, 0.5 ... 2]`: a list that counts, both ends included. */
export interface Dots extends Placed {
  k: 'dots';
  from: Node;
  next?: Node;
  to: Node;
}

/** `0 -> 3`, or the right side of `x \in [0, 3]`: something to run over. */
export interface Run extends Placed {
  k: 'run';
  from: Node;
  to: Node;
}

/**
 * `\sum` and `\prod`.
 * - `\sum_{n=1}^{10} b`   → `v: 'n', from, to`
 * - `\sum_{x} b`          → `over: [x]`
 * - `\sum_{x<2} b`        → `over: [x < 2]`
 * - `\sum b`              → none of them: add over everything that runs in `b`
 *
 * `body` is the product that follows, up to the next `+`, `-` or relation at the same level.
 */
export interface Big extends Placed {
  k: 'big';
  op: 'sum' | 'prod';
  v?: string;
  from?: Node;
  to?: Node;
  over?: Node[];
  body: Node;
}

/** `\int_a^b body dv`. Without bounds it is an antiderivative. */
export interface Integral extends Placed {
  k: 'int';
  v: string;
  from?: Node;
  to?: Node;
  body: Node;
}

/** `\frac{d^n}{dv^n} body`, `\frac{\partial f}{\partial v}`, `\frac{d^2 f}{dv^2}`. */
export interface Deriv extends Placed {
  k: 'deriv';
  v: string;
  n: number;
  body: Node;
  partial?: boolean;
}

export interface Limit extends Placed {
  k: 'lim';
  v: string;
  to: Node;
  /** `x \to 0^+` is 1, `x \to 0^-` is -1. */
  side?: 1 | -1;
  body: Node;
}

/** `{x < 0: -x, x}` or a `cases` environment. A row without `when` is the "otherwise". */
export interface Cases extends Placed {
  k: 'cases';
  rows: { value: Node; when?: Node }[];
}

/** `f(x) {0 < x < 3}`: undefined where the condition fails. */
export interface When extends Placed {
  k: 'when';
  body: Node;
  cond: Node;
}

export type CmpOp = '=' | '!=' | '<' | '<=' | '>' | '>=' | '~' | 'in';

/** A chain: `a < b <= c` has two ops and three items. */
export interface Cmp extends Placed {
  k: 'cmp';
  ops: CmpOp[];
  items: Node[];
}

export interface Logic extends Placed {
  k: 'logic';
  op: 'and' | 'or' | 'not';
  items: Node[];
}

/** `x \mapsto x^2`, `(x, y) \mapsto x y` */
export interface Fun extends Placed {
  k: 'fun';
  params: string[];
  body: Node;
  /**
   * Written as a bar and called with what is under it: `x^2|_{x=3}` is `(x \mapsto x^2)(3)`. No
   * params when nobody said which name gets the value, as in `x^2|_0^3`: then it is the one thing
   * that can change. `F|_a^b` is a difference of two of these.
   */
  bar?: true;
}

/** Something still to be filled in (`\placeholder{}`). */
export interface Hole extends Placed {
  k: 'hole';
}

/** What a line does. A line can hold several, separated by commas: `a = 1, b = 2`. */
export type Statement =
  /**
   * `name = body`, `name(params) = body`, `x = 0 -> 3`, `x \in [0, 3]`.
   *
   * Produced whenever the left side could be a definition. Whoever evaluates it may still
   * decide it is a claim (already defined above) or a curve (`y = x^2` inside a plane), which
   * is why `lhs` is kept. `also` holds the rest of a chain: `a = b = c` defines `a` as `b` and
   * claims `b = c`.
   */
  | {
      k: 'define';
      name: string;
      params?: string[];
      body: Node;
      lhs: Node;
      also?: Node[];
      at?: Span;
    }
  /**
   * `a_n = 1/n^2` (`shift: 0`), `x_{n+1} = 1 + 1/x_n` (`shift: 1`).
   * Only when the subscript is one of `i j k l m n`, alone or plus/minus a whole number.
   * `x_0 = 1` is an ordinary `define` named `x_0`.
   */
  | {
      k: 'recur';
      name: string;
      index: string;
      shift: number;
      body: Node;
      lhs: Node;
      at?: Span;
    }
  /** `dx -> 0`: let a quantity go somewhere. */
  | { k: 'drive'; name: string; to: Node; at?: Span }
  /** An equation, inequality or chain that does not define anything. */
  | { k: 'relate'; cmp: Cmp; at?: Span }
  /** Just an expression. */
  | { k: 'show'; body: Node; at?: Span };

/** A name written where the tree has no node for it. */
export interface Bound {
  name: string;
  at: Span;
}

export type Parsed =
  | {
      ok: true;
      parts: Statement[];
      /** The `n` under Σ, the `dx` of ∫ and of `d/dx`, the `x` under lim, before ↦ and under a bar. */
      bound?: Bound[];
    }
  | {
      ok: false;
      /** `incomplete`: a hole or an unfinished ending, not worth complaining about while typing. */
      why: 'empty' | 'incomplete' | 'syntax';
      message: string;
      at?: Span;
    };

/** Names used for counting: whole numbers by default, both ends included. */
export const COUNTING = new Set(['i', 'j', 'k', 'l', 'm', 'n']);

/** `x^2|_{x=3}` */
export const isAtPlace = (node: Node): node is Call & { f: Fun } =>
  node.k === 'call' && node.f.k === 'fun' && node.f.bar === true;

/**
 * `v_{max}` → `v_max`, `x_1` → `x_1`, `x` → `x`. Returns null when the subscript is something to
 * work out (`x_{n+1}`, `A_{1,2}`) rather than a label, and for `(p_n)_1`, which is the first entry
 * of something that has a name of its own.
 */
export function flatName(node: Node): string | null {
  if (node.k === 'sym') return node.name;
  if (node.k !== 'index' || node.sub.length !== 1 || node.of.k === 'index') return null;
  const base = flatName(node.of);
  if (base === null) return null;
  const label = labelOf(node.sub[0]);
  return label === null ? null : `${base}_${label}`;
}

function labelOf(node: Node): string | null {
  if (node.k === 'num') return Number.isInteger(node.v) && node.v >= 0 ? String(node.v) : null;
  if (node.k === 'sym') return node.name;
  if (node.k === 'str') return /^[\p{L}\p{N}]+$/u.test(node.s) ? node.s : null;
  // letters written next to each other inside a subscript are one label: v_{max}
  if (node.k === 'bin' && node.op === '*' && node.quiet) {
    const a = labelOf(node.a);
    const b = labelOf(node.b);
    return a === null || b === null ? null : a + b;
  }
  return null;
}

/** Calls `visit` on every node, parents first. Return `false` to skip the children. */
export function walk(node: Node, visit: (n: Node) => boolean | void): void {
  if (visit(node) === false) return;
  for (const child of children(node)) walk(child, visit);
}

export function children(node: Node): Node[] {
  switch (node.k) {
    case 'num':
    case 'sym':
    case 'str':
    case 'hole':
      return [];
    case 'index':
      return [node.of, ...node.sub];
    case 'neg':
    case 'prime':
    case 'fact':
    case 'bars':
      return [node.a];
    case 'bin':
      return [node.a, node.b];
    case 'call':
      return [node.f, ...node.args];
    case 'vec':
    case 'list':
      return node.items;
    case 'mat':
      return node.rows.flat();
    case 'dots':
      return node.next ? [node.from, node.next, node.to] : [node.from, node.to];
    case 'run':
      return [node.from, node.to];
    case 'big':
      return [node.from, node.to, ...(node.over ?? []), node.body].filter((n) => n !== undefined);
    case 'int':
      return [node.from, node.to, node.body].filter((n) => n !== undefined);
    case 'deriv':
    case 'fun':
      return [node.body];
    case 'lim':
      return [node.to, node.body];
    case 'cases':
      return node.rows.flatMap((r) => (r.when ? [r.value, r.when] : [r.value]));
    case 'when':
      return [node.body, node.cond];
    case 'cmp':
    case 'logic':
      return node.items;
  }
}

/** Rebuilds a node with its children replaced. Keeps `at`. */
export function mapChildren(node: Node, f: (n: Node) => Node): Node {
  switch (node.k) {
    case 'num':
    case 'sym':
    case 'str':
    case 'hole':
      return node;
    case 'index':
      return { ...node, of: f(node.of), sub: node.sub.map(f) };
    case 'neg':
    case 'prime':
    case 'fact':
    case 'bars':
      return { ...node, a: f(node.a) };
    case 'bin':
      return { ...node, a: f(node.a), b: f(node.b) };
    case 'call':
      return { ...node, f: f(node.f), args: node.args.map(f) };
    case 'vec':
    case 'list':
      return { ...node, items: node.items.map(f) };
    case 'mat':
      return { ...node, rows: node.rows.map((r) => r.map(f)) };
    case 'dots':
      return { ...node, from: f(node.from), next: node.next && f(node.next), to: f(node.to) };
    case 'run':
      return { ...node, from: f(node.from), to: f(node.to) };
    case 'big':
      return {
        ...node,
        from: node.from && f(node.from),
        to: node.to && f(node.to),
        over: node.over?.map(f),
        body: f(node.body)
      };
    case 'int':
      return {
        ...node,
        from: node.from && f(node.from),
        to: node.to && f(node.to),
        body: f(node.body)
      };
    case 'deriv':
    case 'fun':
      return { ...node, body: f(node.body) };
    case 'lim':
      return { ...node, to: f(node.to), body: f(node.body) };
    case 'cases':
      return {
        ...node,
        rows: node.rows.map((r) => ({ value: f(r.value), when: r.when && f(r.when) }))
      };
    case 'when':
      return { ...node, body: f(node.body), cond: f(node.cond) };
    case 'cmp':
    case 'logic':
      return { ...node, items: node.items.map(f) };
  }
}

const isHanging = (node: Node): node is Hanging =>
  node.k === 'bin' || node.k === 'fact' || node.k === 'index' || node.k === 'prime';

/**
 * The call that may be a product: the node itself, or what is under everything that hangs on its
 * brackets. Null when nothing is left to be found out.
 */
export function callBelow(node: Node): Call | null {
  if (node.k === 'call') return node.maybe ? node : null;
  if (!isHanging(node) || !node.maybe) return null;
  return callBelow(node.k === 'index' ? node.of : node.a);
}

/** What hangs on the brackets of `below`, `change`d and hung on something else. */
export function rehung(node: Node, below: Call, other: Node, change: (n: Hanging) => Hanging): Node {
  if (node === below) return other;
  const n = change(node as Hanging);
  if (n.k === 'index') return { ...n, of: rehung(n.of, below, other, change) };
  return { ...n, a: rehung(n.a, below, other, change) };
}

/** The same node for all of what is below it, now that this is known to be a call. */
export function onTheWhole<T extends Hanging>(node: T): T {
  const { maybe: _, ...rest } = node;
  return rest as T;
}

/** The product or the point that `a(b)`, `a(b)^2` or `a(1, 2)` turns out to be when `a` is no function. */
export function asProduct(node: Node): Bin {
  const below = callBelow(node) ?? (node as Call);
  const { f, args } = below;
  const inside: Node = args.length === 1 ? args[0] : { k: 'vec', items: args };
  return mul(f, rehung(node, below, inside, onTheWhole));
}

/**
 * A power or something like it that can be written right behind the brackets of a call: `f(x)^2`.
 * A second power cannot: `(f(x)^2)^3`.
 */
export function behind<T extends Hanging>(node: T): T {
  const below = node.k === 'index' ? node.of : node.a;
  const isSecond = node.k === 'bin' && below.k === 'bin';
  return callBelow(below) && !isSecond ? { ...node, maybe: true } : node;
}

/** Short constructors for code that builds trees (the CAS, tests, examples). */
export const num = (v: number): Num => ({ k: 'num', v });
export const sym = (name: string): Sym => ({ k: 'sym', name });
export const neg = (a: Node): Neg => ({ k: 'neg', a });
export const bin = (op: BinOp, a: Node, b: Node): Bin => ({ k: 'bin', op, a, b });
export const isSum = (node: Node): node is Bin =>
  node.k === 'bin' && (node.op === '+' || node.op === '-');
export const add = (a: Node, b: Node): Bin => bin('+', a, b);
export const sub = (a: Node, b: Node): Bin => bin('-', a, b);
export const mul = (a: Node, b: Node): Bin => ({ k: 'bin', op: '*', a, b, quiet: true });
export const div = (a: Node, b: Node): Bin => bin('/', a, b);
export const pow = (a: Node, b: Node): Bin => bin('^', a, b);
export const call = (f: string | Node, ...args: Node[]): Call => ({
  k: 'call',
  f: typeof f === 'string' ? sym(f) : f,
  args
});
