import type { Bin, Node } from '../ast';
import { CONSTANTS } from '../names';
import { isSlope, shown, soundsLikeFunction, type Grammar } from './grammar';
import { labelOf, nameAt, unwrapped } from './naming';
import { isCallable } from './printing';
import { has, Problem, split, type Tok } from './token';

/** Signs that work on what comes after them: Σ, ∏, ∫, lim, d/dx, ∂, ∇. */

interface Scripts {
  below?: Tok[];
  above?: Tok[];
}

/** What stands under and over the sign that was just read. */
function scripts(g: Grammar): Scripts {
  const found: Scripts = {};
  while (g.tok?.t === 'script') {
    const where = g.tok.up ? 'above' : 'below';
    if (found[where]) {
      throw new Problem('syntax', `There are two things ${where} the same sign.`, g.span(g.i, g.i));
    }
    found[where] = g.tok.list;
    g.i++;
  }
  return found;
}

/** The product a sign works on. */
function following(g: Grammar, start: number): Node {
  const { tok } = g;
  const isOver = !tok || tok.t === 'close' || tok.t === 'sep' || (tok.t === 'bar' && g.closesBar());
  if (isOver) {
    const message = `Something is missing after ${nameOf(g, start)}.`;
    throw new Problem('incomplete', message, g.span(start, start));
  }
  if (tok.t === 'op' && tok.op === '+') g.missing();
  const body = g.term(true);
  // d/dx [x^2]
  const isSquare = tok.t === 'open' && tok.kind === '[';
  return isSquare && body.k === 'list' && body.items.length === 1 ? body.items[0] : body;
}

const nameOf = (g: Grammar, i: number): string => {
  const tok = g.toks[i];
  return tok.t === 'frac' || tok.t === 'name' ? 'd/dx' : shown(tok);
};

const signError = (g: Grammar, start: number, message: string): Problem =>
  new Problem('syntax', message, g.span(start, start));

// -------------------------------------------------------------------- sums and products

export function big(g: Grammar, op: 'sum' | 'prod'): Node {
  const start = g.i++;
  const sign = shown(g.toks[start]);
  const { below, above } = scripts(g);
  const isWord = 'word' in g.toks[start];
  if (isWord && !below && !above && isListed(g)) {
    const f: Node = { k: 'sym', name: 'sum', at: g.span(start) };
    return g.postfix(g.place({ k: 'call', f, args: g.args() }, start), start);
  }
  const range = below ? under(g, below, sign) : {};
  if (above) {
    if (!range.from || range.to) {
      throw signError(g, start, `Say what counts and where it starts under ${sign}, like n = 1.`);
    }
    range.to = g.read(above);
  } else if (range.from && !range.to) {
    const message = `Say where it stops, on top of ${sign}.`;
    throw new Problem('incomplete', message, g.span(start));
  }
  return g.place({ k: 'big', op, ...range, body: following(g, start) }, start);
}

/** `sum(1, 2, 3)`: what is in the brackets is what is added. */
function isListed(g: Grammar): boolean {
  if (g.tok?.t !== 'open' || g.tok.kind !== '(' || g.tok.gap) return false;
  let depth = 0;
  for (let i = g.i; i < g.end; i++) {
    const tok = g.toks[i];
    if (tok.t === 'open') depth++;
    else if (tok.t === 'close' && --depth === 0) return false;
    else if (tok.t === 'sep' && tok.mark === ',' && depth === 1) return true;
  }
  return false;
}

/** `n = 1`, `n = 1 → 10`, `x`, `x, y`, `x < 2`. */
function under(
  g: Grammar,
  list: Tok[],
  sign: string
): { v?: string; from?: Node; to?: Node; over?: Node[] } {
  const parts = split(unwrapped(list), ',;');
  const counters = parts.map((part) => {
    const name = nameAt(part, 0, g.words);
    const equals = name && part[name.end];
    // i = j ∧ k > 2 is a condition
    return equals?.t === 'rel' && equals.op === '=' && !has(part, 'logic') ? name : null;
  });
  const [counter] = counters;
  if (!counter && counters.every((c) => !c)) return { over: parts.map((part) => g.read(part)) };
  if (!counter || parts.length > 1) {
    const { a } = list[0];
    const { b } = list[list.length - 1];
    const message = `Under ${sign} goes one counter like n = 1, or only conditions like x < 2.`;
    throw new Problem('syntax', message, [a, b]);
  }
  const ends = g.within(parts[0].slice(counter.end + 1), () => {
    const node = g.arrow();
    g.finish();
    return node;
  });
  const { name: v, end } = counter;
  g.bind(v, parts[0][0], parts[0][end - 1]);
  return ends.k === 'run' ? { v, from: ends.from, to: ends.to } : { v, from: ends };
}

