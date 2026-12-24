/** Stretches of the number line in words: `x < −2 or x > 2`, `0 ≤ x < 3`. */

import type { Sign } from './claim';
import type { Course } from './line';

/** Everything from one number to another, with or without the two themselves. */
export interface Stretch {
  readonly from: number;
  readonly hasFrom: boolean;
  readonly to: number;
  readonly hasTo: boolean;
}

/** All places where it holds, joined together as far as possible, from left to right. */
export function stretchesOf({ stops, between }: Course, holds: (sign: Sign) => boolean): Stretch[] {
  const out: Stretch[] = [];
  let open = holds(between[0]) ? { from: -Infinity, hasFrom: false } : null;
  stops.forEach(({ x, sign }, i) => {
    const [here, after] = [holds(sign), holds(between[i + 1])];
    if (open && here && after) return;
    if (open) out.push({ ...open, to: x, hasTo: here });
    else if (here && !after) out.push({ from: x, hasFrom: true, to: x, hasTo: true });
    if (!after) open = null;
    // without the place itself, what comes before and after it are two different stretches
    else open = { from: x, hasFrom: here && !open };
  });
  if (open) out.push({ ...(open as Pick<Stretch, 'from' | 'hasFrom'>), to: Infinity, hasTo: false });
  return out;
}

export function inWords(
  stretches: readonly Stretch[],
  name: string,
  write: (x: number) => string
): string {
  const parts = stretches.map(({ from, hasFrom, to, hasTo }) => {
    if (from === to) return `${name} = ${write(from)}`;
    if (from === -Infinity) return `${name} ${hasTo ? '≤' : '<'} ${write(to)}`;
    if (to === Infinity) return `${name} ${hasFrom ? '≥' : '>'} ${write(from)}`;
    return `${write(from)} ${hasFrom ? '≤' : '<'} ${name} ${hasTo ? '≤' : '<'} ${write(to)}`;
  });
  return either(parts);
}

/** `a, b or c` */
export const either = (parts: readonly string[]): string =>
  parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} or ${parts[parts.length - 1]}`;
