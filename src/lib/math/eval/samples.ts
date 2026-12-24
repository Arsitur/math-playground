import { children, flatName, mapChildren, num, walk, type CmpOp, type Node } from '../ast';
import { decimal, differentiate, freeNames, substitute } from '../cas';
import { isMet } from '../discover';
import { nameOf, valueText } from '../format';
import { parse } from '../parse';
import type { Verdict } from '../world-types';

/**
 * A rule about functions that nobody has written, like `(fg)′ = f′g′`, is tried with functions
 * everybody knows. What is false for x² and x³ is no rule, and `f′ = f` turns out to be about e^x.
 */

interface Sample {
  /** For a sentence, with an x in it. */
  text: string;
  /** The function, its slope, the slope of that, as far as somebody asked. */
  slopes: Node[];
}

const INPUT = 'x';
const read = (src: string): Node => {
  const parsed = parse(src);
  const [part] = parsed.ok ? parsed.parts : [];
  if (part?.k !== 'show') throw new Error(`No sample: ${src}`);
  return part.body;
};
const sample = ([text, src]: readonly [string, string]): Sample => ({ text, slopes: [read(src)] });

/** The first ones say the most when they do not agree. */
const LIVELY = (
  [
    ['x²', 'x^2'],
    ['x³', 'x^3'],
    ['sin x', '\\sin x'],
    ['e^x', 'e^x'],
    ['1/x', '\\frac{1}{x}'],
    ['ln x', '\\ln x'],
    ['cos x', '\\cos x'],
    ['√x', '\\sqrt{x}'],
    ['2x', '2x'],
    ['e^(−x)', 'e^{-x}'],
    ['e^(2x)', 'e^{2x}'],
    ['−1/x', '-\\frac{1}{x}'],
    ['x', 'x']
  ] as const
).map(sample);
const STILL = ([['1', '1'], ['0', '0']] as const).map(sample);
/** How many of them are tried for one, two or three functions at the same time. */
const COUNTS = [0, 13, 7, 4];
const POINTS = [1, 2, 3, 0.5, 1.5];

type Choice = ReadonlyMap<string, Sample>;
interface Try {
  choice: Choice;
  /** Where the two sides are not the same, and what they are there. */
  at?: { point: ReadonlyMap<string, number>; left: number; right: number };
}

/** Undefined when it is about something in particular, like `f(2) = 5`, or cannot be worked out. */
export function forSomeFunctions(
  op: CmpOp,
  { left, right }: { left: Node; right: Node },
  functions: readonly string[]
): Verdict | undefined {
  functions = [...functions].sort();
  const own = new Set(functions);
  const isRule = [left, right].some((side) => hasSlope(side, own)) || functions.some((f) => uses(left, f) && uses(right, f));
  const open = [...new Set([...freeNames(left), ...freeNames(right)])].filter((name) => !own.has(name));
  if (!isRule || !open.length || !COUNTS[functions.length]) return undefined;

  const tried = (choice: Choice): Try | undefined => {
    const [l, r] = [withSamples(left, choice), withSamples(right, choice)];
    if (!l || !r) return undefined;
    let points = 0;
    for (let k = 0; k < POINTS.length; k++) {
      const point = new Map(open.map((name, i) => [name, POINTS[(k + i) % POINTS.length]]));
      const [a, b] = [l, r].map((side) => decimal(atPoint(side, point)));
      if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
      points++;
      if (!isMet(op, a, b)) return { choice, at: { point, left: a, right: b } };
    }
    return points > 1 ? { choice } : undefined;
  };

  let yes: Try | undefined;
  let no: Try | undefined;
  let all = 0;
  for (const choice of choices(functions, LIVELY.slice(0, COUNTS[functions.length]))) {
    const result = tried(choice);
    if (!result) continue;
    all++;
    if (result.at) no ??= result;
    else yes ??= result;
    if (yes && no) break;
  }
  if (!all) return undefined;
  if (!no) return { is: 'always', by: 'test', say: 'true for all functions tried' };

  const input = inputIn([left, right], own) ?? INPUT;
  const like = ({ choice }: Try) =>
    [...choice].map(([f, { text }]) => `${nameOf(f).text}(${input}) = ${text.replaceAll('x', input)}`).join(', ');
  if (yes) {
    const say = `true for some functions, like ${like(yes)}, but not for ${like(no)}`;
    return { is: 'sometimes', by: 'test', say };
  }
  const { point, left: a, right: b } = no.at!;
  const where = [...point].map(([name, v]) => `${nameOf(name).text} = ${valueText(v)}`).join(', ');
  const is = `with ${like(no)} it is ${valueText(a)} and ${valueText(b)} at ${where}`;
  const isStill = choices(functions, STILL).some((choice) => {
    const result = tried(choice);
    return result && !result.at;
  });
  if (isStill) return { is: 'sometimes', by: 'test', say: `true for constant functions, but not always: ${is}` };
  return { is: 'never', by: 'test', say: `false for all functions tried: ${is}` };
}

/** Every way to choose a sample for every function, two different ones first. */
function choices(functions: readonly string[], samples: readonly Sample[]): Choice[] {
  let all: number[][] = [[]];
  for (let i = 0; i < functions.length; i++) all = all.flatMap((way) => samples.map((_, k) => [...way, k]));
  const rank = (way: readonly number[]) =>
    way.reduce((sum, k) => sum + k, 0) + (new Set(way).size < way.length ? samples.length : 0);
  all.sort((a, b) => rank(a) - rank(b));
  return all.map((way) => new Map(functions.map((name, i) => [name, samples[way[i]]])));
}

/** Null when something else is done with a function than giving it one number. */
function withSamples(tree: Node, choice: Choice): Node | null {
  let isFine = true;
  const put = (node: Node): Node => {
    if (node.k === 'call') {
      const { f, args } = node;
      const order = f.k === 'prime' ? f.n : 0;
      const found = choice.get(flatName(f.k === 'prime' ? f.a : f) ?? '');
      if (found && args.length === 1) return substitute(slopeOf(found, order), INPUT, put(args[0]));
    }
    if (node.k === 'sym' && choice.has(node.name)) isFine = false;
    return mapChildren(node, put);
  };
  const out = put(tree);
  return isFine ? out : null;
}

function slopeOf({ slopes }: Sample, order: number): Node {
  while (slopes.length <= order) slopes.push(differentiate(slopes[slopes.length - 1], INPUT));
  return slopes[order];
}

const atPoint = (tree: Node, point: ReadonlyMap<string, number>): Node =>
  [...point].reduce((out, [name, v]) => substitute(out, name, num(v)), tree);

const uses = (node: Node, name: string): boolean => flatName(node) === name || children(node).some((n) => uses(n, name));

const hasSlope = (node: Node, own: ReadonlySet<string>): boolean =>
  (node.k === 'prime' && own.has(flatName(node.a) ?? '')) || children(node).some((n) => hasSlope(n, own));

/** The `t` of `f(t)`, when there is nothing but `f(t)` and `g(t)`. */
function inputIn(nodes: readonly Node[], own: ReadonlySet<string>): string | undefined {
  const found = new Set<string | null>();
  for (const node of nodes) {
    walk(node, (n) => {
      if (n.k !== 'call' || n.args.length !== 1) return true;
      const f = n.f.k === 'prime' ? n.f.a : n.f;
      if (own.has(flatName(f) ?? '')) found.add(flatName(n.args[0]));
      return true;
    });
  }
  const [only] = found;
  return found.size === 1 ? (only ?? undefined) : undefined;
}
