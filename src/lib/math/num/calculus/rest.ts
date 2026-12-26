/**
 * What is still to come in a sum, as the area under its terms. An area can be followed much further
 * than terms one by one: in 1/(n² + 10⁸) nothing changes for thousands of them.
 */

import { ifQuick } from '../../clock';
import { MathError } from '../../value';
import { wayOf } from '../choices';
import { totalOf } from '../total';
import type { Term } from './ahead';
import { integral } from './integral';

const EPS = Number.EPSILON;
/** An area takes thousands of values. When those take long themselves, it is not worth it (ms). */
const PATIENCE = 300;
/** Nor when it takes more terms than that, because all that is left of them is rounding. */
const MOST = 2 ** 14;
/** How much what is missed may count, as a part of the sum. */
const LITTLE = 1e-9;
/** Further out sin(1000n) is only rounding. */
const FARTHEST = 2 ** 40;
/**
 * What the first, third, fifth … difference between the terms is multiplied by at the end of an area,
 * where half a term is not all that is missing (Euler, Gauss).
 */
const EDGE = [-1 / 12, 11 / 720, -191 / 60480, 2497 / 3628800];

/** All the terms from the `from`-th on. */
export interface Rest {
  from: number;
  value: number;
  /** How far off it may be. */
  error: number;
}

/**
 * The rest after these `terms`, or a few of the last ones earlier. Undefined when there is no smooth
 * curve through them, as for (-1)ⁿ/n, or when the area under it leads nowhere.
 */
export function restOf(term: Term, terms: readonly number[], scale: number): Rest | undefined {
  const areaOf = (curve: Term, step: number, most: number) =>
    ifQuick(
      PATIENCE,
      () => orNone(() => (isSlow(curve, terms.length >> 1, scale, step, most) ? areaUnder(curve, terms, scale) : undefined)),
      () => undefined
    );
  // sin(6.28n) goes up and down between whole numbers, but not from one to the next
  return areaOf(curveOf(term), 0.5, 3) ?? areaOf(curveThrough(term, LITTLE * scale), 1, 0.01);
}

function orNone<T>(run: () => T): T | undefined {
  try {
    return run();
  } catch (e) {
    // there is nothing between whole numbers
    if (e instanceof MathError) return undefined;
    throw e;
  }
}

function areaUnder(curve: Term, terms: readonly number[], scale: number): Rest | undefined {
  const from = terms.length - EDGE.length - 1;
  // on this stretch it is known what has to come out
  const start = from >> 1;
  const known = terms.slice(start, from);
  const error = 1e-12 * totalOf(known.map(Math.abs)) + 4 * EPS * scale;
  const area = integral(curve, start, from) + edge(terms, start) - edge(terms, from);
  if (!(Math.abs(area - totalOf(known)) <= error)) return undefined;
  const value = integral(curve, from, Infinity) + edge(terms, from);
  return value === value ? { from, value, error } : undefined;
}

class NoCurve extends MathError {}

/** What goes another way somewhere, like |x - 5| or {x < 5: 1, 2}, is more than one curve. */
function curveOf(term: Term, most = MOST): Term {
  let first: number | undefined;
  let asked = 0;
  return (k) => {
    let y = NaN;
    const way = wayOf(() => (y = term(k)));
    if (way !== (first ??= way) || ++asked > most) throw new NoCurve('');
    return y;
  };
}

/** Eight whole numbers around a place, and how much each of them counts for a curve through them. */
const AROUND = [1, -7, 21, -35, 35, -21, 7, -1].map((weight, i) => ({ step: i - 3, weight }));

/**
 * The curve that only knows the terms themselves. There is none where they jump about by more than
 * `least`, as those of 1/(n - 2000.3) do in one place.
 */
function curveThrough(term: Term, least: number): Term {
  const known = curveOf(term, AROUND.length * MOST);
  return (k) => {
    const n = Math.floor(k);
    if (n === k) return known(k);
    let [over, under, bend, size] = [0, 0, 0, 0];
    for (const { step, weight } of AROUND) {
      const y = known(n + step);
      const part = weight / (k - n - step);
      over += part * y;
      under += part;
      bend += weight * y;
      size = Math.max(size, Math.abs(y));
    }
    if (Math.abs(bend) > 0.1 * size && size > least) throw new NoCurve('');
    return over / under;
  };
}

/** How much more the terms from the k-th on are together than the area under them. */
function edge(terms: readonly number[], k: number): number {
  let sum = terms[k] / 2;
  let differences = terms.slice(k - EDGE.length, k + EDGE.length + 1);
  EDGE.forEach((weight, i) => {
    differences = lower(i ? lower(differences) : differences);
    // it is needed in the middle between two of them
    const middle = differences.length / 2;
    sum += (weight * (differences[middle - 1] + differences[middle])) / 2;
  });
  return sum;
}

const lower = (y: readonly number[]): number[] => y.slice(1).map((next, i) => next - y[i]);

/**
 * Whether the curve never bends more than `most` in five places that are a `step` apart. sin(n²/1000)/n²
 * begins slowly, and further out the terms are anywhere on its waves.
 */
function isSlow(curve: Term, from: number, scale: number, step: number, most: number): boolean {
  let quiet = 0;
  for (let u = from; u < FARTHEST && quiet < 4; u *= 2) {
    let left = 0;
    for (const place of [1.13, 1.41, 1.78]) {
      const y = [0, 1, 2, 3, 4].map((k) => curve(Math.floor(u * place) + k * step));
      const size = Math.max(...y.map(Math.abs));
      const bend = Math.abs(y[0] - 4 * y[1] + 6 * y[2] - 4 * y[3] + y[4]);
      // where a wave is as fast as the terms, about √u of them count
      const adds = size * Math.sqrt(u);
      if (bend > most * size && adds > LITTLE * scale) return false;
      left = Math.max(left, adds);
    }
    quiet = left <= EPS * scale ? quiet + 1 : 0;
  }
  return true;
}
