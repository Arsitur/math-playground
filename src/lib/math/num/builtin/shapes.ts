/** Making shapes, measuring them and moving them. */

import {
  complex,
  isComplex,
  isFn,
  isList,
  isMatrix,
  isShape,
  isVector,
  list,
  MathError,
  vector,
  type FnValue,
  type P,
  type Shape,
  type Value
} from '../../value';
import { lower } from '../complex';
import { add, length as sizeOf, mul } from '../ops';
import {
  angle,
  arc,
  area,
  ball,
  box,
  brace,
  center,
  circle,
  disk,
  ends,
  group,
  label,
  mirror,
  morph,
  move,
  path,
  point,
  polygon,
  rect,
  ring,
  rotate,
  scale,
  sector,
  transform,
  type PointMap
} from '../shapes';
import { memberwise, placeIn, throughLists, type Args, type Fn, type Table } from './args';

/** From P to Q. */
const between =
  (k: 'segment' | 'line' | 'ray' | 'arrow'): Fn =>
  (a) => {
    if (a.has(1)) return ends(k, a.place(0), a.place(1));
    const v = a.place(0);
    return ends(k, v.map(() => 0), v);
  };

/** `polygon(P, Q, R)`, or all corners in one list. A list of such lists gives several. */
const through =
  (make: (pts: readonly P[]) => Shape): Fn =>
  (a) => {
    const [first] = a.all;
    const single = a.all.length === 1;
    if (single && isList(first) && first.items.some(isList)) {
      return list(first.items.map((item) => through(make)(a.with([item]))));
    }
    if (single && isShape(first) && (first.k === 'polygon' || first.k === 'path')) {
      return make(first.pts);
    }
    const corners = a.with(single && isList(first) ? first.items : a.all);
    if (corners.all.length && corners.all.every((v) => typeof v === 'number')) {
      return corners.wrong(0, 'a point, like (1, 2)');
    }
    return make(corners.all.map((_, i) => corners.place(i)));
  };

const makers = memberwise({
  point: (a) => point(a.all.map((_, i) => a.number(i))),
  segment: between('segment'),
  line: between('line'),
  ray: between('ray'),
  arrow: between('arrow'),
  rect: (a) => rect(a.number(0), a.number(1), a.number(2), a.number(3)),
  square: (a) => {
    const [x, y] = a.place(0);
    return rect(x, y, a.number(1), a.number(1));
  },
  circle: (a) => circle(a.place(0), a.number(1)),
  disk: (a) => disk(a.place(0), a.number(1)),
  ring: (a) => ring(a.place(0), a.number(1), a.number(2)),
  arc: (a) => arc(a.place(0), a.number(1), a.number(2), a.number(3)),
  sector: (a) => sector(a.place(0), a.number(1), a.number(2), a.number(3)),
  angle: (a) => angle(a.place(0), a.place(1), a.place(2)),
  // the text and the place in either order
  label: (a) =>
    typeof a.all[1] === 'string' && typeof a.all[0] !== 'string'
      ? label(a.text(1), a.place(0))
      : label(a.text(0), a.place(1)),
  brace: (a) => brace(a.place(0), a.place(1), a.has(2) ? a.text(2) : ''),
  box: (a) => box(a.place(0), a.number(1), a.number(2), a.number(3)),
  ball: (a) => ball(a.place(0), a.number(1))
});

/** Moves anything that has a place, and gives back the same kind of thing. */
const moved =
  (f: (s: Shape, a: Args) => Shape): Fn =>
  (a) => {
    const [v] = a.all;
    if (isShape(v)) return f(v, a);
    const p = placeIn(v) ?? a.wrong(0, 'a shape');
    const to = f(point(p), a);
    const q = to.k === 'point' ? to.p : p;
    if (isVector(v)) return vector(q, v.col);
    return q.length > 2 ? vector(q) : lower(complex(q[0], q[1]));
  };

const factorOf = (a: Args): number | P => {
  const k = a.all[1];
  return isVector(k) && k.v.length > 1 ? a.place(1) : a.number(1);
};

/** A place like any other, to find out what a function takes. */
const ANYWHERE: P = [0.37, 0.61];

/**
 * A function of two or three numbers gets the coordinates. A function of one thing may mean a
 * vector or a complex number: f(P) = P + (1, 0) only works with the first, f(z) = 1/z only with
 * the second. Where both work, as for z + 1 or e^z, the plane is the complex one, because that is
 * how f(z) is drawn as well.
 */
