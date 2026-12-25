import type { Skin } from './model';

/**
 * A surface over a square: writes the place that belongs to two numbers between 0 and 1 into `to`,
 * in the measure of the box. NaN where there is none.
 */
export type Cloth = (s: number, t: number, to: Float64Array) => void;

/** Where lines run over it: at the whole numbers of `offset + scale · …`. */
export type Thread = readonly [offset: number, scale: number];
export const NO_THREAD: Thread = [0.5, 0];

export interface Weave {
  /** How many pieces it is made of, in both directions. */
  cols: number;
  rows: number;
  /** Lines where the first number, the second one, and the height of a place are round. */
  net: readonly [s: Thread, t: Thread, height: Thread];
  /** Rather soon than perfect. */
  quick?: boolean;
  /** Only a first idea of it, from as few places as possible. */
  coarse?: boolean;
}

/** Corners and triangles of a surface that is being made. */
export class Seam {
  #at = new Float32Array(3 * 1024);
  #normal = new Float32Array(3 * 1024);
  #net = new Float32Array(3 * 1024);
  #index = new Uint32Array(3 * 2048);
  corners = 0;
  #used = 0;

  constructor(corners = 1024) {
    if (corners <= 1024) return;
    this.#at = new Float32Array(3 * corners);
    this.#normal = new Float32Array(3 * corners);
    this.#net = new Float32Array(3 * corners);
    this.#index = new Uint32Array(6 * corners);
  }

  corner(at: Float64Array, normal: Float64Array, a: number, b: number, c: number): number {
    const i = 3 * this.corners;
    if (i + 3 > this.#at.length) {
      this.#at = longer(this.#at);
      this.#normal = longer(this.#normal);
      this.#net = longer(this.#net);
    }
    this.#at[i] = at[0];
    this.#at[i + 1] = at[1];
    this.#at[i + 2] = at[2];
    this.#normal[i] = normal[0];
    this.#normal[i + 1] = normal[1];
    this.#normal[i + 2] = normal[2];
    this.#net[i] = a;
    this.#net[i + 1] = b;
    this.#net[i + 2] = c;
    return this.corners++;
  }

  triangle(a: number, b: number, c: number): void {
    if (this.#used + 3 > this.#index.length) this.#index = longer(this.#index);
    this.#index[this.#used++] = a;
    this.#index[this.#used++] = b;
    this.#index[this.#used++] = c;
  }

  /** Something flat whose corners follow one another. */
  polygon(corners: readonly number[]): void {
    for (let k = 2; k < corners.length; k++) this.triangle(corners[0], corners[k - 1], corners[k]);
  }

  get skin(): Skin {
    const end = 3 * this.corners;
    return {
      at: this.#at.subarray(0, end),
      normal: this.#normal.subarray(0, end),
      net: this.#net.subarray(0, end),
      index: this.#index.subarray(0, this.#used)
    };
  }
}

function longer<T extends Float32Array | Uint32Array>(old: T): T {
  const next = new (old.constructor as new (n: number) => T)(old.length * 2);
  next.set(old);
  return next;
}

/** Why a place cannot be seen: beyond one of the sides of the box, or it does not exist. */
const NOWHERE = 64;
function whereabouts(at: Float64Array): number {
  const x = at[0];
  const y = at[1];
  const z = at[2];
  if (!Number.isFinite(x + y + z)) return NOWHERE;
  return (
    (x < -SIDE ? 1 : 0) |
    (x > SIDE ? 2 : 0) |
    (y < -SIDE ? 4 : 0) |
    (y > SIDE ? 8 : 0) |
    (z < -SIDE ? 16 : 0) |
    (z > SIDE ? 32 : 0)
  );
}
const SIDE = 1 + 1e-9;
/** The surface passes from one side of the box to the opposite one. */
const isAcross = (a: number, b: number): boolean =>
  ((a | b) & NOWHERE) === 0 && ((a & 21) << 1 & b) + ((b & 21) << 1 & a) !== 0;

/** Neighbours that are further apart than this may belong to two pieces. The box is 2 wide. */
const SUSPICIOUS = 0.3;
/** Closer than that they still may, when their own neighbours are so much closer together. */
const NOTICED = 0.03;
const TIMES = 3;
/** Between two places on the way that are closer than this it goes straight. */
const STRAIGHT = 0.25;

/**
 * An edge is halved at least and at most so many times to find where the surface leaves the box or
 * ends, and so many times to find out whether it jumps.
 */
const ROUNDS = {
  fine: { least: 4, most: 16, jump: 34 },
  quick: { least: 2, most: 9, jump: 34 },
  coarse: { least: 0, most: 5, jump: 5 }
};

/**
 * Makes triangles out of a surface. Where it leaves the box or ends, it is cut off exactly there,
 * and where it jumps there is a gap: a steep place has no hole, and a pole gets no wall.
 */
export function drape(cloth: Cloth, { cols, rows, net, quick = false, coarse = false }: Weave): Skin {
  const wide = cols + 1;
  const nodes = wide * (rows + 1);
  const seam = new Seam(nodes + 8 * (cols + rows));
  const at = new Float64Array(3 * nodes);
  const codes = new Uint8Array(nodes);
  const ids = new Int32Array(nodes).fill(-1);
  const here = new Float64Array(3);
  const [ds, dt] = [1 / cols, 1 / rows];
  // with large steps neighbours are far apart anyway
  const suspicious = coarse ? 3 * SUSPICIOUS : SUSPICIOUS;

  for (let j = 0, node = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++, node++) {
      cloth(i * ds, j * dt, here);
      at[3 * node] = here[0];
      at[3 * node + 1] = here[1];
      at[3 * node + 2] = here[2];
      codes[node] = whereabouts(here);
    }
  }

