import { placesOf, sizeOf, type Activation, type Place, type Plan } from './plan';

/** Many inputs, and what should come out for each. */
export interface Samples {
  count: number;
  /** All the first inputs, then all the second ones … */
  inputs: Float64Array;
  /** The same for the outputs. */
  targets: Float64Array;
}

/**
 * A network at work on many inputs at once. Everything it needs is set aside when it is made, and
 * the numbers lie so that the innermost loops run over the samples: that is what makes it quick.
 */
export class Batch {
  readonly #places: readonly Place[];
  readonly #activation: Activation;
  /** What every neuron says to every sample, one array per layer, neuron by neuron. */
  readonly said: readonly Float64Array[];
  /** How much the loss changes with the sum in every neuron. */
  #blame: readonly Float64Array[] | null = null;
  /** How much the loss changes with every weight and bias. */
  readonly gradient: Float64Array;

  constructor(
    readonly plan: Plan,
    readonly count: number
  ) {
    this.#places = placesOf(plan.layers);
    this.#activation = plan.activation;
    this.said = plan.layers.map((neurons) => new Float64Array(neurons * count));
    this.gradient = new Float64Array(sizeOf(plan.layers));
  }

  /** What the last layer says: all first outputs, then all second ones … */
  get output(): Float64Array {
    return this.said[this.said.length - 1];
  }

  /** Passes the inputs through all layers. */
  forward(params: ArrayLike<number>, inputs: Float64Array): Float64Array {
    const { count, said } = this;
    said[0].set(inputs);
    this.#places.forEach(({ from, to, weights, biases }, l) => {
      const before = said[l];
      const now = said[l + 1];
      for (let j = 0; j < to; j++) {
        const at = j * count;
        now.fill(params[biases + j], at, at + count);
        for (let i = 0; i < from; i++) {
          const w = params[weights + j * from + i];
          const start = i * count;
          for (let s = 0; s < count; s++) now[at + s] += w * before[start + s];
        }
      }
      if (l < this.#places.length - 1) bend(now, this.#activation);
    });
    return this.output;
  }

  /** How far off the last answers are: the square of the distance, on average. */
  loss(targets: Float64Array): number {
    const { output, count } = this;
    let sum = 0;
    for (let k = 0; k < output.length; k++) sum += (output[k] - targets[k]) ** 2;
    return sum / count;
  }

  /**
   * How the loss of the last answers changes with every weight and bias. It goes backwards: what a
   * neuron is to blame for is what the neurons after it are to blame for, times its weights there.
   */
  backward(params: ArrayLike<number>, targets: Float64Array): Float64Array {
    const { count, said, gradient, output } = this;
    const places = this.#places;
    const blame = (this.#blame ??= places.map(({ to }) => new Float64Array(to * count)));
    const last = blame[blame.length - 1];
    for (let k = 0; k < last.length; k++) last[k] = (2 / count) * (output[k] - targets[k]);

    for (let l = places.length - 1; l >= 0; l--) {
      const { from, to, weights, biases } = places[l];
      const before = said[l];
      const mine = blame[l];
      const theirs = l > 0 ? blame[l - 1] : null;
      theirs?.fill(0);
      for (let j = 0; j < to; j++) {
        const at = j * count;
        let sum = 0;
        for (let s = 0; s < count; s++) sum += mine[at + s];
        gradient[biases + j] = sum;
        for (let i = 0; i < from; i++) {
          const start = i * count;
          let product = 0;
          for (let s = 0; s < count; s++) product += mine[at + s] * before[start + s];
          gradient[weights + j * from + i] = product;
          if (!theirs) continue;
          const w = params[weights + j * from + i];
          for (let s = 0; s < count; s++) theirs[start + s] += w * mine[at + s];
        }
      }
      if (theirs) unbend(theirs, before, this.#activation);
    }
    return gradient;
  }
}

/** What a hidden neuron makes of its sum. */
function bend(z: Float64Array, activation: Activation): void {
  const n = z.length;
  if (activation === 'tanh') for (let k = 0; k < n; k++) z[k] = Math.tanh(z[k]);
  else if (activation === 'sigmoid') for (let k = 0; k < n; k++) z[k] = 1 / (1 + Math.exp(-z[k]));
  else if (activation === 'relu') for (let k = 0; k < n; k++) if (z[k] < 0) z[k] = 0;
}

/** Multiplies by the slope of the bend, which can be told from what came out of it. */
function unbend(blame: Float64Array, said: Float64Array, activation: Activation): void {
  const n = blame.length;
  if (activation === 'tanh') for (let k = 0; k < n; k++) blame[k] *= 1 - said[k] * said[k];
  else if (activation === 'sigmoid') for (let k = 0; k < n; k++) blame[k] *= said[k] * (1 - said[k]);
  else if (activation === 'relu') for (let k = 0; k < n; k++) if (said[k] <= 0) blame[k] = 0;
}

/** The network as a function of numbers. Several outputs come as a list. */
export function machineOf(
  { layers, activation }: Plan,
  params: ArrayLike<number>
): (...inputs: number[]) => number | number[] {
  const places = placesOf(layers);
  const numbers = Float64Array.from(params);
  const said = layers.map((neurons) => new Float64Array(neurons));
  const last = said[said.length - 1];
  return (...inputs) => {
    for (let i = 0; i < said[0].length; i++) said[0][i] = inputs[i] ?? NaN;
    for (let l = 0; l < places.length; l++) {
      const { from, to, weights, biases } = places[l];
      const before = said[l];
      const now = said[l + 1];
      for (let j = 0; j < to; j++) {
        let z = numbers[biases + j];
        for (let i = 0; i < from; i++) z += numbers[weights + j * from + i] * before[i];
        now[j] = z;
      }
      if (l < places.length - 1) bend(now, activation);
    }
    return last.length === 1 ? last[0] : Array.from(last);
  };
}