// -------------------------------------------------------------------- integrals

export function integral(g: Grammar, times: number): Node {
  const start = g.i++;
  const { below, above } = scripts(g);
  if (times > 1 && (below || above)) {
    throw signError(g, start, 'Write one ∫ for every direction, each with its own ends.');
  }
  if (!below !== !above) {
    const which = below ? 'upper' : 'lower';
    const message = `An integral has two ends or none. The ${which} one is missing.`;
    throw new Problem('incomplete', message, g.span(start));
  }
  return integrand(g, times, start, below && g.read(below), above && g.read(above));
}

/** From here to the `d…` that belongs to the sign: the first one that no inner ∫ has taken. */
function integrand(g: Grammar, times: number, start: number, from?: Node, to?: Node): Node {
  const found = differential(g, times - 1);
  if (!found) {
    // ∫ (x^2 dx)
    if (g.tok?.t === 'open' && g.tok.kind === '(') {
      const node = g.attempt(() => {
        const open = g.i++;
        const inner = g.inside(() => integrand(g, times, start, from, to));
        g.close('(', open);
        return g.place(inner, start);
      });
      if (node) return node;
    }
    throw noDifferential(g, start);
  }
  const { v, sign, first, end, next } = found;
  g.bind(`d${v}`, ...sign);
  g.toks = found.toks;
  g.i = first;
  const body = g.until(end, (): Node => {
    if (first === end) return { k: 'num', v: 1 };
    const body = times > 1 ? integrand(g, times - 1, start) : g.sum();
    g.finish();
    return body;
  });
  g.i = next;
  const node: Node = { k: 'int', v, body };
  if (from && to) Object.assign(node, { from, to });
  return g.place(node, start);
}

interface Differential {
  v: string;
  /** The first and the last sign of the differential itself. */
  sign: [Tok, Tok];
  /** The signs without the differential. As many as before, so that places stay valid. */
  toks: Tok[];
  /** Where the body starts and ends in them, and where reading goes on. */
  first: number;
  end: number;
  next: number;
}

function differential(g: Grammar, skip: number): Differential | null {
  let depth = 0;
  let open = skip;
  for (let i = g.i; i < g.end; i++) {
    const tok = g.toks[i];
    if (tok.t === 'open') depth++;
    else if (tok.t === 'close') {
      if (depth-- === 0) return null;
    } else if (depth > 0) continue;
    else if (tok.t === 'sep' || tok.t === 'rel') return null;
    else if (tok.t === 'int') open += tok.times;
    else if (tok.t === 'frac') {
      for (const found of inNumerator(g, tok)) {
        if (open-- > 0) continue;
        const { v, sign, rest } = found;
        const toks = g.toks.slice();
        toks[i] = { ...tok, over: rest };
        return { v, sign, toks, first: g.i, end: i + 1, next: i + 1 };
      }
    } else {
      // the dx of d/dx is taken
      const before = i > g.i ? g.toks[i - 1] : undefined;
      const isUnder = before?.t === 'op' && before.op === '/';
      const found = isUnder ? null : differentialAt(g.toks, i, g);
      if (!found) continue;
      const { width, v } = found;
      if (width === 0) i += 2;
      else if (open-- === 0) return cutOut(g, i, width, v);
      else i += width - 1;
    }
  }
  return null;
}

/** `dx`, or `dx_1`. The two in `dy/dx` belong to each other: width 0. */
function differentialAt(
  toks: readonly Tok[],
  i: number,
  g: Grammar
): { v: string; width: number } | null {
  const tok = toks[i];
  if (tok?.t !== 'name' || tok.nudge !== 1) return null;
  const slash = toks[i + 1];
  const below = toks[i + 2];
  if (slash?.t === 'op' && slash.op === '/' && below?.t === 'name' && below.nudge > 0) {
    return { v: '', width: 0 };
  }
  const v = tok.name.slice(1);
  const sub = toks[i + 1];
  const label = sub?.t === 'script' && !sub.up ? labelOf(sub.list, g.words) : null;
  return label ? { v: `${v}_${label}`, width: 2 } : { v, width: 1 };
}