  // ——— which way is up on it ———

  const [along, across, up] = [new Float64Array(3), new Float64Array(3), new Float64Array(3)];

  /** How it goes on from a node in one direction, seen from its neighbours. */
  function stretch(node: number, step: number, k: number, last: number, to: Float64Array): boolean {
    const isFirst = k === 0;
    const isLast = k === last;
    const a = isFirst ? node : node - step;
    const b = isLast ? node : node + step;
    if ((codes[a] | codes[b]) & NOWHERE) return false;
    const p = 3 * a;
    const q = 3 * b;
    to[0] = at[q] - at[p];
    to[1] = at[q + 1] - at[p + 1];
    to[2] = at[q + 2] - at[p + 2];
    if (!(longest(to) < suspicious)) return false;
    if (last < 2 || !(isFirst || isLast)) return true;
    // at an end, as a parabola through three of them would go on
    const far = isFirst ? node + 2 * step : node - 2 * step;
    if (codes[far] & NOWHERE) return true;
    const side = isFirst ? -1 : 1;
    for (let c = 0; c < 3; c++) {
      const [near, middle] = isFirst ? [at[p + c], at[q + c]] : [at[q + c], at[p + c]];
      to[c] = side * (3 * near - 4 * middle + at[3 * far + c]);
    }
    return true;
  }

  const [near1, near2] = [new Float64Array(3), new Float64Array(3)];
  /** The same from very close by, for places where the neighbours say nothing. */
  function closely(s: number, t: number, ways: readonly [number, number], to: Float64Array): boolean {
    const [hs, ht] = [ways[0] * ds * CLOSE, ways[1] * dt * CLOSE];
    cloth(s, t, near2);
    cloth(clamp(s + hs), clamp(t + ht), near1);
    const isAhead = Number.isFinite(near1[0] + near1[1] + near1[2]) && (s + hs <= 1 && t + ht <= 1);
    if (!isAhead) cloth(clamp(s - hs), clamp(t - ht), near1);
    for (let c = 0; c < 3; c++) to[c] = (near1[c] - near2[c]) * (isAhead ? 1 : -1);
    return Number.isFinite(to[0] + to[1] + to[2]);
  }

