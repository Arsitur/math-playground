import { flatName, mapChildren, sym, type Index, type Node } from '../ast';
import { asLetter } from '../names';
import { entry as entryOf } from '../num/ops';
import { isMatrix } from '../value';
import { mix, type Code } from './code';
import { change } from './change';
import type { Compiler } from './compile';
import { inCapitals, isTwelfth, itemOf, pairOf } from './entries';
import type { Entry } from './entry';
import type { Env } from './frame';
import { earlier } from './sequence';

/**
 * `x_1`, `v_max`, `A_{1,2}`, `x_{n+1}`: a name with a label, an entry of a vector, or a term of a
 * sequence, in this order.
 */
export function index(c: Compiler, node: Index, env: Env): Code {
  const label = flatName(node);
  const isGiven = (name: string) => env.names.has(name) || !!c.host.lookup(name, env.line);
  if (label !== null && isGiven(label)) return c.name(label, env);
  const base = flatName(node.of);
  const [sub] = node.sub;
  const single = node.sub.length === 1;
  const term = base === null ? undefined : termOf(c, base, env);
  if (term) {
    // p_{n,1} and p_{n1}: the first entry of p_n
    const pair = sub.k === 'sym' && !isGiven(sub.name) ? pairOf(node) : undefined;
    const [at, ...inside] = (pair ?? node.sub).map((at) => place(c, at, env));
    const whole = term(at);
    if (!inside.length) return whole;
    return mix([whole, ...inside], (v) => entryOf(whole.run(v), inside.map(({ run }) => run(v))));
  }

  const isMatrixName = (name: string) => isGiven(name) && c.kind(sym(name), env) === 'matrix';
  if (base !== null && !env.names.has(base)) {
    const entry = c.host.lookup(base, env.line);
    // a_{12} in A = [a_{11}, a_{12}; …] is a name of its own
    const isOutside = (name: string) => isMatrixName(name) && c.host.lookup(name, env.line) !== c.entry;
    const inMatrix = entry ? undefined : inCapitals(node, isOutside);
    if (inMatrix) return index(c, inMatrix, env);
    const own = entry && nameThere(c, entry, node);
    if (own) return c.open(own, env);
    if (label?.startsWith('d')) {
      const moved = change(c, label.slice(1), env);
      if (moved) return moved;
    }
    const pair = pairOf(node);
    const counts = (pair ?? node.sub).some((at) => at.k === 'sym' && env.names.has(at.name));
    if (!entry && (counts || label === null)) {
      // i counts something: either a_1, a_2 … are written out, or it is a that is missing
      const given = single ? numbered(c, base, sub, env) : undefined;
      if (given) return given;
    } else if (label !== null) {
      const isWhole = entry && entry.role !== 'number' && entry.role !== 'running';
      const isPlace = (pair && isMatrixName(base)) || !isJustLabel(c, sub, env);
      if (!isWhole || !isPlace) return c.open(label, env);
    }
  }
  return entryIn(c, node, env);
}

/** `x_n` for any `n`, when there is a sequence called `x`. */
function termOf(c: Compiler, base: string, env: Env): ((at: Code) => Code) | undefined {
  const { self } = env;
  const known = self?.terms.get(base);
  if (self && known) return (at) => earlier(c, self, known, at, env);
  const sequence = env.names.has(base) ? undefined : c.host.lookup(`${base}_`, env.line);
  return sequence && ((at) => c.invoke(c.procOf(sequence, env), [at], env));
}

/** `v = (v_1, v_2)` gives its numbers names. Then `v_1` is that name, and not an entry of itself. */
function nameThere(c: Compiler, entry: Entry, node: Index): string | undefined {
  if (entry === c.entry) return flatName(node) ?? undefined;
  const item = entry.role === 'value' && entry.body ? itemOf(entry.body, node) : undefined;
  const name = item?.k === 'index' ? flatName(item) : null;
  return name !== null && !c.host.lookup(name, entry.line) ? name : undefined;
}

function entryIn(c: Compiler, node: Index, env: Env): Code {
  const of = c.code(node.of, env);
  const pair = c.kind(node.of, env) === 'vector' ? undefined : pairOf(node);
  const both = pair?.map((at) => place(c, at, env));
  // the i1 of A_{i1} is no name
  const isSurePair = pair && node.sub[0].k === 'sym';
  const one = isSurePair ? [] : node.sub.map((at) => place(c, at, env));
  return mix([of, ...(both ?? []), ...one], (v) => {
    const whole = of.run(v);
    const isBoth = both && (isSurePair || (isMatrix(whole) && !isTwelfth(node, whole.rows)));
    return entryOf(whole, (isBoth ? both : one).map(({ run }) => run(v)));
  });
}

/** Where something stands. The `i` in there counts, and is never the root of -1. */
function place(c: Compiler, node: Node, env: Env): Code {
  const isLetter = !env.names.has('i') && !c.host.lookup('i', env.line);
  return c.code(isLetter ? withLetterI(node) : node, env);
}
const withLetterI = (node: Node): Node =>
  node.k === 'sym' && node.name === 'i' ? { ...node, name: asLetter('i') } : mapChildren(node, withLetterI);

/** `a_i` when `a_1 = 3`, `a_2 = 5`, `a_3 = 8` are lines of their own. */
function numbered(c: Compiler, base: string, sub: Node, env: Env): Code | undefined {
  const given = [...c.host.starts(base, env.line)];
  if (!given.length) return undefined;
  const at = place(c, sub, env);
  const all = given.map(([k, entry]) => [k, c.defined(entry, env)] as const);
  const runs = new Map(all.map(([k, code]) => [k, code.run]));
  return mix([at, ...all.map(([, code]) => code)], (v) => {
    const k = at.run(v);
    return (typeof k === 'number' ? runs.get(k)?.(v) : undefined) ?? NaN;
  });
}

/** The `max` of `v_max`, as opposed to the `n` of `v_n`. */
function isJustLabel(c: Compiler, sub: Node, env: Env): boolean {
  if (sub.k === 'num') return false;
  if (sub.k !== 'sym') return true;
  return sub.name.length > 1 && !env.names.has(sub.name) && !c.host.lookup(sub.name, env.line);
}
