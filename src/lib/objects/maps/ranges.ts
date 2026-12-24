import { ticksFor } from '../../draw/ticks';

/** The part of a number line that can be seen. */
export type Range = readonly [from: number, to: number];

/** About how many numbers stand under a line, which decides what counts as round. */
const NUMBERS = 6;
/** Closer together than this, as a part of their size, two ends are the same number. */
const SAME = 1e-9;

export const sizeOf = ([from, to]: Range): number => to - from;

export const isUsable = ([from, to]: Range): boolean =>
  Number.isFinite(to - from) &&
  to - from > 1e-11 * Math.max(Math.abs(from), Math.abs(to), 1e-280) &&
  Math.max(Math.abs(from), Math.abs(to)) < 1e290;

/** From the lowest to the highest, unless a few are out of all proportion, as next to a pole. */
export function spanOf(values: ArrayLike<number>): Range | null {
  const all = Float64Array.from(values).filter(Number.isFinite).sort();
  if (!all.length) return null;
  const at = (part: number) => all[Math.round(part * (all.length - 1))];
  const [low, high] = [all[0], all[all.length - 1]];
  const [near, far] = [at(0.08), at(0.92)];
  const usual = far - near || high - low;
  return [
    low < near - 3 * usual ? near - usual / 2 : low,
    high > far + 3 * usual ? far + usual / 2 : high
  ];
}

/** A range with round numbers at both ends that contains this one. */
export function rounded([from, to]: Range): Range {
  const size = to - from;
  // a single number gets a range of its own size around it
  if (!(size > SAME * Math.max(Math.abs(from), Math.abs(to), 1e-6))) {
    const half = Math.max(1, Math.abs(from) / 2);
    return rounded([from - half, to + half]);
  }
  const { step } = ticksFor(from, to, size / NUMBERS);
  const tidy = (x: number) => Number((x * step).toPrecision(12)) + 0;
  return [tidy(Math.floor(from / step + SAME)), tidy(Math.ceil(to / step - SAME))];
}

export const around = (ranges: readonly Range[]): Range => [
  Math.min(...ranges.map(([from]) => from)),
  Math.max(...ranges.map(([, to]) => to))
];

/** Moved to the right by a part of its size. */
export const shifted = ([from, to]: Range, part: number): Range => {
  const by = (to - from) * part;
  return [from + by, to + by];
};

/** `k` times as large, with `at` staying where it is. */
export const scaled = ([from, to]: Range, at: number, k: number): Range => [
  at + (from - at) * k,
  at + (to - at) * k
];

/**
 * Whether a range can stay while the numbers are moving: everything is still on it, and it is not
 * much too large either. Otherwise the whole picture would jump with every step.
 */
export const canStay = (old: Range, now: Range): boolean =>
  old[0] <= now[0] && old[1] >= now[1] && sizeOf(now) > 0.3 * sizeOf(old);

/** Numbers of a range as they are kept: with no more digits than anybody can see. */
export function kept([from, to]: Range): [number, number] {
  const digits = Math.max(0, Math.ceil(-Math.log10((to - from) / 1e4)));
  const tidy = (x: number) => (digits <= 15 ? Number(x.toFixed(digits)) : x) + 0;
  return [tidy(from), tidy(to)];
}
