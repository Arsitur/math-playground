import { COUNTING, flatName, type Bound, type Node, type Span, type Statement } from '../ast';
import { interval } from './brackets';
import { Grammar, shown } from './grammar';
import { readLatex } from './latex-lexer';
import { markedAt, nameAt } from './naming';
import { readText } from './text-lexer';
import { cover, has, Problem, split, type Name, type Tok } from './token';
import { isConstant, isGlue, Vocabulary } from './vocabulary';

/** What stands on the left of a sign when it is a name: `a`, `v_{max}`, `f(x, y)`, `x_{n+1}`. */
interface Left {
  name: string;
  params?: string[];
  /** For `x_{n+1}`: the name is `x`, the index `n` and the shift 1. */
  index?: string;
  shift?: number;
  lhs: Node;
}

/** One statement, before the right side is read. */
type Sides =
  | { k: 'define'; left: Left; equals: Tok; chain: Tok[][] }
  | { k: 'in'; left: Left; range: Tok[] }
  | { k: 'drive'; left: Left; to: Tok[]; arrow: Tok };

const isLetter = (tok: Tok | undefined): tok is Extract<Tok, { t: 'letter' | 'word' }> =>
  tok?.t === 'letter' || tok?.t === 'word';

/** The statements of a line. Throws a `Problem` when it cannot be read. */
export function readLine(
  src: string,
  words: Vocabulary,
  text: boolean
): { parts: Statement[]; bound: Bound[] } {
  let toks = text ? readText(src, words) : readLatex(src);
  if (toks.length === 0) return { parts: [], bound: [] };
  // the line itself says what some words are
  const known = words.and(wordsOf(toks, new Grammar(src, words, text)));
  if (text && known !== words) toks = readText(src, known);

  const g = new Grammar(src, known, text);
  const parts = split(toks, ',;');
  // a = 1; is finished, a = 1, is not
  const last = toks[toks.length - 1];
  if (last.t === 'sep' && last.mark === ';' && parts[parts.length - 1].length === 0) parts.pop();
  const lines: Statement[] = [];
  let names = 0;
  parts.forEach((part, i) => {
    if (part.length === 0) {
      throw new Problem('incomplete', 'Something is missing next to the comma.');
    }
    if (i > 0) decimalComma(parts[i - 1], part);
    const sides = sidesOf(part, g);
    const line = read(part, sides, g);
    // x, y ∈ [0, 1] is about both
    if (sides?.k === 'in' && line.k === 'define') {
      for (let j = lines.length - names; j < lines.length; j++) {
        lines[j] = both(lines[j] as Extract<Statement, { k: 'show' }>, line);
      }
    }
    lines.push(line);
    names = line.k === 'show' && flatName(line.body) !== null ? names + 1 : 0;
  });
  return { parts: lines, bound: g.bound };
}

/** The names a line defines. Works while the right side is still being written. */
export function readNames(src: string, words: Vocabulary, text: boolean): string[] {
  const g = new Grammar(src, words, text);
  const toks = text ? readText(src, words) : readLatex(src);
  const parts = split(toks, ',;').map((part) => sidesOf(part, g));
  const names = parts.map((sides) => (sides && sides.k !== 'drive' ? sides.left.name : null));
  return [...new Set(names.filter((name) => name !== null))];
}

const both = (
  { body, at }: Extract<Statement, { k: 'show' }>,
  line: Extract<Statement, { k: 'define' }>
): Statement => ({ k: 'define', name: flatName(body)!, body: line.body, lhs: body, at });

const spanOf = (list: readonly Tok[]): Span => {
  const { a, b } = cover(list[0], list[list.length - 1]);
  return [a, b];
};

/** `0,5` is how much of Europe writes 0.5, but here it is two things. */
function decimalComma(before: readonly Tok[], after: readonly Tok[]): void {
  const x = before[before.length - 1];
  const [y] = after;
  if (before.length < 2 || after.length > 1 || x.t !== 'num' || y.t !== 'num') return;
  if (y.a !== x.b + 1 || !/^\d+$/.test(x.raw) || !/^\d+$/.test(y.raw)) return;
  throw new Problem('syntax', `Write decimals with a point: ${x.raw}.${y.raw}.`, [x.a, y.b]);
}

// -------------------------------------------------------------------- reading a statement