  function upright(s: number, t: number, node = -1): Float64Array {
    const i = node % wide;
    const isEasy =
      node >= 0 &&
      stretch(node, 1, i, cols, along) &&
      stretch(node, wide, (node - i) / wide, rows, across);
    if (isEasy && crossed(along, across, up)) return up;
    if (closely(s, t, [1, 0], along) && closely(s, t, [0, 1], across) && crossed(along, across, up)) return up;
    // where a whole side of the square is one point, a little to the inside
    const [s1, t1] = [s + (s < 0.5 ? 0.4 : -0.4) * ds, t + (t < 0.5 ? 0.4 : -0.4) * dt];
    closely(s1, t1, [1, 0], along);
    closely(s1, t1, [0, 1], across);
    if (!crossed(along, across, up)) up.fill(0);
    return up;
  }

  const [[o0, k0], [o1, k1], [o2, k2]] = net;
  const corner = (place: Float64Array, s: number, t: number, node = -1): number =>
    seam.corner(place, upright(s, t, node), o0 + k0 * s, o1 + k1 * t, o2 + k2 * place[2]);

  for (let node = 0; node < nodes; node++) {
    if (codes[node]) continue;
    const i = node % wide;
    here[0] = at[3 * node];
    here[1] = at[3 * node + 1];
    here[2] = at[3 * node + 2];
    ids[node] = corner(here, i * ds, ((node - i) / wide) * dt, node);
  }

  // ——— the edges between them ———

  /** For edges that are cut: the last corner before the gap, and the first one after it. */
  const cuts = new Map<number, readonly [before: number, after: number]>();
  const place = new Float64Array(3);
  const rounds = ROUNDS[coarse ? 'coarse' : quick ? 'quick' : 'fine'];

  /**
   * The place of an edge where it leaves the box, coming from `a`, which is inside. `node`: one
   * that is close, for whoever has no time to look which way is up right there.
   */
  function last(s0: number, t0: number, s1: number, t1: number, a: number, b: number, node: number): number {
    const at = (m: number, to: Float64Array) => cloth(s0 + (s1 - s0) * m, t0 + (t1 - t0) * m, to);
    at(a, near1);
    at(b, near2);
    const isStraight = () => distance(near1, near2) < STRAIGHT;
    for (let k = 0; k < rounds.most && !(k >= rounds.least && isStraight()); k++) {
      const m = (a + b) / 2;
      at(m, place);
      if (whereabouts(place)) {
        b = m;
        near2.set(place);
      } else {
        a = m;
        near1.set(place);
      }
    }
    // the rest of the way is as good as straight, so it leaves the box right where the line does
    let part = 0;
    if (isStraight()) {
      part = 1;
      for (let c = 0; c < 3; c++) {
        const side = Math.sign(near2[c]);
        if (side * near2[c] > 1) part = Math.min(part, (side - near1[c]) / (near2[c] - near1[c]));
      }
    }
    for (let c = 0; c < 3; c++) here[c] = near1[c] + (near2[c] - near1[c]) * part || near1[c];
    const m = a + (b - a) * part;
    return corner(here, s0 + (s1 - s0) * m, t0 + (t1 - t0) * m, coarse ? node : -1);
  }

  /** Whether it jumps between two places. Halving a steep place makes it flat, a jump stays. */
  function tear(s0: number, t0: number, s1: number, t1: number): readonly [number, number] | null {
    let [a, b] = [0, 1];
    cloth(s0, t0, near1);
    cloth(s1, t1, near2);
    const start = distance(near1, near2);
    for (let k = 0; k < rounds.jump; k++) {
      const m = (a + b) / 2;
      cloth(s0 + (s1 - s0) * m, t0 + (t1 - t0) * m, place);
      if (!Number.isFinite(place[0] + place[1] + place[2])) return [a, b];
      const [left, right] = [distance(near1, place), distance(place, near2)];
      if (Math.max(left, right) < start / 6) return null;
      if (left > right) {
        b = m;
        near2.set(place);
      } else {
        a = m;
        near1.set(place);
      }
    }
    return [a, b];
  }

