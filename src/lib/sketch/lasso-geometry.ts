import { boundsOf, contains, distanceBetweenSegments, overlaps } from '../board/geometry';
import { endOf } from '../board/resize';
import type { BoardStore } from '../board/store.svelte';
import type { Box, InkObject, Point, ShapeObject } from '../board/types';
import { inkBounds } from '../objects/ink/stroke';

export type LassoTarget = InkObject | ShapeObject;

/** Ray-casting point-in-polygon check. Returns false for degenerate polygons. */
export function pointInPolygon(p: Point, poly: readonly Point[]): boolean {
  if (poly.length < 3) return false;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y)) {
      const xAtY = ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x;
      if (p.x < xAtY) inside = !inside;
    }
  }
  return inside;
}

/** Axis-aligned bounding box of a polygon, or null when empty. */
export function polygonBounds(poly: readonly Point[]): Box | null {
  if (poly.length === 0) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of poly) {
    if (p.x < x0) x0 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.x > x1) x1 = p.x;
    if (p.y > y1) y1 = p.y;
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function segmentCrossesPolygon(a: Point, b: Point, poly: readonly Point[]): boolean {
  for (let i = 0; i < poly.length; i++) {
    const c = poly[i];
    const d = poly[(i + 1) % poly.length];
    if (distanceBetweenSegments(a, b, c, d) === 0) return true;
  }
  return false;
}

/** True when any point of the stroke lies inside `poly` or any stroke segment crosses an edge. */
export function strokeInsidePolygon(ink: InkObject, poly: readonly Point[]): boolean {
  if (poly.length < 3 || ink.pts.length < 3) return false;
  const polyBox = polygonBounds(poly);
  if (!polyBox || !overlaps(inkBounds(ink), polyBox)) return false;

  const sx = ink.of[0] > 0 ? ink.w / ink.of[0] : null;
  const sy = ink.of[1] > 0 ? ink.h / ink.of[1] : null;
  const ex = sx ?? sy ?? 1;
  const ey = sy ?? sx ?? 1;

  const { pts } = ink;
  let prev: Point = { x: ink.x + pts[0] * ex, y: ink.y + pts[1] * ey };
  if (pointInPolygon(prev, poly)) return true;

  for (let i = 3; i < pts.length; i += 3) {
    const curr: Point = { x: ink.x + pts[i] * ex, y: ink.y + pts[i + 1] * ey };
    if (pointInPolygon(curr, poly) || segmentCrossesPolygon(prev, curr, poly)) return true;
    prev = curr;
  }
  return false;
}

/** True when a shape intersects or lies inside the lasso polygon. */
export function shapeInsidePolygon(shape: ShapeObject, poly: readonly Point[]): boolean {
  if (poly.length < 3) return false;
  const polyBox = polygonBounds(poly);
  if (!polyBox || !overlaps(shape, polyBox)) return false;

  if (shape.kind === 'line' || shape.kind === 'arrow') {
    const a = endOf(shape, 'a');
    const b = endOf(shape, 'b');
    const mid: Point = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    return (
      pointInPolygon(a, poly) ||
      pointInPolygon(b, poly) ||
      pointInPolygon(mid, poly) ||
      segmentCrossesPolygon(a, b, poly)
    );
  }

  const probes: Point[] = [
    { x: shape.x + shape.w / 2, y: shape.y + shape.h / 2 },
    { x: shape.x, y: shape.y },
    { x: shape.x + shape.w, y: shape.y },
    { x: shape.x + shape.w, y: shape.y + shape.h },
    { x: shape.x, y: shape.y + shape.h }
  ];
  if (probes.some((p) => pointInPolygon(p, poly))) return true;
  return poly.some((v) => contains(shape, v));
}

/** Queries the spatial index and collects z-ordered ink and shape targets inside `poly`. */
export function collectLassoTargets(
  board: BoardStore,
  poly: readonly Point[]
): { ids: string[]; objects: LassoTarget[]; bounds: Box | null } {
  const polyBox = polygonBounds(poly);
  if (!polyBox || poly.length < 3) return { ids: [], objects: [], bounds: null };

  const candidates = [...board.spatial.query(polyBox)].sort(
    (a, b) => board.orderIndex(a) - board.orderIndex(b)
  );

  const ids: string[] = [];
  const objects: LassoTarget[] = [];
  const boxes: Box[] = [];

  for (const id of candidates) {
    const obj = board.objects.get(id);
    if (!obj) continue;
    if (obj.type === 'ink' && strokeInsidePolygon(obj, poly)) {
      ids.push(id);
      objects.push(obj);
      boxes.push(inkBounds(obj));
    } else if (obj.type === 'shape' && shapeInsidePolygon(obj, poly)) {
      ids.push(id);
      objects.push(obj);
      boxes.push({ x: obj.x, y: obj.y, w: obj.w, h: obj.h });
    }
  }

  return { ids, objects, bounds: boundsOf(boxes) };
}