const isTimes = (tok: Tok | undefined): boolean =>
  tok?.t === 'op' && (tok.op === 'dot' || tok.op === 'cross' || tok.op === '*');

const one = (tok: Tok): Tok => ({ ...tok, t: 'num', v: 1, raw: '1', made: true });

function cutOut(g: Grammar, i: number, width: number, v: string): Differential {
  const { toks } = g;
  const sign: Differential['sign'] = [toks[i], toks[i + width - 1]];
  const slash = i + width < g.end ? toks[i + width] : undefined;
  if (slash?.t !== 'op' || slash.op !== '/') {
    // x^2 · dx
    const end = i > g.i && isTimes(toks[i - 1]) ? i - 1 : i;
    return { v, sign, toks, first: g.i, end, next: i + width };
  }
  // x dx/(1 + x^2) is x/(1 + x^2) dx, and dx/x is 1/x dx
  const isLone = i === g.i || toks[i - 1].t === 'op';
  const room = isLone ? width - 1 : width;
  const kept = [...toks.slice(g.i, i), ...(isLone ? [one(toks[i])] : [])];
  const moved = [
    ...toks.slice(0, g.i),
    ...toks.slice(i, i + room),
    ...kept,
    ...toks.slice(i + width)
  ];
  const first = g.i + room;
  g.toks = moved;
  g.i = i + width + 1;
  g.signed();
  const end = g.i;
  g.i = first;
  return { v, sign, toks: moved, first, end, next: end };
}

/** The differentials in `\frac{x\,dx}{1 + x^2}`, each with what is left without it. */
function inNumerator(
  g: Grammar,
  tok: Extract<Tok, { t: 'frac' }>
): (Pick<Differential, 'v' | 'sign'> & { rest: Tok[] })[] {
  const over = g.words.read(tok.over, { nudges: true });
  const under = g.words.read(tok.under, { nudges: true });
  const isRatio = under.some((t) => t.t === 'name' && t.nudge > 0);
  if (isRatio || tok.choose) return [];
  const found: ReturnType<typeof inNumerator> = [];
  let depth = 0;
  let open = 0;
  for (let i = 0; i < over.length; i++) {
    const tok = over[i];
    if (tok.t === 'open') depth++;
    else if (tok.t === 'close') depth--;
    else if (tok.t === 'int' && depth === 0) open += tok.times;
    const it = depth === 0 ? differentialAt(over, i, g) : null;
    if (!it || it.width === 0 || open-- > 0) continue;
    open = 0;
    const before = over.slice(0, i);
    const after = over.slice(i + it.width);
    if (isTimes(before[before.length - 1])) before.pop();
    else if (before.length === 0 && isTimes(after[0])) after.shift();
    const rest = [...before, ...after];
    const sign: Differential['sign'] = [over[i], over[i + it.width - 1]];
    found.push({ v: it.v, sign, rest: rest.length ? rest : [one(over[i])] });
  }
  return found;
}

function noDifferential(g: Grammar, start: number): Problem {
  let end = g.i;
  let depth = 0;
  let guess = '';
  for (; end < g.end; end++) {
    const tok = g.toks[end];
    if (tok.t === 'open') depth++;
    else if (tok.t === 'close' && depth-- === 0) break;
    if (depth === 0 && (tok.t === 'sep' || tok.t === 'rel')) break;
    if (guess || tok.t !== 'name' || tok.fn || CONSTANTS.has(tok.name)) continue;
    const called = g.toks[end + 1]?.t === 'open' && soundsLikeFunction(tok.name);
    if (!called && tok.name.length === 1) guess = tok.name;
  }
  const last = g.toks[end - 1];
  if (end === g.i || last.t === 'op') {
    return new Problem('incomplete', 'Write what to add up after ∫, then dx.', g.span(start, start));
  }
  const message = `Say what runs in this integral: end it with d${guess || 'x'}.`;
  return new Problem('syntax', message, g.span(start, end - 1));
}

// -------------------------------------------------------------------- limits

/** Where somebody is still writing. */
const isOpenEnd = (tok: Tok): boolean =>
  tok.t === 'hole' || (tok.t === 'bad' && tok.why === 'incomplete');

