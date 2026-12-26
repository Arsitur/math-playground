import { call, COUNTING, flatName, walk, type Node, type Span } from '../ast';
import { decimal, freeNames, same } from '../cas';
import { ifQuick, TooLong } from '../clock';
import { isMet, pattern, recognize } from '../discover';
import { formatNumber, isNowhere, nameOf } from '../format';
import { builtin, isNudge, spelled } from '../names';
import { largeIn, writeLarge } from '../num/large';
import { area, isBody, perimeter } from '../num/shapes';
import { Total } from '../num/total';
import { parse, toLatex } from '../parse';
import { isFn, isShape, list, type Shape } from '../value';
import type { Hint, Line, Part, Problem, Reading, Verdict } from '../world-types';
import { snapshot } from './axis';
import { aboutFunctions, isBuiltIn, verdictOf } from './claims';
import type { Entry } from './entry';
import {
  formulaOf,
  hidesAFormula,
  isReordered,
  isTooLong,
  numberFrom,
  sizeOf,
  withConstant,
  writtenOut
} from './formula';
import { Trouble } from './frame';
import { asFunction } from './functions';
import { isAboutArrows, kindOf } from './kinds';
import { isAboutArrays, TRYING, tryMatrices } from './matrices';
import { hasFactor } from './place';
import { mistakeIn } from './mistake';
import { plotted } from './plot';
import { firstTerm, lastTerm } from './sequence';
import { isChangeOf } from './reread';
import { isAboutKnown, literal } from './roles';
import type { Info, World } from './world';

/** What the board has to say about a line, in the form the page shows it. */
export function readingOf(world: World, info: Info, quick: boolean): Reading {
  const { id, rev, parsed, entries } = info;
  if (!parsed.ok) {
    const { why, message, at } = parsed;
    if (why === 'empty') return { id, rev, state: why, parts: [] };
    return { id, rev, state: why === 'syntax' ? 'error' : why, problem: { message, at }, parts: [] };
  }
  for (const entry of entries) world.settle(entry);
  const failed = entries.find((e) => e.error);
  if (failed) return { id, rev, state: 'error', problem: problemOf(failed), parts: [] };

  const parts: Part[] = [];
  for (const entry of entries) {
    try {
      const part = partInTime(world, entry, quick);
      parts.push(entry.bound?.chancy ? { ...part, random: true } : part);
    } catch (e) {
      if (!(e instanceof TooLong) || !world.hasTime) throw e;
      return { id, rev, state: 'error', problem: { message: e.message }, parts: [] };
    }
  }
  const open = entries.flatMap((entry, k) => (parts[k].verdict ? [] : missingIn(entry)));
  const missing = [...new Set(open.map(spelled))];
  if (!missing.length) {
    // a line about the axes has no value that could say what is wrong
    const message = info.line.coords && entries.map((entry) => mistakeIn(world, entry)).find(Boolean);
    return message ? { id, rev, state: 'error', problem: { message }, parts: [] } : { id, rev, state: 'ok', parts };
  }
  const names = missing.join(', ');
  const message = `${names} ${missing.length === 1 ? 'has' : 'have'} no value yet.`;
  return { id, rev, state: 'open', problem: { message, missing }, parts };
}

function problemOf(entry: Entry): Problem {
  const { error } = entry;
  const { message } = error!;
  if (!(error instanceof Trouble)) return { message };
  return { message, at: error.at ?? placeOf(entry, error.through) };
}

/** Where a name stands in a line. */
function placeOf({ st }: Entry, name: string | undefined): Span | undefined {
  if (!name) return undefined;
  const whole = st.k === 'relate' ? st.cmp : st.k === 'drive' ? st.to : st.body;
  let at: Span | undefined;
  walk(whole, (n) => {
    if (!at && flatName(n) === name) ({ at } = n);
    return !at;
  });
  return at;
}

/** Names that keep a line from saying anything. In a claim, an open name stands for any number. */
function missingIn(entry: Entry): readonly string[] {
  const { role, missing, line } = entry;
  if (role === 'claim') return missing.filter((name) => isUnwritten(entry, name));
  if (role === 'show' && line.coords) return missing.filter((name) => !line.coords!.includes(name));
  return missing;
}

/** Whether a name without a value is used as a function, here or in something this is built on. */
function isUnwritten(entry: Entry, name: string, seen = new Set<Entry>()): boolean {
  if (seen.has(entry)) return false;
  seen.add(entry);
  if (entry.bound?.unwritten.has(name)) return true;
  return [...entry.deps].some((dep) => isUnwritten(dep, name, seen));
}

