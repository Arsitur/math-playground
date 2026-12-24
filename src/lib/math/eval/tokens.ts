import { flatName, walk, type Node, type Span } from '../ast';
import { builtin, CONSTANTS, isNudge } from '../names';
import type { Token } from '../world-types';
import { literal } from './roles';
import type { Info, World } from './world';

/**
 * The names and numbers in a line: what to colour, what can be dragged, and where each name comes
 * from. A name has one colour everywhere, given where it is defined, and `dx` has the colour of `x`.
 */
export function tokensOf(world: World, info: Info): Token[] {
  const { parsed, line } = info;
  if (!parsed.ok) return [];
  // what stands before a bar with two ends is in the tree twice, but only once on the line
  const all = new Map<number, Token>();
  const add = (token: Token): unknown => all.set(token.at[0], token);

  const name = (word: string, at: Span): void => {
    const entry = world.lookup(word, line) ?? world.lookup(`${word}_`, line);
    if (!entry && (builtin(word) || CONSTANTS.has(word))) return;
    add({ at, k: 'name', ref: entry?.line.id, color: colorOf(world, info, word) });
  };

  const visit = (node: Node): boolean => {
    const { at } = node;
    const value = literal(node);
    if (value !== undefined) {
      if (at) add({ at, k: 'number', value });
      return false;
    }
    const word = flatName(node);
    if (word === null) return true;
    if (node.k === 'index' && !isName(world, info, word)) {
      // x_n: the sequence x, at the place n
      return true;
    }
    if (at) name(word, at);
    return false;
  };

  for (const st of parsed.parts) {
    if (st.k === 'define' || st.k === 'recur') walk(st.lhs, visit);
    if (st.k === 'relate') walk(st.cmp, visit);
    else walk(st.k === 'drive' ? st.to : st.body, visit);
    if (st.k === 'define') for (const node of st.also ?? []) walk(node, visit);
  }
  for (const it of parsed.bound ?? []) name(it.name, it.at);
  return [...all.values()].sort((a, b) => a.at[0] - b.at[0]);
}

/** `v_max` is one name. `x_n` is an entry, unless somebody gave exactly that name a value. */
function isName(world: World, { line }: Info, word: string): boolean {
  if (world.lookup(word, line)) return true;
  const base = word.slice(0, word.lastIndexOf('_'));
  return !world.lookup(base, line) && !world.lookup(`${base}_`, line);
}

function colorOf(world: World, info: Info, word: string): string | undefined {
  const entry = world.lookup(word, info.line) ?? world.lookup(`${word}_`, info.line);
  const color = entry && world.colorOf(entry.line);
  if (color) return color;
  return isNudge(word) ? colorOf(world, info, word.slice(1)) : undefined;
}
