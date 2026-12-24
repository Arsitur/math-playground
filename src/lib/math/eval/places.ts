import { flatName, walk, type Node } from '../ast';
import { isList, isMatrix, isVector, MathError, type Value } from '../value';
import type { Code } from './code';
import type { Compiler } from './compile';
import { pairOf } from './entries';
import type { Locals } from './entry';
import type { Env } from './frame';
import { sameLength, textOf } from './values';

/** `Σ_i w_i x_i`: nobody says how far `i` goes, because the vectors already do. */

/** Names used to point at an entry: the `i` of `x_i` and of `x_{i+1}`, the `i` and `j` of `A_{ij}`. */
export function countersIn(node: Node): string[] {
  const all = new Set<string>();
  walk(node, (n) => {
    if (n.k !== 'index') return;
    for (const s of pairOf(n) ?? n.sub) if (offset(s)) all.add(offset(s)!.name);
  });
  return [...all];
}

export interface Place {
  uses: Code[];
  /** The first and the last place. */
  ends(v: Locals): [first: number, last: number];
  offset: number;
}

export function placesOf(c: Compiler, body: Node, name: string, env: Env): Place[] {
  const all: Place[] = [];
  walk(body, (n) => {
    if (n.k !== 'index') return;
    const kind = c.kind(n.of, env);
    const isMatrix = kind === 'matrix' || (kind === undefined && /^[A-Z]$/.test(flatName(n.of) ?? 'A'));
    ((isMatrix && pairOf(n)) || n.sub).forEach((s, which) => {
      const at = offset(s);
      if (at?.name !== name) return;
      const base = flatName(n.of);
      if (base === null && countersIn(n.of).length) return;
      if (base !== null && !env.names.has(base) && !c.host.lookup(base, env.line)) {
        // a sequence has no last term, so it cannot say how far to go
        if (c.host.lookup(`${base}_`, env.line)) return;
        // a_1 = 3, a_2 = 5, a_3 = 8
        const numbers = [...c.host.starts(base, env.line).keys()];
        if (numbers.length) {
          const ends: [number, number] = [Math.min(...numbers), Math.max(...numbers)];
          all.push({ uses: [], ends: () => ends, offset: at.by });
          return;
        }
      }
      const of = c.code(n.of, env);
      const ends = (v: Locals): [number, number] => [1, lengthAlong(n.of, which, of.run(v))];
      all.push({ uses: [of], ends, offset: at.by });
    });
  });
  return all;
}

/** `i`, `i + 1`, `i - 1` */
function offset(node: Node): { name: string; by: number } | undefined {
  if (node.k === 'sym') return { name: node.name, by: 0 };
  if (node.k !== 'bin' || (node.op !== '+' && node.op !== '-')) return undefined;
  if (node.a.k !== 'sym' || node.b.k !== 'num') return undefined;
  return { name: node.a.name, by: node.op === '+' ? node.b.v : -node.b.v };
}

export function commonPlaces(places: readonly Place[], v: Locals): number[] {
  const ends = places.map((p) => p.ends(v));
  const exact = ends.filter((_, k) => places[k].offset === 0);
  if (exact.length) sameLength(exact.map(([, last]) => last));
  const from = Math.max(...places.map((p, k) => ends[k][0] - p.offset));
  const to = Math.min(...places.map((p, k) => ends[k][1] - p.offset));
  return Array.from({ length: Math.max(0, to - from + 1) }, (_, k) => from + k);
}

/** Subscripts go through rows first, then through columns. */
function lengthAlong(node: Node, which: number, x: Value): number {
  if (isVector(x) && which === 0) return x.v.length;
  if (isList(x) && which === 0) return x.items.length;
  if (isMatrix(x)) return which === 0 ? x.rows : x.cols;
  throw new MathError(`${textOf(node)} has no entries to go through.`);
}

/** What a list, a vector or a matrix holds, one by one. */
export function entriesOf(x: Value): readonly Value[] {
  if (isList(x)) return x.items;
  if (isVector(x)) return x.v;
  if (isMatrix(x)) return x.d;
  throw new MathError('After ∈ there has to be a list, like [1, 4, 9].');
}
