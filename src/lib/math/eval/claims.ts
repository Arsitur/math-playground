import { call, COUNTING, flatName, num, sub, sym, walk, type CmpOp, type Node } from '../ast';
import { certain, substitute } from '../cas';
import { afresh, ifQuick } from '../clock';
import { isMet, isQuick, judge, shrink, type Claim } from '../discover';
import { formatNumber, nameOf, valueText } from '../format';
import { isNudge, spelled } from '../names';
import { real } from '../num/builtins';
import { limit } from '../num/calculus';
import { MathError, type Value } from '../value';
import type { Verdict } from '../world-types';
import { everyMember, sizeOf } from './axis';
import { areTooLarge, asFarAsKnown, betweenLarge, grouped, isAboutInfinity } from './endless';
import type { Bound, Entry, Locals, Sides } from './entry';
import { besides, countingIn, isIdentity, TRYING, tryMatrices } from './matrices';
import { fitting, nudgesOf, piecesAt } from './nudges';
import { plotted, PROBES } from './plot';
import { literal } from './roles';
import { forSomeFunctions } from './samples';
import { NoFormula, unfold } from './unfold';
import { solveArrays } from './unknowns';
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
    const verdict = overOpenNames(world, entry, bound!, k, quick);
    const holds = verdict.is === 'true' || verdict.is === 'always';
    if (!holds) {
      const shrinking = bound!.needs.size ? asStepsShrink : inTheLimit;
      return shrinking(world, entry, k, quick) ?? named(verdict, items.length > 2 ? k : undefined);
    }
    if (!whole || verdict.by !== 'proof') whole = verdict;
  }
  return heldStill(whole!, bound!);
}

/**
 * What can be said about an equation whatever the functions in it turn out to be that nobody has
 * written yet: the product rule is always true, `(fg)′ = f′g′` is no rule.
 */
export function aboutFunctions(
  world: World,
  entry: Entry,
  functions: readonly string[],
  quick: boolean
): Verdict | undefined {
  // nothing that gets dragged can change that
  if (quick) return entry.always;
  const { ops } = entry.bound!.sides!;
  const all = ops.map((op, k): Verdict | undefined => {
    const trees = treesOf(world, entry, k);
    if (!trees) return undefined;
    if (certain(op, trees.left, trees.right)) return { is: 'always', by: 'proof', say: 'always true' };
    return forSomeFunctions(op, trees, functions);
  });
  const wrong = all.findIndex((verdict) => verdict?.is !== 'always');
  if (wrong >= 0) entry.always = all[wrong] && named(all[wrong], ops.length > 1 ? wrong : undefined);
  else entry.always = all.find((verdict) => verdict?.by === 'test') ?? all[0];
  return entry.always;
}

/** Whether somebody wrote down what the built-in function of that name does anyway. */
export function isBuiltIn(world: World, entry: Entry): boolean {
  const { name, params, body, line } = entry;
  if (!name || !body || !Object.hasOwn(real, name)) return false;
  let tree: Node;
  try {
    tree = unfold(body, line, world, { free: params, numbers: true });
  } catch (e) {
    if (e instanceof NoFormula) return false;
    throw e;
  }
  const f = plotted(world, entry, entry.bound!, params.map((_, k) => k));
  // a claim says nothing about places where one of the two is undefined, such as the 0 in x/|x|
  const isAlike = PROBES.every((u) => {
    const at = params.map((_, k) => u * (1 + 0.37 * k));
    return Number.isNaN(f(...at)) === Number.isNaN(real[name](...at));
  });
  const trees = { left: tree, right: call(name, ...params.map(sym)) };
  const claim: Claim = { op: '=', left: (at) => f(...at), right: (at) => real[name](...at), names: params, trees };
  return isAlike && (!!certain('=', trees.left, trees.right) || (isQuick(claim) && judge(claim).is === 'always'));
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
  const { ops, items, nodes } = bound.sides!;
  const two = [nodes[k], nodes[k + 1]] as const;
  const all = inOrder(bound.needs.keys(), two);
  const counted = overPlaces(bound, k, all, two);
  if (counted) return counted;
  const solved = ops[k] === '=' ? afresh(SOLVING, () => solveArrays(world, entry, all, two)) : undefined;
  if (solved) return solved;

  // (A + B)^2 = A^2 + 2AB + B^2 is only true because AB and BA are the same number
  const agree = (a: Value, b: Value) => isMet(ops[k], a, b);
  const tried = quick
    ? undefined
    : ifQuick(TRYING, () => tryMatrices(world, entry, all, two, agree, ops[k] === '='), () => 'unknown' as const);
  const tries = tried === 'unknown' ? undefined : tried;
  if (!quick) entry.hasIdentity = all.includes('I') && isIdentity(tries);
  const names = entry.hasIdentity ? all.filter((name) => name !== 'I') : all;
  const frame: Locals = new Array(bound.size);
  if (entry.hasIdentity) frame[bound.needs.get('I')!] = 1;
  const side = (j: number) => (at: readonly number[]) => {
    names.forEach((name, i) => (frame[bound.needs.get(name)!] = at[i]));
    return items[j].run(frame);
  };
  // 85.33 = ∫ … is about the digits that were typed, whichever side they are on
  const flip = ops[k] === '=' && decimals(nodes[k]) > 0 && decimals(nodes[k + 1]) === 0;
  const [l, r] = flip ? [k + 1, k] : [k, k + 1];
  const trees = quick ? undefined : treesOf(world, entry, k, entry.hasIdentity);
  const verdict = judge({
    op: ops[k],
    left: side(l),
    right: side(r),
    names,
    trees: trees && (flip ? { left: trees.right, right: trees.left } : trees),
    digits: decimals(nodes[r]) || undefined,
    large: (a, b) => betweenLarge(world, entry, k, flip ? [b, a] : [a, b]),
    whole: names.filter((name) => COUNTING.has(spelled(name)))
  });
  if (tried !== 'unknown') return quick ? verdict : besides(verdict, ops[k], tries);
  // the values that were tried speak for themselves, and a proof is about numbers
  return verdict.by === 'proof' ? { ...verdict, say: `${verdict.say}, for numbers` } : verdict;
}