/** `norm(v) = |v_1| + |v_2|` is perhaps meant to be another norm than the one that is there. */
function notesOnNorm({ st, rival }: Entry, verdict?: Verdict): string[] | undefined {
  if (st.k !== 'define' || st.name !== 'norm' || rival || !isAboutKnown(st)) return undefined;
  if (verdict?.is === 'always' || verdict?.is === 'true' || isAboutArrays(st.body)) return undefined;
  const used = new Set([...freeNames(st.body)].map((name) => name.split('_', 1)[0]));
  const isOther = st.params!.every((param) => used.has(param));
  return isOther ? ['norm is the length, so another norm needs a name of its own'] : undefined;
}

/** Milliseconds for what a line has to say. */
const LONGEST = 2000;

/** What takes too long is left out, and only when that is what somebody asked for it is a problem. */
function partInTime(world: World, entry: Entry, quick: boolean): Part {
  const part = (quick: boolean) => world.inTime(LONGEST, () => partFor(world, entry, quick));
  try {
    return part(quick);
  } catch (e) {
    if (quick || !(e instanceof TooLong)) throw e;
    return part(true);
  }
}

const KINDS: Readonly<Record<Entry['role'], Part['kind']>> = {
  number: 'number',
  running: 'running',
  function: 'function',
  sequence: 'sequence',
  claim: 'claim',
  relation: 'claim',
  drive: 'drive',
  value: 'definition',
  show: 'expression'
};

/** What a statement is about, before anything is worked out. */
export function outlineOf({ role, name, params, tune, value }: Entry): Part {
  const part: Part = { kind: KINDS[role], name, axes: [] };
  if (role === 'function') part.params = [...params];
  return role === 'number' ? { ...part, tune, value } : part;
}

function partFor(world: World, entry: Entry, quick: boolean): Part {
  const { role, name, bound } = entry;
  const open = entry.missing.length > 0;
  switch (role) {
    case 'number':
      return { kind: 'number', name, axes: [], tune: entry.tune, value: entry.value };

    case 'running': {
      if (open) return { kind: 'running', name, axes: [] };
      const { axis } = entry;
      return { kind: 'running', name, axes: [snapshot(axis!)], notes: notesOnInterval(entry) };
    }

    case 'function': {
      const part: Part = { kind: 'function', name, params: [...entry.params], axes: [] };
      if (builtin(name!)) {
        const isSame = !open && !quick && isBuiltIn(world, entry);
        part.notes = [`${isSame ? 'the same as' : 'replaces'} the built-in ${name}`];
      }
      return quick ? part : { ...part, exact: clearer(world, entry, entry.params) };
    }

    case 'sequence':
      return sequencePart(world, entry, quick);

    case 'claim': {
      const axes = bound?.axes.map(snapshot) ?? [];
      const functions = missingIn(entry);
      const verdict = functions.length
        ? aboutFunctions(world, entry, functions, quick)
        : verdictOf(world, entry, quick);
      return { kind: 'claim', axes, verdict, notes: notesOnNorm(entry, verdict) };
    }

    case 'relation':
      return { kind: 'claim', axes: [] };

    case 'drive': {
      const { st, line } = entry;
      if (st.k !== 'drive' || open) return { kind: 'drive', axes: [] };
      const driven = world.lookup(st.name, line);
      const drive = driven && { line: driven.line.id, name: st.name, to: entry.num };
      return { kind: 'drive', name: st.name, axes: [], drive };
    }

    case 'value':
    case 'show': {
      const kind = role === 'value' ? 'definition' : 'expression';
      const part: Part = { kind, name, axes: [] };
      const { arity, axes, reads } = bound!;
      if (arity > 0) {
        // what is written next to axes and does not mention them is a value like any other
        const isValue = !open && !axes.length && !reads.some((slot) => slot < arity);
        if (!isValue) return part;
        return valuePart(world, entry, part, quick, plotted(world, entry, bound!, [])());
      }
      if (open) {
        if (quick) return part;
        return { ...part, exact: clearer(world, entry), hint: patternOf(world, entry) };
      }
      const notes = [...notesOnNudges(entry), ...notesOnHeld(entry)];
      if (axes.length) return familyPart(world, entry, { ...part, notes }, quick);
      return valuePart(world, entry, { ...part, notes }, quick);
    }
  }
}

