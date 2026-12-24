/** Which names in a tree are free, and putting something in their place. */

import { bin, children, flatName, mapChildren, sym, walk, type Node } from '../ast';
import { builtin, CONSTANTS } from '../names';

/** The names a node gives a meaning of its own, and which of its children are inside. */
function bindingOf(n: Node): { names: readonly string[]; inside: (child: Node) => boolean } | null {
  switch (n.k) {
    case 'big':
      return n.v === undefined ? null : { names: [n.v], inside: (c) => c === n.body };
    case 'int':
      // without ends, the answer is a function of the same x
      return n.from && n.to ? { names: [n.v], inside: (c) => c === n.body } : null;
    case 'lim':
      return { names: [n.v], inside: (c) => c === n.body };
    case 'fun':
      return { names: n.params, inside: () => true };
    default:
      return null;
  }
}

/** In a sum over k, `a_k` is the k-th entry of a and not a quantity of its own. */
const isEntry = (n: Node, bound: ReadonlySet<string>): boolean => {
  if (n.k !== 'index' || !bound.size) return false;
  let found = false;
  n.sub.forEach((k) => walk(k, (m) => void (found ||= m.k === 'sym' && bound.has(m.name))));
  return found;
};

const NONE: ReadonlySet<string> = new Set();

/** With `calls: false` the `f` of `f(x)` does not count, unless `f(x)` may be a product. */
export function freeNames(n: Node, { calls = true } = {}): Set<string> {
  const out = new Set<string>();
  const visit = (node: Node, bound: ReadonlySet<string>, called = false): void => {
    const name = isEntry(node, bound) ? null : flatName(node);
    if (name !== null) {
      if (!bound.has(name) && !CONSTANTS.has(name) && !(called && builtin(name))) out.add(name);
      return;
    }
    if (node.k === 'call') {
      if (calls || node.maybe) visit(node.f, bound, true);
      node.args.forEach((a) => visit(a, bound));
      return;
    }
    if (node.k === 'prime') return visit(node.a, bound, called);
    if (node.k === 'bin' && node.op === '^' && called) {
      // sin^2 x
      visit(node.a, bound, true);
      return visit(node.b, bound);
    }
    const binding = bindingOf(node);
    const inner = binding ? new Set([...bound, ...binding.names]) : bound;
    for (const c of children(node)) visit(c, binding?.inside(c) ? inner : bound);
  };
  visit(n, NONE);
  return out;
}

/** What can stand in front of the parentheses of a call. */
const CALLABLE = new Set<Node['k']>(['sym', 'index', 'fun', 'prime']);

/** Puts `by` in place of a free name. Letters bound inside are renamed when they would catch it. */
export function substitute(n: Node, name: string, by: Node): Node {
  const names = freeNames(by);
  const visit = (node: Node, bound: ReadonlySet<string>): Node => {
    if (!isEntry(node, bound) && flatName(node) !== null) return flatName(node) === name ? by : node;
    if (node.k === 'deriv' || (node.k === 'int' && !node.from)) {
      if (node.v === name) return contains(node.body, name) ? atPoint(node, by) : node;
      if (!names.has(node.v) || !contains(node.body, name)) {
        return mapChildren(node, (c) => visit(c, bound));
      }
      // d/dx (a x^2) with a = x: the x that is typed in is not the one that moves
      const letter = spareLetter([node.v, name], node);
      return atPoint(mapInside(relabel(node, node.v, letter), (c) => visit(c, bound)), sym(node.v));
    }
    if (node.k === 'call' && flatName(node.f) === name) {
      const args = node.args.map((a) => visit(a, bound));
      if (CALLABLE.has(by.k)) return { ...node, f: by, args };
      // a(b + c) with a = 2 can only have meant a product
      return bin('*', by, args.length === 1 ? args[0] : { k: 'vec', items: args });
    }
    const binding = bindingOf(node);
    if (binding?.names.includes(name)) {
      return mapChildren(node, (c) => (binding.inside(c) ? c : visit(c, bound)));
    }
    return binding ? renamed(node, bound) : mapChildren(node, (c) => visit(c, bound));
  };
  /** Goes inside, after giving letters that also appear in `by` another name. */
  const renamed = (node: Node, bound: ReadonlySet<string>): Node => {
    if (!contains(node, name)) return node;
    let out = node;
    const now = [...bindingOf(node)!.names];
    for (const [i, letter] of now.entries()) {
      if (!names.has(letter)) continue;
      now[i] = spareLetter([...now, name], out);
      out = relabel(out, letter, now[i]);
    }
    const inner = new Set([...bound, ...now]);
    const binding = bindingOf(out)!;
    return mapChildren(out, (c) => visit(c, binding.inside(c) ? inner : bound));
  };
  const spareLetter = (used: readonly string[], inside: Node): string => {
    const taken = new Set([...names, ...used, ...allNames(inside)]);
    return SPARE.find((s) => !taken.has(s)) ?? `${used[0]}_0`;
  };
  return visit(n, NONE);
}

type InPlace = Extract<Node, { k: 'deriv' | 'int' }>;
const mapInside = (n: Node, f: (c: Node) => Node): InPlace => mapChildren(n, f) as InPlace;

const SPARE = ['t', 'u', 's', 'k', 'm', 'n', 'j', 'w', 'p', 'q', 'r', 'z'];

function allNames(n: Node): Set<string> {
  const out = new Set<string>();
  walk(n, (m) => void (m.k === 'sym' && out.add(m.name)));
  return out;
}
const contains = (n: Node, name: string): boolean => {
  let found = false;
  walk(n, (m) => {
    found ||= flatName(m) === name;
    return !found;
  });
  return found;
};

/** Gives the letter that a node binds another name. */
function relabel(n: Node, from: string, to: string): Node {
  const inside = (c: Node): Node => swapLetter(c, from, to);
  switch (n.k) {
    case 'big':
      return { ...n, v: to, body: inside(n.body) };
    case 'int':
    case 'lim':
    case 'deriv':
      return { ...n, v: to, body: inside(n.body) };
    case 'fun':
      return { ...n, params: n.params.map((p) => (p === from ? to : p)), body: inside(n.body) };
    default:
      return n;
  }
}

/** Changes a letter everywhere, also where it is a subscript: a_k becomes a_j. */
function swapLetter(n: Node, from: string, to: string): Node {
  if (n.k === 'sym') return n.name === from ? sym(to) : n;
  const binding = bindingOf(n);
  if (binding?.names.includes(from)) {
    return mapChildren(n, (c) => (binding.inside(c) ? c : swapLetter(c, from, to)));
  }
  return mapChildren(n, (c) => swapLetter(c, from, to));
}

/** d/dx of something, taken at a point: first the derivative, then the value. */
function atPoint(n: InPlace, by: Node): Node {
  return { k: 'call', f: { k: 'fun', params: [n.v], body: n, bar: true }, args: [by] };
}