function read(part: Tok[], sides: Sides | null, g: Grammar): Statement {
  const at = spanOf(part);
  if (!sides) {
    const body = g.read(part);
    return body.k === 'cmp' ? { k: 'relate', cmp: body, at } : { k: 'show', body, at };
  }
  const { name, params, index, shift, lhs } = sides.left;
  if (sides.k === 'in') {
    const body = g.within(sides.range, () => {
      const run = interval(g)!;
      g.finish();
      return run;
    });
    return { k: 'define', name, body, lhs, at };
  }
  if (sides.k === 'drive') return { k: 'drive', name, to: readSide(sides.to, sides.arrow, g), at };

  const [body, ...also] = sides.chain.map((side) => readSide(side, sides.equals, g));
  if (index !== undefined && also.length === 0) {
    return { k: 'recur', name, index, shift: shift!, body, lhs, at };
  }
  const line: Statement = { k: 'define', name, body, lhs, at };
  if (params) line.params = params;
  if (also.length) line.also = also;
  return line;
}

function readSide(side: Tok[], sign: Tok, g: Grammar): Node {
  if (side.length > 0) return g.read(side);
  const message = `Something is missing after ${shown(sign)}.`;
  throw new Problem('incomplete', message, [sign.a, sign.b]);
}

// -------------------------------------------------------------------- what kind it is

/** Takes a statement apart at its first sign, if there is a name on the left of it. */
function sidesOf(part: Tok[], g: Grammar): Sides | null {
  const signs = signsOf(part);
  const [at] = signs;
  if (at === undefined) return null;
  const sign = part[at];
  const left = leftOf(part.slice(0, at), g);
  if (!left) return null;
  const right = part.slice(at + 1);
  const isPlain = !left.params && left.index === undefined;

  if (sign.t === 'to') {
    return isPlain && signs.length === 1 ? { k: 'drive', left, to: right, arrow: sign } : null;
  }
  if (sign.t !== 'rel') return null;
  if (sign.op === 'in') return isPlain && isInterval(right) ? { k: 'in', left, range: right } : null;
  if (sign.op !== '=') return null;

  // a = b = c is a chain of claims about a; a = b < c is not a definition
  const equals = signs.filter((i) => part[i].t === 'rel');
  if (equals.some((i) => (part[i] as Extract<Tok, { t: 'rel' }>).op !== '=')) return null;
  if (left.index !== undefined && equals.length > 1) return null;
  const chain = equals.map((from, k) => part.slice(from + 1, equals[k + 1]));
  return { k: 'define', left, equals: sign, chain };
}

/**
 * Where the relations and arrows are that belong to the statement itself. None when it is made of
 * several claims: `a = 1 and b = 2`.
 */
function signsOf(part: readonly Tok[]): number[] {
  const found: number[] = [];
  let depth = 0;
  for (let i = 0; i < part.length; i++) {
    const tok = part[i];
    const { t } = tok;
    if (t === 'open') depth++;
    else if (t === 'close') depth--;
    else if (depth > 0) continue;
    else if (tok.t === 'logic' && (tok.op === 'and' || tok.op === 'or')) return [];
    // what comes after these has signs of its own: x ↦ x = 2, x^2 if x > 0
    else if (t === 'maps' || t === 'logic') break;
    else if (t === 'rel' || t === 'to') found.push(i);
  }
  return found;
}

function isInterval(list: readonly Tok[]): boolean {
  const [open] = list;
  const close = list[list.length - 1];
  if (open?.t !== 'open' || (open.kind !== '[' && open.kind !== '(')) return false;
  if (close.t !== 'close' || (close.kind !== '[' && close.kind !== '(')) return false;
  const inside = list.slice(1, -1);
  return split(inside, ',;').length === 2 && !has(inside, 'dots');
}

/** The left side as a name, or null when it is something to work out. */
function leftOf(list: Tok[], g: Grammar): Left | null {
  const named = asName(list, g.words);
  if (!named) return null;
  const lhs = g.attempt(() => g.read(withParams(named, g.words)));
  if (!lhs) return null;
  if (lhs.k === 'call') {
    const name = lhs.maybe ? flatName(lhs.f) : null;
    const params = lhs.args.map(flatName);
    if (name === null || new Set(params).size < params.length) return null;
    return params.every((p) => p !== null) ? { name, params, lhs } : null;
  }
  if (lhs.k === 'index' && lhs.sub.length === 1) {
    const base = flatName(lhs.of);
    const place = placeOf(lhs.sub[0]);
    if (base !== null && place) return { name: base, ...place, lhs };
    // a_{2n} is a term to work out, not a label
    if (lhs.sub[0].k === 'bin' && lhs.sub[0].a.k === 'num') return null;
  }
  const name = flatName(lhs);
  return name === null ? null : { name, lhs };
}

/** `n`, `n + 1`, `n - 2`: the term of a sequence that a line is about. */
function placeOf(sub: Node): { index: string; shift: number } | null {
  if (sub.k === 'sym') return COUNTING.has(sub.name) ? { index: sub.name, shift: 0 } : null;
  if (sub.k !== 'bin' || (sub.op !== '+' && sub.op !== '-')) return null;
  const { a, b } = sub;
  if (a.k !== 'sym' || !COUNTING.has(a.name) || b.k !== 'num' || !Number.isInteger(b.v)) return null;
  return { index: a.name, shift: sub.op === '+' ? b.v : -b.v };
}

