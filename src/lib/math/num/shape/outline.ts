/** Shapes as points along their edge. */

import type { P, Shape } from '../../value';
import { turn } from '../complex';
import type { Of } from './make';
import { TAU } from './points';

/** Pieces a full circle is cut into where a real one is not possible. */
export const ROUND = 128;

/** Pieces for a part of a circle, and how far to push them out so that the area stays the same. */
function cut(turnBy: number, segments: number): { n: number; grow: number } {
  const n = Math.max(1, Math.ceil((segments * Math.min(TAU, Math.abs(turnBy))) / TAU));
  const step = Math.abs(turnBy) / n;
  return { n, grow: step > 0 && step < Math.PI ? Math.sqrt(step / Math.sin(step)) : 1 };
}

function along(c: P, r: number, from: number, to: number, n: number): P[] {
  const pts: P[] = [];
  for (let i = 0; i <= n; i++) {
    const [x, y] = turn(from + ((to - from) * i) / n);
    pts.push(c.length < 3 ? [c[0] + r * x, c[1] + r * y] : [c[0] + r * x, c[1] + r * y, c[2]]);
  }
  return pts;
}

/**
 * The edge as points, in order; closed shapes do not repeat the first one. The points of round
 * shapes lie a hair (1/5000 of the radius) outside of the true edge, so that the polygon has
 * exactly the right area; `exact` puts them on the edge instead. A ring goes around the outside,
 * crosses over, and comes back along the inside.
 */
export function outline(s: Shape, segments = ROUND, exact = false): P[] {
  const full = () => (exact ? { n: segments, grow: 1 } : cut(TAU, segments));
  switch (s.k) {
    case 'point':
      return [s.p];
    case 'segment':
    case 'line':
    case 'ray':
    case 'arrow':
    case 'brace':
      return [s.a, s.b];
    case 'rect':
      return [
        [s.x, s.y],
        [s.x + s.w, s.y],
        [s.x + s.w, s.y + s.h],
        [s.x, s.y + s.h]
      ];
    case 'polygon':
    case 'path':
      return [...s.pts];
    case 'circle':
    case 'disk': {
      const { n, grow } = full();
      return along(s.c, s.r * grow, 0, TAU, n).slice(0, -1);
    }
    case 'ring': {
      const { n, grow } = full();
      return [
        ...along(s.c, (s.r + s.dr) * grow, 0, TAU, n),
        ...along(s.c, s.r * grow, TAU, 0, n)
      ];
    }
    case 'arc':
      return along(s.c, s.r, s.from, s.to, cut(s.to - s.from, segments).n);
    case 'sector': {
      const { n, grow } = cut(s.to - s.from, segments);
      return [s.c, ...along(s.c, exact ? s.r : s.r * grow, s.from, s.to, n)];
    }
    case 'angle':
      return [s.a, s.o, s.b];
    case 'label':
      return [s.at];
    case 'box':
      return boxCorners(s);
    case 'ball':
      return along(s.c, s.r, 0, TAU, segments).slice(0, -1);
    case 'group':
      return s.items.flatMap((item) => outline(item, segments, exact));
  }
}

export const boxCorners = ({ p, w, h, d }: Of<'box'>): P[] =>
  [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [
    p[0] + (k & 1 ? w : 0),
    p[1] + (k & 2 ? h : 0),
    p[2] + (k & 4 ? d : 0)
  ]);
