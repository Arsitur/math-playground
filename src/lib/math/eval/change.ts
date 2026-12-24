import { flatName, sym, walk, type Bin, type Node } from '../ast';
import { isNudge } from '../names';
import { arithmetic } from './arithmetic';
import { derivative, seenFrom } from './calculus';
import type { Compiler } from './compile';
import type { Code } from './code';
import type { Entry } from './entry';
import { atRest, type Env } from './frame';
import { isChangeOf } from './reread';
import { placeNamed, ratioIn } from './unfold';
import { numberAt } from './values';

/**
 * `df`, `d(x^2)`, `df/dx`: how much something changes when everything that has a nudge is nudged.
 * It is the same expression one level up, minus the original.
 */

/** `df`: what `f` changes by. Undefined when nobody knows `f`. */
export function change(c: Compiler, name: string, env: Env): Code | undefined {
  if (env.names.has(name)) {
    // dx where x is an input: the step of x, if x also runs on the board
    const outside = c.host.lookup(name, env.line);
    return outside?.role === 'running' ? c.stride(outside, env) : undefined;
  }
  const entry = c.host.lookup(name, env.line);
  if (!entry) {
    return isNudge(name) && canChange(c, name.slice(1), env)
      ? difference(c, sym(name), env)
      : undefined;
  }
  if (entry.role === 'running') return c.stride(entry, env);
  const on = follows(c, entry, env);
  if (entry.role === 'number') {
    const moves = c.moves(on, up(env));
    return moves ? difference(c, sym(name), env) : c.open(`d${name}`, env);
  }
  return changing(c, c.applied(sym(name), env), on, env);
}

/** Everything a definition depends on, its inputs included, also those of `h = f + g`. */
function follows(c: Compiler, entry: Entry, env: Env): ReadonlyMap<string, Entry | null> {
  const { on } = c.use(entry);
  const params = entry.role === 'function' ? entry.params : c.inputs(sym(entry.name!), env);
  const inputs = params.map((p) => [p, c.host.lookup(p, env.line) ?? null] as const);
  return new Map([...inputs, ...on]);
}

/** `d(x^2)`: what an expression changes by. */
export function changeOf(c: Compiler, inside: Node, env: Env): Code {
  const node = c.applied(inside, env);
  const on = new Map(c.code(node, env).on);
  walk(node, (n) => {
    const name = flatName(n);
    if (name !== null && env.names.has(name)) on.set(name, null);
  });
  return changing(c, node, on, env);
}

const up = (env: Env): Env => ({ ...env, level: env.level + 1 });

const difference = (c: Compiler, node: Node, env: Env, above = up(env)): Code =>
  arithmetic(c, '-', c.code(node, above), c.code(node, env));

/**
 * The change of something that follows these names. Without a nudge nothing moves, so the ones that
 * are missing are left open: those the line itself talks about, or else the first.
 */
function changing(
  c: Compiler,
  node: Node,
  on: ReadonlyMap<string, Entry | null>,
  env: Env
): Code {
  const above = up(env);
  const still = [...on]
    .filter(([name, entry]) => {
      if (isNudge(name) && canChange(c, name.slice(1), env)) return false;
      return (!entry || entry.role === 'number') && !c.hasNudge(name, entry, env);
    })
    .map(([name]) => name);
  const moves = c.moves(on, above);
  const said = still.filter((name) => c.mentions(`d${name}`));
  const open = said.length || moves ? said : still.sort(byCustom).slice(0, 1);
  if (!open.length && !moves) return c.number(0);
  for (const name of still) if (!open.includes(name)) c.still.add(name);
  if (open.length) above.opened = new Set([...(env.opened ?? []), ...open]);
  return difference(c, node, env, above);
}

/** Letters that usually vary, before those that usually do not: `x` moves in `a x^2`, not `a`. */
const VARY = 'xtθryzuvspqw';
const byCustom = (a: string, b: string): number => rank(a) - rank(b);
const rank = (name: string): number => {
  const k = VARY.indexOf(name === 'theta' ? 'θ' : name[0]);
  return k < 0 ? VARY.length : k;
};

function canChange(c: Compiler, name: string, env: Env): boolean {
  if (env.names.has(name) || c.host.lookup(name, env.line)) return true;
  return isNudge(name) && canChange(c, name.slice(1), env);
}

/** `x^2` in `d(x^2)`. Only when `d` is nothing else on this board. */
export function changedBy(c: Compiler, node: Node, env: Env): Node | undefined {
  if (!isChangeOf(node) || env.names.has('d') || c.host.lookup('d', env.line)) return undefined;
  return node.args[0];
}

/** Whether it stands for something here, if only for an entry of a vector. */
const isKnown = (c: Compiler, name: string, env: Env): boolean =>
  env.names.has(name) || !!c.host.lookup(name, env.line) || !!placeNamed(name, seenFrom(c, env));

/** Whether there is an actual `dx` here: somebody gave one, or something below `x` moves. */
function hasSize(c: Compiler, nudge: string, env: Env): boolean {
  if (isKnown(c, nudge, env)) return true;
  const name = nudge.slice(1);
  const entry = env.names.has(name) ? undefined : c.host.lookup(name, env.line);
  if (entry?.role !== 'value' && entry?.role !== 'function') return entry?.role === 'running';
  return c.moves(follows(c, entry, env), up(env));
}

/**
 * `df/dx`. With a concrete `dx` it is the ratio of two small numbers. When there is no `dx`
 * anywhere, it can only mean the derivative.
 */
export function ratio(c: Compiler, node: Bin, env: Env): Code | undefined {
  const found = ratioIn(node);
  if (!found) return undefined;
  const { of, top, below, order } = found;
  const v = below.slice(1);
  const known = (name: string) => isKnown(c, name, env);
  if (hasSize(c, below, env)) {
    const step = placeNamed(below, seenFrom(c, env))?.node ?? sym(below);
    const nudge = c.code(step, atRest(env));
    if (!nudge.reads.length && !nudge.axes.length) {
      c.nudges.set(below, () => numberAt(nudge.run([]), 0));
    }
    return undefined;
  }
  if (top === undefined ? known('d') : known(top) || !known(top.slice(order))) return undefined;
  return derivative(c, { k: 'deriv', v, n: order, body: of, at: node.at }, env);
}
