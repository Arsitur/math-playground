import type { Relation } from '../../math/world-types';
import { NO_THREAD, Seam, type Thread } from './drape';
import type { Room } from './lens';
import type { Skin } from './model';

/*
 * The surface where F = 0, out of little cubes. A corner of a cube is one bit for each axis, an
 * edge is the corner where it starts together with its axis.
 */
const EDGES: readonly (readonly [corner: number, axis: number])[] = [0, 1, 2].flatMap((axis) =>
  [0, 1, 2, 3, 4, 5, 6, 7].filter((c) => !(c & (1 << axis))).map((c) => [c, axis] as const)
);
const edgeBetween = (a: number, b: number): number => {
  const axis = Math.log2(a ^ b);
  return EDGES.findIndex(([c, k]) => k === axis && c === Math.min(a, b));
};
/** The four corners of every side of a cube, going around it. */
const SIDES: readonly (readonly number[])[] = [0, 1, 2].flatMap((axis) =>
  [0, 1].map((end) => {
    const [u, v] = [1 << (axis + 1) % 3, 1 << (axis + 2) % 3];
    const base = end << axis;
    return [base, base | u, base | u | v, base | v];
  })
);

/**
 * The triangles for each of the 256 ways in which the corners can be inside or outside, as edges.
 * On every side of a cube the inside corners are cut off one by one, by the same rule for both
 * cubes that share it, so nothing gapes between them.
 */
const TRIANGLES: readonly (readonly number[])[] = Array.from({ length: 256 }, (_, mask) => {
  const next = new Map<number, number[]>();
  const link = (a: number, b: number) => {
    next.set(a, [...(next.get(a) ?? []), b]);
    next.set(b, [...(next.get(b) ?? []), a]);
  };
  for (const side of SIDES) {
    const isIn = side.map((c) => (mask >> c) & 1);
    const crossings = side.flatMap((c, k) => (isIn[k] !== isIn[(k + 1) % 4] ? [edgeBetween(c, side[(k + 1) % 4])] : []));
    if (crossings.length === 2) link(crossings[0], crossings[1]);
    if (crossings.length < 4) continue;
    side.forEach((c, k) => {
      if (isIn[k]) link(edgeBetween(side[(k + 3) % 4], c), edgeBetween(c, side[(k + 1) % 4]));
    });
  }
  const triangles: number[] = [];
  const seen = new Set<number>();
  for (const start of next.keys()) {
    if (seen.has(start)) continue;
    const loop: number[] = [];
    for (let at: number | undefined = start; at !== undefined && !seen.has(at); ) {
      seen.add(at);
      loop.push(at);
      at = next.get(at)!.find((edge) => !seen.has(edge));
    }
    for (let k = 2; k < loop.length; k++) triangles.push(loop[0], loop[k - 1], loop[k]);
  }
  return triangles;
});

export interface Body {
  /** Both sides of the equation, one minus the other. In the numbers of the axes. */
  f: (x: number, y: number, z: number) => number;
  op: Relation;
}

/** Whether something that takes a while should stop now, and go on later. It is asked very often. */
export type IsOver = () => boolean;
const NEVER: IsOver = () => false;

export interface Cut {
  /** Where lines run over it, along each axis. */
  net?: readonly [Thread, Thread, Thread];
  /** Rather soon than perfect. */
  quick?: boolean;
  isOver?: IsOver;
}

/**
 * The surface where F is 0, and for an inequality the whole body, closed where the box cuts it.
 * It stops when it is told to, so that nothing else has to wait for it. `parts` is how many little
 * cubes there are along each side of the box.
 */
