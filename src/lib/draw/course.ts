import type { P } from '../math/value';
import type { View } from '../math/world-types';

/** Not more places than anybody could tell apart. */
export const MOST_PLACES = 20_000;
/** A line from the first to the last changes its colour this often. */
const BANDS = 48;

const known = new WeakMap<View, readonly P[] | null>();

/**
 * The places of points that come one after the other, like the steps of a swing. Null for anything
 * else: a single point, a grid of them, other shapes.
 */
export function courseOf(view: View): readonly P[] | null {
  let course = known.get(view);
  if (course === undefined) known.set(view, (course = placesIn(view)));
  return course;
}

function placesIn(view: View): readonly P[] | null {
  if (view.k !== 'shapes' || view.n < 2 || view.axes.length !== 1 || view.at(0)?.k !== 'point') return null;
  const all: P[] = [];
  for (let i = 0; i < view.n; i++) {
    const shape = view.at(i);
    if (shape?.k !== 'point') return null;
    all.push(shape.p);
  }
  return all;
}

/** Whether most of them are so close to the next one that they run together. */
export function isClose(places: readonly (readonly number[] | null)[], apart: number): boolean {
  const step = Math.max(1, Math.floor(places.length / 400));
  const gaps: number[] = [];
  for (let i = 1; i < places.length; i += step) {
    const [a, b] = [places[i - 1], places[i]];
    const gap = a && b ? Math.hypot(...a.map((x, k) => x - b[k])) : NaN;
    if (Number.isFinite(gap)) gaps.push(gap);
  }
  gaps.sort((a, b) => a - b);
  return gaps.length > 0 && gaps[Math.floor(gaps.length / 2)] < apart;
}

/** Cuts a way through `n` places into parts of one colour each. Every part begins where the last one ends. */
export function bandsOf(n: number): { from: number; to: number; share: number }[] {
  const many = Math.min(BANDS, n - 1);
  return Array.from({ length: many }, (_, k) => ({
    from: Math.floor((k * (n - 1)) / many),
    to: Math.floor(((k + 1) * (n - 1)) / many),
    share: many > 1 ? k / (many - 1) : 0
  }));
}
