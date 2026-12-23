/**
 * Unrolling.
 *
 * A ring, a slice of pizza, a rectangle and a segment are all strips: a middle line of some
 * length, some thickness to both sides, and an angle by which the line turns along the way. A ring
 * turns by 2π, a rectangle not at all. Going evenly from one set of numbers to the other bends the
 * strip open, and because its area is always length × thickness, nothing appears or disappears.
 */

import type { P, Shape } from '../../value';
import type { Of } from './make';
import { sinc } from './measure';
import { between, distance, dotP, minus, plus, times } from './points';

export interface Strip {
  /** Halfway along the middle line. */
  at: P;
  /** Direction of the middle line there. It turns to the left, so the outside is on the right. */
  heading: number;
  length: number;
  thickness: number;
  /** Total angle the middle line turns by. */
  bend: number;
}

/** Pieces along a strip: the same number at every moment, so that nothing flickers. */
const PIECES = 96;

const ahead = (a: number): P => [Math.cos(a), Math.sin(a)];
const right = (a: number): P => [Math.sin(a), -Math.cos(a)];

/** The way from one angle to another that turns the least, in units of `full` turns. */
function nearest(from: number, to: number, full: number): number {
  return from + (to - from - full * Math.round((to - from) / full));
}

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

export function blendStrips(a: Strip, b: Strip, t: number): Strip {
  return {
    at: between(a.at, b.at, t),
    heading: mix(a.heading, b.heading, t),
    length: mix(a.length, b.length, t),
    thickness: mix(a.thickness, b.thickness, t),
    bend: mix(a.bend, b.bend, t)
  };
}

/**
 * Points along the strip, `to` the right of its middle line and `back` to the left of it. With only
 * one distance this is an open line, with two it is the whole edge.
 */
function trace(s: Strip, to: number, back?: number): P[] {
  const pieces = s.bend === 0 ? 1 : PIECES;
  const [ax, ay] = s.at;
  // corners sit a hair outside of the true curve, so that the polygon has exactly its area
  const step = Math.abs(s.bend) / pieces;
  const grow = step > 0 ? Math.sqrt(step / Math.sin(step)) - 1 : 0;
  const radius = s.bend === 0 ? 0 : s.length / s.bend;
  const out = to + grow * (radius + to);
  const inn = back === undefined ? 0 : back + grow * (radius + back);

  const pts: P[] = new Array(back === undefined ? pieces + 1 : 2 * pieces + 2);
  for (let i = 0; i <= pieces; i++) {
    const u = i / pieces - 0.5;
    const turned = s.bend * u;
    const middle = s.heading + turned / 2;
    const way = s.length * u * sinc(turned / 2);
    const x = ax + way * Math.cos(middle);
    const y = ay + way * Math.sin(middle);
    const nx = Math.sin(s.heading + turned);
    const ny = -Math.cos(s.heading + turned);
    pts[i] = [x + out * nx, y + out * ny];
    if (back !== undefined) pts[2 * pieces + 1 - i] = [x + inn * nx, y + inn * ny];
  }
  return pts;
}

/** The edge of a strip: along the outside and back along the inside. */
export const stripEdge = (s: Strip): P[] => trace(s, s.thickness / 2, -s.thickness / 2);

/** Only the middle line, for circles and arcs, which have no thickness. */
export const stripLine = (s: Strip): P[] => trace(s, 0);

// ---------------------------------------------------------------------------------------------
// shapes as strips
// ---------------------------------------------------------------------------------------------

/** The four sides of anything rectangular, in whatever position. */
interface Slab {
  at: P;
  /** Direction of the first side. */
  heading: number;
  sides: [number, number];
}

function slab(s: Shape): Slab | null {
  if (s.k === 'rect') {
    return {
      at: [s.x + s.w / 2, s.y + s.h / 2],
      heading: 0,
      sides: [Math.abs(s.w), Math.abs(s.h)]
    };
  }
  if (s.k !== 'polygon' || s.pts.length !== 4 || s.pts.some((p) => p.length !== 2)) return null;
  const [a, b, c, d] = s.pts;
  const u = minus(b, a);
  const v = minus(d, a);
  const size = Math.max(distance(a, b), distance(a, d));
  if (!(size > 0) || distance(plus(b, v), c) > 1e-9 * size) return null;
  if (Math.abs(dotP(u, v)) > 1e-9 * size * size) return null;
  const long = distance(a, b) > 0 ? u : [v[1], -v[0]];
  return {
    at: between(a, c, 0.5),
    heading: Math.atan2(long[1], long[0]),
    sides: [distance(a, b), distance(a, d)]
  };
}

/** How different two lengths look: 0 when equal, 1 when one of them is nothing. */
const unlike = (a: number, b: number): number => (a + b > 0 ? Math.abs(a - b) / (a + b) : 0);

/**
 * A rectangle or a segment as a straight strip, lying the way that suits `like`: the side that
 * resembles its thickness becomes the thickness.
 */
