import { areaOf, centreOf, contains } from './geometry';
import type { BoardObject, IdeaObject } from './types';

export const isIdea = (o: BoardObject | undefined | null): o is IdeaObject => o?.type === 'idea';

/**
 * The innermost idea an object lies in, going by its centre. An idea only fits in a larger one,
 * so ideas can never end up inside each other. Of two equally good ones the current one wins.
 */
export function homeOf(object: BoardObject, ideas: readonly IdeaObject[]): string | null {
  if (object.type === 'thread') return null;
  const at = centreOf(object);
  const size = areaOf(object);
  let best: IdeaObject | null = null;
  for (const idea of ideas) {
    if (idea.style === 'header') continue;
    if (idea.id === object.id || !contains(idea, at)) continue;
    if (object.type === 'idea' && areaOf(idea) <= size) continue;
    if (!best || areaOf(idea) < areaOf(best)) best = idea;
    else if (areaOf(idea) === areaOf(best) && idea.id === object.idea) best = idea;
  }
  return best ? best.id : null;
}

/** The given objects plus everything the ideas among them hold, however deep. */
export function withContents(ids: Iterable<string>, objects: Iterable<BoardObject>): Set<string> {
  const held = new Map<string, string[]>();
  for (const o of objects) {
    if (o.idea === null) continue;
    const siblings = held.get(o.idea);
    if (siblings) siblings.push(o.id);
    else held.set(o.idea, [o.id]);
  }
  const all = new Set<string>();
  const todo = [...ids];
  for (let id = todo.pop(); id !== undefined; id = todo.pop()) {
    if (all.has(id)) continue;
    all.add(id);
    const inside = held.get(id);
    if (inside) todo.push(...inside);
  }
  return all;
}
