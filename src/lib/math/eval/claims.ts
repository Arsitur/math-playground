import { COUNTING, type CmpOp, type Node } from '../ast';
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
  if (bound!.axes.length) return overFamily(bound!, entry);

  let whole: Verdict | undefined;
  for (let k = 0; k < ops.length; k++) {
    const verdict = toFirstOrder(bound!, k) ?? overOpenNames(world, entry, bound!, k, quick);
    const holds = verdict.is === 'true' || verdict.is === 'always';
    if (!holds) {
      const better = verdict.is === 'false' && !quick ? inTheLimit(world, entry, k) : undefined;
      return better ?? named(verdict, items.length > 2 ? k : undefined);
    }
    if (!whole || verdict.by !== 'proof') whole = verdict;
  }
  return whole!;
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

/** How many decimals somebody typed: 2 for 85.33. */
function decimals(node: Node): number {
  if (literal(node) === undefined) return 0;
  const typed = node.k === 'neg' ? node.a : node;
  const raw = typed.k === 'num' ? (typed.raw ?? String(typed.v)) : '';
  return /e/i.test(raw) ? 0 : (raw.split('.')[1] ?? '').length;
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

/**
 * `Σ 2πr dr = 9π` is false for every `dr`, and yet it says something true: the smaller the pieces,
 * the closer the two. `df = 2x dx` as well, except that there both sides vanish, so what is left
 * between them has to vanish faster than `dx` itself.
 */
function inTheLimit(world: World, entry: Entry, k: number): Verdict | undefined {
  const bound = entry.bound!;
  if (bound.sides!.ops[k] !== '=' || bound.needs.size) return undefined;
  const nudges = nudgesOf(world, entry, bound);
  if (!nudges.size) return undefined;
  const names = [...nudges.keys()];
  const free = world.asking(entry, names);
  if (!free) return undefined;

  const { items } = free.sides!;
  const sidesAt = (part: number): [number, number] => {
    const frame: Locals = new Array(free.size);
    for (const [name, x] of nudges) {
      frame[free.needs.get(name)!] = fitting(world, entry, name, x * part);
    }
    return [numberAt(items[k].run(frame), 0), numberAt(items[k + 1].run(frame), 0)];
  };
  const goesTo = (f: (l: number, r: number, part: number) => number): number =>
    shrink((part) => f(...sidesAt(part), part), 1, names[0], (part) =>
      piecesAt(world, entry, names, part)
    ).limit ?? NaN;

  const [l, r] = [items[k], items[k + 1]].map((side) => numberAt(side.run(frameFor(free, nudges)), 0));
  const off = formatNumber(Math.abs(l - r), { digits: 3 }).text;
  const size = Math.max(Math.abs(l), Math.abs(r));
  const isSmall = (x: number) => Math.abs(x) <= 1e-6 * size;
  if (!isSmall(goesTo((a, b) => a - b))) return undefined;
  if (!isSmall(goesTo((a, b) => Math.max(Math.abs(a), Math.abs(b))))) {
    const smaller = names.map((name) => `${name} → 0`).join(', ');
    return { is: 'limit', by: 'test', say: `off by ${off}, and equal as ${smaller}` };
  }
  if (!isSmall(goesTo((a, b, part) => (a - b) / part))) return undefined;
  return { is: 'limit', by: 'test', say: `off by ${off}, which shrinks faster than ${names.join(', ')}` };
}

/**
 * `df = 2x dx` where nobody said how large `dx` is: true when what is left between the sides
 * vanishes faster than `dx`, wherever `x` is.
 */
function toFirstOrder({ sides, needs, size }: Bound, k: number): Verdict | undefined {
  const names = [...needs.keys()];
  const nudges = names.filter(isNudge);
  if (!nudges.length || sides!.ops[k] !== '=') return undefined;
  const items = [sides!.items[k], sides!.items[k + 1]];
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
  return { is: 'limit', by: 'test', say: `true up to what shrinks faster than ${nudges.join(', ')}` };
}

/** Where to try things out: nothing special about any of them. */
const PLACES = [1.3, -0.7, 2.1, 0.4, 3.7, -1.9, 0.9];

function frameFor(bound: Bound, values: ReadonlyMap<string, number>): Locals {
  const frame: Locals = new Array(bound.size);
  for (const [name, x] of values) frame[bound.needs.get(name)!] = x;
  return frame;
}