export function straight(s: Shape, like: { length: number; thickness: number }): Strip | null {
  if (s.k === 'segment' || s.k === 'arrow') {
    if (s.a.length > 2 || s.b.length > 2) return null;
    const way = minus(s.b, s.a);
    return {
      at: between(s.a, s.b, 0.5),
      heading: Math.atan2(way[1], way[0]),
      length: distance(s.a, s.b),
      thickness: 0,
      bend: 0
    };
  }
  const found = slab(s);
  if (!found) return null;
  const [p, q] = found.sides;
  const along = unlike(p, like.length) + unlike(q, like.thickness);
  const across = unlike(q, like.length) + unlike(p, like.thickness);
  const turned = Math.abs(along - across) < 1e-9 ? q > p : across < along;
  return {
    at: found.at,
    heading: found.heading + (turned ? Math.PI / 2 : 0),
    length: turned ? q : p,
    thickness: turned ? p : q,
    bend: 0
  };
}

/**
 * A closed ring can be cut anywhere. Cutting it opposite to the place that already points the
 * right way means it only has to open and travel, never to turn. Lying strips come out of a cut at
 * the top; standing ones open towards where they are going.
 */
export function openRing(c: P, inner: number, outer: number, target: Strip): Strip {
  const middle = (inner + outer) / 2;
  const { heading, at } = target;
  const lying = Math.abs(Math.sin(heading)) < 0.5;
  const wrong = lying ? Math.cos(heading) < 0 : Math.sin(heading) * (at[0] - c[0]) < 0;
  const leftward = !lying && at[0] === c[0] && Math.sin(heading) < 0;
  const h = wrong || leftward ? heading + Math.PI : heading;
  return {
    at: plus(c, times(right(h), middle)),
    heading: h,
    length: 2 * Math.PI * middle,
    thickness: outer - inner,
    bend: 2 * Math.PI
  };
}

export const radii = (s: Of<'ring'>): [inner: number, outer: number] => {
  const [a, b] = [Math.abs(s.r), Math.abs(s.r + s.dr)];
  return a < b ? [a, b] : [b, a];
};

/** A slice, or a line along it: `middle` is the radius of the middle line. */
export function bentStrip(s: Of<'arc' | 'sector'>, middle: number, thickness: number): Strip {
  const flip = s.r < 0 ? Math.PI : 0;
  const m = (s.from + s.to) / 2 + flip;
  const bend = Math.abs(s.to - s.from);
  return {
    at: plus(s.c, times(ahead(m), middle)),
    heading: m + Math.PI / 2,
    length: middle * bend,
    thickness,
    bend
  };
}

/** The same strip, described so that getting there from `from` takes the smallest turn. */
export function facing(target: Strip, from: Strip): Strip {
  // a straight strip looks the same after half a turn, a bent one only after a full one
  const full = target.bend === 0 ? Math.PI : 2 * Math.PI;
  return { ...target, heading: nearest(from.heading, target.heading, full) };
}

// ---------------------------------------------------------------------------------------------
// slices and triangles
// ---------------------------------------------------------------------------------------------

/** A curved base and a point opposite to it: a slice of pizza, or a triangle when straight. */
export interface Fan {
  base: Strip;
  /** Position of the tip as seen from the middle of the base: along it, and away from it. */
  tip: [along: number, away: number];
}

export function sectorFan(c: P, r: number, middle: number, bend: number): Fan {
  return {
    base: {
      at: plus(c, times(ahead(middle), r)),
      heading: middle + Math.PI / 2,
      length: r * bend,
      thickness: 0,
      bend
    },
    tip: [0, r]
  };
}

/** A triangle standing on the side that looks most like an arc of length `arc` at distance `r`. */
export function triangleFan(pts: readonly P[], arc: number, r: number): Fan & { miss: number } {
  const [a, b, c] = pts;
  const left = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) >= 0;
  const [p, q, s] = left ? [a, b, c] : [a, c, b];
  const fans = [
    [p, q, s],
    [q, s, p],
    [s, p, q]
  ].map(([from, to, tip]) => {
    const way = minus(to, from);
    const heading = Math.atan2(way[1], way[0]);
    const at = between(from, to, 0.5);
    const length = distance(from, to);
    const up = minus(tip, at);
    const away = -dotP(up, right(heading));
    return {
      base: { at, heading, length, thickness: 0, bend: 0 },
      tip: [dotP(up, ahead(heading)), away] as [number, number],
      miss: Math.max(unlike(length, arc), unlike(away, r))
    };
  });
  return fans.reduce((best, f) => (f.miss < best.miss - 1e-9 ? f : best));
}

export function blendFans(a: Fan, b: Fan, t: number): P[] {
  const to = { ...b.base, heading: nearest(a.base.heading, b.base.heading, 2 * Math.PI) };
  const base = blendStrips(a.base, to, t);
  const [along, away] = [mix(a.tip[0], b.tip[0], t), mix(a.tip[1], b.tip[1], t)];
  const tip = plus(
    base.at,
    minus(times(ahead(base.heading), along), times(right(base.heading), away))
  );
  return [tip, ...stripLine(base)];
}
