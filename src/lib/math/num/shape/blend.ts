/**
 * From one outline to another.
 *
 * Every point needs a partner on the other side. Corners are kept, the starting point is chosen so
 * that the points travel as little as possible, and what is only a turn stays a turn: a triangle
 * that ends up rotated turns like a piece of paper instead of collapsing on the way.
 *
 * Hundreds of shapes can be on their way at once, sixty times a second, so the points are kept as
 * plain rows of numbers in here.
 */

import type { P } from '../../value';
import { isFlat } from './points';

/** x, y, z, x, y, z, … */
type Row = Float64Array;

interface Pairs {
  a: Row;
  b: Row;
  /** How much of the edge each pair stands for. */
  weight: Float64Array;
}

/** Looking at this many places along an edge is enough to find the best starting point. */
const LOOKS = 48;

export function blendLines(
  from: readonly P[],
  to: readonly P[],
  closed: boolean,
  t: number
): P[] {
  const flat = isFlat(from) && isFlat(to);
  const [a, ca] = centred(from, closed);
  let [b, cb] = centred(to, closed);
  if (closed && alignment(facing(a), facing(b)) < 0) b = reversed(b);

  const pairs = a.length === b.length ? byCorner(a, b, closed, flat) : byLength(a, b, closed);
  const now = halfway(pairs, flat ? bestTurn(pairs, closed) : 0, t);
  const [x, y, z] = [0, 1, 2].map((k) => ca[k] + (cb[k] - ca[k]) * t);
  const out: P[] = [];
  for (let i = 0; i < now.length; i += 3) {
    out.push(flat ? [now[i] + x, now[i + 1] + y] : [now[i] + x, now[i + 1] + y, now[i + 2] + z]);
  }
  return out;
}

type Triple = [number, number, number];

/** The points as seen from the middle of the edge, which exists even when there is no inside. */
function centred(pts: readonly P[], closed: boolean): [Row, Triple] {
  const n = pts.length;
  const row = new Float64Array(3 * n);
  pts.forEach((p, i) => {
    row[3 * i] = p[0];
    row[3 * i + 1] = p[1];
    row[3 * i + 2] = p[2] ?? 0;
  });
  const c: Triple = [0, 0, 0];
  let total = 0;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const j = (i + 1) % n;
    const d = apart(row, i, j);
    for (let k = 0; k < 3; k++) c[k] += (d * (row[3 * i + k] + row[3 * j + k])) / 2;
    total += d;
  }
  for (let k = 0; k < 3; k++) c[k] = total > 0 ? c[k] / total : row[k];
  for (let i = 0; i < row.length; i++) row[i] -= c[i % 3];
  return [row, c];
}

function apart(row: Row, i: number, j: number): number {
  const x = row[3 * j] - row[3 * i];
  const y = row[3 * j + 1] - row[3 * i + 1];
  const z = row[3 * j + 2] - row[3 * i + 2];
  return Math.sqrt(x * x + y * y + z * z);
}

function reversed(row: Row): Row {
  const out = new Float64Array(row.length);
  for (let i = 0; i < row.length; i += 3) out.set(row.subarray(i, i + 3), row.length - 3 - i);
  return out;
}

/** Which way a closed line goes around: twice its area, at right angles to it. */
function facing(row: Row): Triple {
  let [x, y, z] = [0, 0, 0];
  const n = row.length;
  for (let i = 0; i < n; i += 3) {
    const j = i + 3 < n ? i + 3 : 0;
    x += row[i + 1] * row[j + 2] - row[i + 2] * row[j + 1];
    y += row[i + 2] * row[j] - row[i] * row[j + 2];
    z += row[i] * row[j + 1] - row[i + 1] * row[j];
  }
  return [x, y, z];
}

const alignment = (a: Triple, b: Triple): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const magnitude = (a: Triple): number => Math.sqrt(alignment(a, a));

function lineLength(row: Row): number {
  let sum = 0;
  for (let i = 1; i < row.length / 3; i++) sum += apart(row, i - 1, i);
  return sum;
}

// ---------------------------------------------------------------------------------------------
// turning
// ---------------------------------------------------------------------------------------------

