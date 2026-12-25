import { board, live } from '../../board/current.svelte';
import { newId } from '../../board/ids';
import type { NetData, NetObject } from '../../board/types';
import { inputsOf, moved } from '../../math/net';
import { tried } from '../inputs';
import { ideasAround } from '../naming';
import { findKind } from '../registry';
import { written } from '../show';
import { functionOf } from './lesson';
import { brainOf } from './lines';

/** What can be changed about a network from its panel. Each is one step of undo. */

/** How many neurons a layer can get by hand, and how many layers there can be in between. */
export const MOST = { neurons: 16, hidden: 5 };

/** Other layers. What it has learned stays where it still has a place. */
export function withLayers(net: NetObject, layers: number[]): Pick<NetObject, 'layers' | 'params'> {
  const { plan, params } = brainOf(net);
  return { layers, params: Array.from(moved(params, plan, { ...plan, layers }, newId())) };
}

export function setLayers(net: NetObject, layers: number[]): void {
  board.update<NetObject>(net.id, withLayers(net, layers), 'Change the layers');
}

/** The network with other things to learn, and as many inputs as they need. */
function learn(net: NetObject, data: NetData, inputs: number): void {
  const isSame = net.layers[0] === inputs;
  const patch = isSame ? { data } : { data, ...withLayers(net, [inputs, ...net.layers.slice(1)]) };
  board.update<NetObject>(net.id, patch, 'Change what it learns');
}

type Given = Exclude<NetData['kind'], 'board'>;
const NOISE = 0.1;

/** Points that come with the app. */
export function learnPoints(net: NetObject, kind: Given): void {
  const { data } = net;
  const noise = data.kind === 'board' ? NOISE : data.noise;
  learn(net, { kind, noise, seed: data.seed }, inputsOf(kind));
}

/** A function that somebody wrote. It stays tied to the line where it is written. */
export function learnFunction(net: NetObject, line: string): void {
  const from = written(line);
  const it = functionOf(line);
  if (!from || !it) return;
  const row = { id: newId(), src: from.line.src, ref: line };
  learn(net, { kind: 'board', noise: 0, seed: net.data.seed, row }, it.params.length);
}

/** Lines near a network with functions it could learn: of one or two numbers, giving a number. */
export function functionsNear(net: NetObject): string[] {
  const ideas = ideasAround(net);
  const found: string[] = [];
  for (const object of board.objects.values()) {
    if (object.id === net.id || !ideas.has(object.idea)) continue;
    for (const { id, ref } of findKind(object.type)?.lines?.(object) ?? []) {
      // a line that shows another one would only be the same function again
      if (ref === undefined && canLearn(id)) found.push(id);
    }
  }
  return found;
}

function canLearn(line: string): boolean {
  const params = functionOf(line)?.params;
  if (!params || params.length > 2) return false;
  const f = live.ask(line, params);
  // what takes longer than a moment is offered anyway
  if (typeof f !== 'function') return f === 'later';
  return tried(() => typeof f(...params.map((_, k) => 0.5 + k)) === 'number', true);
}
