/**
 * Values to try for names nobody has given a value. The friendly ones come first, so that whoever
 * wants to check a counterexample can do so in their head.
 */

import { randomFrom } from '../cas/sample';

export const FRIENDLY: readonly number[] = [1, 2, 3, -1, 0, 0.5, -2, 4, 5, 10, -0.5, -3, 1.5];
const FRIENDLY_WHOLE: readonly number[] = [1, 2, 3, 0, 4, 5, 6, 7, 10, 12];
/** How many combinations of friendly values, and how many of any others. */
const MOST_FRIENDLY = 170;
const MOST_RANDOM = 110;
/** How far the others are from zero at most. */
const REACHES = [3, 1, 10, 0.3, 30, 300];

export function* pointsFor(names: readonly string[], whole: readonly string[]): Generator<number[]> {
  const isWhole = names.map((name) => whole.includes(name));
  const lists = isWhole.map((is) => (is ? FRIENDLY_WHOLE : FRIENDLY));
  let count = 0;
  for (let rank = 0; rank < names.length * FRIENDLY.length; rank++) {
    for (const at of withRank(lists, rank)) {
      yield at;
      if (++count >= MOST_FRIENDLY) break;
    }
    if (count >= MOST_FRIENDLY) break;
  }
  const next = randomFrom(names.join(' '));
  for (let i = 0; i < MOST_RANDOM; i++) {
    yield isWhole.map((is, k) => {
      const reach = REACHES[(i + k) % REACHES.length];
      if (is) return 1 + Math.floor(next() * Math.max(6, reach / 3));
      return (0.05 + next()) * reach * (next() < 0.5 ? -1 : 1);
    });
  }
}

/** All combinations in which the places in the lists add up to `rank`. */
function* withRank(lists: readonly (readonly number[])[], rank: number): Generator<number[]> {
  if (!lists.length) {
    if (rank === 0) yield [];
    return;
  }
  const [first, ...rest] = lists;
  for (let r = Math.min(rank, first.length - 1); r >= 0; r--) {
    for (const others of withRank(rest, rank - r)) yield [first[r], ...others];
  }
}
