import Icon from '@lucide/svelte/icons/waypoints';
import { live } from '../../board/current.svelte';
import { newId } from '../../board/ids';
import type { NetObject } from '../../board/types';
import { startOf } from '../../math/net';
import { freeName } from '../naming';
import { register } from '../registry';
import { written } from '../show';
import Bar from './Bar.svelte';
import { linesOfNet } from './lines';
import { headOf } from './naming';
import Net from './Net.svelte';
import Panel from './Panel.svelte';

/** Small enough to see every weight, and just large enough to put a circle around something. */
const LAYERS = [2, 4, 1];

register<'net'>({
  type: 'net',
  label: 'Neural network',
  icon: Icon,
  view: Net,
  panel: Panel,
  bar: Bar,
  resize: 'free',
  min: { w: 300, h: 220 },
  inside: true,
  create(at, init) {
    const plan = { layers: LAYERS, activation: 'tanh' as const };
    return {
      type: 'net',
      ...at,
      w: 520,
      h: 340,
      name: freeName(at, 'N'),
      ...plan,
      params: Array.from(startOf(plan, newId())),
      data: { kind: 'circle', noise: 0.1, seed: 1 },
      rate: 0.1,
      step: 0,
      history: [],
      ...init
    };
  },
  lines: linesOfNet,
  setLine({ data }, line, src) {
    // what a network does is not written anywhere; only the function it learns is
    return data.row?.id === line ? { data: { ...data, row: { ...data.row, src } } } : {};
  },
  rename(net, fresh) {
    const { row } = net.data;
    const ref = row?.ref === undefined ? {} : { ref: fresh(row.ref) };
    const data = row ? { ...net.data, row: { ...row, id: fresh(row.id), ...ref } } : net.data;
    return { ...net, data, name: keepsName(net, fresh) ? net.name : freeName(net, net.name) };
  },
  words: ({ name, layers }) => `$${headOf(name, layers[0])}$`
});

/**
 * Whether a copy can be called the same. It can in an idea of its own, and it has to when lines
 * that call it by its name are copied along: they find the closest one.
 */
function keepsName({ id, idea }: NetObject, fresh: (id: string) => string): boolean {
  if (idea !== null && fresh(idea) !== idea) return true;
  return live.users(id).some((line) => fresh(line) !== line && written(line)?.line.ref !== id);
}
