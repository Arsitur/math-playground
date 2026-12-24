import { COUNTING, sub, sym, type CmpOp, type Node } from '../ast';
import { judge, shrink } from '../discover';
import { formatNumber, valueText } from '../format';
import { isNudge } from '../names';
import { limit } from '../num/calculus';
import { compare, same, truthy } from '../num/ops';
import { isList, type Value } from '../value';
import type { Verdict } from '../world-types';
import { everyMember, sizeOf } from './axis';
import type { Bound, Entry, Locals } from './entry';
import { fitting, nudgesOf, piecesAt } from './nudges';
import { literal } from './roles';
import { NoFormula, unfold } from './unfold';
import { numberAt } from './values';
import type { World } from './world';

/** Whether an equation holds: always, sometimes, never, or only once the pieces are small enough. */
export function verdictOf(world: World, entry: Entry, quick: boolean): Verdict {
  const { bound } = entry;
  const { ops, items } = bound!.sides!;
  if (bound!.axes.length) {
    const verdict = overFamily(bound!, entry);
    const isOpen = verdict.is === 'true' || verdict.is === 'unknown' || ops.length > 1;
    return (isOpen ? undefined : inTheLimit(world, entry, 0, quick)) ?? verdict;
  }

  let whole: Verdict | undefined;
  for (let k = 0; k < ops.length; k++) {
    const verdict = toFirstOrder(world, entry, k) ?? overOpenNames(world, entry, bound!, k, quick);
    const holds = verdict.is === 'true' || verdict.is === 'always';
    if (!holds) {
      const better = verdict.is === 'false' ? inTheLimit(world, entry, k, quick) : undefined;
      return better ?? named(verdict, items.length > 2 ? k : undefined);
    }
    if (!whole || verdict.by !== 'proof') whole = verdict;
  }
  return heldStill(whole!, bound!);
}

/** `dS = 2ax dx` is true when only `x` moves, and the reader may have thought of `a` as well. */
function heldStill(verdict: Verdict, { still }: Bound): Verdict {
  if (!still.size) return verdict;
  return { ...verdict, say: `${verdict.say}, with ${[...still].join(', ')} held still` };
}

/** In a chain, say which of the equations it is about. */
const named = (verdict: Verdict, k: number | undefined): Verdict =>
  k === undefined ? verdict : { ...verdict, say: `${ORDINALS[k] ?? `number ${k + 1}`} sign: ${verdict.say}` };

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth'];

function overOpenNames(
  world: World,
  entry: Entry,
  bound: Bound,
  k: number,
  quick: boolean
): Verdict {
  const { ops, items } = bound.sides!;
  const names = [...bound.needs.keys()];
  const frame: Locals = new Array(bound.size);
  const side = (j: number) => (at: readonly number[]) => {
    names.forEach((name, i) => (frame[bound.needs.get(name)!] = at[i]));
    return items[j].run(frame);
  };
  const nodes = sidesOf(entry);
  // 85.33 = ∫ … is about the digits that were typed, whichever side they are on
  const flip = ops[k] === '=' && decimals(nodes[k]) > 0 && decimals(nodes[k + 1]) === 0;
  const [l, r] = flip ? [k + 1, k] : [k, k + 1];
  return judge({
    op: ops[k],
    left: side(l),
    right: side(r),
    names,
    trees: quick ? undefined : treesOf(world, entry, nodes[l], nodes[r]),
    digits: decimals(nodes[r]) || undefined,
    whole: names.filter((name) => COUNTING.has(name))
  });
}

function sidesOf({ st }: Entry): readonly Node[] {
  if (st.k === 'relate') return st.cmp.items;
  return st.k === 'define' || st.k === 'recur' ? [st.lhs, st.body] : [];
}

/**
 * How many decimals somebody typed: 2 for 85.33, which then stands for everything that rounds to it.
 * A single digit is too little to go by: 0.1 means 0.1.
 */
function decimals(node: Node): number {
  if (literal(node) === undefined) return 0;
  const typed = node.k === 'neg' ? node.a : node;
  const raw = typed.k === 'num' ? (typed.raw ?? String(typed.v)) : '';
  const isShort = raw.replace(/[^\d]/g, '').replace(/^0+/, '').length < 2;
  return isShort || /e/i.test(raw) ? 0 : (raw.split('.')[1] ?? '').length;
}

function treesOf(world: World, entry: Entry, left: Node, right: Node): { left: Node; right: Node } | undefined {
  try {
    const free = entry.forAll;
    return {
      left: unfold(left, entry.line, world, { free, numbers: true }),
      right: unfold(right, entry.line, world, { free, numbers: true })
    };
  } catch (e) {
    if (e instanceof NoFormula) return undefined;
    throw e;
  }
}

// ------------------------------------------------------------------ over everything that runs

