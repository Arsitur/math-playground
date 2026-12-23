import type { Box } from './types';

/** A thin line that shows what something is lined up with. */
export interface Guide {
  /** `x`: a vertical line at that x; `y`: a horizontal one. */
  axis: 'x' | 'y';
  at: number;
  from: number;
  to: number;
}
export interface Snap {
  dx: number;
  dy: number;
  guides: Guide[];
}

/** Which lines of a box may snap: its low edge, its middle, its high edge. */
export type Lines = readonly [low: boolean, middle: boolean, high: boolean];
export const ALL: Lines = [true, true, true];
const NONE: Lines = [false, false, false];

const linesOf = (from: number, size: number): readonly [number, number, number] => [
  from,
  from + size / 2,
  from + size
];

/**
 * How far to move `box` so that it lines up with the nearest edges and centres of the others,
 * when that is no further than `reach`.
 */
export function snap(
  box: Box,
  others: readonly Box[],
  reach: number,
  lines: { x: Lines; y: Lines } = { x: ALL, y: ALL }
): Snap {
  const dx = nearest(linesOf(box.x, box.w), lines.x, others.map((o) => linesOf(o.x, o.w)), reach);
  const dy = nearest(linesOf(box.y, box.h), lines.y, others.map((o) => linesOf(o.y, o.h)), reach);
  const moved = { x: box.x + (dx ?? 0), y: box.y + (dy ?? 0), w: box.w, h: box.h };
  const guides = [
    ...(dx === null ? [] : guidesFor('x', moved, others, lines.x)),
    ...(dy === null ? [] : guidesFor('y', moved, others, lines.y))
  ];
  return { dx: dx ?? 0, dy: dy ?? 0, guides };
}

function nearest(
  mine: readonly number[],
  use: Lines,
  others: readonly (readonly number[])[],
  reach: number
): number | null {
  let best: number | null = null;
  for (const theirs of others) {
    for (const to of theirs) {
      for (let i = 0; i < 3; i++) {
        if (!use[i]) continue;
        const d = to - mine[i];
        if (Math.abs(d) <= reach && (best === null || Math.abs(d) < Math.abs(best))) best = d;
      }
    }
  }
  return best;
}

/** One line for every place where the moved box now touches others, as long as all of them. */
function guidesFor(axis: 'x' | 'y', box: Box, others: readonly Box[], use: Lines): Guide[] {
  const [at, size, across, long] =
    axis === 'x' ? (['x', 'w', 'y', 'h'] as const) : (['y', 'h', 'x', 'w'] as const);
  const guides: Guide[] = [];
  linesOf(box[at], box[size]).forEach((line, i) => {
    if (!use[i]) return;
    let from = box[across];
    let to = box[across] + box[long];
    let found = false;
    for (const o of others) {
      if (!linesOf(o[at], o[size]).some((l) => Math.abs(l - line) < 0.01)) continue;
      found = true;
      from = Math.min(from, o[across]);
      to = Math.max(to, o[across] + o[long]);
    }
    if (found) guides.push({ axis, at: line, from, to });
  });
  return guides;
}

/** Which lines move when a handle is dragged. */
export function movingLines(handle: string): { x: Lines; y: Lines } {
  const low: Lines = [true, false, false];
  const high: Lines = [false, false, true];
  return {
    x: handle.includes('w') ? low : handle.includes('e') ? high : NONE,
    y: handle.includes('n') ? low : handle.includes('s') ? high : NONE
  };
}