export function limit(g: Grammar): Node {
  const start = g.i++;
  const { below } = scripts(g);
  const list = unwrapped(below ?? []);
  const name = nameAt(list, 0, g.words);
  const arrow = name && list[name.end];
  if (!name || arrow?.t !== 'to') {
    const message = 'Say where it goes under lim, with an arrow: h → 0.';
    // the - of an arrow comes first
    const isArrow = arrow?.t === 'op' && arrow.op === '-' && list.length <= name!.end + 2;
    const isUnfinished = below ? !arrow || isArrow || list.some(isOpenEnd) : !g.tok;
    throw new Problem(isUnfinished ? 'incomplete' : 'syntax', message, g.span(start));
  }
  let to = list.slice(name.end + 1);
  let { side } = arrow;
  // 0^+, or 0+ typed as text
  const last = to[to.length - 1];
  const sign = last?.t === 'script' && last.up && last.list.length === 1 ? last.list[0] : last;
  if (to.length > 1 && sign.t === 'op' && (sign.op === '+' || sign.op === '-')) {
    side = sign.op === '+' ? 1 : -1;
    to = to.slice(0, -1);
  }
  g.bind(name.name, list[0], list[name.end - 1]);
  const node = { k: 'lim' as const, v: name.name, to: g.read(to), body: following(g, start) };
  return g.place(side ? { ...node, side } : node, start);
}

// -------------------------------------------------------------------- derivatives

interface Variable {
  v: string;
  n: number;
  /** The `dx` or `∂x`, without its power. */
  sign: [Tok, Tok];
}

/** What stands above in a derivative: `d`, `d^2`, `d^2 f`, `\partial f`. */
interface Above {
  isPartial: boolean;
  n: number;
  rest: Tok[];
}

function above(list: Tok[]): Above | null {
  const [d, power] = list;
  const isPartial = d?.t === 'partial';
  if (!isPartial && (d?.t !== 'letter' || d.name !== 'd')) return null;
  const n = power?.t === 'script' && power.up ? wholeIn(power.list) : 0;
  const rest = list.slice(n ? 2 : 1);
  // df/dx is a division of two nudges
  return isPartial || n > 1 || rest.length === 0 ? { isPartial, n: n || 1, rest } : null;
}

const wholeIn = (list: readonly Tok[]): number => {
  const [tok] = list;
  return list.length === 1 && tok.t === 'num' && /^\d+$/.test(tok.raw) ? tok.v : 0;
};

/** One `dx^2` or `\partial x^2` at `i`. */
function variableAt(
  g: Grammar,
  list: readonly Tok[],
  i: number,
  isPartial: boolean
): (Variable & { end: number }) | null {
  const isWrapped = !isPartial && list[i]?.t === 'open' && list[i + 2]?.t === 'close';
  let end = isWrapped ? i + 1 : i;
  if (isPartial) {
    if (list[end]?.t !== 'partial') return null;
    end++;
  }
  const tok = list[end];
  if (tok?.t !== 'name' || tok.fn || (!isPartial && tok.nudge !== 1)) return null;
  end++;
  let v = isPartial ? tok.name : tok.name.slice(1);
  const sub = list[end];
  if (sub?.t === 'script' && !sub.up) {
    const label = labelOf(sub.list, g.words);
    if (!label) return null;
    v += `_${label}`;
    end++;
  }
  if (isWrapped) end++;
  const power = list[end];
  const n = power?.t === 'script' && power.up ? wholeIn(power.list) : 0;
  return { v, n: n || 1, sign: [list[i], list[end - 1]], end: n ? end + 1 : end };
}

/** Everything below in a derivative: `dx^2`, `\partial x\,\partial y`. */
function variables(g: Grammar, under: Tok[], isPartial: boolean): Variable[] | null {
  const list = g.words.read(under, { nudges: true });
  const found: Variable[] = [];
  for (let i = 0; i < list.length; ) {
    const variable = variableAt(g, list, i, isPartial);
    if (!variable) return null;
    found.push(variable);
    i = variable.end;
  }
  return found.length ? found : null;
}

