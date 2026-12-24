import { live } from '../../board/current.svelte';
import type { NetData, NetObject } from '../../board/types';
import { inputsOf, REACH, samplesFrom, samplesOf, type Samples } from '../../math/net';

/** What a network learns: the points, and the part of the world they are in. */
export interface Lesson {
  /** Null when there is nothing to learn from; then `problem` says why. */
  samples: Samples | null;
  /** From where to where every input goes. */
  span: readonly [from: number, to: number];
  problem?: string;
}

type Known = { key: string; lesson: Lesson };
const known = new WeakMap<NetData, Known>();

/** Follows the function on the board that is imitated, if there is one. */
export function lessonOf({ data, layers }: Pick<NetObject, 'data' | 'layers'>): Lesson {
  const [inputs] = layers;
  const { row } = data;
  const isOurs = data.kind !== 'board';
  const key = isOurs || !row ? `${inputs}` : `${inputs} ${live.read(row.id).rev} ${spanOf(data)}`;
  const before = known.get(data);
  if (before?.key === key) return before.lesson;
  const lesson = isOurs ? given(data.kind as Given, data, inputs) : asked(data, inputs);
  known.set(data, { key, lesson });
  return lesson;
}

type Given = Exclude<NetData['kind'], 'board'>;

function given(kind: Given, { noise, seed }: NetData, inputs: number): Lesson {
  const span = [-REACH, REACH] as const;
  if (inputsOf(kind) !== inputs) return { samples: null, span, problem: misfit(inputsOf(kind), inputs) };
  return { samples: samplesOf(kind, noise, seed), span };
}

/** The function that is imitated, and the names of what it takes. Null when it is none. */
export function functionOf(line: string): { name?: string; params: string[] } | null {
  const [part] = live.read(line).parts;
  return part?.kind === 'function' && part.params ? { name: part.name, params: part.params } : null;
}

/** Where a function from the board is looked at: where its inputs run, if they do. */
export function spanOf({ row, range }: NetData): readonly [number, number] {
  if (range && range[0] < range[1]) return range;
  const runs = (row ? (functionOf(row.id)?.params ?? []) : [])
    .map((name) => live.runs(row!.id, name))
    .filter((run) => run !== undefined)
    .filter(([from, to]) => from < to);
  if (!runs.length) return [-REACH, REACH];
  return [Math.min(...runs.map(([from]) => from)), Math.max(...runs.map(([, to]) => to))];
}

function asked(data: NetData, inputs: number): Lesson {
  const { row, noise, seed } = data;
  const span = spanOf(data);
  const it = row ? functionOf(row.id) : null;
  const trouble = row && live.read(row.id).problem?.message;
  if (!row || !it || trouble) {
    const gone = 'What it learned is not a function any more. Choose something else.';
    return { samples: null, span, problem: trouble ?? gone };
  }
  const { params, name = 'the function' } = it;
  if (params.length !== inputs || inputs > 2) {
    return { samples: null, span, problem: misfit(params.length, inputs, name) };
  }
  const f = live.ask(row.id, params);
  const value = (...at: number[]): number => {
    const y = f?.(...at);
    return typeof y === 'number' ? y : NaN;
  };
  const samples = samplesFrom(value, inputs as 1 | 2, span, noise, seed);
  return samples ? { samples, span } : { samples, span, problem: `Here ${name} has no numbers to learn.` };
}

const misfit = (wants: number, has: number, name = 'This'): string =>
  `${name} takes ${count(wants)}, and the network ${count(has)}. Choose it again.`;

const count = (n: number): string => (n === 1 ? 'one number' : `${n} numbers`);