/** Whether it holds for one choice of the names in it, whatever runs. NaN where it says nothing. */
export function holdsWith(entry: Entry, { axes, sides }: Bound, frame: Locals): Value {
  const { ops, items } = sides!;
  const digits = sidesOf(entry).map(decimals);
  let answer: boolean | undefined;
  everyMember(axes, () => {
    if (answer === false) return;
    const values = items.map((side) => side.run(frame));
    if (values.some((x) => typeof x === 'number' && Number.isNaN(x))) return;
    answer = ops.every((op, k) => holds(op, values[k], values[k + 1], digits[k] || digits[k + 1]));
  });
  return answer ?? NaN;
}

/** `Σ_{k=1}^{n} k = n(n+1)/2` with `n = 1 → 50`: every member has to agree. */
function overFamily({ axes, size, needs, sides }: Bound, entry: Entry): Verdict {
  const names = axes.map((ax) => ax.name);
  if (needs.size) {
    const open = [...needs.keys()].join(' and ');
    return { is: 'unknown', say: `give ${open} a value first` };
  }
  const { ops, items } = sides!;
  const frame: Locals = new Array(size);
  const digits = sidesOf(entry).map(decimals);
  let checked = 0;
  let held = 0;
  let counter: Verdict['counter'];
  let first = '';
  everyMember(axes, () => {
    const values = items.map((side) => side.run(frame));
    if (values.some((x) => typeof x === 'number' && Number.isNaN(x))) return;
    checked++;
    const wrong = ops.findIndex(
      (op, k) => !holds(op, values[k], values[k + 1], digits[k] || digits[k + 1])
    );
    if (wrong < 0) held++;
    else if (!first) {
      const at = Object.fromEntries(axes.map((ax) => [ax.name, ax.values[ax.i]]));
      const where = Object.entries(at).map(([name, x]) => `${name} = ${formatNumber(x).text}`);
      const [a, b] = [values[wrong], values[wrong + 1]];
      first = `with ${where.join(', ')} it is ${valueText(a)} and ${valueText(b)}`;
      if (typeof a === 'number' && typeof b === 'number') counter = { at, left: a, right: b };
    }
  });
  const all = `${sizeOf(axes).toLocaleString('en-US').replaceAll(',', ' ')}`;
  if (!checked) return { is: 'unknown', say: `not defined for any ${names.join(', ')}` };
  if (held === checked) return { is: 'true', by: 'value', say: `true for all ${all}` };
  if (!held) return { is: 'false', by: 'value', say: `false: ${first}`, counter };
  return { is: 'sometimes', by: 'value', say: `true for ${held} of ${all}: ${first}`, counter };
}

function holds(op: CmpOp, a: Value, b: Value, digits: number): boolean {
  if (op === '=' && digits && typeof a === 'number' && typeof b === 'number') {
    return Math.abs(a - b) <= 0.5 * 10 ** -digits * (1 + 1e-9);
  }
  if (op === '=') return same(a, b, 1e-9);
  const answer = compare(op, a, b);
  return isList(answer) ? answer.items.every(truthy) : truthy(answer);
}

// ------------------------------------------------------------------ as the pieces get smaller

/** How far apart the two sides are, and how large they are, for steps `part` times as large. */
type Gap = (part: number) => [off: number, size: number];

/**
 * `Σ 2πr dr = 9π` is false for every `dr`, and yet it says something true: the smaller the pieces,
 * the closer the two. `df = 2x dx` as well, except that there both sides vanish, so what is left
 * between them has to vanish faster than `dx` itself.
 */
function inTheLimit(world: World, entry: Entry, k: number, quick: boolean): Verdict | undefined {
  const bound = entry.bound!;
  if (bound.sides!.ops[k] !== '=' || bound.needs.size) return undefined;
  // while something is dragged, what was true in the end a moment ago still is
  if (quick && !entry.inTheEnd) return undefined;
  const nudges = nudgesOf(world, entry, bound);
  if (!nudges.size) return undefined;
  const names = [...nudges.keys()];
  const isFamily = bound.axes.length > 0;
  const gap = (isFamily ? widestGap : gapAt)(world, entry, k, nudges);
  if (!gap) return undefined;

  const [now, size] = gap(1);
  const found = quick ? entry.inTheEnd : howItEnds(gap, size, names, (part) =>
    piecesAt(world, entry, names, part) * (isFamily ? 3 : 1)
  );
  entry.inTheEnd = found;
  const off = `${isFamily ? 'up to ' : ''}${formatNumber(Math.abs(now), { digits: 3 }).text}`;
  return found ? { is: 'limit', by: 'test', say: `off by ${off}, ${found}` } : undefined;
}