  function cut(edge: number, a: number, b: number): readonly [number, number] | null {
    const known = cuts.get(edge);
    if (known) return known;
    const [ia, ib] = [a % wide, b % wide];
    const [s0, t0, s1, t1] = [ia * ds, ((a - ia) / wide) * dt, ib * ds, ((b - ib) / wide) * dt];
    let found: readonly [number, number] | null = null;
    const inside = (t: number) => {
      cloth(s0 + (s1 - s0) * t, t0 + (t1 - t0) * t, place);
      return whereabouts(place) === 0;
    };
    const from = (a: number, b: number, node = -1) => last(s0, t0, s1, t1, a, b, node);
    if (!codes[a] && !codes[b]) {
      const gap = tear(s0, t0, s1, t1);
      if (!gap) return null;
      const at = (t: number, end: number, node: number) => {
        if (!inside(t)) return from(end, t, node);
        here.set(place);
        return corner(here, s0 + (s1 - s0) * t, t0 + (t1 - t0) * t, coarse ? node : -1);
      };
      found = [at(gap[0], 0, a), at(gap[1], 1, b)];
    } else if (!codes[a]) found = [from(0, 1, a), -1];
    else if (!codes[b]) found = [-1, from(1, 0, b)];
    else {
      // it comes from beyond one side and leaves on the other: what is in between can be seen
      let [low, high] = [0, 1];
      let middle = -1;
      for (let k = 0; k < 40 && middle < 0; k++) {
        const m = (low + high) / 2;
        if (inside(m)) middle = m;
        else if (whereabouts(place) & NOWHERE) break;
        else if (isAcross(whereabouts(place), codes[b])) low = m;
        else high = m;
      }
      found = middle < 0 ? [-1, -1] : [from(middle, low), from(middle, high)];
    }
    cuts.set(edge, found);
    return found;
  }