/** Puts `\frac{\partial^2}{\partial x\partial y}` around a body, x outermost. */
function derived(
  g: Grammar,
  { n, isPartial }: Above,
  by: Variable[],
  body: Node,
  start: number
): Node {
  if (by.reduce((total, { n }) => total + n, 0) !== n) {
    const below = by.map((v) => v.n).join(' + ');
    const message = `The powers do not match: ${n} above the line, ${below} below.`;
    throw new Problem('syntax', message, g.span(start, start));
  }
  let node = body;
  for (const { v, sign } of by) g.bind(`d${v}`, ...sign);
  for (const { v, n } of [...by].reverse()) {
    node = g.place({ k: 'deriv', v, n, body: node, ...(isPartial && { partial: true }) }, start);
  }
  return node;
}

/** `\frac{a}{b}`, which may turn out to be `\frac{d}{dx}`. */
export function fraction(g: Grammar, tok: Extract<Tok, { t: 'frac' }>): Node {
  const start = g.i++;
  if (tok.choose) {
    const args = [g.read(tok.over), g.read(tok.under)];
    return g.postfix(g.place({ k: 'call', f: { k: 'sym', name: 'choose' }, args }, start), start);
  }
  const top = above(tok.over);
  const by = top && variables(g, tok.under, top.isPartial);
  if (top && by) {
    if (top.rest.length === 0) return derived(g, top, by, following(g, start), start);
    // the one thing in the brackets after it is where to look: ∂f/∂x (1, 2)
    return g.postfix(derived(g, top, by, g.read(top.rest), start), start, true);
  }
  const a = g.read(tok.over);
  const b = g.read(tok.under);
  const node: Bin = { k: 'bin', op: '/', a, b };
  return g.postfix(g.place(node, start), start, isSlope(node));
}

/** Whether a fraction is `\frac{d}{dx}`, which works on what follows it. */
export function isOperator({ over }: Extract<Tok, { t: 'frac' }>): boolean {
  return above(over)?.rest.length === 0;
}

/** `d/dx x^2`, `d^2f/dx^2` and `∂f/∂x`, written on one line. Null when it is not that. */
export function flatDerivative(g: Grammar): Node | null {
  const start = g.i;
  const isPartial = g.toks[start].t === 'partial';
  const power = g.toks[start + 1];
  const n = start + 1 < g.end && power.t === 'script' && power.up ? wholeIn(power.list) : 0;
  const isSlash = (): boolean => g.tok?.t === 'op' && g.tok.op === '/';
  g.i = start + (n ? 2 : 1);

  let body: Node | null = null;
  if (!isSlash()) {
    const { tok } = g;
    const isBody = tok?.t === 'name' || (tok?.t === 'open' && tok.kind === '(');
    body = isBody && (isPartial || n > 1) ? g.attempt(() => g.factor()) : null;
    if (!body || !isSlash()) {
      g.i = start;
      return null;
    }
  }
  const by: Variable[] = [];
  g.i++;
  // in ∂/∂x ∂f/∂y the second ∂ starts something new
  let left = n || 1;
  for (let next = variableAt(g, g.toks, g.i, isPartial); next && next.end <= g.end; ) {
    by.push(next);
    g.i = next.end;
    left -= next.n;
    next = isPartial && left > 0 ? variableAt(g, g.toks, g.i, true) : null;
  }
  if (by.length === 0) {
    g.i = start;
    return null;
  }
  const top = { isPartial, n: n || 1, rest: [] };
  if (body) return g.postfix(derived(g, top, by, body, start), start, true);
  return derived(g, top, by, following(g, start), start);
}

/** `\partial_x f`, or the flat `∂f/∂x`. */
export function partial(g: Grammar): Node {
  const flat = flatDerivative(g);
  if (flat) return flat;
  const start = g.i++;
  const sub = g.tok;
  if (sub?.t === 'script' && !sub.up) {
    g.i++;
    const by = g.words
      .read(sub.list)
      .map((tok): Variable | null => (tok.t === 'name' ? { v: tok.name, n: 1, sign: [tok, tok] } : null));
    if (by.every((v) => v !== null) && by.length > 0) {
      return derived(g, { isPartial: true, n: by.length, rest: [] }, by, following(g, start), start);
    }
  }
  const why = g.tok ? 'syntax' : 'incomplete';
  throw new Problem(why, '∂ belongs in a fraction, like ∂f/∂x.', g.span(start, start));
}

// -------------------------------------------------------------------- at a place

/** What stands under a bar: `x = 2`, `x = 1, y = 2`, or only the value. */
interface Place {
  names: string[];
  values: Node[];
}