/** Milliseconds for finding vectors and matrices that solve an equation. */
const SOLVING = 1500;

const FARTHEST = 12;

/**
 * `A_{ij} = A_{ji}` with a matrix that is known: tried at every place there is. Undefined when it
 * is about something else, or about places that never end.
 */
function overPlaces(
  { needs, size, sides }: Bound,
  k: number,
  names: readonly string[],
  nodes: readonly Node[]
): Verdict | undefined {
  const counting = new Set(nodes.flatMap(countingIn));
  if (!names.length || names.length > 3 || !names.every((name) => counting.has(spelled(name)))) return undefined;
  const { ops, items } = sides!;
  names = [...names].sort();
  const frame: Locals = new Array(size);
  const sidesAt = (at: readonly number[]): [Value, Value] | undefined => {
    names.forEach((name, i) => (frame[needs.get(name)!] = at[i]));
    try {
      return [items[k].run(frame), items[k + 1].run(frame)];
    } catch (e) {
      if (e instanceof MathError) return undefined;
      throw e;
    }
  };
  if (sidesAt(names.map(() => FARTHEST + 1))) return undefined;
  let held = 0;
  let wrong = '';
  for (let way = 0; way < FARTHEST ** names.length; way++) {
    const at = names.map((_, i) => 1 + (Math.floor(way / FARTHEST ** (names.length - 1 - i)) % FARTHEST));
    const found = sidesAt(at);
    if (!found) continue;
    if (isMet(ops[k], ...found)) held++;
    else {
      const where = names.map((name, i) => `${nameOf(name).text} = ${at[i]}`).join(', ');
      wrong ||= `with ${where} it is ${valueText(found[0])} and ${valueText(found[1])}`;
    }
  }
  if (!held && !wrong) return undefined;
  const all = names.map((name) => nameOf(name).text).join(' and ');
  if (!wrong) return { is: 'always', by: 'test', say: `true for every ${all}` };
  return held
    ? { is: 'sometimes', by: 'test', say: `not for every ${all}: ${wrong}` }
    : { is: 'never', by: 'test', say: `false for every ${all}: ${wrong}` };
}