/** The list with the letters at its start as one name. Null when they cannot be one. */
function asName(list: Tok[], words: Vocabulary): Tok[] | null {
  if (markedAt(list, 0) >= 0) return list;
  let end = 0;
  while (isLetter(list[end]) && (end === 0 || !list[end].gap)) end++;
  if (end === 0) return null;
  const run = list.slice(0, end) as Extract<Tok, { t: 'letter' | 'word' }>[];
  const name = run.map((tok) => tok.name).join('');
  if (isConstant(name) || (isGlue(name) && !words.own.has(name))) return null;
  if (end > 1 && !words.own.has(name) && isProduct(run, words)) return null;
  const whole: Name = { t: 'name', name, fn: false, command: false, nudge: 0 };
  const { a, b, wrap } = cover(run[0], run[end - 1]);
  return [{ ...whole, a, b, wrap, gap: false }, ...list.slice(end)];
}

/**
 * Letters on the left of `=` are one name, `ab = 3`, except where that is clearly not what is
 * meant: `xy = 1` is a curve, `\lambda v = Av` is about λ and v, and so is anything made of names
 * that are all known on their own.
 */
function isProduct(run: readonly Extract<Tok, { t: 'letter' | 'word' }>[], words: Vocabulary): boolean {
  if (run.every((tok) => /^[xyz]$/.test(tok.name))) return true;
  const pieces = words.cut(run) as (Tok & Name)[];
  if (pieces.length === 1) return false;
  if (pieces.every((p) => p.nudge > 0 || words.own.has(p.name))) return true;
  // Δx is a name, and so is δt
  const greek = run.findIndex((tok) => tok.t === 'letter' && tok.name.length > 1);
  return greek > 0 || (greek === 0 && !/^delta$/i.test(run[0].name));
}

/** `loss(weight, bias)`: the words between the brackets are names too. */
function withParams(list: Tok[], words: Vocabulary): Tok[] {
  const open = list.findIndex((tok) => tok.t === 'open');
  const close = list[list.length - 1];
  if (open < 1 || close.t !== 'close') return list;
  const out = list.slice(0, open + 1);
  split(list.slice(open + 1, -1), ',').forEach((part, i) => {
    const a = part[0]?.a ?? close.a;
    if (i > 0) out.push({ t: 'sep', mark: ',', a, b: close.a, gap: false, wrap: null });
    out.push(...(asName(part, words) ?? part));
  });
  out.push(close);
  return out;
}

// -------------------------------------------------------------------- words

/**
 * Words that this line gives a meaning to: what it defines, parameters, and what Σ, lim and ↦
 * bind. They are known everywhere on the line.
 */
function wordsOf(toks: readonly Tok[], g: Grammar): string[] {
  const found: string[] = [];
  for (const part of split(toks, ',;')) {
    const sides = sidesOf(part, g);
    if (sides) found.push(sides.left.name, ...(sides.left.params ?? []));
  }
  collectBound(toks, g.words, found);
  return found.filter((name) => !isConstant(name));
}

function collectBound(list: readonly Tok[], words: Vocabulary, found: string[]): void {
  list.forEach((tok, i) => {
    switch (tok.t) {
      case 'maps':
        found.push(...paramsBefore(list, i, words));
        break;
      case 'script': {
        const isBig = !tok.up && list.slice(Math.max(0, i - 2), i).some((t) => t.t === 'big');
        const name = isBig ? nameAt(tok.list, 0, words) : null;
        const sign = name && tok.list[name.end];
        if (sign && (sign.t === 'to' || sign.t === 'rel')) found.push(name.name);
        collectBound(tok.list, words, found);
        break;
      }
      case 'frac':
        collectBound(tok.over, words, found);
        collectBound(tok.under, words, found);
        break;
      case 'root':
        collectBound(tok.list, words, found);
        break;
      case 'table':
        for (const row of tok.rows) for (const cell of row) collectBound(cell, words, found);
    }
  });
}

/** The names in front of the ↦ at `end`: `x`, or `(x, y)`. */
function paramsBefore(list: readonly Tok[], end: number, words: Vocabulary): string[] {
  let from = end - 1;
  const isWrapped = list[from]?.t === 'close';
  if (isWrapped) while (from >= 0 && list[from].t !== 'open') from--;
  else while (from > 0 && isLetter(list[from - 1]) && !list[from].gap) from--;
  const names = isWrapped ? list.slice(from + 1, end - 1) : list.slice(Math.max(0, from), end);
  return split(names, ',').flatMap((part) => nameAt(part, 0, words)?.name ?? []);
}
