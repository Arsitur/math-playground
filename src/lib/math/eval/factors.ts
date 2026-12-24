import { flatName, type Node } from '../ast';
import type { Value } from '../value';
import type { Info, World } from './world';

/** The two things a line multiplies last: `A` and `B` for `C = A B`. Null when it is no product. */
export function factorsOf(world: World, { entries }: Info): readonly [Value, Value] | null {
  const [entry] = entries;
  if (entries.length !== 1 || !entry.body) return null;
  world.settle(entry);
  if (entry.error || entry.missing.length || !entry.bound || entry.bound.axes.length) return null;
  const pair = pairIn(entry.body);
  if (!pair) return null;
  const [a, b] = pair.map((node, k) => world.aside(entry, `side ${k}`, () => ({ k: 'show', body: node })));
  return a.error || b.error ? null : [a.value, b.value];
}

function pairIn(node: Node): readonly [Node, Node] | null {
  if (node.k === 'bin' && (node.op === '*' || node.op === 'dot')) return [node.a, node.b];
  if (node.k !== 'call' || flatName(node.f) !== 'dot' || node.args.length !== 2) return null;
  return [node.args[0], node.args[1]];
}
