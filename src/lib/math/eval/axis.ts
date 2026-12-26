import { COUNTING } from '../ast';
import { tick } from '../clock';
import { choseWhole } from '../num/choices';
import { MathError, TooMany } from '../value';
import type { Axis } from '../world-types';
import type { Entry } from './entry';

/** More pieces than this cannot be told apart on any screen, and would freeze the page. */
export const MOST_PIECES = 5_000_000;
const PIECES_WITHOUT_A_STEP = 100;

/**
 * A running quantity while things are being worked out. `i` is the member everyone is looking at:
 * loops move it along and put it back when they are done.
 */
export interface RunningAxis extends Axis {
  readonly entry: Entry;
  /** Short unique number, used to name variables in compiled code. */
  readonly tag: number;
  i: number;
  n: number;
  /** The step with its direction: negative when the interval goes down. */
  stride: number;
  /** What is left of the interval after the last whole piece. */
  rest: number;
  /** Nobody gave it a step. */
  auto: boolean;
  /** Goes up every time it is cut into pieces again. */
  laid: number;
}

/** One made up on the spot, because the interval depends on something local. */
export const isBorrowed = (ax: RunningAxis): boolean => ax.entry.axis !== ax;

let tags = 0;

export const newAxis = (entry: Entry, name: string): RunningAxis => ({
  entry,
  tag: ++tags,
  line: entry.line.id,
  name,
  from: NaN,
  to: NaN,
  step: NaN,
  stride: NaN,
  values: new Float64Array(0),
  counting: false,
  i: 0,
  n: 0,
  rest: 0,
  auto: false,
  laid: 0
});

/** Cuts `from -> to` into pieces. `step` is the value of `dx`, when there is one. */
export function layAxis(ax: RunningAxis, from: number, to: number, step?: number): void {
  const { name } = ax;
  if (!Number.isFinite(from) || !Number.isFinite(to)) {
    throw new MathError(
      Number.isNaN(from) || Number.isNaN(to)
        ? `One end of the interval of ${name} is undefined.`
        : `${name} can only run between two numbers. For an endless sum, put ∞ above the Σ.`
    );
  }
  const length = Math.abs(to - from);
  const way = to < from ? -1 : 1;
  ax.laid++;
  ax.from = from;
  ax.to = to;
  ax.rest = 0;
  ax.i = 0;
  ax.auto = step === undefined;
  ax.counting =
    step === undefined && COUNTING.has(name) && Number.isInteger(from) && Number.isInteger(to);

  if (ax.counting) {
    ax.step = 1;
    ax.stride = way;
    ax.n = limited(length + 1, name);
    ax.values = Float64Array.from({ length: ax.n }, (_, i) => from + way * i);
    return;
  }

  if (step === undefined) {
    ax.step = length / PIECES_WITHOUT_A_STEP;
    ax.n = length === 0 ? 0 : PIECES_WITHOUT_A_STEP;
  } else {
    ax.step = Math.abs(step);
    if (!(ax.step > 0) || ax.step === Infinity) {
      throw new MathError(
        ax.step === 0
          ? `d${name} is 0, so there would be no end of pieces. Give it a small value, like 0.01.`
          : `d${name} has to be a number, like 0.01.`
      );
    }
    // 3 / 0.001 is 2999.9999999999995 for a computer
    const pieces = length / ax.step;
    ax.n = limited(choseWhole(pieces * (1 + 1e-12) + 1e-9), name);
    const rest = length - ax.n * ax.step;
    ax.rest = rest > 1e-9 * Math.max(length, ax.step) ? rest : 0;
  }
  ax.stride = way * ax.step;
  ax.values = edges(from, to, ax);
}

/** Left edges, as clean as floating point allows: 0.3 and not 0.30000000000000004. */
function edges(from: number, to: number, { n, rest, step, stride }: RunningAxis): Float64Array {
  const values = new Float64Array(n);
  if (rest === 0) {
    for (let i = 0; i < n; i++) values[i] = from + (i * (to - from)) / n;
    return values;
  }
  const perOne = Math.round(1 / step);
  const whole = perOne > 0 && Math.abs(perOne * step - 1) < 1e-12;
  const way = Math.sign(stride);
  for (let i = 0; i < n; i++) values[i] = from + (whole ? (way * i) / perOne : stride * i);
  return values;
}

function limited(n: number, name: string): number {
  if (n <= MOST_PIECES) return n;
  throw new TooMany(
    `That cuts the interval of ${name} into ${n.toLocaleString('en-US').replaceAll(',', ' ')} ` +
      `pieces, which is too many. Try a larger d${name}.`
  );
}

/** What the board gets to see: a copy that will not move under its feet. */
export const snapshot = (ax: RunningAxis): Axis => ({
  line: ax.line,
  name: ax.name,
  from: ax.from,
  to: ax.to,
  step: ax.step,
  values: ax.values,
  counting: ax.counting
});

export const sizeOf = (axes: readonly RunningAxis[]): number =>
  axes.reduce((n, ax) => n * ax.n, 1);

/** Where the current member of these axes is in a family laid out with the last axis fastest. */
export function placeIn(axes: readonly RunningAxis[]): () => number {
  if (axes.length === 1) {
    const [a] = axes;
    return () => a.i;
  }
  if (axes.length === 2) {
    const [a, b] = axes;
    return () => a.i * b.n + b.i;
  }
  return () => {
    let at = 0;
    for (const ax of axes) at = at * ax.n + ax.i;
    return at;
  };
}

/** Visits every member of a grid, moving `i` along, and leaves things as they were. */
export function everyMember(axes: readonly RunningAxis[], visit: (at: number) => void): void {
  const before = axes.map((ax) => ax.i);
  const total = sizeOf(axes);
  if (total > MOST_PIECES) throw new TooMany(tooMany(axes, total));
  try {
    if (axes.length === 1) {
      const [ax] = axes;
      for (let i = 0; i < total; i++) {
        tick();
        ax.i = i;
        visit(i);
      }
      return;
    }
    for (const ax of axes) ax.i = 0;
    for (let at = 0; at < total; at++) {
      tick();
      visit(at);
      for (let k = axes.length - 1; k >= 0; k--) {
        if (++axes[k].i < axes[k].n) break;
        axes[k].i = 0;
      }
    }
  } finally {
    axes.forEach((ax, k) => (ax.i = before[k]));
  }
}

/** The same function, always run at the given members: the ones being looked at right now. */
export function pinned<A extends unknown[], R>(
  axes: readonly RunningAxis[],
  f: (...args: A) => R,
  places: readonly number[] = axes.map((ax) => ax.i)
): (...args: A) => R {
  if (!axes.length) return f;
  return (...args) => {
    const before = axes.map((ax) => ax.i);
    axes.forEach((ax, k) => (ax.i = places[k]));
    try {
      return f(...args);
    } finally {
      axes.forEach((ax, k) => (ax.i = before[k]));
    }
  };
}

function tooMany(axes: readonly RunningAxis[], total: number): string {
  const product = axes.map((ax) => ax.n).join(' × ');
  const steps = axes.map((ax) => `d${ax.name}`).join(' or ');
  return (
    `${product} is ${total.toLocaleString('en-US').replaceAll(',', ' ')} values at once, ` +
    `which is too many. Try a larger ${steps}.`
  );
}