/** The names in the order they are read in. Those of definitions further away come last. */
function inOrder(names: Iterable<string>, nodes: readonly Node[]): string[] {
  const read: string[] = [];
  for (const node of nodes) walk(node, (n) => void read.push(flatName(n) ?? ''));
  const place = (name: string) => (read.includes(name) ? read.indexOf(name) : read.length);
  return [...names].sort((a, b) => place(a) - place(b));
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

/** Both sides of the k-th equation, written out in full. For numbers, the identity is 1. */
function treesOf(
  world: World,
  entry: Entry,
  k: number,
  hasIdentity = false
): { left: Node; right: Node } | undefined {
  const { nodes, forAll: free } = entry.bound!.sides!;
  try {
    const [left, right] = nodes.slice(k, k + 2).map((node) => {
      const tree = unfold(node, entry.line, world, { free, numbers: true });
      return hasIdentity ? substitute(tree, 'I', num(1)) : tree;
    });
    return { left, right };
  } catch (e) {
    if (e instanceof NoFormula) return undefined;
    throw e;
  }
}

/** For every sign of an equation: whether it holds for the values between the signs. */
function signsOf({ ops, nodes }: Sides): ((values: readonly Value[]) => boolean)[] {
  const digits = nodes.map(decimals);
  return ops.map((op, k) => {
    const flip = !!digits[k] && !digits[k + 1];
    const [l, r] = flip && op === '=' ? [k + 1, k] : [k, k + 1];
    return (values) => isMet(op, values[l], values[r], digits[r] || undefined);
  });
}

// ------------------------------------------------------------------ over everything that runs

/** Whether it holds for one choice of the names in it, whatever runs. NaN where it says nothing. */
export function holdsWith({ axes, sides }: Bound, frame: Locals): Value {
  const { ops, items } = sides!;
  const holds = signsOf(sides!);
  let answer: boolean | undefined;
  everyMember(axes, () => {
    if (answer === false) return;
    const values = items.map((side) => side.run(frame));
    if (values.some((x) => typeof x === 'number' && Number.isNaN(x))) return;
    answer = holds.every((isTrue) => isTrue(values));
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
  const holds = signsOf(sides!);
  const mayBeEndless = isAboutInfinity(entry);
  let checked = 0;
  let held = 0;
  let skipped = 0;
  let counter: Verdict['counter'];
  let first = '';
  everyMember(axes, () => {
    const values = items.map((side) => side.run(frame));
    if (values.some((x) => typeof x === 'number' && Number.isNaN(x))) return;
    if (!mayBeEndless && ops.some((_, k) => areTooLarge(values[k], values[k + 1]))) return void skipped++;
    checked++;
    const wrong = holds.findIndex((isTrue) => !isTrue(values));
    if (wrong < 0) held++;
    else if (!first) {
      const at = Object.fromEntries(axes.map((ax) => [ax.name, ax.values[ax.i]]));
      const where = Object.entries(at).map(
        ([name, x]) => `${nameOf(name).text} = ${formatNumber(x).text}`
      );
      const [a, b] = [values[wrong], values[wrong + 1]];
      first = `with ${where.join(', ')} it is ${valueText(a)} and ${valueText(b)}`;
      if (typeof a === 'number' && typeof b === 'number') counter = { at, left: a, right: b };
    }
  });
  const all = grouped(sizeOf(axes));
  if (!checked) {
    return { is: 'unknown', say: `${skipped ? 'too large or ' : ''}not defined for any ${names.join(', ')}` };
  }
  if (held === checked) {
    const say = skipped ? asFarAsKnown(skipped, sizeOf(axes)) : `true for all ${all}`;
    return { is: 'true', by: 'value', say };
  }
  if (!held) return { is: 'false', by: 'value', say: `false: ${first}`, counter };
  return { is: 'sometimes', by: 'value', say: `true for ${held} of ${all}: ${first}`, counter };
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
  const [l, r] = entry.bound!.sides!.nodes.slice(k, k + 2);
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
 * The same wherever an open `x` is. `df = 2x dx` is true when what is left between the sides
 * vanishes faster than `dx`, and `(f(x + dx) - f(x)) / dx = 2x` when it vanishes at all.
 */
function asStepsShrink(world: World, entry: Entry, k: number): Verdict | undefined {
  const usual = entry.bound!;
  if (usual.sides!.ops[k] !== '=') return undefined;
  // all steps shrink together, also those that have a value
  const given = [...nudgesOf(world, entry, usual).keys()];
  const bound = given.length ? world.asking(entry, given) : usual;
  if (!bound) return undefined;
  const { needs, size } = bound;
  const names = [...needs.keys()];
  const nudges = names.filter(isNudge);
  if (!nudges.length) return undefined;
  const items = bound.sides!.items.slice(k, k + 2);
  let tried = 0;
  let isFaster = true;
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
    const largest = Math.abs(l) + Math.abs(r);
    const vanishes = (f: (h: number) => number, size: number) =>
      Math.abs(limit(f, 0, 1)) <= 1e-6 * Math.max(1e-6, size);
    const gap = (h: number): number => {
      const [a, b] = sidesAt(h);
      return a - b;
    };
    isFaster &&= vanishes((h) => gap(h) / h, largest / 1e-3);
    if (isFaster) continue;
    // where both sides vanish, coming closer to each other means nothing
    if (vanishes((h) => sidesAt(h)[0], largest) || !vanishes(gap, largest)) return undefined;
  }
  if (!tried) return undefined;
  const all = nudges.map((name) => nameOf(name).text);
  const say = isFaster
    ? `true, ignoring what shrinks faster than ${all.join(', ')}`
    : `equal as ${all.map((name) => `${name} → 0`).join(', ')}`;
  return { is: 'limit', by: 'test', say };
}

/** Where to try things out: nothing special about any of them. */
const PLACES = [1.3, -0.7, 2.1, 0.4, 3.7, -1.9, 0.9];

function frameFor(bound: Bound, values: ReadonlyMap<string, number>): Locals {
  const frame: Locals = new Array(bound.size);
  for (const [name, x] of values) frame[bound.needs.get(name)!] = x;
  return frame;
}
