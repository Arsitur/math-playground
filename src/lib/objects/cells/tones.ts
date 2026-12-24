import { scaleFor, type Scale } from '../../draw/colors';
import type { CellsObject } from '../../board/types';
import type { Grid } from './grids';

/** What the colours stand for, and which part of them there is: from, to. */
export interface Tone extends Scale {
  from: number;
  to: number;
}

/** So many numbers can be seen one by one, and then even a single wild one has to count. */
const FEW = 1024;

/** What the colours of some grids stand for: all of them the same thing. */
export function toneOf(grids: readonly Grid[], way: CellsObject['scale']): Tone {
  if (grids.every(({ yes }) => yes)) return { low: -1, high: 1, signed: true, from: 0, to: 1 };
  let [low, high] = [Infinity, -Infinity];
  for (const { d } of grids) {
    const crowd = d.length > FEW ? scaleFor(d) : null;
    if (crowd) [low, high] = [Math.min(low, crowd.low), Math.max(high, crowd.high)];
    else {
      for (let k = 0; k < d.length; k++) {
        if (!Number.isFinite(d[k])) continue;
        if (d[k] < low) low = d[k];
        if (d[k] > high) high = d[k];
      }
    }
  }
  if (low > high) [low, high] = [0, 1];
  if (way === 'range') return { low, high, signed: false, from: low, to: high };
  const size = Math.max(-low, high) || 1;
  return { low: -size, high: size, signed: true, from: low < 0 ? -size : 0, to: high > 0 ? size : 0 };
}

/** What suits numbers that somebody wants to see: far from zero, only their differences tell. */
export function usualScale({ d, yes }: Grid): CellsObject['scale'] {
  if (yes) return 'signed';
  const { low, high } = toneOf([{ rows: 1, cols: d.length, d }], 'range');
  const isAway = low > 0 || high < 0;
  return isAway && high - low < 0.5 * Math.max(Math.abs(low), Math.abs(high)) && high > low ? 'range' : 'signed';
}