// ------------------------------------------------------------------ one value

function valuePart(
  world: World,
  entry: Entry,
  part: Part,
  quick: boolean,
  value = entry.value
): Part {
  const { body, line } = entry;
  if (typeof value === 'number' && !Number.isFinite(value)) return endlessPart(world, entry, part, value);
  if (typeof value === 'number' && [...entry.deps].some(isPole)) return { ...part, value: NaN };
  const said: Part = { ...part, value };
  if (value !== undefined && isNowhere(value) && !quick) {
    said.notes = [...(part.notes ?? []), ...notesOnInverses(world, entry)];
  }
  if (isFn(value) && body && !quick) return { ...said, exact: ruleOf(world, entry, body) };
  if (isShape(value)) said.total = totalOfShapes([value]);
  if (!quick && body && isAboutChange(world, line, body)) {
    const formula = clearerTree(world, entry);
    if (formula && freeNames(formula).size) said.formula = toLatex(formula);
  }
  if (quick || typeof value !== 'number') return said;
  if (value === 0) return { ...said, value: lostToRounding(world, entry) };
  if (isShort(value)) return said;
  const exact = exactForm(world, entry, value);
  if (exact) return { ...said, exact };
  // what somebody typed as a formula already says what it is
  const typed = body && !hidesAFormula(body, () => true) && !hasSum(body);
  const hint = typed ? undefined : recognize(value);
  return hint && !isKnownAs(world, entry, hint) ? { ...said, hint } : said;
}

/** With `D = 30`, `1/√D` does not only look like `√30/30`: it is the same, and no news. */
function isKnownAs(world: World, entry: Entry, { latex }: Hint): boolean {
  const tree = writtenOut(world, entry);
  if (!tree || isTooLong(tree)) return false;
  const found = parse(latex);
  const [st] = found.ok ? found.parts : [];
  return st?.k === 'show' && same(tree, st.body);
}

/** `1/0` has no value, and `200!` is only too large. What heads for infinity is infinite. */
function endlessPart(world: World, entry: Entry, part: Part, value: number): Part {
  const said: Part = { ...part, value };
  if (isAboutInfinity(entry)) return said;
  const tree = writtenOut(world, entry);
  const large = tree && largeIn(tree, (node) => numberFrom(world, node, entry));
  if (large) {
    if (large.ln > MOST_LN) return { ...said, value: large.sign * Infinity, exact: writeLarge(large).latex };
    // 200!/198! is no large number at all, and algebra knows it to the last digit
    const small = formulaOf(world, entry, { numbers: true });
    if (small?.k === 'num') return { ...said, value: small.v };
    return { ...said, value: large.sign * Math.exp(large.ln), exact: small && toLatex(small) };
  }
  if (large === null || Number.isNaN(value)) return { ...said, value: NaN };
  return { ...said, value: NaN, notes: [...(part.notes ?? []), 'too large, or divided by 0'] };
}
const MOST_LN = Math.log(Number.MAX_VALUE);

/** Whether something in it, or behind it, may go on for ever: `∞`, a limit, an area. */
function isAboutInfinity(entry: Entry, seen = new Set<Entry>()): boolean {
  if (seen.has(entry)) return false;
  seen.add(entry);
  let found = false;
  if (entry.body) {
    walk(entry.body, (n) => {
      if (n.k === 'lim' || n.k === 'int' || (n.k === 'sym' && n.name === 'infinity')) found = true;
      return !found;
    });
  }
  return found || [...entry.deps].some((dep) => isAboutInfinity(dep, seen));
}

/** `y = 1/x` where `x` is 0. Then `1/y` is not 0. */
const isPole = (entry: Entry): boolean =>
  entry.role === 'value' &&
  typeof entry.value === 'number' &&
  Math.abs(entry.value) === Infinity &&
  !isAboutInfinity(entry);

/** Why `A^{-1}` is not there. */
function notesOnInverses(world: World, entry: Entry): string[] {
  const { body, line } = entry;
  const turned: Node[] = [];
  walk(body!, (n) => {
    const isPower = n.k === 'bin' && n.op === '^' && (literal(n.b) ?? 0) < 0;
    if (isPower && kindOf(n.a, line, world) === 'matrix') turned.push(n.a);
    if (n.k === 'call' && flatName(n.f) === 'inv') turned.push(n.args[0]);
  });
  const isFlat = turned.some((matrix, k) => {
    const size = world.aside(entry, `size ${k}`, () => ({ k: 'show', body: call('det', matrix) }));
    return size.value === 0;
  });
  return isFlat ? ['there is no inverse: the determinant is 0'] : [];
}

