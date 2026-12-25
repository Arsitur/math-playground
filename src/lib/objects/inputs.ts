import { ifQuick } from '../math/clock';
import type { Axis, Part, Reading } from '../math/world-types';
import { isNudge } from '../math/names';

/**
 * What a line of math hangs on in the end, so that one can ask what it is for other numbers.
 * Shared by the objects that do so: number lines and tables.
 */

export interface Input {
  name: string;
  /**
   * What it is on the board: the input of a function, a number, something that runs, the index of
   * a sequence, or a name that nobody has given a value yet.
   */
  is: 'input' | 'number' | 'running' | 'index' | 'open';
  /** What it is worth, when it is a number. */
  value?: number;
  /** What it runs over. */
  axis?: Axis;
}

/** The part of the math world that is needed here. */
export interface Answers {
  read(line: string): Reading;
  sources(line: string): string[];
}

/** Nobody waits longer than this to know what can be done with a line (ms). */
const MOMENT = 20;

/** What comes out when a line is tried with some numbers. `otherwise` when that would take too long. */
export const tried = <T, U>(run: () => T, otherwise: U): T | U => ifQuick(MOMENT, run, () => otherwise);

/** What a line is about: the first thing it defines, or else the first thing it says. */
export const mainPart = ({ parts }: Reading): Part | undefined =>
  parts.find((part) => part.name) ?? parts[0];

/** Everything a line hangs on. A function is about its input alone. */
export function inputsOf(math: Answers, line: string): Input[] {
  const reading = math.read(line);
  const { params = [], kind, name } = mainPart(reading) ?? {};
  if (params.length) return params.length === 1 ? [{ name: params[0], is: 'input' }] : [];
  if (kind === 'sequence') return [{ name: indexOf(name), is: 'index' }];

  const found = new Map<string, Input>();
  const add = (input: Input) => void (found.has(input.name) || found.set(input.name, input));
  const seen = new Set([line]);
  const visit = (id: string): void => {
    math.read(id).problem?.missing?.forEach((name) => add({ name, is: 'open' }));
    for (const source of math.sources(id)) {
      if (seen.has(source)) continue;
      seen.add(source);
      const { name, kind, value, axes = [], tune } = mainPart(math.read(source)) ?? {};
      if (kind === 'running' && name) add({ name, is: 'running', axis: axes[0] });
      else if (kind === 'function' || kind === 'sequence' || kind === 'claim') visit(source);
      else if (tune && name) add({ name, is: 'number', value: tune.value });
      else {
        const before = found.size;
        visit(source);
        // `r = \sqrt 2` hangs on nothing, and somebody may still ask what if it were something else
        const isAlone = found.size === before && math.sources(source).length === 0;
        if (isAlone && name && typeof value === 'number') add({ name, is: 'number', value });
      }
    }
  };
  visit(line);
  return [...found.values()];
}

/** The name that counts in `a_n`. */
const indexOf = (name = ''): string => /_([a-z])$/i.exec(name)?.[1] ?? 'n';

/** Letters that are usually varied, the most usual ones first. The others are usually given. */
const VARIED = ['x', 't', 'u', 's', 'theta', 'phi', 'y', 'z', 'v', 'w', 'r', 'p', 'q', 'n', 'k'];

export const isVaried = (name: string): boolean => VARIED.includes(name.split('_')[0]);

/** `dx`, and the `h` of the books, if it is used like one. */
export const isStep = (name: string, usedLikeOne: boolean): boolean =>
  isNudge(name) || (name === 'h' && usedLikeOne);

/** The ones somebody is most likely to ask about first. */
export function byUse(inputs: readonly Input[]): Input[] {
  const place = ({ name, is }: Input) => {
    const letter = VARIED.indexOf(name.split('_')[0]);
    // what has no value yet can only be asked about, and what runs is meant to vary
    const group = is === 'open' ? 0 : is === 'running' ? 100 : 200;
    return group + (letter < 0 ? VARIED.length : letter);
  };
  return [...inputs].sort((a, b) => place(a) - place(b));
}
