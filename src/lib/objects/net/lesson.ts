import { live } from '../../board/current.svelte';
import type { NetData, NetObject } from '../../board/types';
import { inputsOf, REACH, samplesFrom, samplesOf, type Samples } from '../../math/net';
import { Later } from '../later.svelte';

/** What a network learns: the points, and the part of the world they are in. */
export interface Lesson {
  /** Null when there is nothing to learn from; then `problem` says why. */
  samples: Samples | null;
  /** The points are from before something has changed: the new ones take longer. */
  isOld?: boolean;
  /** From where to where every input goes. */
  span: readonly [from: number, to: number];
  problem?: string;
}

/** Finds out what one network has to learn. Follows the function on the board, if it imitates one. */
export class Teacher {
  readonly #later = new Later();
  /** Points that come with the app are the same as long as nobody chooses others. */
  #given: { data: NetData; inputs: number; lesson: Lesson } | null = null;

  lesson({ data, layers: [inputs] }: Pick<NetObject, 'data' | 'layers'>): Lesson {
    if (data.kind === 'board') {
      return this.#later.open(live.moving, () => asked(this.#later, data, inputs));
    }
    if (this.#given?.data !== data || this.#given.inputs !== inputs) {
      this.#given = { data, inputs, lesson: given(data.kind, data, inputs) };
    }
    return this.#given.lesson;
  }

  stop(): void {
    this.#later.stop();
  }
}

const teachers = new Map<string, Teacher>();

/** The one of a network. Not to be asked for the first time while something is derived from it. */
export function teacherOf(id: string): Teacher {
  let teacher = teachers.get(id);
  if (!teacher) teachers.set(id, (teacher = new Teacher()));
  return teacher;
}

/** Nobody looks at the network any more. */
export function dismiss(id: string): void {
  teachers.get(id)?.stop();
  teachers.delete(id);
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

const KEY = 'samples';

function asked(later: Later, data: NetData, inputs: number): Lesson {
  const { row, noise, seed } = data;
  const span = spanOf(data);
  const none = { samples: null, span };
  const reading = row && live.read(row.id);
  if (reading?.late) return notYet(later.wait<Samples | null>(KEY).value, span);
  const it = row ? functionOf(row.id) : null;
  const trouble = reading?.problem?.message;
  if (!row || !it || trouble) {
    const gone = 'What it learned is not a function any more. Choose something else.';
    return { ...none, problem: trouble ?? gone };
  }
  const { params, name = 'the function' } = it;
  if (params.length !== inputs || inputs > 2) {
    return { ...none, problem: misfit(params.length, inputs, name) };
  }
  const nothing = `Here ${name} has no numbers to learn.`;
  const f = live.ask(row.id, params);
  if (!f) return { ...none, problem: nothing };
  const found =
    f === 'later'
      ? later.wait<Samples | null>(KEY)
      : later.find(KEY, [f, inputs, ...span, noise, seed], (ask) => {
          const said = ask(f, NaN);
          const value = (...at: number[]): number => {
            const y = said(...at);
            return typeof y === 'number' ? y : NaN;
          };
          return samplesFrom(value, inputs as 1 | 2, span, noise, seed);
        });
  if (found.is === 'soon') return notYet(found.value, span);
  if (found.is === 'never') return { ...none, problem: `It takes too long to work out ${name}.` };
  return found.value ? { samples: found.value, span } : { ...none, problem: nothing };
}

/** Until the points are there, those from before. */
const notYet = (before: Samples | null | undefined, span: Lesson['span']): Lesson =>
  before
    ? { samples: before, isOld: true, span }
    : { samples: null, span, problem: 'What it should learn is still being worked out.' };

const misfit = (wants: number, has: number, name = 'This'): string =>
  `${name} takes ${count(wants)}, and the network ${count(has)}. Choose it again.`;

const count = (n: number): string => (n === 1 ? 'one number' : `${n} numbers`);
