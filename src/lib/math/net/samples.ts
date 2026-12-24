import { seeded } from '../num/builtins';
import type { Samples } from './batch';
import { bell } from './plan';

/** Things to learn that come with the app. The first four tell two kinds of points apart. */
export type SampleKind = 'circle' | 'xor' | 'moons' | 'spiral' | 'line' | 'curve';

/** The inputs of all of them lie between −REACH and REACH. */
export const REACH = 3;

/** How many points there are of each. */
const POINTS = { two: 200, one: 80 };

/** Whether a network needs two inputs for it, or one. */
export const inputsOf = (kind: SampleKind): 1 | 2 => (kind === 'line' || kind === 'curve' ? 1 : 2);

type Random = () => number;
type Spot = readonly [x: number, y: number, kind: 1 | -1];

/** The `i`th of `n` points. Half of them are of one kind and half of the other. */
const SPOTS: Readonly<
  Record<'circle' | 'xor' | 'moons' | 'spiral', (i: number, n: number, random: Random) => Spot>
> = {
  circle(i, _, random) {
    const isIn = i % 2 === 0;
    // the root spreads them evenly over the disk instead of crowding them in the middle
    const [low, high] = isIn ? [0, 1.35] : [1.95, 2.85];
    const far = Math.sqrt(low ** 2 + (high ** 2 - low ** 2) * random());
    const turn = 2 * Math.PI * random();
    return [far * Math.cos(turn), far * Math.sin(turn), isIn ? 1 : -1];
  },
  xor(i, _, random) {
    const across = 0.25 + 2.55 * random();
    const up = 0.25 + 2.55 * random();
    const [right, top] = [i % 4 < 2, i % 2 === 0];
    return [right ? across : -across, top ? up : -up, right === top ? 1 : -1];
  },
  moons(i, n, random) {
    const isUpper = i % 2 === 0;
    const turn = Math.PI * (Math.floor(i / 2) / (n / 2 - 1));
    const far = 1.75 + 0.35 * (random() - 0.5);
    const x = far * Math.cos(turn);
    const y = far * Math.sin(turn);
    return isUpper ? [x - 0.85, y - 0.45, 1] : [x * -1 + 0.85, 0.45 - y, -1];
  },
  spiral(i, n) {
    const isFirst = i % 2 === 0;
    const part = (Math.floor(i / 2) + 0.5) / (n / 2);
    const turn = 1.6 * 2 * Math.PI * part + (isFirst ? 0 : Math.PI);
    const far = 0.15 + 2.6 * part;
    return [far * Math.sin(turn), far * Math.cos(turn), isFirst ? 1 : -1];
  }
};

/** What the points with one input scatter around. */
const CURVES: Readonly<Record<'line' | 'curve', (x: number) => number>> = {
  line: (x) => 0.7 * x + 0.4,
  curve: (x) => 1.3 * Math.sin(1.6 * x) + 0.25 * x
};

/**
 * Points to learn from. `noise` is how far, on average, they are away from where they belong. The
 * same seed gives the same points, and more noise moves the same ones further.
 */
export function samplesOf(kind: SampleKind, noise: number, seed: number): Samples {
  const random = seeded(`${kind} ${seed}`);
  const off = bell(seeded(`noise ${kind} ${seed}`));
  if (kind === 'line' || kind === 'curve') {
    const count = POINTS.one;
    const inputs = new Float64Array(count);
    const targets = new Float64Array(count);
    for (let i = 0; i < count; i++) {
      // one in every piece, so that there are no gaps
      inputs[i] = REACH * (2 * ((i + random()) / count) - 1);
      targets[i] = CURVES[kind](inputs[i]) + noise * off();
    }
    return { count, inputs, targets };
  }
  const count = POINTS.two;
  const inputs = new Float64Array(2 * count);
  const targets = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const [x, y, side] = SPOTS[kind](i, count, random);
    inputs[i] = clamped(x + noise * off());
    inputs[count + i] = clamped(y + noise * off());
    targets[i] = side;
  }
  return { count, inputs, targets };
}

const clamped = (x: number): number => Math.min(REACH, Math.max(-REACH, x));

/** Points along each side of the square where a function of two numbers is asked. */
const ACROSS = 15;
const ALONG = 100;

/**
 * Points of a function that somebody wrote, evenly spread between `from` and `to`. Where it has no
 * value there is nothing to learn. Null when it has none anywhere.
 */
export function samplesFrom(
  f: (...at: number[]) => number,
  inputs: 1 | 2,
  [from, to]: readonly [number, number],
  noise: number,
  seed: number
): Samples | null {
  const off = bell(seeded(`noise ${seed}`));
  const at: number[][] = [];
  const values: number[] = [];
  const take = (...place: number[]) => {
    const value = f(...place) + noise * off();
    if (!Number.isFinite(value)) return;
    at.push(place);
    values.push(value);
  };
  if (inputs === 1) {
    for (let i = 0; i < ALONG; i++) take(from + ((to - from) * i) / (ALONG - 1));
  } else {
    // in the middle of small squares, not on the edge of the large one
    const step = (to - from) / ACROSS;
    for (let i = 0; i < ACROSS; i++) {
      for (let j = 0; j < ACROSS; j++) take(from + (i + 0.5) * step, from + (j + 0.5) * step);
    }
  }
  const count = values.length;
  if (count === 0) return null;
  const all = new Float64Array(inputs * count);
  at.forEach((place, s) => place.forEach((x, i) => (all[i * count + s] = x)));
  return { count, inputs: all, targets: Float64Array.from(values) };
}
