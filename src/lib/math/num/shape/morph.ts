/**
 * Everything between one shape and another.
 *
 * `morph(a, b, 0)` is `a`, `morph(a, b, 1)` is `b`, and on the way area and position change
 * without a jump. Which way to go depends on what the two are: rings unroll, slices straighten,
 * equal pieces turn, everything else follows its outline.
 */

import type { P, Shape } from '../../value';
import { blendLines } from './blend';
import {
  angle,
  arc,
  ball,
  box,
  brace,
  circle,
  disk,
  ends,
  group,
  label,
  path,
  point,
  polygon,
  rect,
  ring,
  sector,
  type Of
} from './make';
import { area, center } from './measure';
import { move, scale, transform } from './move';
import { outline } from './outline';
import { between, distance, minus, plus, TAU, times } from './points';
import { ballFaces, boxFaces } from './solid';
import {
  bentStrip,
  blendFans,
  blendStrips,
  facing,
  openRing,
  radii,
  sectorFan,
  straight,
  stripEdge,
  stripLine,
  triangleFan,
  type Fan,
  type Strip
} from './strip';

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

export function morph(a: Shape, b: Shape, t: number): Shape {
  if (!(t > 0)) return a;
  if (t >= 1) return b;
  return (
    groups(a, b, t) ??
    sameKind(a, b, t) ??
    places(a, b, t) ??
    solids(a, b, t) ??
    round(a, b, t) ??
    unroll(a, b, t) ??
    backwards(unroll, a, b, t) ??
    slice(a, b, t) ??
    backwards(slice, a, b, t) ??
    lines(a, b, t) ??
    // nothing in common: one shrinks away, the other grows in its place
    (t < 0.5
      ? scale(a, 1 - 2 * t, center(a))
      : move(scale(b, 2 * t - 1, center(b)), times(minus(center(a), center(b)), 2 - 2 * t)))
  );
}

type Way = (a: Shape, b: Shape, t: number) => Shape | null;
const backwards = (way: Way, a: Shape, b: Shape, t: number) => way(b, a, 1 - t);

// ---------------------------------------------------------------------------------------------
// alike: mix the numbers
// ---------------------------------------------------------------------------------------------

function sameKind(a: Shape, b: Shape, t: number): Shape | null {
  const p = (x: P, y: P) => between(x, y, t);
  const n = (x: number, y: number) => mix(x, y, t);
  if (a.k === 'rect' && b.k === 'rect') {
    return rect(n(a.x, b.x), n(a.y, b.y), n(a.w, b.w), n(a.h, b.h));
  }
  if (a.k === 'ring' && b.k === 'ring') return ring(p(a.c, b.c), n(a.r, b.r), n(a.dr, b.dr));
  if ((a.k === 'circle' || a.k === 'disk') && (b.k === 'circle' || b.k === 'disk')) {
    return (t < 0.5 ? a : b).k === 'circle'
      ? circle(p(a.c, b.c), n(a.r, b.r))
      : disk(p(a.c, b.c), n(a.r, b.r));
  }
  if ((a.k === 'arc' || a.k === 'sector') && (b.k === 'arc' || b.k === 'sector') && a.k === b.k) {
    const make = a.k === 'arc' ? arc : sector;
    return make(p(a.c, b.c), n(a.r, b.r), n(a.from, b.from), n(a.to, b.to));
  }
  if (a.k === 'angle' && b.k === 'angle') return angle(p(a.a, b.a), p(a.o, b.o), p(a.b, b.b));
  if (a.k === 'label' && b.k === 'label') return label((t < 0.5 ? a : b).text, p(a.at, b.at));
  if (a.k === 'brace' && b.k === 'brace') {
    return brace(p(a.a, b.a), p(a.b, b.b), (t < 0.5 ? a : b).text);
  }
  if (a.k === 'box' && b.k === 'box') {
    return box(p(a.p, b.p), n(a.w, b.w), n(a.h, b.h), n(a.d, b.d));
  }
  if (a.k === 'ball' && b.k === 'ball') return ball(p(a.c, b.c), n(a.r, b.r));
  if (hasEnds(a) && hasEnds(b)) return ends((t < 0.5 ? a : b).k, p(a.a, b.a), p(a.b, b.b));
  return null;
}