/** What becomes of the gap: it closes, or vanishes faster than the steps do. */
function howItEnds(
  gap: Gap,
  size: number,
  names: readonly string[],
  cost: (part: number) => number
): string | undefined {
  const had = new Map<number, ReturnType<Gap>>();
  const at = (part: number) => {
    let answer = had.get(part);
    if (!answer) had.set(part, (answer = gap(part)));
    return answer;
  };
  const vanishes = (f: (part: number) => number): boolean => {
    const { limit: end } = shrink(f, 1, names[0], cost);
    return end !== undefined && Math.abs(end) <= 1e-6 * size;
  };
  if (!vanishes((part) => at(part)[0])) return undefined;
  if (!vanishes((part) => at(part)[1])) {
    return `and equal as ${names.map((name) => `${name} → 0`).join(', ')}`;
  }
  const isFaster = vanishes((part) => at(part)[0] / part);
  return isFaster ? `which shrinks faster than ${names.join(', ')}` : undefined;
}

type Nudges = ReadonlyMap<string, number>;

const stepsAt = (world: World, entry: Entry, nudges: Nudges, part: number): Nudges =>
  new Map([...nudges].map(([name, x]) => [name, part === 1 ? x : fitting(world, entry, name, x * part)]));

function gapAt(world: World, entry: Entry, k: number, nudges: Nudges): Gap | undefined {
  const free = world.asking(entry, [...nudges.keys()]);
  if (!free) return undefined;
  const { items } = free.sides!;
  return (part) => {
    const frame = frameFor(free, stepsAt(world, entry, nudges, part));
    const [l, r] = [items[k], items[k + 1]].map((side) => numberAt(side.run(frame), 0));
    return [l - r, Math.max(Math.abs(l), Math.abs(r))];
  };
}

/** The same for every member of a family at once: the largest there is. */
function widestGap(world: World, entry: Entry, k: number, nudges: Nudges): Gap | undefined {
  if (world.lookup('max', entry.line)) return undefined;
  const [l, r] = sidesOf(entry).slice(k, k + 2);
  const widest = [sub(l, r), l, r].map((side, i) => {
    const size: Node = { k: 'call', f: sym('max'), args: [{ k: 'bars', a: side, double: false }] };
    const all = world.aside(entry, `widest ${k} ${i}`, () => ({ k: 'show', body: size }));
    return all.error ? undefined : world.asking(all, [...nudges.keys()]);
  });
  if (!widest.every((side) => side !== undefined)) return undefined;
  return (part) => {
    const steps = stepsAt(world, entry, nudges, part);
    const [off, a, b] = widest.map((side) => numberAt(side.run(frameFor(side, steps)), 0));
    return [off, Math.max(a, b)];
  };
}

/**
 * `df = 2x dx` where nobody said how large `dx` is: true when what is left between the sides
 * vanishes faster than `dx`, wherever `x` is.
 */
function toFirstOrder(world: World, entry: Entry, k: number): Verdict | undefined {
  const usual = entry.bound!;
  if (usual.sides!.ops[k] !== '=' || ![...usual.needs.keys()].some(isNudge)) return undefined;
  // all steps shrink together, also those that have a value
  const given = [...nudgesOf(world, entry, usual).keys()];
  const bound = given.length ? world.asking(entry, given) : usual;
  if (!bound) return undefined;
  const { needs, size } = bound;
  const names = [...needs.keys()];
  const nudges = names.filter(isNudge);
  const items = bound.sides!.items.slice(k, k + 2);
  let tried = 0;
  for (let round = 0; round < PLACES.length; round++) {
    const place = (i: number) => PLACES[(round + 3 * i) % PLACES.length];
    const sidesAt = (h: number): number[] => {
      const frame: Locals = new Array(size);
      names.forEach((name, i) => (frame[needs.get(name)!] = isNudge(name) ? h * place(i) : place(i)));
      return items.map((side) => numberAt(side.run(frame), 0));
    };
    const [l, r] = sidesAt(1e-3);
    if (Number.isNaN(l - r)) continue;
    tried++;
    const left = limit((h) => {
      const [a, b] = sidesAt(h);
      return (a - b) / h;
    }, 0, 1);
    const scale = Math.max(1e-6, (Math.abs(l) + Math.abs(r)) / 1e-3);
    if (!(Math.abs(left) <= 1e-6 * scale)) return undefined;
  }
  if (!tried) return undefined;
  return { is: 'limit', by: 'test', say: `true, ignoring what shrinks faster than ${nudges.join(', ')}` };
}

/** Where to try things out: nothing special about any of them. */
const PLACES = [1.3, -0.7, 2.1, 0.4, 3.7, -1.9, 0.9];

function frameFor(bound: Bound, values: ReadonlyMap<string, number>): Locals {
  const frame: Locals = new Array(bound.size);
  for (const [name, x] of values) frame[bound.needs.get(name)!] = x;
  return frame;
}
