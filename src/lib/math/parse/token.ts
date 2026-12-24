import type { BinOp, CmpOp, Span } from '../ast';

/**
 * What both lexers produce: a list of signs, with lists inside for what stands above, below or
 * inside something.
 *
 * The lists follow what is seen on screen. Braces and commands that only change how things look are
 * not in them: `\textcolor{red}{x+1}\cdot2` is x + 1·2, and `{\textcolor{red}{d}}x` is one name.
 */
export type Tok = Sign & Placed;

export interface Placed {
  a: number;
  b: number;
  /** There is a visible space before it. Letters on both sides of a space are different names. */
  gap: boolean;
  wrap: Wrap | null;
}

/**
 * Braces, or a command around a piece of the source, that change nothing in the meaning. They are
 * remembered because a span may not start inside one and end outside of it.
 */
export interface Wrap {
  a: number;
  b: number;
  up: Wrap | null;
}

export type Bracket = '(' | '[' | '{' | '|' | '||' | 'floor' | 'ceil' | '.';

export type Sign =
  /** `made`: nobody typed it, like the 1 in `\int dx`. */
  | { t: 'num'; v: number; raw: string; made?: boolean }
  /** One letter, Latin or Greek. Letters next to each other are a run, cut into names later. */
  | { t: 'letter'; name: string }
  /** A name written as one: `\mathrm{loss}`, `\operatorname{rect}`, or a command like `\sin`. */
  | { t: 'word'; name: string; command?: boolean }
  /** What a run was cut into. */
  | Name
  | { t: 'accent'; mark: string; list: Tok[] }
  | { t: 'op'; op: Exclude<BinOp, '^'> }
  | { t: 'rel'; op: CmpOp }
  /** `->`. The arrows that go down or up say from which side a limit is taken. */
  | { t: 'to'; side?: 1 | -1 }
  | { t: 'maps' }
  | { t: 'open' | 'close'; kind: Bracket }
  /** `|` or `\|` where nothing says whether it opens or closes. */
  | { t: 'bar'; double: boolean }
  | { t: 'sep'; mark: ',' | ';' | ':' }
  | { t: 'dots' }
  | { t: 'script'; up: boolean; list: Tok[] }
  | { t: 'prime'; n: number }
  | { t: 'post'; mark: '!' | '%' | 'deg' }
  /** `\circ`: degrees when it is raised, one function after another when it is not. */
  | { t: 'ring' }
  | { t: 'frac'; over: Tok[]; under: Tok[]; choose?: boolean }
  | { t: 'root'; list: Tok[]; degree?: Tok[] }
  | { t: 'table'; name: string; rows: Tok[][][] }
  /** `word`: written with letters, which could also be the function `sum(1, 2, 3)`. */
  | { t: 'big'; op: 'sum' | 'prod' | 'lim'; word?: boolean }
  /** `\iint` is two of them. */
  | { t: 'int'; times: number }
  | { t: 'nabla' }
  | { t: 'partial' }
  | { t: 'str'; s: string }
  /** `s` when it was written as a word, which may turn out to be just a word. */
  | { t: 'logic'; op: 'and' | 'or' | 'not' | 'if' | 'else'; s?: string }
  | { t: 'hole' }
  /** Something that cannot be read. It only matters if somebody gets to it. */
  | { t: 'bad'; why: 'incomplete' | 'syntax'; message: string };

export interface Name {
  t: 'name';
  name: string;
  /** A built-in function, which always wants something to work on. */
  fn: boolean;
  /** Written as a command, so it cannot be anything else: `\sin`. */
  command: boolean;
  /** `d` with a name after it: 1 for `dx`, 2 for `ddf`. */
  nudge: number;
  run?: string;
}

/** Why a line cannot be read. `parse` turns it into its answer. */
export class Problem extends Error {
  constructor(
    readonly why: 'incomplete' | 'syntax',
    message: string,
    readonly at?: Span
  ) {
    super(message);
  }
}

/**
 * Adds a sign to a list. A subscript goes before exponents and primes that were written first:
 * `x^2_1` is (x_1)^2.
 */
export function add(list: Tok[], tok: Tok): void {
  let place = list.length;
  if (tok.t === 'script' && !tok.up) {
    while (place > 0 && isRaised(list[place - 1])) place--;
  }
  for (let i = place; i < list.length; i++) list[i] = { ...list[i], b: tok.b };
  list.splice(place, 0, tok);
}

const isRaised = (tok: Tok): boolean => tok.t === 'prime' || (tok.t === 'script' && tok.up);

/** The piece of source from one sign to another, with whole wrappers only. */
export function cover(first: Placed, last: Placed): Omit<Placed, 'gap'> {
  let { a, wrap } = first;
  let { b } = last;
  if (wrap === last.wrap) return { a, b, wrap };
  const around = new Set<Wrap>();
  for (let w = last.wrap; w; w = w.up) around.add(w);
  while (wrap && !around.has(wrap)) {
    a = wrap.a;
    wrap = wrap.up;
  }
  for (let w = last.wrap; w && w !== wrap; w = w.up) b = w.b;
  return { a, b, wrap };
}

/** Whether there is a sign of that kind in the list that is not inside brackets. */
export function has(list: readonly Tok[], kind: 'dots' | 'logic'): boolean {
  let depth = 0;
  return list.some(({ t }) => {
    if (t === 'open') depth++;
    else if (t === 'close') depth--;
    return t === kind && depth === 0;
  });
}

/** Cuts a list at the marks that are not inside brackets. */
export function split(list: readonly Tok[], marks: string): Tok[][] {
  const parts: Tok[][] = [];
  let part: Tok[] = [];
  let depth = 0;
  for (const tok of list) {
    if (tok.t === 'open') depth++;
    else if (tok.t === 'close') depth--;
    else if (tok.t === 'sep' && depth <= 0 && marks.includes(tok.mark)) {
      parts.push(part);
      part = [];
      continue;
    }
    part.push(tok);
  }
  parts.push(part);
  return parts;
}

/** What stands above, below or inside a sign. Not its label. */
export function listsIn(tok: Tok): readonly Tok[][] {
  switch (tok.t) {
    case 'script':
      return tok.up ? [tok.list] : [];
    case 'frac':
      return [tok.over, tok.under];
    case 'root':
      return [tok.list];
    case 'table':
      return tok.rows.flat();
    default:
      return [];
  }
}