/** `2x` for the function `f′`. */
function ruleOf(world: World, entry: Entry, body: Node): string | undefined {
  const whole = asFunction(body, entry.line, world);
  if (!whole || body.k === 'fun') return undefined;
  const rule = formulaOf(world, entry, { free: whole.params }, whole.body);
  return rule && !isTooLong(rule) ? toLatex(rule) : undefined;
}

const hasSum = (body: Node): boolean => {
  let found = false;
  walk(body, (n) => {
    if (n.k === 'big' || n.k === 'call') found = true;
    return !found;
  });
  return found;
};

/** 385 and 85.25 need no other form. */
const isShort = (x: number): boolean =>
  !Number.isFinite(x) || Number(formatNumber(x).text.replace(/[^\d.eE+-]/g, '')) === x;

/** `1 + 2^{-52} - 1` is not 0, although the numbers of a computer end about there. */
function lostToRounding(world: World, entry: Entry): number {
  const tree = writtenOut(world, entry);
  return tree && isFraction(tree) ? decimal(tree) || 0 : 0;
}

/** Only whole numbers and decimals, and what can be done with them without any rounding. */
const isFraction = (node: Node): boolean => {
  if (node.k === 'num') return true;
  if (node.k === 'neg') return isFraction(node.a);
  if (node.k !== 'bin' || !isFraction(node.a) || !isFraction(node.b)) return false;
  return '+-*/'.includes(node.op) || (node.op === '^' && Number.isInteger(decimal(node.b)));
};

/** `256/3` for 85.333…, when the formula really gives that number. */
function exactForm(world: World, entry: Entry, value: number): string | undefined {
  const tree = formulaOf(world, entry, { numbers: true });
  if (!tree || isTooLong(tree)) return undefined;
  const latex = toLatex(tree);
  if (latex === toLatex(entry.body!) || tree.k === 'num') return undefined;
  const check = numberFrom(world, tree, entry);
  return Math.abs(check - value) <= 1e-9 * Math.max(1, Math.abs(value)) ? latex : undefined;
}

/** `f`, `s = x^2`, and `df`, `ds` as well: names with a formula behind them. */
function isDerived(world: World, line: Line, name: string): boolean {
  const role = world.lookup(name, line)?.role;
  if (role) return role === 'function' || role === 'value';
  return isNudge(name) && isDerived(world, line, name.slice(1));
}

/** Whether it is about how something changes: `df`, `ds/dt`, `f'(2)`. */
function isAboutChange(world: World, line: Line, body: Node): boolean {
  let found = false;
  walk(body, (n) => {
    if (n.k === 'deriv' || n.k === 'prime' || isChangeOf(n)) found = true;
    if (n.k === 'sym' && isNudge(n.name) && isDerived(world, line, n.name)) found = true;
    return !found;
  });
  return found;
}

/** `3x^2` for `d/dx x^3`: the same thing in other words, when those are clearer. */
function clearerTree(world: World, entry: Entry, free: readonly string[] = []): Node | undefined {
  const { body, line } = entry;
  const tree = body && formulaOf(world, entry, { free });
  if (!tree || isTooLong(tree) || isReordered(tree, body)) return undefined;
  const isHidden = hidesAFormula(body, (name) => isDerived(world, line, name));
  if (!isHidden && sizeOf(tree) >= sizeOf(body)) return undefined;
  const names = [...free, ...entry.missing];
  if (isAboutArrows(body, line, world, names)) return undefined;
  // AB - BA is nothing for numbers, and a lot for matrices
  const isSame = () => !tryMatrices(world, entry, names, [body, tree], (a, b) => isMet('=', a, b), false)?.wrong;
  return ifQuick(TRYING, isSame, () => false) ? tree : undefined;
}

function clearer(world: World, entry: Entry, free?: readonly string[]): string | undefined {
  const tree = clearerTree(world, entry, free);
  if (!tree) return undefined;
  const { body, role } = entry;
  const isUnbounded = role === 'show' && body?.k === 'int' && !body.from;
  return toLatex(isUnbounded ? withConstant(tree) : tree);
}

