import type { ViewOf } from '../../math/world-types';
import type { Room, V3 } from './lens';
import { finish, type IsOver } from './solid';

/**
 * Where a function comes to 0 and turns back, so that no surface goes through between two sides:
 * `x² + y² + z² = 0` is true in one place.
 */
export interface Touching {
  /** Places that stand alone, in the measure of the box. */
  points: V3[];
  /** Others are next to each other, as a line or a surface. */
  isMore: boolean;
}

const PARTS = 14;
/** A node is worth a closer look when it is this much closer to 0 than the ones around it. */
const DEEP = 0.6;
/** The same as 0, next to the values around. */
const NOTHING = 1e-10;
const MOST = 400;

const WAYS: readonly V3[] = [-1, 0, 1].flatMap((x) =>
  [-1, 0, 1].flatMap((y) => [-1, 0, 1].filter((z) => x || y || z).map((z): V3 => [x, y, z]))
);
const moved = (p: V3, way: V3, k: number): V3 => [p[0] + way[0] * k, p[1] + way[1] * k, p[2] + way[2] * k];
const distance = (a: V3, b: V3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

type Body = Pick<ViewOf<'solid'>, 'f' | 'op'>;

/** All of it at once. */
export const touchingIn = (body: Body, room: Room): Touching => finish(touching(body, room, () => false));

/** Looks for them. It stops when it is told to, so that nothing else has to wait for it. */
export function* touching({ f, op }: Body, room: Room, isOver: IsOver): Generator<undefined, Touching> {
  const found: Touching = { points: [], isMore: false };
  // `a < b` is not true where both are the same, and `a <= b` is true there although not around it
  if (op === '<' || op === '>') return found;
  const turn = op === '<=' ? -1 : 1;
  const F = (p: V3) => turn * f(...room.numbers(p));

  const nodes = PARTS + 1;
  const values = new Float64Array(nodes ** 3);
  const place = (i: number, j: number, k: number): V3 => [(2 * i) / PARTS - 1, (2 * j) / PARTS - 1, (2 * k) / PARTS - 1];
  const at = (i: number, j: number, k: number) => (k * nodes + j) * nodes + i;
  for (let k = 0; k < nodes; k++) {
    for (let j = 0; j < nodes; j++) {
      for (let i = 0; i < nodes; i++) {
        values[at(i, j, k)] = F(place(i, j, k));
        if (isOver()) yield;
      }
    }
  }

  let looked = 0;
  for (let k = 1; k < PARTS; k++) {
    for (let j = 1; j < PARTS; j++) {
      for (let i = 1; i < PARTS; i++) {
        const v = values[at(i, j, k)];
        const around = WAYS.map(([x, y, z]) => values[at(i + x, j + y, k + z)]);
        const side = Math.sign(around[0]);
        // all around it has to be on one side of 0
        if (!side || (op !== '=' && side > 0) || v * side < 0 || !around.every((w) => w * side >= Math.abs(v))) continue;
        if (Math.abs(v) > DEEP * Math.max(...around.map(Math.abs))) continue;
        if (++looked > MOST) return found;
        const G = (p: V3) => side * F(p);
        const zero = yield* lowest(G, place(i, j, k), 1 / PARTS, isOver);
        if (!zero || found.points.some((p) => distance(p, zero) < 0.01)) continue;
        for (const way of WAYS) {
          const next = yield* lowest(G, moved(zero, way, 0.02), 0.008, isOver);
          if (!next || distance(next, zero) < 0.006) continue;
          found.isMore = true;
          return found;
        }
        found.points.push(zero);
      }
    }
  }
  return found;
}

/** The place around where a function is lowest, if it comes to 0 there and not below. */
function* lowest(
  g: (p: V3) => number,
  start: V3,
  step: number,
  isOver: IsOver
): Generator<undefined, V3 | undefined> {
  let [at, least] = [start, g(start)];
  const high = Math.max(...WAYS.map((way) => g(moved(start, way, step)) || 0));
  for (let size = step; size > 1e-8 && least > 0; ) {
    let next = at;
    for (const way of WAYS) {
      const p = moved(at, way, size);
      const v = g(p);
      if (v < least) [next, least] = [p, v];
      if (isOver()) yield;
    }
    if (next === at) size /= 2;
    else at = next;
    if (distance(at, start) > 4 * step) return undefined;
  }
  const near = Math.min(...WAYS.map((way) => g(moved(at, way, 1e-5))));
  const isZero = least >= 0 && (least <= NOTHING * high || least <= 0.1 * near);
  return isZero && at.every((x) => Math.abs(x) <= 1) ? at : undefined;
}