type WithEnds = Of<'segment' | 'line' | 'ray' | 'arrow'>;
const hasEnds = (s: Shape): s is WithEnds =>
  s.k === 'segment' || s.k === 'line' || s.k === 'ray' || s.k === 'arrow';

/** Anything shrinks towards a point, and grows out of one, without changing what it is. */
function places(a: Shape, b: Shape, t: number): Shape | null {
  if (isEmpty(a) && isEmpty(b)) return a;
  const pa = isEmpty(a) ? center(b) : placeOf(a);
  const pb = isEmpty(b) ? center(a) : placeOf(b);
  if (pa && pb) return point(between(pa, pb, t));
  if (pb) return scale(a, 1 - t, pb);
  if (pa) return scale(b, t, pa);
  return null;
}

const placeOf = (s: Shape): P | null => (s.k === 'point' ? s.p : s.k === 'label' ? s.at : null);
const isEmpty = (s: Shape): boolean => (s.k === 'polygon' || s.k === 'path') && !s.pts.length;

/** Item by item. What has no partner grows out of the middle of the other side, or into it. */
function groups(a: Shape, b: Shape, t: number): Shape | null {
  if (a.k !== 'group' && b.k !== 'group') return null;
  const [as, bs] = [facesLike(a, b), facesLike(b, a)];
  const count = Math.max(as.length, bs.length);
  return group(
    Array.from({ length: count }, (_, i) => {
      if (i >= as.length) return scale(bs[i], t, middleOf(a, bs[i]));
      if (i >= bs.length) return scale(as[i], 1 - t, middleOf(b, as[i]));
      return morph(as[i], bs[i], t);
    })
  );
}

const middleOf = (s: Shape, other: Shape): P =>
  s.k === 'group' && !s.items.length ? center(other) : center(s);

/** The parts of a group; a box next to a sheared box is taken apart into the same six sides. */
function facesLike(s: Shape, other: Shape): readonly Shape[] {
  if (s.k === 'group') return s.items;
  if (other.k === 'group' && other.items.length === 6 && s.k === 'box') {
    return boxFaces(s).map((f) => polygon(f));
  }
  if (other.k === 'group' && other.items.length > 6 && s.k === 'ball') {
    const faces = ballFaces(s.c, s.r).map((f) => polygon(f));
    if (faces.length === other.items.length) return faces;
  }
  return [s];
}

// ---------------------------------------------------------------------------------------------
// solids
// ---------------------------------------------------------------------------------------------

function solids(a: Shape, b: Shape, t: number): Shape | null {
  // a rectangle is a box without height yet
  if (a.k === 'rect' && b.k === 'box') return sameKind(flatBox(a), b, t);
  if (a.k === 'box' && b.k === 'rect') return sameKind(a, flatBox(b), t);
  if ((a.k === 'disk' || a.k === 'circle') && b.k === 'ball') return dome(a, b, t);
  if (a.k === 'ball' && (b.k === 'disk' || b.k === 'circle')) return dome(b, a, 1 - t);
  if (a.k === 'box' && b.k === 'ball') return puff(a, b, t);
  if (a.k === 'ball' && b.k === 'box') return puff(b, a, 1 - t);
  return null;
}

const flatBox = (s: Of<'rect'>): Of<'box'> => box([s.x, s.y, 0], s.w, s.h, 0);

/** A disk that swells into a ball. */
function dome(flat: Of<'circle' | 'disk'>, full: Of<'ball'>, t: number): Shape {
  const c = between([flat.c[0], flat.c[1], flat.c[2] ?? 0], full.c, t);
  const r = mix(Math.abs(flat.r), Math.abs(full.r), t);
  return scale(ball(c, r), [1, 1, t], c);
}