/** Straight from place to place, on top of an even turn by `turned`. */
function halfway({ a, b }: Pairs, turned: number, t: number): Row {
  const out = new Float64Array(a.length);
  // (1 - t) of the first shape turned by t, and t of the second one still turned back by 1 - t
  const [c, s] = [(1 - t) * Math.cos(turned * t), (1 - t) * Math.sin(turned * t)];
  const back = turned * (t - 1);
  const [d, r] = [t * Math.cos(back), t * Math.sin(back)];
  for (let i = 0; i < a.length; i += 3) {
    out[i] = c * a[i] - s * a[i + 1] + d * b[i] - r * b[i + 1];
    out[i + 1] = s * a[i] + c * a[i + 1] + r * b[i] + d * b[i + 1];
    out[i + 2] = (1 - t) * a[i + 2] + t * b[i + 2];
  }
  return out;
}

/** The turn that brings the first set of points closest to the second. */
function closestTurn({ a, b, weight }: Pairs): number {
  let along = 0;
  let across = 0;
  for (let i = 0; i < weight.length; i++) {
    const [x, y, u, v] = [a[3 * i], a[3 * i + 1], b[3 * i], b[3 * i + 1]];
    along += weight[i] * (x * u + y * v);
    across += weight[i] * (x * v - y * u);
  }
  if (Math.abs(across) <= 1e-12 * Math.abs(along)) return along < 0 ? Math.PI : 0;
  return Math.atan2(across, along);
}

/**
 * How much of the way is a turn. A triangle that ends up rotated has to turn, or it would shrink
 * in the middle; a rectangle that gets sheared must not, or it would swell. Halfway tells: the
 * better way is the one where the size is closest to the average of both ends.
 */
function bestTurn(pairs: Pairs, closed: boolean): number {
  const turned = closestTurn(pairs);
  if (turned === 0) return 0;
  const [sa, sb] = [magnitude(facing(pairs.a)), magnitude(facing(pairs.b))];
  const around = lineLength(pairs.a) ** 2 + lineLength(pairs.b) ** 2;
  // by area when there is one, otherwise by length
  const byArea = closed && sa + sb > 1e-6 * around;
  const measure = (row: Row) => (byArea ? magnitude(facing(row)) : lineLength(row));
  const wanted = (measure(pairs.a) + measure(pairs.b)) / 2;
  const miss = (turn: number) => Math.abs(measure(halfway(pairs, turn, 0.5)) - wanted);
  return miss(turned) < miss(0) - 1e-9 * wanted ? turned : 0;
}

// ---------------------------------------------------------------------------------------------
// equally many corners: corner to corner
// ---------------------------------------------------------------------------------------------

function byCorner(a: Row, b: Row, closed: boolean, flat: boolean): Pairs {
  const n = a.length / 3;
  const stride = Math.max(1, Math.floor(n / LOOKS));
  const both = sumSquares(a) * sumSquares(b);

  // a closed line can start at any corner, an open one can be read backwards
  let [start, step, best] = [0, 1, -Infinity];
  for (let k = 0; k < (closed ? n : 2); k++) {
    const [s, d] = closed ? [k, 1] : [k * (n - 1), 1 - 2 * k];
    let [along, across, count] = [0, 0, 0];
    for (let i = 0; i < n; i += stride) {
      const p = 3 * i;
      const q = 3 * ((s + d * i) % n);
      along += a[p] * b[q] + a[p + 1] * b[q + 1] + a[p + 2] * b[q + 2];
      across += a[p] * b[q + 1] - a[p + 1] * b[q];
      count++;
    }
    const all = n / count;
    // the same piece, only turned: then the smallest turn wins, and it beats everything else
    const congruent =
      flat && stride === 1 && both - along * along - across * across <= 1e-9 * both;
    const score = congruent
      ? 10 - Math.abs(Math.atan2(across, along)) / Math.PI
      : (all * along) / (Math.sqrt(both) || 1);
    if (score > best + 1e-9) [start, step, best] = [s, d, score];
  }

  const out = new Float64Array(b.length);
  for (let i = 0; i < n; i++) {
    const q = 3 * ((start + step * i) % n);
    for (let k = 0; k < 3; k++) out[3 * i + k] = b[q + k];
  }
  return { a, b: out, weight: new Float64Array(n).fill(1) };
}