  /** How far apart the ends of each edge are: first those along, then those across. */
  const upwards = cols * (rows + 1);
  const lengths = new Float32Array(upwards + wide * rows);
  const measure = (edge: number, a: number, b: number): void => {
    if ((codes[a] | codes[b]) & NOWHERE) return;
    const x = Math.abs(at[3 * a] - at[3 * b]);
    const y = Math.abs(at[3 * a + 1] - at[3 * b + 1]);
    const z = Math.abs(at[3 * a + 2] - at[3 * b + 2]);
    lengths[edge] = x > y ? (x > z ? x : z) : y > z ? y : z;
  };
  for (let j = 0, node = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++, node++) {
      if (i < cols) measure(j * cols + i, node, node + 1);
      if (j < rows) measure(upwards + node, node, node + wide);
    }
  }

  /** Edges where nothing happens. `k` of `last` such edges lie before it, `step` apart. */
  const whole = new Uint8Array(lengths.length);
  const calm = (edge: number, a: number, b: number, step: number, k: number, last: number): void => {
    if (codes[a] || codes[b]) return;
    const d = lengths[edge];
    if (d >= NOTICED) {
      if (d >= suspicious) return;
      const before = k ? lengths[edge - step] : 0;
      const after = k < last - 1 ? lengths[edge + step] : 0;
      if (d > TIMES * (before > after ? before : after)) return;
    }
    whole[edge] = 1;
  };
  for (let j = 0, node = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++, node++) {
      if (i < cols) calm(j * cols + i, node, node + 1, 1, i, cols);
      if (j < rows) calm(upwards + node, node, node + wide, wide, j, rows);
    }
  }

  // ——— and what lies between four of those ———

  /** The part inside the box of one little square, going around its edge. */
  function patch(corners: readonly number[], edges: readonly number[], middle: () => boolean): void {
    const arcs: number[][] = [];
    /** What is between an arc and the next one. */
    const gaps: number[] = [];
    let isOpen = false;
    let lead = 0;
    const open = (...first: number[]) => {
      arcs.push(first);
      gaps.push(0);
      isOpen = true;
    };
    for (let k = 0; k < 4; k++) {
      const [a, b] = [corners[k], corners[(k + 1) % 4]];
      const [isOut, goesOut] = [codes[a] !== 0, codes[b] !== 0];
      if (!isOut) {
        if (isOpen) arcs[arcs.length - 1].push(ids[a]);
        else open(ids[a]);
      } else if (gaps.length) gaps[gaps.length - 1] |= codes[a];
      else lead |= codes[a];

      if (whole[edges[k]] || (isOut && goesOut && !isAcross(codes[a], codes[b]))) continue;
      const isTurned = a > b;
      const found = isTurned ? cut(edges[k], b, a) : cut(edges[k], a, b);
      if (!found) continue;
      const [before, after] = isTurned ? [found[1], found[0]] : found;
      if (!isOut) {
        arcs[arcs.length - 1].push(before);
        isOpen = false;
        if (!goesOut) gaps[gaps.length - 1] |= NOWHERE;
      }
      if (!goesOut) open(after);
      else if (isOut && before >= 0) {
        open(before, after);
        isOpen = false;
      }
    }
    if (!isOpen && gaps.length) gaps[gaps.length - 1] |= lead;
    // around the corner where it began
    if (isOpen && arcs.length > 1) {
      arcs[0] = [...arcs.pop()!, ...arcs[0]];
      gaps.pop();
    }
    const isJoined =
      arcs.length > 1 &&
      ((arcs.length === 2 && isAcross(gaps[0], gaps[1])) ||
        (!gaps.some((gap) => gap & NOWHERE) && middle()));
    if (isJoined) seam.polygon(arcs.flat());
    else for (const arc of arcs) seam.polygon(arc);
  }

  const long = (a: number, b: number): number =>
    (at[3 * a] - at[3 * b]) ** 2 +
    (at[3 * a + 1] - at[3 * b + 1]) ** 2 +
    (at[3 * a + 2] - at[3 * b + 2]) ** 2;

  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const a = j * wide + i;
      const b = a + 1;
      const c = b + wide;
      const d = a + wide;
      if (codes[a] & codes[b] & codes[c] & codes[d]) continue;
      const below = j * cols + i;
      const left = upwards + a;
      if (whole[below] && whole[left + 1] && whole[below + cols] && whole[left]) {
        // along a ridge, not across it
        if (long(a, c) <= long(b, d)) {
          seam.triangle(ids[a], ids[b], ids[c]);
          seam.triangle(ids[a], ids[c], ids[d]);
        } else {
          seam.triangle(ids[a], ids[b], ids[d]);
          seam.triangle(ids[b], ids[c], ids[d]);
        }
        continue;
      }
      patch([a, b, c, d], [below, left + 1, below + cols, left], () => {
        cloth((i + 0.5) * ds, (j + 0.5) * dt, place);
        return whereabouts(place) === 0;
      });
    }
  }
  return seam.skin;
}

/** As a part of the distance between two neighbours. */
const CLOSE = 0.02;
const clamp = (x: number): number => Math.min(1, Math.max(0, x));
const longest = (a: Float64Array): number => Math.max(Math.abs(a[0]), Math.abs(a[1]), Math.abs(a[2]));
const distance = (a: Float64Array, b: Float64Array): number =>
  Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));

/** Shorter than this a direction is only what rounding has left over. */
const NOTHING = 1e-20;

/** What is upright on two directions, or false when they do not say it. */
function crossed(a: Float64Array, b: Float64Array, to: Float64Array): boolean {
  const x = a[1] * b[2] - a[2] * b[1];
  const y = a[2] * b[0] - a[0] * b[2];
  const z = a[0] * b[1] - a[1] * b[0];
  const area = x * x + y * y + z * z;
  const far = a[0] * a[0] + a[1] * a[1] + a[2] * a[2];
  const wide = b[0] * b[0] + b[1] * b[1] + b[2] * b[2];
  if (far < NOTHING || wide < NOTHING || !(area > 1e-18 * far * wide)) return false;
  const k = 1 / Math.sqrt(area);
  to[0] = x * k;
  to[1] = y * k;
  to[2] = z * k;
  return true;
}