/** The surface of a box blown up into a ball. */
function puff(from: Of<'box'>, to: Of<'ball'>, t: number): Shape {
  const middle = center(from);
  return transform(from, (p) => {
    const out = minus(p, middle);
    const size = distance(p, middle);
    const onBall = plus(to.c, times(out, size > 0 ? Math.abs(to.r) / size : 0));
    return between(p, onBall, t);
  });
}

// ---------------------------------------------------------------------------------------------
// circles, rings and slices
// ---------------------------------------------------------------------------------------------

/** Disks are rings without a hole, and a circle is an arc that goes all the way around. */
function round(a: Shape, b: Shape, t: number): Shape | null {
  const [p, q] = [asRing(a), asRing(b)];
  if (p && q) return sameKind(p, q, t);
  if (a.k === 'circle' && b.k === 'arc') return sameKind(fullTurn(a, b), b, t);
  if (a.k === 'arc' && b.k === 'circle') return sameKind(a, fullTurn(b, a), t);
  if (a.k === 'disk' && b.k === 'sector') return sameKind(fullTurn(a, b), b, t);
  if (a.k === 'sector' && b.k === 'disk') return sameKind(a, fullTurn(b, a), t);
  return null;
}

function asRing(s: Shape): Shape | null {
  if (s.k === 'ring') return s;
  return s.k === 'disk' || s.k === 'circle' ? ring(s.c, 0, s.r) : null;
}

/** All the way around, cut opposite to the middle of the part it turns into. */
function fullTurn(s: Of<'circle' | 'disk'>, like: Of<'arc' | 'sector'>): Shape {
  const middle = (like.from + like.to) / 2;
  const half = like.to < like.from ? -Math.PI : Math.PI;
  const make = like.k === 'arc' ? arc : sector;
  return make(s.c, Math.abs(s.r), middle - half, middle + half);
}

function unroll(a: Shape, b: Shape, t: number): Shape | null {
  if (a.k === 'ring' || (a.k === 'disk' && looksUnrolled(a, b))) {
    const [inner, outer] = a.k === 'ring' ? radii(a) : [0, Math.abs(a.r)];
    const like = { length: Math.PI * (inner + outer), thickness: outer - inner };
    if (b.k === 'sector') {
      const r = Math.abs(b.r) / 2;
      const target = bentStrip(b, r, 2 * r);
      return strip(openRing(a.c, inner, outer, target), target, t);
    }
    const target = straight(b, like);
    if (target) return strip(openRing(a.c, inner, outer, target), target, t);
    // something else: lie flat first, then take on the other shape
    const flat = straightened(a.c, inner, outer, center(b));
    return t < 0.5 ? unroll(a, flat, 2 * t) : lines(flat, b, 2 * t - 1);
  }
  if (a.k === 'sector') {
    const r = Math.abs(a.r) / 2;
    const from = bentStrip(a, r, 2 * r);
    const target = straight(b, from);
    return target && strip(from, target, t);
  }
  if (a.k === 'circle' || a.k === 'arc') {
    // only a line: its middle line is all there is
    if (b.k !== 'segment' && b.k !== 'arrow') return null;
    const target = straight(b, { length: 1, thickness: 0 });
    if (!target) return null;
    const r = Math.abs(a.r);
    const from = a.k === 'arc' ? bentStrip(a, r, 0) : openRing(a.c, r, r, target);
    return path(stripLine(blendStrips(from, facing(target, from), t)));
  }
  if (a.k === 'segment' || a.k === 'arrow') {
    const from = straight(a, { length: 1, thickness: 0 });
    const target = from && straight(b, from);
    return target && strip(from, target, t);
  }
  return null;
}

const strip = (from: Strip, to: Strip, t: number): Shape =>
  polygon(stripEdge(blendStrips(from, facing(to, from), t)));

