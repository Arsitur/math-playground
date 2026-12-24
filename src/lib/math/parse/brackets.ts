import type { Node } from '../ast';
import { atPlace } from './calculus';
import { shown, type Grammar } from './grammar';
import { has, Problem, split, type Tok } from './token';

/** Everything that has an opening and a closing sign, and tables. */

const EMPTY = 'Something is missing inside the brackets.';

/** `(x + 1)`, `(1, 2)`. */
export function round(g: Grammar): Node {
  const start = g.i++;
  const items = g.inside(() => {
    const items: Node[] = [];
    if (g.tok?.t === 'close') throw new Problem('incomplete', EMPTY, g.span(start, g.i));
    do items.push(g.whole());
    while (g.comma());
    g.close('(', start);
    return items;
  });
  const [first] = items;
  if (items.length > 1) return g.postfix(g.place({ k: 'vec', items }, start), start);
  const isCall = first.k === 'fun' && g.tok?.t === 'open' && g.tok.kind === '(';
  if (isCall && (g.text || !g.tok?.gap)) {
    return g.postfix(g.place({ k: 'call', f: first, args: g.args() }, start), start);
  }
  return g.postfix(first, start);
}

/**
 * `[1, 2, 3]`, `[1, 2; 3, 4]`, `[1 … 5]`. With one thing inside and more math around them, square
 * brackets are only brackets: `2[x + (y - 1)]`. `[x^2]_0^3` is `x^2|_0^3`.
 */
export function square(g: Grammar): Node {
  const start = g.i++;
  // \left[\begin{matrix}…\end{matrix}\right] is one thing
  const isTable = g.tok?.t === 'table' && BARE.has(g.tok.name) && g.toks[g.i + 1]?.t === 'close';
  const node = g.inside(() => entries(g, start));
  if (node.k !== 'list' || node.items.length > 1) return node;
  if (!isTable && isRange(g)) return atPlace(g, node.items[0], start);
  const isAlone =
    (start === 0 || BEFORE_ALONE.has(g.toks[start - 1].t)) && (!g.tok || AFTER_ALONE.has(g.tok.t));
  return isTable || !isAlone ? node.items[0] : node;
}

/** Whether there is something below and something above right here, or an `x = 2` below. */
function isRange(g: Grammar): boolean {
  const [first, second] = g.toks.slice(g.i, Math.min(g.i + 2, g.end));
  if (first?.t !== 'script') return false;
  if (second?.t === 'script' && second.up !== first.up) return true;
  return !first.up && first.list.some((tok) => tok.t === 'rel');
}

/** Tables without brackets of their own. */
const BARE = new Set(['matrix', 'smallmatrix', 'array']);
const BEFORE_ALONE = new Set<Tok['t']>(['open', 'sep', 'rel', 'to', 'maps', 'logic', 'dots']);
const AFTER_ALONE = new Set<Tok['t']>(['close', 'sep', 'rel', 'to', 'logic', 'dots']);

function entries(g: Grammar, start: number): Node {
  let row: Node[] = [];
  const rows = [row];
  let dots = -1;
  const isEnd = (): boolean => g.tok?.t === 'close';
  const isDots = (): boolean => g.tok?.t === 'dots';
  if (isEnd()) throw new Problem('incomplete', EMPTY, g.span(start, g.i));
  for (;;) {
    if (isDots()) {
      if (dots >= 0 || rows.length > 1) g.leftover();
      dots = row.length;
      g.i++;
      g.skip(',');
    }
    row.push(g.whole());
    if (isDots() || g.skip(',')) continue;
    if (!g.skip(';')) break;
    rows.push((row = []));
    if (isEnd()) break;
  }
  g.close('[', start);
  if (dots >= 0) return counting(g, row, dots, start);
  if (rows.length === 1) return g.place({ k: 'list', items: row }, start);
  // [1, 2, 3;] is a table with one row
  if (row.length === 0) rows.pop();
  return g.place(matrix(g, rows, start), start);
}

/** `[1 … 5]`, `[0, 0.5 … 2]`, and `[1, 2, 3, …, 10]` when the steps are the same. */
function counting(g: Grammar, items: Node[], dots: number, start: number): Node {
  const [from, next] = items;
  const to = items[dots];
  const values = items.slice(0, dots).map((n) => (n.k === 'num' ? n.v : NaN));
  const isEven = values.every(
    (v, i) => i < 2 || Math.abs(v - 2 * values[i - 1] + values[i - 2]) < 1e-9
  );
  if (dots === 0 || items.length !== dots + 1 || (dots > 2 && !isEven)) {
    throw new Problem(
      'syntax',
      'Before … goes the first number, or the first two. After it goes the last: [1, 3 … 9].',
      g.span(start)
    );
  }
  return g.place(dots > 1 ? { k: 'dots', from, next, to } : { k: 'dots', from, to }, start);
}