const sumSquares = (row: Row): number => row.reduce((sum, x) => sum + x * x, 0);

// ---------------------------------------------------------------------------------------------
// different numbers of corners: match by distance along the edge
// ---------------------------------------------------------------------------------------------

interface Track {
  row: Row;
  closed: boolean;
  /** Where each corner is, from 0 to 1 along the edge. Closed lines end where they started. */
  marks: Float64Array;
}

function track(row: Row, closed: boolean): Track {
  const n = row.length / 3;
  const marks = new Float64Array(closed ? n + 1 : n);
  for (let i = 1; i < marks.length; i++) marks[i] = marks[i - 1] + apart(row, i - 1, i % n);
  const total = marks[marks.length - 1];
  if (total > 0) for (let i = 0; i < marks.length; i++) marks[i] /= total;
  return { row, closed, marks };
}

/** The places at `us` along the edge, which must be in order. */
function walk({ row, closed, marks }: Track, us: Float64Array, shift = 0): Row {
  const n = row.length / 3;
  const out = new Float64Array(3 * us.length);
  let edge = 0;
  let last = -Infinity;
  for (let i = 0; i < us.length; i++) {
    const u = closed ? mod1(us[i] + shift) : us[i];
    if (u < last) edge = 0;
    last = u;
    while (edge < marks.length - 2 && marks[edge + 1] <= u) edge++;
    const span = marks.length > 1 ? marks[edge + 1] - marks[edge] : 0;
    const part = span > 0 ? Math.min(1, (u - marks[edge]) / span) : 0;
    const p = 3 * edge;
    const q = 3 * ((edge + 1) % n);
    for (let k = 0; k < 3; k++) out[3 * i + k] = (1 - part) * row[p + k] + part * row[q + k];
  }
  return out;
}

const mod1 = (u: number): number => u - Math.floor(u);

function byLength(a: Row, b: Row, closed: boolean): Pairs {
  const ta = track(a, closed);
  let tb = track(b, closed);
  const looks = Float64Array.from({ length: LOOKS }, (_, i) =>
    closed ? i / LOOKS : i / (LOOKS - 1)
  );
  let shift = 0;
  if (closed) {
    shift = bestShift(walk(ta, looks), walk(tb, looks));
  } else {
    const back = track(reversed(b), closed);
    const seen = walk(ta, looks);
    if (product(seen, walk(back, looks)) > product(seen, walk(tb, looks)) + 1e-12) tb = back;
  }

  // every corner of either shape gets a point, so that both ends are exactly right
  const all = new Float64Array([
    ...ta.marks,
    ...(closed ? tb.marks.map((u) => mod1(u - shift)) : tb.marks)
  ]).sort();
  const kept = all.filter((u, i) => (i === 0 || u - all[i - 1] > 1e-9) && !(closed && u >= 1));
  const n = kept.length;
  const weight = kept.map((u, i) => {
    const before = i > 0 ? kept[i - 1] : closed ? kept[n - 1] - 1 : u;
    const after = i < n - 1 ? kept[i + 1] : closed ? kept[0] + 1 : u;
    return (after - before) / 2;
  });
  return { a: walk(ta, kept), b: walk(tb, kept, shift), weight };
}

function product(a: Row, b: Row): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

/** How far along the second edge to start, so that both sets of places are closest. */
function bestShift(a: Row, b: Row): number {
  const n = a.length;
  const score = Array.from({ length: LOOKS }, (_, s) => {
    let sum = 0;
    for (let i = 0, j = 3 * s; i < n; i++, j++) sum += a[i] * b[j < n ? j : j - n];
    return sum;
  });
  let k = 0;
  score.forEach((x, i) => {
    if (x > score[k] + 1e-9 * Math.abs(score[k])) k = i;
  });
  // between two looks: the top of the parabola through the best three
  const before = score[(k + LOOKS - 1) % LOOKS];
  const after = score[(k + 1) % LOOKS];
  const curve = before - 2 * score[k] + after;
  const nudge = curve < 0 ? (0.5 * (before - after)) / curve : 0;
  return (k + Math.max(-0.5, Math.min(0.5, nudge))) / LOOKS;
}
