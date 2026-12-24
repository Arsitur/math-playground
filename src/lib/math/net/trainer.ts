import { Batch, type Samples } from './batch';
import type { Plan } from './plan';

/**
 * How the weights follow the slope of the loss.
 * - `descent`: straight downhill, as far as the slope is steep times the learning rate
 * - `adam`: every number finds a pace of its own from how its slope has been lately
 */
export type Way = 'descent' | 'adam';

/** What Adam remembers of every slope. It goes on where it was when the same weights go on. */
export interface Memory {
  /** The slope lately, and its square. */
  mean: Float64Array;
  square: Float64Array;
  steps: number;
}

export type Outcome =
  | 'going'
  /** The steps were too large: the loss has grown beyond all measure. */
  | 'blown'
  /** It has not become noticeably better for a long time. */
  | 'settled';

/** Steps after which it has to have become better, and by which part of the loss. */
const PATIENCE = 4000;
const NOTICEABLE = 1e-3;
/** Nobody can see a loss as small as this. */
const NOTHING = 1e-10;

/** Teaches a network, one step after the other, with all samples in every step. */
export class Trainer {
  readonly params: Float64Array;
  readonly way: Way;
  rate: number;
  /** Of the numbers as they are now. */
  loss: number;
  /** Steps made by this trainer. */
  steps = 0;
  /** What Adam remembers, to hand over to the trainer that goes on from here. */
  readonly memory: Memory | null;
  readonly #batch: Batch;
  readonly #samples: Samples;
  /** More than this is not learning any more. */
  readonly #limit: number;
  /** The loss of always saying the same, as well as that can be done. */
  readonly #spread: number;
  /** The lowest loss there has been, and what it was when somebody last looked. */
  #lowest: number;
  #mark: number;

  constructor(
    plan: Plan,
    params: ArrayLike<number>,
    samples: Samples,
    how: { way: Way; rate: number; memory?: Memory | null }
  ) {
    this.params = Float64Array.from(params);
    this.way = how.way;
    this.rate = how.rate;
    this.#samples = samples;
    this.#batch = new Batch(plan, samples.count);
    this.memory = how.way === 'adam' ? copyOf(how.memory, this.params.length) : null;
    this.loss = this.#look();
    this.#lowest = this.#mark = this.loss;
    const { targets, count } = samples;
    const size = targets.reduce((sum, t) => sum + t * t, 0) / count;
    this.#limit = 1000 * (this.loss + size + 1);
    this.#spread = spreadOf(targets, count);
  }

  /** How much of what there is to learn is left, from 1 to 0. */
  get left(): number {
    return this.#spread > 0 ? this.#lowest / this.#spread : 0;
  }

  /** The steps are so large that it keeps jumping over the best place. */
  get jumps(): boolean {
    return this.loss > 1.1 * this.#lowest && this.loss > 1e-3 * this.#spread;
  }

  #look(): number {
    this.#batch.forward(this.params, this.#samples.inputs);
    return this.#batch.loss(this.#samples.targets);
  }

  /** One step. After it, `loss` is what it has led to. */
  step(): Outcome {
    // the answers are still there from when the loss was worked out
    const slope = this.#batch.backward(this.params, this.#samples.targets);
    if (this.memory) this.#pace(slope, this.memory);
    else for (let k = 0; k < slope.length; k++) this.params[k] -= this.rate * slope[k];
    this.steps++;
    this.loss = this.#look();
    // written like this it also catches what is not a number
    if (!(this.loss < this.#limit)) return 'blown';
    if (this.loss < this.#lowest) this.#lowest = this.loss;
    if (this.loss < NOTHING) return 'settled';
    if (this.steps % PATIENCE > 0) return 'going';
    const isBetter = this.#mark - this.#lowest > NOTICEABLE * this.#mark;
    this.#mark = this.#lowest;
    return isBetter ? 'going' : 'settled';
  }

  #pace(slope: Float64Array, memory: Memory): void {
    const { mean, square } = memory;
    const { params, rate } = this;
    memory.steps++;
    // at the beginning there is little to remember, which would make the first steps too small
    const early = 1 - 0.9 ** memory.steps;
    const earlySquare = 1 - 0.999 ** memory.steps;
    for (let k = 0; k < slope.length; k++) {
      mean[k] += 0.1 * (slope[k] - mean[k]);
      square[k] += 0.001 * (slope[k] * slope[k] - square[k]);
      params[k] -= (rate * (mean[k] / early)) / (Math.sqrt(square[k] / earlySquare) + 1e-8);
    }
  }
}

/** A memory of its own, because it is written on. An empty one when there is none that fits. */
const copyOf = (memory: Memory | null | undefined, length: number): Memory =>
  memory?.mean.length === length
    ? { mean: memory.mean.slice(), square: memory.square.slice(), steps: memory.steps }
    : { mean: new Float64Array(length), square: new Float64Array(length), steps: 0 };

function spreadOf(targets: Float64Array, count: number): number {
  let spread = 0;
  for (let from = 0; from < targets.length; from += count) {
    const all = targets.subarray(from, from + count);
    const middle = all.reduce((sum, t) => sum + t, 0) / count;
    spread += all.reduce((sum, t) => sum + (t - middle) ** 2, 0) / count;
  }
  return spread;
}
