import { Disturbed } from '../clock';
import {
  complex,
  isComplex,
  isList,
  isShape,
  isVector,
  MathError,
  type Shape,
  type Value
} from '../value';
import type { Member } from '../world-types';
import { pinned, sizeOf, type RunningAxis } from './axis';
import type { Entry, Locals, Proc } from './entry';
import type { World } from './world';

/** A definition as something a drawing can call thousands of times: never throws, never freezes. */
export type Plotted = (...inputs: Value[]) => Value;

/**
 * `slots`: where each input goes, in the order in which they will be given. Inputs without a place
 * (-1) are not used for anything.
 */
export function plotted(world: World, entry: Entry, proc: Proc, slots: readonly number[]): Plotted {
  const frame: Locals = new Array(proc.size);
  // `go` wants the parameters first and then the open names
  const wanted = [...Array.from({ length: proc.arity }, (_, k) => k), ...proc.needs.values()];
  const from = wanted.map((slot) => slots.indexOf(slot));
  const direct = from.length === 1 && from[0] === 0;
  let broken = false;

  const fast = (inputs: readonly Value[]): Value =>
    direct
      ? proc.go!(inputs[0] as number)
      : proc.go!(...from.map((k) => (k < 0 ? NaN : (inputs[k] as number))));
  const slow = (inputs: readonly Value[]): Value => {
    for (let k = 0; k < slots.length; k++) if (slots[k] >= 0) frame[slots[k]] = inputs[k];
    return proc.run(frame);
  };

  return (...inputs) => {
    world.rested();
    if (entry.bound?.chancy) world.shake(entry, inputs.join());
    try {
      if (!broken && proc.go && proc.numeric.ok && inputs.every((x) => typeof x === 'number')) {
        return fast(inputs);
      }
      return slow(inputs);
    } catch (e) {
      if (e instanceof MathError || e instanceof RangeError) return NaN;
      if (broken || e instanceof Disturbed) throw e;
      console.error(e);
      broken = true;
      return slow(inputs);
    }
  };
}

/** Numbers to try something with. Few things are undefined at all of them. */
export const PROBES = [0.7, 1.3, -0.6, 3.1, -2.2, 0.1, 1, 0, 25];

/** What kind of thing comes out: the value at the first place where there is one. */
export function sampleOf(f: Plotted, inputs: number, near?: readonly [number, number]): Value {
  const places = near ? [0.3, 0.7, 0.5, 0, 1].map((t) => near[0] + t * (near[1] - near[0])) : PROBES;
  for (const u of places) {
    const x = f(...Array.from({ length: inputs }, (_, k) => (k ? u * (1 + 0.37 * k) : u)));
    if (typeof x !== 'number' || !Number.isNaN(x)) return x;
  }
  return near ? sampleOf(f, inputs) : NaN;
}

export const asNumber = (x: Value): number => (typeof x === 'number' ? x : NaN);

/** The coordinates of anything that is a place: a point, a vector, a complex number. */
export function asPlace(x: Value): readonly number[] | undefined {
  if (isVector(x)) return x.v.length === 2 || x.v.length === 3 ? x.v : undefined;
  if (isComplex(x)) return [x.re, x.im];
  return isShape(x) && x.k === 'point' ? x.p : undefined;
}

const LOST: readonly number[] = [NaN, NaN];
export const placeOr = (x: Value): readonly number[] =>
  asPlace(x) ?? (typeof x === 'number' ? [x, 0] : LOST);

/** Among complex numbers, a plain one is a place on their plane as well: `e^{iπ}` is at (-1, 0). */
export const inPlane = (values: readonly Value[], isSure = values.some(isComplex)): readonly Value[] =>
  isSure ? values.map((x) => (typeof x === 'number' ? complex(x, 0) : x)) : values;

/** Everything in a value that can be drawn, as shapes. */
export function shapesIn(x: Value): Shape[] {
  if (isShape(x)) return [x];
  if (isList(x)) return inPlane(x.items).flatMap(shapesIn);
  const p = asPlace(x);
  if (!p) return [];
  if (isVector(x) && x.col) return [{ t: 'shape', k: 'arrow', a: p.map(() => 0), b: p }];
  return [{ t: 'shape', k: 'point', p }];
}

/** More curves than this on one drawing say nothing. */
const MOST_CURVES = 120;

/** One of many, and how to run something as that one. */
export interface One {
  member?: Member;
  as<A extends unknown[], R>(f: (...args: A) => R): (...args: A) => R;
}

/** Each member of the grid, or a fair choice of them when there are too many to draw. */
export function eachMember(axes: readonly RunningAxis[], most = MOST_CURVES): One[] {
  if (!axes.length) return [{ as: (f) => f }];
  const n = sizeOf(axes);
  const shown = Math.min(n, most);
  return Array.from({ length: shown }, (_, k) => {
    let rest = shown === n ? k : Math.round((k * (n - 1)) / Math.max(1, shown - 1));
    const i = rest;
    const places = axes.map(() => 0);
    for (let a = axes.length - 1; a >= 0; a--) {
      places[a] = rest % axes[a].n;
      rest = Math.floor(rest / axes[a].n);
    }
    const at = Object.fromEntries(axes.map((ax, a) => [ax.name, ax.values[places[a]]]));
    return { member: { i, n, at }, as: (f) => pinned(axes, f, places) };
  });
}