/** Rows of a table: a column is a vector. */
function matrix(g: Grammar, rows: Node[][], start: number): Node {
  const columns = rows[0].length;
  const odd = rows.findIndex((row) => row.length !== columns);
  if (odd >= 0) {
    // the last row is probably still being typed
    const why = odd === rows.length - 1 && rows[odd].length < columns ? 'incomplete' : 'syntax';
    const has = `row 1 has ${columns}, row ${odd + 1} has ${rows[odd].length}`;
    throw new Problem(why, `Every row needs the same number of entries: ${has}.`, g.span(start));
  }
  if (columns > 1) return { k: 'mat', rows };
  return { k: 'vec', items: rows.map(([item]) => item), col: true };
}

const MATRICES = new Set([...BARE, 'pmatrix', 'bmatrix', 'Bmatrix']);

/** `\begin{…}` … `\end{…}` */
export function table(g: Grammar, tok: Extract<Tok, { t: 'table' }>): Node {
  const { name, rows } = tok;
  const at = g.i - 1;
  if (/^[dr]?cases$/.test(name)) return casesFrom(g, rows, at);
  if (!MATRICES.has(name) && !/^v?matrix$/i.test(name)) {
    const message = `I can't read \\begin{${name}}. Put every step on its own line.`;
    throw new Problem('syntax', message, g.span(at, at));
  }
  const node = matrix(
    g,
    rows.map((row) => row.map((cell) => g.read(cell))),
    at
  );
  return name[0].toLowerCase() === 'v' ? { k: 'bars', double: name[0] === 'V', a: node } : node;
}

// -------------------------------------------------------------------- braces

/**
 * What the braces that open here are for.
 * - `cases`: `{x < 0: -x, x}`
 * - `condition`: `{0 < x < 3}`
 * - `value`: `{x + 1}`, used like round brackets
 */
export function bracesHold(g: Grammar): 'cases' | 'condition' | 'value' {
  let depth = 0;
  let parts = 1;
  let tests = 0;
  let isTest = false;
  for (let i = g.i; i < g.end; i++) {
    const tok = g.toks[i];
    if (tok.t === 'open') depth++;
    else if (tok.t === 'close' && --depth === 0) break;
    if (depth > 1) continue;
    if (tok.t === 'sep') {
      if (tok.mark === ':') return 'cases';
      parts++;
      isTest = false;
    } else if (tok.t === 'logic' && (tok.op === 'if' || tok.op === 'else')) {
      return 'cases';
    } else if ((tok.t === 'rel' || tok.t === 'logic') && !isTest) {
      isTest = true;
      tests++;
    }
  }
  if (tests === parts) return 'condition';
  return parts > 1 ? 'cases' : 'value';
}

/** Braces as a value of their own, or the condition in them. */
export function braces(g: Grammar): Node {
  const what = bracesHold(g);
  const start = g.i++;
  return g.inside(() => {
    if (g.tok?.t === 'close') throw new Problem('incomplete', EMPTY, g.span(start, g.i));
    const inner = g.tok;
    if (inner?.t === 'table' && g.toks[g.i + 1]?.t === 'close') {
      g.i += 2;
      return /cases$/.test(inner.name) || !MATRICES.has(inner.name)
        ? g.place(table(g, inner), start)
        : g.place(casesFrom(g, inner.rows, start), start);
    }
    if (what === 'cases') return cases(g, start);
    const items: Node[] = [];
    do items.push(g.full());
    while (g.skip(',') || g.skip(';'));
    g.close('{', start);
    return items.length === 1 ? items[0] : g.place({ k: 'logic', op: 'and', items }, start);
  });
}

type Row = Extract<Node, { k: 'cases' }>['rows'][number];

function cases(g: Grammar, start: number): Node {
  const rows: Row[] = [];
  do rows.push(caseRow(g));
  while (g.skip(',') || g.skip(';'));
  g.close('{', start);
  return g.place(checked(g, rows, start), start);
}

/** `x < 0: -x`, `-x if x < 0`, `otherwise: x`, or just `x` for everything else. */
function caseRow(g: Grammar): Row {
  if (isLogic(g, 'else')) {
    g.i++;
    g.skip(':');
    return { value: g.full() };
  }
  const first = g.full();
  if (g.skip(':')) return { value: g.full(), when: first };
  if (isLogic(g, 'if')) {
    g.i++;
    return { value: first, when: g.full() };
  }
  if (isLogic(g, 'else')) g.i++;
  return { value: first };
}

const isLogic = (g: Grammar, op: 'if' | 'else'): boolean => g.tok?.t === 'logic' && g.tok.op === op;

