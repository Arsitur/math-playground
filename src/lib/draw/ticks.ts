/** Numbers along an axis: where to put them and how to write them. */

export type TickKind = 'plain' | 'pi' | 'none';

export interface Ticks {
  /** Places that get a number. */
  major: number[];
  /** Places in between, for a finer grid. */
  minor: number[];
  step: number;
  write(x: number): string;
}

const FRACTIONS_OF_PI = [1 / 12, 1 / 6, 1 / 4, 1 / 3, 1 / 2, 1, 2, 4, 8, 16, 32, 64];
/** How many minor steps fit between two numbers, by first digit of the step. */
const SPLIT: Record<number, number> = { 1: 5, 2: 4, 5: 5 };

/**
 * Round numbers between `from` and `to`, at least `gap` apart. `gap` is in the units of the axis:
 * pass how many of them the shortest comfortable distance on screen is.
 */
export function ticksFor(from: number, to: number, gap: number, kind: TickKind = 'plain'): Ticks {
  if (kind === 'none' || !(to > from) || !(gap > 0) || !Number.isFinite(to - from)) {
    return { major: [], minor: [], step: NaN, write: String };
  }
  if (kind === 'pi') return piTicks(from, to, gap);
  const ten = 10 ** Math.floor(Math.log10(gap));
  const digit = [1, 2, 5, 10].find((k) => k * ten >= gap * (1 - 1e-9))!;
  const step = digit * ten;
  const major = placesIn(from, to, step);
  const parts = SPLIT[digit === 10 ? 1 : digit];
  const minor = placesIn(from, to, step / parts).filter((x) => !isMultiple(x, step));
  const decimals = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  return { major, minor, step, write: (x) => writeNumber(x, decimals, step) };
}

function piTicks(from: number, to: number, gap: number): Ticks {
  const part = FRACTIONS_OF_PI.find((k) => k * Math.PI >= gap * (1 - 1e-9));
  const last = FRACTIONS_OF_PI.at(-1)!;
  const share = part ?? last * 2 ** Math.ceil(Math.log2(gap / (last * Math.PI)));
  const step = share * Math.PI;
  const minor = placesIn(from, to, step / 2).filter((x) => !isMultiple(x, step));
  return { major: placesIn(from, to, step), minor, step, write: writePi };
}

/** The multiples of `step` in an interval, without the noise of adding it up. */
function placesIn(from: number, to: number, step: number): number[] {
  const first = Math.ceil(from / step - 1e-9);
  const last = Math.floor(to / step + 1e-9);
  if (last - first > 2000) return [];
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, k) => tidy((first + k) * step));
}

const tidy = (x: number): number => Number(x.toPrecision(14)) + 0;
const isMultiple = (x: number, step: number): boolean =>
  Math.abs(x / step - Math.round(x / step)) < 1e-6;

/** With a real minus sign, and powers of ten only when there is no room for the zeros. */
function writeNumber(x: number, decimals: number, step: number): string {
  if (x === 0) return '0';
  const size = Math.abs(x);
  const sign = x < 0 ? '−' : '';
  if (size >= 1e6 || step < 1e-5) {
    const power = Math.floor(Math.log10(size) + 1e-12);
    const digits = Number((size / 10 ** power).toPrecision(6));
    return `${sign}${digits === 1 ? '' : `${digits}·`}10${raised(power)}`;
  }
  return sign + Number(size.toFixed(decimals));
}

const RAISED = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const raised = (n: number): string =>
  (n < 0 ? '⁻' : '') + [...String(Math.abs(n))].map((d) => RAISED[Number(d)]).join('');

/** `π/2`, `−3π/4`, `2π`. */
export function writePi(x: number): string {
  if (Math.abs(x) < 1e-12) return '0';
  const twelfths = Math.round((Math.abs(x) / Math.PI) * 12);
  const shared = greatestCommon(twelfths, 12);
  const top = twelfths / shared;
  const bottom = 12 / shared;
  const sign = x < 0 ? '−' : '';
  return `${sign}${top === 1 ? '' : top}π${bottom === 1 ? '' : `/${bottom}`}`;
}

const greatestCommon = (a: number, b: number): number => (b ? greatestCommon(b, a % b) : a);