function mapOf(f: FnValue): PointMap {
  const placed = (v: Value): P => {
    if (typeof v === 'number' && v !== v) return [NaN, NaN];
    const p = placeIn(v);
    if (p) return p;
    throw new MathError(`apply needs a function that gives points, like f(x, y) = (x + y, y).`);
  };
  if (f.arity > 1) {
    return (p) => {
      const q = placed(f.call(...Array.from({ length: f.arity }, (_, i) => p[i] ?? 0)));
      return f.arity === 2 && p.length > 2 && q.length === 2 ? [...q, p[2]] : q;
    };
  }
  const asVector: PointMap = (p) => placed(f.call(vector(p)));
  const asComplex: PointMap = (p) => placed(f.call(complex(p[0], p[1])));
  /** Null when it does not take this, or gives something that is no place. */
  const attempt = (x: Value): Value | null => {
    try {
      const y = f.call(x);
      placed(y);
      return y;
    } catch (e) {
      if (e instanceof MathError) return null;
      throw e;
    }
  };
  const choice = (at: P): PointMap | null => {
    const [z, v] = [attempt(complex(at[0], at[1])), attempt(vector(at))];
    if (z === null) return v === null ? null : asVector;
    // abs(v) folds the plane, and |z| would leave nothing of it but a line
    const isFlat = typeof z === 'number' && z === z;
    return isFlat && v !== null && isVector(v) ? asVector : asComplex;
  };
  let inPlane: PointMap | undefined;
  return (p) => {
    if (p.length > 2) return asVector(p);
    // some functions only know whole numbers, so the place itself gets a chance too
    inPlane ??= choice(ANYWHERE) ?? choice(p) ?? asVector;
    return inPlane(p);
  };
}

function apply(a: Args): Value {
  const [f, s] = a.all;
  if (isMatrix(f)) {
    if (isShape(s)) return transform(s, f);
    if (!isComplex(s)) return mul(f, s);
    const q = mul(f, vector([s.re, s.im]));
    return isVector(q) && q.v.length === 2 ? lower(complex(q.v[0], q.v[1])) : q;
  }
  if (!isFn(f)) return a.wrong(0, 'a function or a matrix');
  return isShape(s) ? transform(s, mapOf(f)) : f.call(s);
}

const isDrawn = (v: Value): v is Shape => isShape(v);

/** Everything in between: shapes change shape, everything else moves in a straight line. */
function morphed(a: Args): Value {
  const [s, t, at] = a.all;
  if (isList(at)) return list(at.items.map((u) => morphed(a.with([s, t, u]))));
  if (isList(s) && isList(t) && s.items.length !== t.items.length) {
    // whatever has no partner grows out of the others, or shrinks into them
    if (s.items.every(isDrawn) && t.items.every(isDrawn)) {
      const whole = morph(group(s.items), group(t.items), a.number(2));
      return whole.k === 'group' ? list(whole.items) : whole;
    }
  }
  if (isList(s) || isList(t)) return throughLists(a.all, (args) => morphed(a.with(args)));
  const u = a.number(2);
  if (isShape(s) || isShape(t)) return morph(a.shape(0), a.shape(1), u);
  if (typeof s === 'string') return a.wrong(0, 'a shape or a number');
  if (typeof t === 'string') return a.wrong(1, 'a shape or a number');
  if (!(u > 0)) return s;
  return u >= 1 ? t : add(mul(1 - u, s), mul(u, t));
}

const measures: Table = {
  ...memberwise({
    area: (a) => area(a.shape(0)),
    center: (a) => vector(center(a.shape(0)))
  }),
  length: (a) => {
    const [v] = a.all;
    if (typeof v === 'string') return v.length;
    return isList(v) ? v.items.length : sizeOf(v);
  }
};

const moves = memberwise({
  move: moved((s, a) => move(s, a.place(1))),
  rotate: moved((s, a) => rotate(s, a.number(1), a.has(2) ? a.place(2) : undefined)),
  scale: moved((s, a) => scale(s, factorOf(a), a.has(2) ? a.place(2) : undefined)),
  mirror: moved((s, a) => mirror(s, a.place(1), a.place(2))),
  apply
});

export const shapes: Table = {
  ...makers,
  polygon: through(polygon),
  path: through(path),
  ...measures,
  ...moves,
  morph: morphed
};
