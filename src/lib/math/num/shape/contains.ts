import type { P, Shape } from '../../value';
import { distance, dotP, minus, plus, TAU, times } from './points';

/** Whether a point belongs to a shape, its edge included. */
export function contains(s: Shape, p: P): boolean {
  if (!p.every(Number.isFinite)) return false;
  const tiny = 1e-9 * Math.max(1, ...p.map(Math.abs));
  switch (s.k) {
    case 'point':
      return distance(s.p, p) <= tiny;
    case 'label':
      return distance(s.at, p) <= tiny;
    case 'segment':
    case 'arrow':
    case 'brace':
      return toSegment(p, s.a, s.b, 0, 1) <= tiny;
    case 'ray':
      return toSegment(p, s.a, s.b, 0, Infinity) <= tiny;
    case 'line':
      return toSegment(p, s.a, s.b, -Infinity, Infinity) <= tiny;
    case 'rect':
      return inside(p[0], s.x, s.w, tiny) && inside(p[1], s.y, s.h, tiny) && flat(p, tiny);
    case 'box':
      return (
        inside(p[0], s.p[0], s.w, tiny) &&
        inside(p[1], s.p[1], s.h, tiny) &&
        inside(p[2] ?? 0, s.p[2], s.d, tiny)
      );
    case 'polygon':
      if (!s.pts.length) return false;
      return onEdge(p, [...s.pts, s.pts[0]], tiny) || (winding(p, s.pts) !== 0 && flat(p, tiny));
    case 'path':
      return onEdge(p, s.pts, tiny);
    case 'circle':
      return Math.abs(distance(s.c, p) - Math.abs(s.r)) <= tiny;
    case 'disk':
    case 'ball':
      return distance(s.c, p) <= Math.abs(s.r) + tiny;
    case 'ring': {
      const [lo, hi] = [Math.abs(s.r), Math.abs(s.r + s.dr)].sort((a, b) => a - b);
      const d = distance(s.c, p);
      return d >= lo - tiny && d <= hi + tiny;
    }
    case 'arc':
    case 'sector': {
      const d = distance(s.c, p);
      const past = d - Math.abs(s.r);
      if (past > tiny || (s.k === 'arc' && past < -tiny)) return false;
      if (s.k === 'sector' && d <= tiny) return true;
      const [x, y] = times(minus(p, s.c), s.r < 0 ? -1 : 1);
      const start = Math.min(s.from, s.to);
      const slack = tiny / Math.max(d, tiny);
      const turned = (((Math.atan2(y, x) - start) % TAU) + TAU) % TAU;
      return turned <= Math.abs(s.to - s.from) + slack || turned >= TAU - slack;
    }
    case 'angle':
      return toSegment(p, s.o, s.a, 0, 1) <= tiny || toSegment(p, s.o, s.b, 0, 1) <= tiny;
    case 'group':
      return s.items.some((item) => contains(item, p));
  }
}

const inside = (x: number, start: number, size: number, tiny: number): boolean =>
  x >= Math.min(start, start + size) - tiny && x <= Math.max(start, start + size) + tiny;

const flat = (p: P, tiny: number): boolean => Math.abs(p[2] ?? 0) <= tiny;

/** Distance from `p` to the part `lo ≤ t ≤ hi` of the line a + t (b - a). */
function toSegment(p: P, a: P, b: P, lo: number, hi: number): number {
  const d = minus(b, a);
  const size = dotP(d, d);
  const t = size > 0 ? dotP(minus(p, a), d) / size : 0;
  return distance(p, plus(a, times(d, Math.min(hi, Math.max(lo, t)))));
}

const onEdge = (p: P, pts: readonly P[], tiny: number): boolean =>
  pts.some((b, i) => toSegment(p, pts[Math.max(0, i - 1)], b, 0, 1) <= tiny);

/** How many times the edge goes around `p`. */
function winding([x, y]: P, pts: readonly P[]): number {
  let turns = 0;
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length];
    const side = (b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1]);
    if (a[1] <= y && b[1] > y && side > 0) turns++;
    if (a[1] > y && b[1] <= y && side < 0) turns--;
  });
  return turns;
}
