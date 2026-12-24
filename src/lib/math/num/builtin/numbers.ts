/** Functions that need more than one number at a time to do their work. */

import { isComplex, isList, isMatrix, list, type Value } from '../../value';
import { lower } from '../complex';
import { mul } from '../ops';
import { czeta, zeta } from '../special';
import type { Args, Table } from './args';
import { through } from './each';

/** With a list of numbers of steps it gives the whole way: iterate(f, x, [0 … 10]). */
function iterate(a: Args): Value {
  const [f, start, times] = a.all;
  let step: (x: Value) => Value;
  if (isMatrix(f)) step = (x) => mul(f, x);
  else {
    const { call } = a.fn(0);
    step = (x) => call(x);
  }
  const ends = isList(times)
    ? times.items.map((n) => a.with([f, start, n]).whole(2, 0))
    : [a.whole(2, 0)];
  const wanted = new Set(ends);
  const seen = new Map<number, Value>();
  const last = Math.max(0, ...ends);
  let x = start;
  for (let n = 0; ; n++) {
    if (wanted.has(n)) seen.set(n, x);
    if (n === last) break;
    x = step(x);
  }
  return isList(times) ? list(ends.map((n) => seen.get(n)!)) : x;
}

export const numbers: Table = {
  zeta: (a) =>
    through(a, zeta, ([s]) => {
      if (typeof s === 'number') return zeta(s);
      return isComplex(s) ? lower(czeta(s)) : a.wrong(0, 'a number');
    }),
  iterate
};
