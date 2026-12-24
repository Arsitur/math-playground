import { seeded } from '../num/builtins';

/**
 * How a network is put together. Every neuron adds up what comes in, each input times its weight,
 * and its bias. The hidden ones bend the sum; the last ones hand it over as it is.
 */
export interface Plan {
  /** Neurons per layer, inputs and outputs included. */
  layers: readonly number[];
  activation: Activation;
}

export type Activation = 'tanh' | 'relu' | 'sigmoid' | 'linear';

/** Where the numbers of one layer are among all of them. Layer 0 only hands on the inputs. */
export interface Place {
  /** Neurons in the layer before, and in this one. */
  from: number;
  to: number;
  /**
   * Where its weights start: first all that lead to its first neuron, in the order of the neurons
   * they come from, then all that lead to the second …
   */
  weights: number;
  /** Where its biases start. */
  biases: number;
}

/** The places of all layers but the first, which has no numbers. */
export function placesOf(layers: readonly number[]): Place[] {
  let at = 0;
  return layers.slice(1).map((to, l) => {
    const from = layers[l];
    const place = { from, to, weights: at, biases: at + from * to };
    at += (from + 1) * to;
    return place;
  });
}

/** How many weights and biases there are. */
export const sizeOf = (layers: readonly number[]): number =>
  layers.reduce((sum, to, l) => (l === 0 ? 0 : sum + (layers[l - 1] + 1) * to), 0);

/** Numbers that can be worked with: as many as the layers need, and none that is not a number. */
export const fits = (layers: readonly number[], params: ArrayLike<number>): boolean =>
  params.length === sizeOf(layers) && Array.prototype.every.call(params, Number.isFinite);

/** Two independent numbers from the bell curve, out of two that are evenly spread. */
export function bell(random: () => number): () => number {
  let spare: number | null = null;
  return () => {
    if (spare !== null) {
      const it = spare;
      spare = null;
      return it;
    }
    const far = Math.sqrt(-2 * Math.log(1 - random()));
    const turn = 2 * Math.PI * random();
    spare = far * Math.sin(turn);
    return far * Math.cos(turn);
  };
}

/**
 * Weights to begin with. They are random, because neurons that start alike stay alike, and the
 * more inputs a neuron has the smaller they are, so that no layer is much louder than another.
 */
export function startOf({ layers, activation }: Plan, seed: string): Float64Array {
  const params = new Float64Array(sizeOf(layers));
  const next = bell(seeded(seed));
  const places = placesOf(layers);
  places.forEach(({ from, to, weights, biases }, l) => {
    const isLast = l === places.length - 1;
    // relu throws half of everything away, which the weights have to make up for
    const size = Math.sqrt((activation === 'relu' && !isLast ? 2 : 1) / from);
    for (let k = 0; k < from * to; k++) params[weights + k] = size * next();
    // spread out, so that the neurons do not all bend at the same place
    if (!isLast) for (let k = 0; k < to; k++) params[biases + k] = next();
  });
  return params;
}

/**
 * The numbers for other layers. What was learned stays where it still has a place, and what is new
 * starts anew.
 */
export function moved(
  params: ArrayLike<number>,
  before: Plan,
  after: Plan,
  seed: string
): Float64Array {
  const next = startOf(after, seed);
  const old = placesOf(before.layers);
  const now = placesOf(after.layers);
  now.forEach((to, l) => {
    // the last layer stays the last one, whatever happens before it
    const isLast = l === now.length - 1;
    const from = isLast ? old[old.length - 1] : l < old.length - 1 ? old[l] : undefined;
    if (!from) return;
    // what the last layer knows is of use only as long as it listens to the same neurons
    if (isLast && now.length !== old.length) return;
    for (let j = 0; j < Math.min(from.to, to.to); j++) {
      for (let i = 0; i < Math.min(from.from, to.from); i++) {
        next[to.weights + j * to.from + i] = params[from.weights + j * from.from + i];
      }
      next[to.biases + j] = params[from.biases + j];
    }
    // a new neuron is not heard until it has learned something: the others go on as they were
    if (l === 0) return;
    for (let j = 0; j < Math.min(from.to, to.to); j++) {
      for (let i = from.from; i < to.from; i++) next[to.weights + j * to.from + i] = 0;
    }
  });
  return next;
}
