/**
 * Where somebody points on the first axis of a plane, for the planes that share that axis: over
 * the same `x` a function and its derivative can be read together.
 */
class Pointing {
  at = $state.raw<{ tie: string; from: string; u: number } | null>(null);
}

export const pointing = new Pointing();