/** A disk only unrolls into the rectangle that has its area for that reason: πr by r. */
function looksUnrolled(a: Of<'circle' | 'disk'>, b: Shape): boolean {
  const r = Math.abs(a.r);
  if (b.k !== 'rect' && b.k !== 'polygon') return false;
  const target = straight(b, { length: Math.PI * r, thickness: r });
  return (
    !!target &&
    Math.abs(target.length - Math.PI * r) < 0.01 * r &&
    Math.abs(target.thickness - r) < 0.01 * r
  );
}

function straightened(c: P, inner: number, outer: number, towards: P): Shape {
  const long = Math.PI * (inner + outer);
  const [x, y] = between(c, towards, 0.5);
  return rect(x - long / 2, y - (outer - inner) / 2, long, outer - inner);
}

/** A slice of pizza becomes a triangle: its crust straightens while the tip stays opposite. */
function slice(a: Shape, b: Shape, t: number): Shape | null {
  if (b.k !== 'polygon' || b.pts.length !== 3 || b.pts.some((p) => p.length !== 2)) return null;
  let from: Fan;
  let to: Fan & { miss: number };
  if (a.k === 'sector') {
    const bend = Math.abs(a.to - a.from);
    const middle = (a.from + a.to) / 2 + (a.r < 0 ? Math.PI : 0);
    const r = Math.abs(a.r);
    to = triangleFan(b.pts, r * bend, r);
    from = sectorFan(a.c, r, middle, bend);
  } else if (a.k === 'disk' || a.k === 'circle') {
    // all the rings of a disk, unrolled at once: only for the triangle 2πr by r
    const r = Math.abs(a.r);
    to = triangleFan(b.pts, TAU * r, r);
    if (to.miss > 0.005) return null;
    from = sectorFan(a.c, r, to.base.heading - Math.PI / 2, TAU);
  } else {
    return null;
  }
  // The rings inside a wide slice spread apart as they straighten. Nothing should appear or
  // disappear on the way, so the whole is brought back to its size.
  const open = polygon(blendFans(from, to, t));
  const wanted = mix(Math.abs(area(a)), area(b), t);
  const have = area(open);
  return have > 0 ? scale(open, Math.sqrt(wanted / have), center(open)) : open;
}

// ---------------------------------------------------------------------------------------------
// everything else: outline to outline
// ---------------------------------------------------------------------------------------------

function lines(a: Shape, b: Shape, t: number): Shape | null {
  const [p, q] = [edgeOf(a), edgeOf(b)];
  if (!p || !q || p.pts.length === 0 || q.pts.length === 0) return null;
  if (!p.closed && !q.closed) return path(blendLines(p.pts, q.pts, false, t));
  const pts = blendLines(around(p), around(q), true, t);
  // two outlines without an inside stay without one
  return p.filled || q.filled ? polygon(pts) : path([...pts, pts[0]]);
}

interface Edge {
  pts: readonly P[];
  closed: boolean;
  filled: boolean;
}

function edgeOf(s: Shape): Edge | null {
  switch (s.k) {
    case 'rect':
    case 'polygon':
    case 'disk':
    case 'ring':
    case 'sector':
      return { pts: outline(s), closed: true, filled: true };
    case 'circle':
      return { pts: outline(s), closed: true, filled: false };
    case 'path': {
      const last = s.pts.length - 1;
      const closed = last > 2 && distance(s.pts[0], s.pts[last]) < 1e-9;
      return { pts: closed ? s.pts.slice(0, -1) : s.pts, closed, filled: false };
    }
    case 'segment':
    case 'arrow':
    case 'line':
    case 'ray':
    case 'brace':
    case 'arc':
    case 'angle':
      return { pts: outline(s), closed: false, filled: false };
    default:
      return null;
  }
}

/** An open line as a closed one without an inside: there and back again. */
const around = ({ pts, closed }: Edge): readonly P[] =>
  closed ? pts : [...pts, ...pts.slice(1, -1).reverse()];