/** `Σ_{k=1}^{n} k` with an open `n`: the first few values may give the formula away. */
function patternOf(world: World, entry: Entry): Hint | undefined {
  const { bound, body } = entry;
  const [n, ...others] = entry.missing;
  if (!bound || !body || others.length || !COUNTING.has(n) || bound.axes.length) return undefined;
  if (!hasSum(body)) return undefined;
  const f = plotted(world, entry, bound, [bound.needs.get(n)!]);
  const values = Array.from({ length: FIRST_TERMS }, (_, k) => f(1 + k));
  const isPlain = values.every((x) => typeof x === 'number' && Number.isFinite(x));
  return isPlain ? (pattern(values as number[], 1, n) ?? undefined) : undefined;
}

// ------------------------------------------------------------------ families

function familyPart(world: World, entry: Entry, part: Part, quick: boolean): Part {
  const axes = entry.bound!.axes.map(snapshot);
  const data = entry.data!;
  const dims = axes.map((ax) => ax.values.length);
  const said: Part = { ...part, axes, family: { axes, dims, data } };
  if (data instanceof Float64Array) {
    // pieces are there to be added up; the values of x^2 on their own are not
    if (axes.some((ax) => hasFactor(entry.body!, `d${ax.name}`))) {
      const sum = new Total();
      for (const x of data) sum.add(x);
      said.total = { value: sum.value, what: 'sum' };
    }
  } else if (data.length && data.every(isShape)) said.total = totalOfShapes(data);
  return quick ? said : { ...said, exact: clearer(world, entry) };
}

function totalOfShapes(shapes: readonly Shape[]): Part['total'] {
  const total = (measure: (s: Shape) => number): number => {
    const sum = new Total();
    for (const shape of shapes) sum.add(measure(shape));
    return sum.value;
  };
  const size = total(area);
  if (size) return { value: size, what: shapes.every(isBody) ? 'volume' : 'area' };
  const long = shapes.some(isBody) ? 0 : total(perimeter);
  return long ? { value: long, what: 'length' } : undefined;
}

const FIRST_TERMS = 14;
const SHOWN_TERMS = 8;

function sequencePart(world: World, entry: Entry, quick: boolean): Part {
  const { st, bound } = entry;
  const name = entry.name!.slice(0, -1);
  const part: Part = { kind: 'sequence', name, axes: [] };
  if (st.k !== 'recur' || entry.missing.length || bound!.axes.length) return part;
  const f = plotted(world, entry, bound!, [0]);
  let first = firstTerm(entry);
  // a_n = {n = 1: 3, 2a_{n-1}} begins at 1
  while (first < 2 && isNowhere(f(first)) && !isNowhere(f(first + 1))) first++;
  const terms = Array.from({ length: FIRST_TERMS }, (_, k) => f(first + k));
  // built from something that was only given for the first few n, for example
  const last = terms.findLastIndex((x) => !isNowhere(x));
  if (last >= 0 && last < FIRST_TERMS - 1) {
    part.value = list(terms.slice(0, Math.min(last + 1, SHOWN_TERMS)));
    // with i = 1 -> 5 nobody asks for a sixth one
    if ((lastTerm(world, entry, st.index) ?? Infinity) > first + last) {
      part.notes = [`undefined after ${nameOf(`${name}_${first + last}`).text}`];
    }
    return part;
  }
  part.value = list(terms.slice(0, SHOWN_TERMS));
  // a formula needs no other formula, but a rule from one to the next may hide one
  const isStepByStep = world.starts(name, entry.line).size > 0;
  if (quick || !isStepByStep || !terms.every((x) => typeof x === 'number')) return part;
  return { ...part, hint: pattern(terms, first, st.index, false) ?? undefined };
}

// ------------------------------------------------------------------ remarks

function notesOnInterval({ axis }: Entry): string[] {
  const { rest, auto, counting, step, name } = axis!;
  if (rest) return [`${formatNumber(rest).text} left over`];
  return auto && !counting ? [`d${name} = ${formatNumber(step).text}`] : [];
}

/** `df/dx` was worked out with a real `dx`. Which one is worth knowing. */
const notesOnNudges = ({ bound }: Entry): string[] =>
  [...(bound?.nudges ?? [])].map(([name, value]) => `uses ${name} = ${formatNumber(value()).text}`);

/** `∂L/∂w` moves only the `w` in `L` itself. What else would follow is worth knowing. */
function notesOnHeld({ bound }: Entry): string[] {
  const names = [...(bound?.held ?? [])].map((name) => nameOf(name).text);
  return names.length ? [`holds ${names.join(', ')} still`] : [];
}
