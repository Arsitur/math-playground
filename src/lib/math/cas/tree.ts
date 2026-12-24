/** Walking and rebuilding expressions. */

import type { Node } from '../ast';
import { CONSTANTS } from '../names';
import { pow, prodOf, sumOf } from './algebra';
import { ZERO, box, equal, s, type Box, type Ex } from './ex';
import { fn, own } from './fns';

export function kidsOf(x: Ex): readonly Ex[] {
  switch (x.t) {
    case 'q':
    case 's':
      return [];
    case '+':
      return x.terms;
    case '*':
      return x.fs;
    case '^':
      return [x.b, x.e];
    case 'f':
      return x.args;
    case 'x':
      return x.kids;
  }
}

/** Rebuilds an expression from changed parts, simplifying on the way up. */
export function mapKids(x: Ex, f: (k: Ex) => Ex): Ex {
  switch (x.t) {
    case 'q':
    case 's':
      return x;
    case '+': {
      const terms = x.terms.map(f);
      return same(terms, x.terms) ? x : sumOf(terms);
    }
    case '*': {
      const fs = x.fs.map(f);
      return same(fs, x.fs) ? x : prodOf([x.c, ...fs]);
    }
    case '^': {
      const b = f(x.b);
      const e = f(x.e);
      return b === x.b && e === x.e ? x : pow(b, e);
    }
    case 'f': {
      const args = x.args.map(f);
      if (same(args, x.args)) return x;
      return x.own ? own(x.name, args, x.primes) : fn(x.name, ...args);
    }
    case 'x': {
      const kids = x.kids.map(f);
      if (same(kids, x.kids)) return x;
      // nothing lies between a point and itself
      if (x.node.k === 'int' && x.node.from && x.scalar && equal(kids[0], kids[1])) return ZERO;
      return box(x.node, kids, x.scalar, x.binds);
    }
  }
}

const same = (a: readonly Ex[], b: readonly Ex[]): boolean => a.every((x, i) => x === b[i]);

const nameCache = new WeakMap<Ex, ReadonlySet<string>>();
const NONE: ReadonlySet<string> = new Set();

/** The names an expression depends on. Constants and the names of functions do not count. */
export function namesIn(x: Ex): ReadonlySet<string> {
  if (x.t === 'q') return NONE;
  if (x.t === 's') return CONSTANTS.has(x.name) ? NONE : new Set([x.name]);
  const known = nameCache.get(x);
  if (known) return known;
  const names = new Set<string>();
  for (const kid of kidsOf(x)) for (const name of namesIn(kid)) names.add(name);
  if (x.t === 'x') for (const name of x.binds) names.delete(name);
  nameCache.set(x, names);
  return names;
}

export const depends = (x: Ex, name: string): boolean => namesIn(x).has(name);
export const constant = (x: Ex): boolean => namesIn(x).size === 0;

/** True when `test` holds for the expression or anything inside it. */
export function some(x: Ex, test: (x: Ex) => boolean): boolean {
  return test(x) || kidsOf(x).some((k) => some(k, test));
}

/**
 * Names nobody can type stand for what is bound inside sums and integrals. They are numbered by how
 * deep they sit, so two sums that differ only in the letter used for counting are the same thing.
 */
export const boundName = (depth: number): string => `\u00a7${depth}`;
export const isPrivate = (name: string): boolean => name.startsWith('\u00a7');
let fresh = 0;
export const freshName = (): string => `\u00a7f${++fresh}`;

/** Puts `by` in place of a name, or of a whole expression, everywhere it is not bound. */
export function replace(x: Ex, what: Ex, by: Ex): Ex {
  if (equal(x, what)) return by;
  if (what.t === 's' && !depends(x, what.name) && !CONSTANTS.has(what.name)) return x;
  if (x.t === 'x') return replaceInBox(x, what, by);
  return mapKids(x, (k) => replace(k, what, by));
}

function replaceInBox(x: Box, what: Ex, by: Ex): Ex {
  if (what.t === 's' && isInPlace(x.node) && what.name === x.node.v) return atPoint(x, by);
  const caught = x.binds.filter((name) => namesIn(by).has(name));
  if (caught.length) {
    const renamed = new Map(caught.map((name) => [name, freshName()]));
    const kids = x.kids.map((k) =>
      [...renamed].reduce((e, [from, to]) => replace(e, s(from), s(to)), k)
    );
    const binds = x.binds.map((name) => renamed.get(name) ?? name);
    return replaceInBox(box(x.node, kids, x.scalar, binds), what, by);
  }
  return mapKids(x, (k) => replace(k, what, by));
}

/** `d/dx f` and `int f dx`: the answer is a function of the same x. */
const isInPlace = (n: Node): n is Extract<Node, { k: 'deriv' | 'int' }> =>
  n.k === 'deriv' || (n.k === 'int' && !n.from);

/**
 * The derivative of something nobody could differentiate, at a point: d/dx has to happen before x
 * gets its value, so it turns into a function that is called.
 */
function atPoint(x: Box, by: Ex): Ex {
  const { v } = x.node as Extract<Node, { k: 'deriv' | 'int' }>;
  if (equal(by, s(v))) return x;
  const f: Node = { k: 'fun', params: [v], body: x.node, bar: true };
  const called: Node = { k: 'call', f, args: [{ k: 'hole' }] };
  return box(called, [box(f, [x], true, [v]), by], true);
}
