/** Solids as flat faces that close up. */

import type { P, Shape } from '../../value';
import { turn } from '../complex';
import { polygon, type Of } from './make';
import { cross3, dotP, minus, plus, TAU, times } from './points';

/**
 * The surface of a box, every side cut into `n` × `n`. Sides that meet share exactly the same
 * points, and all turn left as seen from outside: that is how `solid` recognises them later.
 */
export function boxFaces({ p, w, h, d }: Of<'box'>, n = 1): P[][] {
  const spot = (i: number, j: number, k: number): P => [
    p[0] + (w * i) / n,
    p[1] + (h * j) / n,
    p[2] + (d * k) / n
  ];
  const faces: P[][] = [];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const [a, b] = [i + 1, j + 1];
      faces.push([spot(i, j, 0), spot(i, b, 0), spot(a, b, 0), spot(a, j, 0)]);
      faces.push([spot(i, j, n), spot(a, j, n), spot(a, b, n), spot(i, b, n)]);
      faces.push([spot(i, 0, j), spot(a, 0, j), spot(a, 0, b), spot(i, 0, b)]);
      faces.push([spot(i, n, j), spot(i, n, b), spot(a, n, b), spot(a, n, j)]);
      faces.push([spot(0, i, j), spot(0, i, b), spot(0, a, b), spot(0, a, j)]);
      faces.push([spot(n, i, j), spot(n, a, j), spot(n, a, b), spot(n, i, b)]);
    }
  }
  return faces;
}

/** A ball as flat faces with the same volume. */
export function ballFaces(c: P, r: number, across = 24): P[][] {
  const down = across / 2;
  const spot = (i: number, j: number): P => {
    const [z, s] = turn((Math.PI * i) / down);
    const [x, y] = turn((TAU * (j % across)) / across);
    return [s * x, s * y, z];
  };
  const faces: P[][] = [];
  for (let i = 0; i < down; i++) {
    for (let j = 0; j < across; j++) {
      const face = [spot(i, j), spot(i + 1, j), spot(i + 1, j + 1), spot(i, j + 1)];
      faces.push(i === 0 ? face.slice(0, 3) : i === down - 1 ? [face[0], face[1], face[3]] : face);
    }
  }
  const have = solid(faces.map((f) => polygon(f)))?.volume ?? 1;
  const grow = r * Math.cbrt((4 * Math.PI) / 3 / have);
  return faces.map((f) => f.map((p) => plus(c, times(p, grow))));
}

/**
 * A box pushed through a matrix is six faces that close up. It still has a volume, and seeing it
 * change by exactly det A is the point of the determinant.
 */
export function solid(items: readonly Shape[]): { volume: number; middle: P } | null {
  if (items.length < 4) return null;
  const edges = new Set<string>();
  const name = (p: P) => p.map((x) => x + 0).join();
  let volume = 0;
  let sum: P = [0, 0, 0];
  let origin: P | null = null;
  for (const face of items) {
    if (face.k !== 'polygon' || face.pts.length < 3 || face.pts[0].length !== 3) return null;
    origin ??= face.pts[0];
    const o = origin;
    const names = face.pts.map(name);
    names.forEach((from, i) => {
      const to = names[(i + 1) % names.length];
      if (from === to) return;
      // every edge is walked once in each direction when the faces close up
      if (!edges.delete(`${to}|${from}`)) edges.add(`${from}|${to}`);
    });
    const [a, ...rest] = face.pts.map((p) => minus(p, o));
    for (let i = 0; i + 1 < rest.length; i++) {
      const v = dotP(a, cross3(rest[i], rest[i + 1])) / 6;
      volume += v;
      sum = plus(sum, times(plus(a, plus(rest[i], rest[i + 1])), v / 4));
    }
  }
  if (edges.size > 0 || !origin) return null;
  const middle = volume === 0 ? origin : plus(origin, times(sum, 1 / volume));
  return { volume: Math.abs(volume), middle };
}
