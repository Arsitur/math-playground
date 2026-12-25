import { ifQuick } from '../math/clock';
import { roughly } from '../math/num/calculus';
import type { View } from '../math/world-types';
import { around } from './around';

/** Nobody waits longer than this to see something (ms). What is known by then has to do. */
const PATIENCE = 300;

/** Views that say nothing any more after some time, for whoever only looks at them once. */
export class Hurry {
  readonly #end = performance.now() + PATIENCE;

  get isOver(): boolean {
    return performance.now() >= this.#end;
  }

  around<V extends View>(view: V): V {
    return around(view, {
      one: (f, nothing) => (u) => this.#within(() => f(u), nothing),
      more: (f, nothing) => (x, y, z) => this.#within(() => (z === undefined ? f(x, y) : f(x, y, z)), nothing)
    }) as V;
  }

  #within<T>(run: () => T, nothing: T): T {
    const left = this.#end - performance.now();
    return left > 0 ? ifQuick(left, () => roughly(run), () => nothing) : nothing;
  }
}

/**
 * What `at` says about the numbers from 0 to `n - 1`. Any few of them that it is asked about first
 * are far from each other: whoever has to stop on the way knows something about all of it.
 */
export function scattered<T>(n: number, at: (k: number) => T): T[] {
  const all = new Array<T>(n);
  if (!n) return all;
  let step = Math.max(1, Math.round(n * GOLDEN));
  while (common(step, n) > 1) step++;
  // at the ends there is often the most to see
  all[n - 1] = at(n - 1);
  for (let i = 0, k = 0; i < n; i++, k = (k + step) % n) if (k < n - 1) all[k] = at(k);
  return all;
}

const GOLDEN = (Math.sqrt(5) - 1) / 2;
const common = (a: number, b: number): number => (b ? common(b, a % b) : a);