function placeIn(g: Grammar, list: Tok[]): Place {
  const point = split(unwrapped(list), ',');
  const parts = point.length > 1 ? point : [list];
  const names = parts.map((part) => {
    const name = nameAt(part, 0, g.words);
    const equals = name && part[name.end];
    return equals?.t === 'rel' && equals.op === '=' ? name : null;
  });
  if (names.every((name) => !name)) return { names: [], values: parts.map((part) => g.read(part)) };
  const values = parts.map((part, i) => {
    const name = names[i];
    if (name) {
      g.bind(name.name, part[0], part[name.end - 1]);
      return g.read(part.slice(name.end + 1));
    }
    const { a } = list[0];
    const { b } = list[list.length - 1];
    throw new Problem('syntax', 'Say which name gets which value: |_{x=1, y=2}.', [a, b]);
  });
  return { names: names.map((name) => name!.name), values };
}

/**
 * `F|_{x=2}`, `F|_0^3` and `[F]_0^3`, with the scripts still to be read: the value there, or how
 * much `F` grows from here to there.
 */
export function atPlace(g: Grammar, body: Node, start: number): Node {
  const bar = g.i - 1;
  const { below, above } = scripts(g);
  if (!below) {
    throw new Problem('incomplete', 'Say where, under the bar: |_{x=2}.', g.span(bar, bar));
  }
  const low = placeIn(g, below);
  const high = above && placeIn(g, above);
  const names = low.names.length ? low.names : (high?.names ?? []);
  const there = ({ values }: Place): Node => {
    if (names.length === 0 && values.length > 1 && isCallable(body)) {
      return g.place({ k: 'call', f: body, args: values }, start);
    }
    if (values.length !== (names.length || 1)) {
      const message = 'Say which name gets which value: |_{x=1, y=2}.';
      throw new Problem('syntax', message, g.span(bar));
    }
    return g.place({ k: 'call', f: { k: 'fun', params: names, body, bar: true }, args: values }, start);
  };
  const from = there(low);
  return high ? g.place({ k: 'bin', op: '-', a: there(high), b: from }, start) : from;
}

// -------------------------------------------------------------------- the gradient

/** `\nabla f`, `\nabla f(1, 2)`; `\nabla` alone in `\nabla\cdot F` and `\nabla\times F`. */
export function gradient(g: Grammar): Node {
  const start = g.i++;
  const { tok } = g;
  const nabla: Node = { k: 'sym', name: 'nabla', at: g.span(start) };
  if (tok?.t === 'op' && (tok.op === 'dot' || tok.op === 'cross')) return nabla;
  if (tok?.t === 'script') {
    if (!tok.up) throw signError(g, start, '∇ always uses all inputs of a function: write ∇f.');
    if (wholeIn(tok.list) !== 2) throw signError(g, start, 'Only ∇^2 has a meaning.');
    g.i++;
    const b = g.place<Node>({ k: 'call', f: nabla, args: [slopes(g, start)] }, start);
    return called(g, g.place({ k: 'bin', op: 'dot', a: nabla, b }, start), start);
  }
  return called(g, g.place({ k: 'call', f: nabla, args: [slopes(g, start)] }, start), start);
}

/** Only a name or a bracket: ∇f · v is (∇f) · v. */
function slopes(g: Grammar, start: number): Node {
  const { tok } = g;
  if (!tok || tok.t === 'close' || tok.t === 'sep') {
    throw new Problem('incomplete', 'Write a function after ∇.', g.span(start, start));
  }
  if (tok.t !== 'name' || tok.fn) return g.factor();
  const from = g.i++;
  const name: Node = { k: 'sym', name: tok.name, at: [tok.a, tok.b] };
  let end = g.i;
  while (g.toks[end]?.t === 'script' || g.toks[end]?.t === 'prime') end++;
  return g.until(Math.min(end, g.end), () => g.postfix(name, from));
}

/** `\nabla f(1, 2)`: the slopes at a point. */
function called(g: Grammar, node: Node, start: number): Node {
  const { tok } = g;
  const isCall = tok?.t === 'open' && tok.kind === '(' && (g.text || !tok.gap);
  if (!isCall || g.toks[g.i - 1].t === 'close') return g.postfix(node, start);
  return g.postfix(g.place({ k: 'call', f: node, args: g.args() }, start), start);
}