/** The rows of `\begin{cases}`: a value, `&`, and when it holds. */
function casesFrom(g: Grammar, cells: Tok[][][], at: number): Node {
  const rows = cells.map((row): Row => {
    if (row.length > 2) {
      throw new Problem('syntax', 'Write a value and one condition in every row.', g.span(at, at));
    }
    const [first, test] = row.map(withoutComma);
    if (!test) {
      return g.within(first, () => {
        const row = caseRow(g);
        g.finish();
        return row;
      });
    }
    const value = g.read(first);
    if (test[0]?.t === 'logic' && test[0].op === 'else' && test.length === 1) return { value };
    const when = test[0]?.t === 'logic' && test[0].op === 'if' ? test.slice(1) : test;
    return { value, when: g.read(when) };
  });
  return checked(g, rows, at);
}

/** `x, & x > 0`: a comma at the end of a cell is only there to be read. */
function withoutComma(cell: Tok[]): Tok[] {
  const last = cell[cell.length - 1];
  const isStop = last?.t === 'sep' || (last?.t === 'op' && last.op === 'dot');
  return isStop ? cell.slice(0, -1) : cell;
}

function checked(g: Grammar, rows: Row[], at: number): Node {
  const open = rows.findIndex((row) => !row.when);
  if (open >= 0 && open < rows.length - 1) {
    const message = 'Only the last case can be without a condition. Write the others like x < 0: -x.';
    throw new Problem('syntax', message, g.span(at));
  }
  return { k: 'cases', rows };
}

// -------------------------------------------------------------------- bars

/** `|x|`, `||v||`, `\lfloor x\rfloor`. */
export function bars(g: Grammar): Node {
  const start = g.i;
  const tok = g.tok!;
  if (tok.t === 'open') {
    g.i++;
    let isPlace = false;
    const a = g.inside(() => {
      const a = g.whole();
      isPlace = tok.kind === '.' && g.tok?.t === 'close' && g.tok.kind === '|';
      g.close(tok.kind, start);
      return a;
    });
    if (isPlace) return g.barred(a, start);
    if (tok.kind === 'floor' || tok.kind === 'ceil') {
      return g.place({ k: 'call', f: { k: 'sym', name: tok.kind }, args: [a] }, start);
    }
    return g.place({ k: 'bars', double: tok.kind === '||', a }, start);
  }

  const next = g.i + 1 < g.end ? g.toks[g.i + 1] : undefined;
  const isDouble = tok.t === 'bar' && tok.double;
  // ||v|| is a length, but ||x| - 1| starts with two bars of their own
  if (!isDouble && next?.t === 'bar' && !next.double && !next.gap) {
    const node = g.attempt(() => between(g, start, 2, '||'));
    if (node) return node;
  }
  return isDouble ? between(g, start, 1, '||') : between(g, start, 1, '|');
}

/** What is between bars that say nothing about which way they face. */
function between(g: Grammar, start: number, width: number, kind: '|' | '||'): Node {
  g.i += width;
  const a = g.inside(() => {
    g.bars = kind;
    return g.whole();
  });
  const { tok } = g;
  if (!tok) {
    const what = shown(g.toks[start]);
    throw new Problem('incomplete', `The ${what} is not closed yet.`, g.span(start, start));
  }
  if (tok.t !== 'bar') g.leftover();
  g.i += kind === '||' && !tok.double ? 2 : 1;
  return g.place({ k: 'bars', double: kind === '||', a }, start);
}

const AFTER_INTERVAL = new Set<Tok['t']>(['close', 'sep', 'rel', 'logic', 'dots', 'bar']);

/**
 * `[0, 3]` after `∈`, where round brackets mean the same: `x` starts at the left end of every
 * piece either way. Null when what follows is something else.
 */
export function interval(g: Grammar): Node | null {
  const { tok } = g;
  if (tok?.t !== 'open' || (tok.kind !== '[' && tok.kind !== '(')) return null;
  const start = g.i;
  let depth = 0;
  let end = start;
  for (; end < g.end; end++) {
    if (g.toks[end].t === 'open') depth++;
    else if (g.toks[end].t === 'close' && --depth === 0) break;
  }
  const after = end + 1 < g.end ? g.toks[end + 1].t : 'sep';
  if (!AFTER_INTERVAL.has(after)) return null;
  const inside = g.toks.slice(start + 1, end);
  if (has(inside, 'dots') || split(inside, ',;').length !== 2) return null;
  g.i++;
  const [from, to] = g.inside(() => {
    const from = g.sum();
    g.i++;
    return [from, g.sum()];
  });
  const close = g.tok;
  if (close?.t !== 'close' || (close.kind !== '[' && close.kind !== '(')) g.close(tok.kind, start);
  else g.i++;
  return g.place({ k: 'run', from, to }, start);
}
