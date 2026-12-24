import type { NetObject } from '../../board/types';
import { fits, machineOf, startOf, type Plan } from '../../math/net';
import type { Machine } from '../../math/world-types';
import type { OwnLine } from '../registry';
import { headOf } from './naming';

/** A network, taken out of its object: what is needed to work with it. */
export interface Brain {
  readonly plan: Plan;
  readonly params: readonly number[];
  readonly fn: Machine;
}

const known = new WeakMap<readonly number[], Brain>();

/**
 * The network of an object. As long as its weights, its layers and its activation are the same,
 * this is the same thing: a new function would tell everything that uses it to start over.
 */
export function brainOf({ id, layers, activation, params }: NetObject): Brain {
  const before = known.get(params);
  if (before && before.plan.layers === layers && before.plan.activation === activation) return before;
  const plan: Plan = { layers, activation };
  // from a file that somebody has changed by hand
  const numbers = fits(layers, params) ? params : Array.from(startOf(plan, id));
  const fn: Machine = { run: machineOf(plan, numbers), outputs: layers[layers.length - 1] };
  const brain = { plan, params: numbers, fn };
  known.set(params, brain);
  return brain;
}

/**
 * What the board knows about a network: the function it is, and the one it imitates, which it keeps
 * when the note it was written in is gone. The function has the id of the object.
 */
export function linesOfNet(net: NetObject): OwnLine[] {
  const { id, name, layers, data } = net;
  const { fn } = brainOf(net);
  const lines: OwnLine[] = [{ id, src: headOf(name, layers[0]), order: 0, fn }];
  if (data.kind === 'board' && data.row) {
    const { row } = data;
    lines.push({ id: row.id, src: row.src, order: 1, ...(row.ref !== undefined && { ref: row.ref }) });
  }
  return lines;
}
