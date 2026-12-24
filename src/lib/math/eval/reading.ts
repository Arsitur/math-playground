import { COUNTING, flatName, walk, type Node, type Span } from '../ast';
import { freeNames } from '../cas';
import { pattern, recognize } from '../discover';
import { formatNumber } from '../format';
import { isNudge } from '../names';
import { area, isBody, perimeter } from '../num/shapes';
import { toLatex } from '../parse';
import { isShape, list, type Shape } from '../value';
import type { Hint, Line, Part, Problem, Reading } from '../world-types';
import { snapshot } from './axis';
import { verdictOf } from './claims';
import { Adder } from './code';
import type { Entry } from './entry';
import {
  formulaOf,
  hidesAFormula,
  isTooLong,
  numberFrom,
  sizeOf,
  withConstant
} from './formula';
import { Trouble } from './frame';
import { hasFactor } from './place';
import { plotted } from './plot';
import { firstTerm } from './sequence';
import { isChangeOf } from './unfold';
import type { Info, World } from './world';

/** What the board has to say about a line, in the form the page shows it. */
export function readingOf(world: World, info: Info, quick: boolean): Reading {
  const { id, rev, parsed, entries } = info;
  if (!parsed.ok) {
    if (parsed.why !== 'syntax') return { id, rev, state: parsed.why, parts: [] };
    const { message, at } = parsed;
    return { id, rev, state: 'error', problem: { message, at }, parts: [] };
  }
  for (const entry of entries) world.settle(entry);
  const failed = entries.find((e) => e.error);
  if (failed) return { id, rev, state: 'error', problem: problemOf(failed), parts: [] };

  const missing = [...new Set(entries.flatMap(missingIn))];
  const parts = entries.map((entry) => partFor(world, entry, quick));
  if (!missing.length) return { id, rev, state: 'ok', parts };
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
  if (role === 'claim') return [];
  if (role === 'show' && line.coords) return missing.filter((name) => !line.coords!.includes(name));
  return missing;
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
      return quick ? part : { ...part, exact: clearer(world, entry, entry.params) };
    }

    case 'sequence':
      return sequencePart(world, entry, quick);

    case 'claim': {
      const axes = bound?.axes.map(snapshot) ?? [];
      return { kind: 'claim', axes, verdict: verdictOf(world, entry, quick) };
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
      const notes = notesOnNudges(entry);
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
  const said: Part = { ...part, value };
  if (isShape(value)) said.total = totalOfShapes([value]);
  if (!quick && body && isAboutChange(world, line, body)) {
    const formula = clearerTree(world, entry);
    if (formula && freeNames(formula).size) said.formula = toLatex(formula);
  }
  if (quick || typeof value !== 'number' || isShort(value)) return said;
  const exact = exactForm(world, entry, value);
  if (exact) return { ...said, exact };
  // what somebody typed as a formula already says what it is
  const typed = body && !hidesAFormula(body, () => true) && !hasSum(body);
  const hint = typed ? undefined : recognize(value);
  return hint ? { ...said, hint } : said;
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
  if (!tree || isTooLong(tree) || toLatex(tree) === toLatex(body)) return undefined;
  const isHidden = hidesAFormula(body, (name) => isDerived(world, line, name));
  return isHidden || sizeOf(tree) < sizeOf(body) ? tree : undefined;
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
      const sum = new Adder();
      for (const x of data) sum.add(x);
      said.total = { value: sum.total, what: 'sum' };
    }
  } else if (data.length && data.every(isShape)) said.total = totalOfShapes(data);
  return quick ? said : { ...said, exact: clearer(world, entry) };
}

function totalOfShapes(shapes: readonly Shape[]): Part['total'] {
  const total = (measure: (s: Shape) => number): number => {
    const sum = new Adder();
    for (const shape of shapes) sum.add(measure(shape));
    return sum.total;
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
  const first = firstTerm(world, entry);
  const f = plotted(world, entry, bound!, [0]);
  const terms = Array.from({ length: FIRST_TERMS }, (_, k) => f(first + k));
  part.value = list(terms.slice(0, SHOWN_TERMS));
  // a formula needs no other formula, but a rule from one to the next may hide one
  const isStepByStep = world.starts(name, entry.line).size > 0;
  if (quick || !isStepByStep || !terms.every((x) => typeof x === 'number')) return part;
  return { ...part, hint: pattern(terms, first, st.index) ?? undefined };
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
