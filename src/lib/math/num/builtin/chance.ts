/** Chance, always the same for the same seed. */

import { isList, list, matrix, type Value } from '../../value';
import { entriesIn, inPlaceOf, MOST, WIDEST, type Args, type Table } from './args';

/** Numbers from 0 up to 1 that look random, and come in the same order for the same seed. */
export function seeded(seed: string): () => number {
  // four hashes of the seed, so that seeds with one letter changed have nothing in common
  let [a, b, c, d] = [0x9e3779b9, 0x243f6a88, 0xb7e15162, 0x6a09e667].map((start) => {
    let h = start ^ seed.length;
    for (let i = 0; i < seed.length; i++) {
      h = Math.imul(h ^ seed.charCodeAt(i), 0x5bd1e995);
      h ^= h >>> 15;
    }
    return h;
  });
  // sfc32: small, fast, and good enough to pass the usual tests of randomness
  const next = (): number => {
    const out = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (((c << 21) | (c >>> 11)) + out) | 0;
    return out >>> 0;
  };
  for (let i = 0; i < 12; i++) next();
  // two of them make all 53 digits a number has
  return () => ((next() >>> 5) * 2 ** 26 + (next() >>> 6)) / 2 ** 53;
}

/** Two independent numbers from the bell curve (Box and Muller). */
function bell(random: () => number): [number, number] {
  const r = Math.sqrt(-2 * Math.log(1 - random()));
  const angle = 2 * Math.PI * random();
  return [r * Math.cos(angle), r * Math.sin(angle)];
}

/** So many of them in a list, or in the rows and columns of a matrix. */
function many(a: Args, one: () => number): Value {
  if (!a.has(1)) return list(Array.from({ length: a.whole(0, 0, MOST) }, one));
  // a few numbers for each of many tries is what this is for
  const n = a.whole(1, 1, WIDEST);
  const m = a.whole(0, 1, Math.floor(MOST / n));
  return matrix(m, n, Array.from({ length: m * n }, one));
}

function normal(a: Args): Value {
  const { random } = a.ctx;
  if (!a.has(0)) return bell(random)[0];
  let spare: number | undefined;
  return many(a, () => {
    if (spare !== undefined) {
      const x = spare;
      spare = undefined;
      return x;
    }
    const [x, y] = bell(random);
    spare = y;
    return x;
  });
}

function shuffle(a: Args): Value {
  const [v] = a.all;
  const items = isList(v) ? [...v.items] : [...(entriesIn(v) ?? a.wrong(0, 'a list'))];
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(a.ctx.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return isList(v) ? list(items) : inPlaceOf(v, items as number[]);
}

export const chance: Table = {
  random: (a) => (a.has(0) ? many(a, a.ctx.random) : a.ctx.random()),
  normal,
  shuffle
};
