import type { Fun, Node } from '../ast';
import { beat, TooLong } from '../clock';
import { isFn, MathError, type FnValue, type Value } from '../value';
import { Compiler } from './compile';
import { Entry } from './entry';
import type { World } from './world';

/** Both sides of an equation as functions of the names that have no value, whatever those may be. */
export function withFunctions<T>(
  world: World,
  { id, line }: Entry,
  names: readonly string[],
  nodes: readonly [Node, Node],
  use: (f: FnValue, g: FnValue) => T
): T | undefined {
  const entries: Entry[] = [];
  try {
    const functions = nodes.map((body, k) => {
      const whole: Fun = { k: 'fun', params: [...names], body };
      const entry = new Entry(`${id}?${k}`, { ...line, coords: undefined }, { k: 'show', body: whole });
      entries.push(entry);
      const bound = new Compiler(world, entry).bind();
      return bound.needs.size || bound.axes.length ? undefined : bound.run(new Array(bound.size));
    });
    const [f, g] = functions;
    return f !== undefined && g !== undefined && isFn(f) && isFn(g) ? use(f, g) : undefined;
  } catch (e) {
    if (isSenseless(e)) return undefined;
    throw e;
  } finally {
    for (const entry of entries) for (const dep of entry.deps) dep.users.delete(entry);
  }
}

/** Undefined where it makes no sense, like a vector plus a number. */
export const valueAt = (f: FnValue, at: readonly Value[]): Value | undefined => {
  beat();
  try {
    return f.call(...at);
  } catch (e) {
    if (isSenseless(e)) return undefined;
    throw e;
  }
};

/** What nobody has waited for may well make sense. */
const isSenseless = (e: unknown): boolean =>
  !(e instanceof TooLong) && (e instanceof MathError || e instanceof RangeError);
