import type { PlaneObject } from '../../board/types';
import type { Window } from '../../draw/frame';

/** What decides which part of a plane is visible. */
export type Seen = Pick<PlaneObject, 'id' | 'view' | 'w' | 'h' | 'even' | 'tie'>;

type Range = readonly [from: number, to: number];

/** The part that is visible. With equal units, how high it reaches follows from how wide it is. */
export function windowOf({ view, w, h, even }: Pick<Seen, 'view' | 'w' | 'h' | 'even'>): Window {
  if (!even) return view;
  const half = ((view.x1 - view.x0) / w) * (h / 2);
  const middle = (view.y0 + view.y1) / 2;
  return { x0: view.x0, x1: view.x1, y0: middle - half, y1: middle + half };
}

/** The window after the paper was dragged by this much, as parts of its width and height. */
export function shifted({ x0, x1, y0, y1 }: Window, right: number, down: number): Window {
  const [du, dv] = [right * (x1 - x0), down * (y1 - y0)];
  return { x0: x0 - du, x1: x1 - du, y0: y0 + dv, y1: y1 + dv };
}

/** The window made this many times as large, with the place `u`, `v` staying where it is. */
export function scaled(
  { x0, x1, y0, y1 }: Window,
  { u, v }: { u: number; v: number },
  [kx, ky]: readonly [number, number]
): Window {
  return {
    x0: u + (x0 - u) * kx,
    x1: u + (x1 - u) * kx,
    y0: v + (y0 - v) * ky,
    y1: v + (y1 - v) * ky
  };
}

/** Far enough from what numbers can still tell apart. */
export function isUsable({ x0, x1, y0, y1 }: Window): boolean {
  const fine = (from: number, to: number) => {
    const size = to - from;
    const far = Math.max(Math.abs(from), Math.abs(to));
    return size > 1e-11 * Math.max(far, 1e-4) && far < 1e13;
  };
  return fine(x0, x1) && fine(y0, y1);
}

const around = ([from, to]: Range, half: number): Range => {
  const middle = (from + to) / 2;
  return [middle - half, middle + half];
};

const withX = (w: Window, [x0, x1]: Range): Window => ({ ...w, x0, x1 });
const withY = (w: Window, [y0, y1]: Range): Window => ({ ...w, y0, y1 });

/** What another plane shows after one it is tied to has moved. */
function following(other: Seen, leader: Seen, now: Window): Window {
  const { w, h, even } = other;
  let next = windowOf(other);
  const shares = (key: 'x' | 'y' | 'scale') =>
    other.tie?.[key] !== undefined && other.tie[key] === leader.tie?.[key];

  if (shares('scale')) {
    const [kx, ky] = [leader.w / (now.x1 - now.x0), leader.h / (now.y1 - now.y0)];
    next = withX(next, around([next.x0, next.x1], w / kx / 2));
    next = withY(next, around([next.y0, next.y1], h / ky / 2));
  }
  if (shares('x')) next = withX(next, [now.x0, now.x1]);
  if (shares('y')) {
    next = withY(next, [now.y0, now.y1]);
    // equal units: the width has to follow the height, unless it is shared as well
    if (even && !shares('x')) next = withX(next, around([next.x0, next.x1], ((now.y1 - now.y0) / h) * (w / 2)));
  }
  return next;
}

const isSame = (a: Window, b: Window): boolean =>
  a.x0 === b.x0 && a.x1 === b.x1 && a.y0 === b.y0 && a.y1 === b.y1;

/**
 * The windows of every plane that has to move along when one of them gets a new one, itself
 * included. Ties pass a change on from plane to plane, and nobody is moved twice.
 */
export function together(all: Iterable<Seen>, leader: Seen, window: Window): Map<string, Window> {
  const moved = new Map<string, Window>([[leader.id, window]]);
  const others = [...all].filter((plane) => plane.tie && plane.id !== leader.id);
  const todo: Seen[] = [leader];
  for (let from = todo.pop(); from; from = todo.pop()) {
    if (!from.tie) continue;
    const now = windowOf({ ...from, view: moved.get(from.id)! });
    for (const other of others) {
      if (moved.has(other.id) || !isTied(from, other)) continue;
      const next = following(other, from, now);
      moved.set(other.id, next);
      todo.push(other);
    }
  }
  for (const other of others) {
    const next = moved.get(other.id);
    if (next && isSame(next, windowOf(other))) moved.delete(other.id);
  }
  return moved;
}

const KEYS = ['x', 'y', 'scale'] as const;

/** True when they share an axis or the size of a unit. */
export const isTied = (a: Pick<Seen, 'tie'>, b: Pick<Seen, 'tie'>): boolean =>
  KEYS.some((key) => a.tie?.[key] !== undefined && a.tie[key] === b.tie?.[key]);
