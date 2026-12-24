import { COUNTING, flatName, type Bound, type Node, type Span, type Statement } from '../ast';
import { builtin, isNudge } from '../names';
import { interval } from './brackets';
import { Grammar, shown } from './grammar';
import { readLatex } from './latex-lexer';
import { markedAt, nameAt } from './naming';
import { readText } from './text-lexer';
import { cover, has, listsIn, Problem, split, type Name, type Tok } from './token';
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
  words = words.plainly(toks);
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
  const toks = text ? readText(src, words) : readLatex(src);
  const g = new Grammar(src, words.plainly(toks), text);
  const parts = split(toks, ',;').map((part) => sidesOf(part, g));
  const names = parts.map((sides) => (sides && sides.k !== 'drive' ? sides.left.name : null));
  return [...new Set(names.filter((name) => name !== null))];
}

/** See `runsOf`. */
export function readRuns(src: string, words: Vocabulary): { open: string[]; apart: string[] } {
  const toks = readLatex(src);
  words = words.plainly(toks);
  const g = new Grammar(src, words, false);
  const found: string[] = [];
  const apart: string[] = [];
  for (const part of split(toks, ',;')) {
    const sides = sidesOf(part, g, apart);
    if (sides?.k !== 'define') continue;
    const { name, params = [] } = sides.left;
    const all = words.and([name, ...params]);
    // in g(ab) = ab^2 it is one letter of its own
    const used = new Set(sides.chain.flatMap((side) => piecesOf(side, all)));
    if (!sides.left.params) found.push(name);
    else found.push(...params.filter((param) => !used.has(param)));
  }
  const lettersOf = (runs: readonly string[]) =>
    [...new Set(runs)].filter((name) => /^[a-zA-Z]{2,}$/.test(name) && !isNudge(name));
  return { open: lettersOf(found), apart: lettersOf(apart) };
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
function sidesOf(part: Tok[], g: Grammar, apart?: string[]): Sides | null {
  const signs = signsOf(part);
  const [at] = signs;
  if (at === undefined) return null;
  const sign = part[at];
  const right = part.slice(at + 1);
  const left = leftOf(part.slice(0, at), g, right, apart);
  if (!left) return null;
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
function leftOf(list: Tok[], g: Grammar, right: readonly Tok[], apart?: string[]): Left | null {
  // f(ab, ba) = ab + ba uses its inputs, and does not take them apart
  const pieces = piecesOf(right, g.words.and(runsIn(list)));
  const named = asName(list, g.words, { right, pieces, apart });
  if (!named) return null;
  const lhs = g.attempt(() => g.read(withParams(named, g.words, { right, pieces })));
  if (!lhs) return null;
  if (lhs.k === 'call') {
    const name = lhs.maybe ? flatName(lhs.f) : null;
    const params = lhs.args.map(flatName);
    if (name === null || new Set(params).size < params.length) return null;
    // d(uv) = u dv + v du is about how uv changes
    const [first] = params;
    if (name === 'd' && first && first.length > 1 && [...first].some((c) => pieces.includes(`d${c}`))) return null;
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

/** The other side of a statement, and all the names in it. */
interface Other {
  right: readonly Tok[];
  pieces: readonly string[];
  /** Collects letters on the left that the right side takes apart. */
  apart?: string[];
}

/** All letters that stand next to each other, as if they were names. */
function runsIn(list: readonly Tok[]): string[] {
  const runs: string[] = [];
  let run = '';
  for (const tok of list) {
    if (run && (!isLetter(tok) || tok.gap)) runs.push(run);
    if (!isLetter(tok)) run = '';
    else run = tok.gap ? tok.name : run + tok.name;
  }
  return run ? [...runs, run] : runs;
}

/**
 * The list with the letters at its start as one name. Null when they cannot be one, going by what
 * is on the other side as well.
 */
function asName(list: Tok[], words: Vocabulary, other: Other): Tok[] | null {
  if (markedAt(list, 0) >= 0) return list;
  let end = 0;
  while (isLetter(list[end]) && (end === 0 || !list[end].gap)) end++;
  if (end === 0) return null;
  const run = list.slice(0, end) as Extract<Tok, { t: 'letter' | 'word' }>[];
  const name = run.map((tok) => tok.name).join('');
  if (isConstant(name) || (isGlue(name) && !words.own.has(name))) return null;
  if (end > 1 && !words.own.has(name)) {
    if (words.products.has(name) || isProduct(run, words) || hasCall(run, words)) return null;
    if (!isNudge(name) && isTakenApart(name, other, words)) {
      other.apart?.push(name, ...runsIn(other.right));
      return null;
    }
  }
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

/** `sinx = 1` and `\det M = 0` are about a function, while `tangent = 1` and `basin = 1` are not. */
function hasCall(run: readonly Extract<Tok, { t: 'letter' | 'word' }>[], words: Vocabulary): boolean {
  const pieces = words.cut(run) as (Tok & Name)[];
  const at = pieces.findIndex((piece) => piece.fn);
  if (at < 0 || at === pieces.length - 1) return false;
  const { name, command } = pieces[at];
  if (command) return true;
  if (!isGlue(name) && builtin(name)?.group !== 'vectors') return false;
  const after = pieces.slice(at + 1);
  const isKnown = (piece: Name) => words.own.has(piece.name) || words.letters.has(piece.name);
  return after.length === 1 || (after.length === 2 && after.every((p) => isKnown(p) || USUAL.test(p.name)));
}

/** Letters that are likely to stand behind a function: `sin kx`, `ln xy`. */
const USUAL = /^([a-ckm-nt-z]|..+)$/;

/**
 * `ab = ba` and `f(ab) = f(a) f(b)`: whoever writes the letters one by one on the other side means
 * them one by one here as well. So does `Av = λv` when there is an `A`. But `AB = B - A` and
 * `AB = line(A, B)` are about two points, and give what lies between them a name.
 */
function isTakenApart(name: string, { right, pieces }: Other, { letters }: Vocabulary): boolean {
  const alone = [...name].filter((letter) => pieces.includes(letter));
  // IA = A: whoever writes that means the matrix that does nothing
  const isCapital = /^[A-Z]+$/.test(name);
  const isKnown = (c: string) => letters.has(c) || (c === 'I' && isCapital);
  // Av = λv and ABA = A can hardly be names either, nor what gives (a v_1 + b v_2, …)
  const isUsual = /^[A-SU-Z][a-z]$/.test(name)
    ? alone.includes(name[1]) || hasEntries(right, name[1])
    : alone.length > 0 && isCapital && /(.).*\1/.test(name);
  const isApart = alone.length > 0 && [...name].every((c) => alone.includes(c) || isKnown(c));
  if (!isUsual && !isApart) return false;
  return !pieces.some((piece) => builtin(piece)?.group === 'shapes') && !isAboutPoints(name, right);
}

/** `b - a` for `ab`. With capital letters also `A - B` and anything that takes both, `dist(A, B)`. */
function isAboutPoints(name: string, list: readonly Tok[]): boolean {
  const isCapital = /^[A-Z]+$/.test(name);
  return list.some((tok, i) => {
    const isMinus = tok.t === 'op' && tok.op === '-';
    const isComma = tok.t === 'sep' && tok.mark === ',';
    if (!isMinus && !isComma) return listsIn(tok).some((inner) => isAboutPoints(name, inner));
    const [before, after] = [list[i - 1], list[i + 1]];
    if (before?.t !== 'letter' || after?.t !== 'letter') return false;
    const first = name.indexOf(after.name);
    const second = name.indexOf(before.name);
    if (first < 0 || second < 0 || Math.abs(first - second) !== 1) return false;
    return isCapital || (isMinus && first < second);
  });
}

/** Whether numbers out of a vector are used somewhere: `v_1`. */
function hasEntries(list: readonly Tok[], vector: string): boolean {
  return list.some((tok, i) => {
    if (tok.t !== 'letter') return listsIn(tok).some((inner) => hasEntries(inner, vector));
    const next = list[i + 1];
    return tok.name === vector && next?.t === 'script' && !next.up && next.list.every((t) => t.t === 'num');
  });
}

/** Every name in a list and in the lists inside it. A name with a label is another name. */
function piecesOf(list: readonly Tok[], words: Vocabulary): string[] {
  const cut = words.read(list);
  return cut.flatMap((tok, i) => {
    if (tok.t !== 'name') return listsIn(tok).flatMap((inner) => piecesOf(inner, words));
    const next = cut[i + 1];
    return next?.t === 'script' && !next.up ? [] : [tok.name];
  });
}

/** `loss(weight, bias)`: the words between the brackets are names too. */
function withParams(list: Tok[], words: Vocabulary, other: Other): Tok[] {
  const open = list.findIndex((tok) => tok.t === 'open');
  const close = list[list.length - 1];
  if (open < 1 || close.t !== 'close') return list;
  const out = list.slice(0, open + 1);
  split(list.slice(open + 1, -1), ',').forEach((part, i) => {
    const a = part[0]?.a ?? close.a;
    if (i > 0) out.push({ t: 'sep', mark: ',', a, b: close.a, gap: false, wrap: null });
    out.push(...(asName(part, words, other) ?? part));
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
