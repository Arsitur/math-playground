import { flatName, walk, type Node } from '../ast';
import { builtin, soundsLikeFunction } from '../names';
import type { Line } from '../world-types';
import type { Entry } from './entry';
import { withIdentity } from './identity';
import { guessing, inputsOf, kindOf, type Inputs } from './kinds';
import { hasStep, withInputs } from './reread';

interface Names {
  lookup(name: string, from: Line): Entry | undefined;
}

export interface Meant {
  /** What is compared. */
  nodes: readonly Node[];
  /** Names that stand for anything in there, also when the board gives them a value. */
  forAll: readonly string[];
}

/** The sides of an equation the way they are meant. */
export function meant(
  items: readonly Node[],
  line: Line,
  names: Names,
  isLocal: (name: string) => boolean
): Meant {
  const { nodes, forAll } = asValues(items, line, names, isLocal);
  if (isLocal('I') || names.lookup('I', line)) return { nodes, forAll };
  const all = [...nodes];
  const inputs = { has: (name: string) => forAll.includes(name) || isLocal(name) };
  for (let k = 0; k + 1 < all.length; k++) {
    const both = withIdentity(all[k], all[k + 1], (node) => kindOf(node, line, names, guessing(inputs)));
    if (both) all.splice(k, 2, ...both);
  }
  return { nodes: all, forAll };
}

/** `f′ = 2x` and `sin′ = cos` are about functions: both sides are the same for every input. */
function asValues(
  items: readonly Node[],
  line: Line,
  names: Names,
  isLocal: (name: string) => boolean
): Meant {
  const open = openFunctions(items, (name) => isLocal(name) || !!names.lookup(name, line));
  const inputs: Inputs = {
    has: (name) => open.has(name) || isLocal(name),
    get: (name) => (open.has(name) ? 'function' : undefined)
  };
  const forAll = items.map((node) => inputsOf(node, line, names, inputs)).find((all) => all.length) ?? [];
  if (!forAll.length) return { nodes: items, forAll };
  const kind = (n: Node) => kindOf(n, line, names, inputs);
  const nodes = items.map((node) => withInputs(node, forAll, kind));
  // a step is that of the x which runs, and then so is the x in f′ = df/dx
  const isRunning = forAll.some((name) => names.lookup(name, line)?.role === 'running');
  const isAtIt = isRunning && items.some((node) => hasStep(node, forAll, kind));
  return { nodes, forAll: isAtIt ? [] : forAll };
}

/** `(fg)′ = f′g + fg′`: what has a prime is a function, and then an `f` without one is as well. */
function openFunctions(items: readonly Node[], isKnown: (name: string) => boolean): Set<string> {
  const primed = new Set<string>();
  const others = new Set<string>();
  const isOpen = (name: string) => !isKnown(name) && !builtin(name);
  for (const item of items) {
    walk(item, (node) => {
      const name = flatName(node.k === 'prime' ? node.a : node);
      if (name === null || !isOpen(name)) return true;
      (node.k === 'prime' ? primed : others).add(name);
      return false;
    });
  }
  const isAboutThem = primed.size > 0 || items.some(hasPrime);
  for (const name of others) if (isAboutThem && soundsLikeFunction(name, 1)) primed.add(name);
  return primed;
}

/** `(fg)′` */
const hasPrime = (node: Node): boolean => {
  let found = false;
  walk(node, (n) => {
    if (n.k === 'prime' && flatName(n.a) === null) found = true;
    return !found;
  });
  return found;
};