export function* solid(
  { f, op }: Body,
  room: Room,
  parts: number,
  { net = [NO_THREAD, NO_THREAD, NO_THREAD], quick = false, isOver = NEVER }: Cut = {}
): Generator<undefined, Skin> {
  const n = parts + 1;
  const { mid, half } = room;
  const isBody = op !== '=';
  const sign = op[0] === '>' ? -1 : 1;
  /** Below 0 is inside, in the measure of the box. */
  const at = (u: number, v: number, w: number): number =>
    sign * f(mid[0] + half[0] * u, mid[1] + half[1] * v, mid[2] + half[2] * w);
  const place = (i: number): number => (2 * i) / parts - 1;

  const values = new Float64Array(n * n * n);
  const along = Float64Array.from({ length: n }, (_, i) => place(i));
  for (let k = 0, node = 0; k < n; k++) {
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++, node++) {
        values[node] = at(along[i], along[j], along[k]);
        if (isOver()) yield;
      }
    }
  }
  // where there is nothing, there is no body either
  const isIn = (x: number): boolean => x < 0;
  const stride = [1, n, n * n];

  const seam = new Seam(6 * n * n);
  const [here, normal] = [new Float64Array(3), new Float64Array(3)];
  const thread = (k: number, u: number) => net[k][0] + net[k][1] * u;
  const corner = (up: Float64Array): number =>
    seam.corner(here, up, thread(0, here[0]), thread(1, here[1]), thread(2, here[2]));

  /** Which way F grows fastest there. */
  function upright(node: number, axis: number, part: number, value: number): void {
    if (quick) {
      // between the two nodes, from their neighbours
      for (let k = 0; k < 3; k++) normal[k] = slope(node, k) * (1 - part) + slope(node + stride[axis], k) * part;
      if (Number.isFinite(normal[0] + normal[1] + normal[2])) return;
    }
    const h = 2e-4;
    for (let k = 0; k < 3; k++) {
      const kept = here[k];
      const step = kept + h > 1 ? -h : h;
      here[k] = kept + step;
      let d = (at(here[0], here[1], here[2]) - value) / step;
      if (!Number.isFinite(d)) {
        here[k] = kept - step;
        d = (value - at(here[0], here[1], here[2])) / step;
      }
      here[k] = kept;
      normal[k] = d;
    }
    if (!Number.isFinite(normal[0] + normal[1] + normal[2])) normal.fill(0);
  }
  function slope(node: number, axis: number): number {
    const step = stride[axis];
    const i = Math.floor(node / step) % n;
    const [a, b] = [i ? node - step : node, i < parts ? node + step : node];
    return (values[b] - values[a]) / (b - a === 2 * step ? 2 : 1);
  }

  /** Between which two places F changed its sign, after the last look. */
  const bracket = { from: 0, to: 0 };

  /**
   * Moves `here`, which is at a node, along an axis to where F is 0 before the next one. Returns
   * what F still is there.
   */
  function settle(node: number, axis: number): number {
    const from = here[axis];
    const long = 2 / parts;
    let [a, b, fa, fb] = [0, 1, values[node], values[node + stride[axis]]];
    const startsIn = isIn(fa);
    let value = NaN;
    if (Number.isFinite(fa + fb)) {
      // where a straight line through both would be 0, but never stuck at one of its ends
      for (let round = quick ? 1 : 4, side = 0; round > 0; round--) {
        const part = fa === fb ? (a + b) / 2 : a + ((b - a) * fa) / (fa - fb);
        here[axis] = from + long * part;
        value = at(here[0], here[1], here[2]);
        if (value === 0) break;
        if (isIn(value) === startsIn) {
          [a, fa] = [part, value];
          if (side < 0) fb /= 2;
          side = -1;
        } else {
          [b, fb] = [part, value];
          if (side > 0) fa /= 2;
          side = 1;
        }
      }
    } else {
      // it ends somewhere in between: the last place that belongs to it
      for (let round = 0; round < 16; round++) {
        const m = (a + b) / 2;
        here[axis] = from + long * m;
        if (isIn(at(here[0], here[1], here[2])) === startsIn) a = m;
        else b = m;
      }
      here[axis] = from + long * (startsIn ? a : b);
    }
    bracket.from = from + long * a;
    bracket.to = from + long * b;
    return value;
  }

  /** Whether F changes its sign here without ever being 0: then coming closer does not make it small. */
  function isJump(axis: number, usual: number): boolean {
    const kept = here[axis];
    const value = (x: number) => {
      here[axis] = x;
      return at(here[0], here[1], here[2]);
    };
    let [a, b] = [bracket.from, bracket.to];
    let [low, high] = [value(a), value(b)];
    for (let round = 0; round < 28; round++) {
      const m = (a + b) / 2;
      const v = value(m);
      if (isIn(v) === isIn(low)) [a, low] = [m, v];
      else [b, high] = [m, v];
    }
    here[axis] = kept;
    return !(Math.max(Math.abs(low), Math.abs(high)) < 1e-3 * usual);
  }

  const NONE = -1;
  const JUMPS = -2;
  /** Corners that were already made, for each edge. Only two layers of them are needed. */
  const made = new Int32Array(3 * n * n * 2).fill(NONE);

  function crossing(node: number, axis: number, i: number, j: number, k: number): number {
    const key = 3 * (((k & 1) * n + j) * n + i) + axis;
    if (made[key] !== NONE) return made[key];
    here[0] = along[i];
    here[1] = along[j];
    here[2] = along[k];
    const start = here[axis];
    const value = settle(node, axis);
    const size = Math.abs(value);
    if (!isBody) {
      const p = Math.abs(values[node]);
      const q = Math.abs(values[node + stride[axis]]);
      const isLarge = size > 1e-9 * (p + q) && size > 0.25 * Math.min(p, q);
      if (isLarge && isJump(axis, Math.max(p, q))) return (made[key] = JUMPS);
    }
    upright(node, axis, ((here[axis] - start) * parts) / 2, value);
    return (made[key] = corner(normal));
  }

  // ——— the surface ———

  /** How far the eight corners of a cube are from its first one. */
  const corners = [0, 1, n, n + 1, n * n, n * n + 1, n * n + n, n * n + n + 1];
  const ids = new Int32Array(12);
  for (let k = 0; k < parts; k++) {
    // edges of the layer after the next one: what was there belongs to the one before
    made.fill(NONE, 3 * n * n * ((k + 1) & 1), 3 * n * n * (((k + 1) & 1) + 1));
    for (let j = 0; j < parts; j++) {
      for (let i = 0; i < parts; i++) {
        const node = (k * n + j) * n + i;
        let mask = 0;
        for (let c = 0; c < 8; c++) if (values[node + corners[c]] < 0) mask |= 1 << c;
        if (mask === 0 || mask === 255) continue;
        if (!isBody && corners.some((c) => Number.isNaN(values[node + c]))) continue;
        const triangles = TRIANGLES[mask];
        ids.fill(NONE);
        for (let t = 0; t < triangles.length; t += 3) {
          let isThere = true;
          for (let e = t; e < t + 3; e++) {
            const edge = triangles[e];
            if (ids[edge] === NONE) {
              const [c, axis] = EDGES[edge];
              const [di, dj, dk] = [c & 1, (c >> 1) & 1, c >> 2];
              ids[edge] = crossing(node + di + dj * n + dk * n * n, axis, i + di, j + dj, k + dk);
            }
            if (ids[edge] < 0) isThere = false;
          }
          if (isThere) seam.triangle(ids[triangles[t]], ids[triangles[t + 1]], ids[triangles[t + 2]]);
        }
        if (isOver()) yield;
      }
    }
  }
  if (!isBody) return seam.skin;

  // ——— and where the box cuts through the body ———

  for (let axis = 0; axis < 3; axis++) {
    const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
    for (const end of [0, parts]) {
      const out = new Float64Array(3);
      out[axis] = end ? 1 : -1;
      /** Corners on this side, at nodes and between them. They look outwards, not along F. */
      const known = new Map<number, number>();
      const node = (s: number, t: number): number => end * stride[axis] + s * stride[u] + t * stride[v];
      const onNode = (s: number, t: number): number => {
        const key = 3 * node(s, t);
        const old = known.get(key);
        if (old !== undefined) return old;
        here[axis] = place(end);
        here[u] = place(s);
        here[v] = place(t);
        const id = corner(out);
        known.set(key, id);
        return id;
      };
      const onEdge = (s: number, t: number, along: number): number => {
        const key = 3 * node(s, t) + 1 + (along === u ? 0 : 1);
        const old = known.get(key);
        if (old !== undefined) return old;
        here[axis] = place(end);
        here[u] = place(s);
        here[v] = place(t);
        settle(node(s, t), along);
        const id = corner(out);
        known.set(key, id);
        return id;
      };
      for (let t = 0; t < parts; t++) {
        for (let s = 0; s < parts; s++) {
          const ring = [[s, t], [s + 1, t], [s + 1, t + 1], [s, t + 1]] as const;
          const inside = ring.map(([a, b]) => isIn(values[node(a, b)]));
          const many = inside.filter(Boolean).length;
          if (!many) continue;
          const between = (k: number) => {
            const [a, b] = [ring[k], ring[(k + 1) % 4]];
            return onEdge(Math.min(a[0], b[0]), Math.min(a[1], b[1]), a[0] === b[0] ? v : u);
          };
          if (many === 2 && inside[0] === inside[2]) {
            // the same rule as for the cubes: one by one
            inside.forEach((isIn, k) => {
              if (isIn) seam.polygon([between((k + 3) % 4), onNode(...ring[k]), between(k)]);
            });
          } else {
            seam.polygon(
              ring.flatMap(([a, b], k) => [
                ...(inside[k] ? [onNode(a, b)] : []),
                ...(inside[k] !== inside[(k + 1) % 4] ? [between(k)] : [])
              ])
            );
          }
          if (isOver()) yield;
        }
      }
    }
  }
  return seam.skin;
}

/** All of it at once. */
export function finish<T>(work: Generator<undefined, T>): T {
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
  }
}
