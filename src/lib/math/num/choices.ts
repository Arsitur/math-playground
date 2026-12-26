/**
 * Which way a function goes.
 *
 * ⌊x⌋, |x|, x < 3 and {x < 0: -x, x} all choose something, and whatever chooses says here what, and
 * what that depended on. Where a function chooses differently at two numbers next to each other, a
 * jump between them is meant, and every other jump is only rounding. The values alone cannot tell:
 * steps of 0.001 look just like the last digits of a number that has thirteen of them.
 */

interface Choice {
  which: number;
  /** How far it was from choosing something else. */
  by: number;
  /** The number that it looked at. */
  at: number;
}

/** What has been chosen, while somebody wants to know. */
let seen: Choice[] | null = null;
/** More than that is not worth remembering. */
const MOST = 100_000;
/** While |x| is x: see `unfolded`. */
let isFlat = false;
let folds = 0;

/** Then nothing can be left out because it has been worked out before, and nothing may be kept for later. */
export const isWatched = (): boolean => seen !== null || isFlat;

/** For what is kept, or somebody's own business: as if nobody wanted to know anything. */
export function unwatched<T>(run: () => T): T {
  const [then, flat, before] = [seen, isFlat, folds];
  [seen, isFlat] = [null, false];
  try {
    return run();
  } finally {
    [seen, isFlat, folds] = [then, flat, before];
  }
}

/**
 * Says what has been chosen, and hands it back: when `by` gets to 0 it is something else. Without `by`
 * a change is always meant.
 */
export function chose<T extends number | boolean>(which: T, by = 0, at = by): T {
  if (seen && seen.length < MOST) seen.push({ which: Number(which), by, at });
  return which;
}

/** ⌊x⌋. The largest numbers are all whole, and then there is nothing to choose. */
export const choseWhole = (x: number): number =>
  Math.abs(x) < 2 ** 52 ? chose(Math.floor(x), x - Math.round(x), x) : Math.floor(x);

function choices(run: () => unknown): Choice[] {
  const before = seen;
  const found: Choice[] = (seen = []);
  try {
    run();
    return found;
  } finally {
    seen = before;
  }
}

/** |x| */
export function folded(x: number): number {
  folds++;
  return isFlat ? x : Math.abs(x);
}

/**
 * g without what |x| does to it, if there is any in it when `run` runs. That folds what is rounded in
 * jumps to both sides until there is no jump any more, and it can be used to make steps, as in |x|/x.
 */
export function unfolded(g: (x: number) => number, run: () => unknown): ((x: number) => number) | null {
  const before = folds;
  run();
  if (folds === before) return null;
  return (x) => {
    const was = isFlat;
    isFlat = true;
    try {
      return g(x);
    } finally {
      isFlat = was;
    }
  };
}

/**
 * For limits and areas, which look at many places and make one number of them: what is chosen there is
 * their own business. But they can have a step where nothing in them has one. As n grows, atan(n x)
 * becomes π/2 or -π/2.
 */
export function asOne(run: () => number): number {
  const y = unwatched(run);
  chose(Math.sign(y));
  return y;
}

/**
 * Whether g is meant to jump between two numbers that are next to each other: then it has chosen
 * something else because what that depends on has got to the other side little by little. When that
 * has jumped there itself, it is only rounded. `nearby` are a few other places to compare with.
 */
export function isMeant(g: (x: number) => unknown, from: number, to: number, nearby: readonly number[]): boolean {
  const others = nearby.map((x) => choices(() => g(x)));
  const [a, b] = [from, to].map((x) => choices(() => g(x)));
  const k = a.findIndex((c, i) => i < b.length && b[i].which !== c.which);
  if (k < 0) return false;
  const size = Math.max(0, ...others.map((c) => Math.abs(c[k]?.by ?? 0)));
  return Math.abs(a[k].at - b[k].at) <= size / 32;
}
