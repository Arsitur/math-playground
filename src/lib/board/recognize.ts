import type { Point } from './types';

/**
 * What a stroke was meant to be, when that is clear. Everything comes back as the points of a
 * clean stroke, so the result stays ink: same pen, same colour, and the eraser still works.
 */
export interface Clean {
  shape: 'line' | 'circle' | 'ellipse' | 'rectangle' | 'triangle';
  points: Point[];
}

/** Lines and boxes that are nearly level or upright become exactly so (radians). */
const LEVEL = 0.09;

export function recognize(raw: readonly Point[]): Clean | null {
  const path = spread(raw, 96);
  if (path.length < 8) return null;
  const long = lengthOf(path);
  if (long < 24) return null;

  const line = asLine(path, long);
  if (line) return line;

  // the rest are closed shapes: the end has to come back to the start
  const box = extent(path);
  const size = Math.hypot(box.w, box.h);
  const gap = dist(path[0], path[path.length - 1]);
  if (gap > Math.max(0.22 * size, 12) || Math.min(box.w, box.h) < 0.08 * size) return null;

  const round = asEllipse(path);
  const corners = cornersOf(path, size);
  const flat = asPolygon(path, corners, size);
  if (round && flat) return round.error < flat.error ? round.clean : flat.clean;
  return round?.clean ?? flat?.clean ?? null;
}

function asLine(path: readonly Point[], long: number): Clean | null {
  const a = path[0];
  const b = path[path.length - 1];
  const straight = dist(a, b);
  if (straight < 0.92 * long) return null;
  const off = Math.max(...path.map((p) => distanceToLine(p, a, b)));
  if (off > Math.max(0.045 * straight, 2.5)) return null;
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  const level = nearestQuarter(angle);
  if (Math.abs(angle - level) < LEVEL) {
    // turns around its middle, so that neither end jumps far
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const dx = (Math.cos(level) * straight) / 2;
    const dy = (Math.sin(level) * straight) / 2;
    return { shape: 'line', points: straightTo([{ x: mx - dx, y: my - dy }, { x: mx + dx, y: my + dy }]) };
  }
  return { shape: 'line', points: straightTo([a, b]) };
}

function asEllipse(path: readonly Point[]): { clean: Clean; error: number } | null {
  const fit = ellipseThrough(path);
  if (!fit) return null;
  let { rx, ry, turn } = fit;
  const { c } = fit;
  let error = 0;
  let worst = 0;
  for (const p of path) {
    const q = turned(p, c, -turn);
    const off = Math.abs(Math.hypot((q.x - c.x) / rx, (q.y - c.y) / ry) - 1);
    error += off / path.length;
    worst = Math.max(worst, off);
  }
  if (error > 0.075 || worst > 0.3 || sweepOf(path, c) < 5.4) return null;

  const circle = Math.min(rx, ry) / Math.max(rx, ry) > 0.86;
  if (circle) {
    rx = ry = (rx + ry) / 2;
    turn = 0;
  } else {
    const level = nearestQuarter(turn);
    if (Math.abs(turn - level) < LEVEL * 1.8) turn = level;
  }
  const points: Point[] = [];
  const start = Math.atan2(
    (turned(path[0], c, -turn).y - c.y) / ry,
    (turned(path[0], c, -turn).x - c.x) / rx
  );
  const steps = 72;
  for (let i = 0; i <= steps; i++) {
    const t = start + (i / steps) * Math.PI * 2;
    points.push(turned({ x: c.x + rx * Math.cos(t), y: c.y + ry * Math.sin(t) }, c, turn));
  }
  return { clean: { shape: circle ? 'circle' : 'ellipse', points }, error };
}

function asPolygon(
  path: readonly Point[],
  corners: readonly Point[],
  size: number
): { clean: Clean; error: number } | null {
  if (corners.length !== 3 && corners.length !== 4) return null;
  let error = 0;
  let worst = 0;
  for (const p of path) {
    const off = Math.min(...corners.map((c, i) => toSide(p, c, corners[(i + 1) % corners.length])));
    error += off / path.length;
    worst = Math.max(worst, off);
  }
  if (error > 0.022 * size || worst > 0.09 * size) return null;
  // comparable with the error of an ellipse, which is relative to its radius
  const score = (error / size) * 2.6;
  if (corners.length === 3) {
    const points = straightTo([...levelled(corners), levelled(corners)[0]]);
    return { clean: { shape: 'triangle', points }, error: score };
  }
  const box = squared(corners);
  if (!box) return null;
  return { clean: { shape: 'rectangle', points: straightTo([...box, box[0]]) }, error: score };
}

/** Four corners as a true rectangle, or null when they are too far from one. */
function squared(corners: readonly Point[]): Point[] | null {
  const [a, b, c, d] = corners;
  for (let i = 0; i < 4; i++) {
    const [p, q, r] = [corners[i], corners[(i + 1) % 4], corners[(i + 2) % 4]];
    const turn = Math.abs(angleBetween(p, q, r) - Math.PI / 2);
    if (turn > 0.32) return null;
  }
  const middle = { x: (a.x + b.x + c.x + d.x) / 4, y: (a.y + b.y + c.y + d.y) / 4 };
  // the direction of all four sides together, longer ones counting more
  let sin = 0;
  let cos = 0;
  corners.forEach((p, i) => {
    const q = corners[(i + 1) % 4];
    const angle = 4 * Math.atan2(q.y - p.y, q.x - p.x);
    const weight = dist(p, q);
    sin += Math.sin(angle) * weight;
    cos += Math.cos(angle) * weight;
  });
  let turn = Math.atan2(sin, cos) / 4;
  if (Math.abs(turn) < LEVEL * 1.4) turn = 0;
  const flat = corners.map((p) => turned(p, middle, -turn));
  const w = flat.reduce((s, p) => s + Math.abs(p.x - middle.x), 0) / 4;
  const h = flat.reduce((s, p) => s + Math.abs(p.y - middle.y), 0) / 4;
  const [rw, rh] = Math.min(w, h) / Math.max(w, h) > 0.93 ? [(w + h) / 2, (w + h) / 2] : [w, h];
  return flat.map((p) =>
    turned(
      {
        x: middle.x + (p.x < middle.x ? -rw : rw),
        y: middle.y + (p.y < middle.y ? -rh : rh)
      },
      middle,
      turn
    )
  );
}

/** Makes sides that are nearly level or upright exactly so. */
function levelled(corners: readonly Point[]): Point[] {
  const points = corners.map((p) => ({ ...p }));
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length];
    const angle = Math.atan2(q.y - p.y, q.x - p.x);
    const level = nearestQuarter(angle);
    if (Math.abs(angle - level) > LEVEL * 1.6) return;
    if (Math.abs(Math.sin(level)) < 0.5) p.y = q.y = (p.y + q.y) / 2;
    else p.x = q.x = (p.x + q.x) / 2;
  });
  return points;
}

/** The corners of a closed path: where it turns, found by leaving out what is almost straight. */
function cornersOf(path: readonly Point[], size: number): Point[] {
  const n = path.length;
  // start at the point furthest from the middle, which is a corner if there are any
  const c = middleOf(path);
  let first = 0;
  path.forEach((p, i) => {
    if (dist(p, c) > dist(path[first], c)) first = i;
  });
  const round = [...path.slice(first), ...path.slice(0, first), path[first]];
  let kept = simplified(round, 0.07 * size);
  kept = kept.slice(0, -1);
  // corners that are close together are one corner drawn carelessly
  const merged: Point[] = [];
  for (const p of kept) {
    const last = merged[merged.length - 1];
    if (last && dist(last, p) < 0.13 * size) {
      merged[merged.length - 1] = { x: (last.x + p.x) / 2, y: (last.y + p.y) / 2 };
    } else merged.push(p);
  }
  if (merged.length > 3 && dist(merged[0], merged[merged.length - 1]) < 0.13 * size) merged.pop();
  if (n < 12) return [];
  // and a "corner" that hardly turns is part of a side
  return merged.filter((p, i) => {
    const before = merged[(i - 1 + merged.length) % merged.length];
    const after = merged[(i + 1) % merged.length];
    return angleBetween(before, p, after) < 2.7;
  });
}

function simplified(path: readonly Point[], slack: number): Point[] {
  if (path.length <= 2) return [...path];
  const a = path[0];
  const b = path[path.length - 1];
  let far = 0;
  let at = 0;
  for (let i = 1; i < path.length - 1; i++) {
    const d = toSide(path[i], a, b);
    if (d > far) [far, at] = [d, i];
  }
  if (far <= slack) return [a, b];
  return [...simplified(path.slice(0, at + 1), slack).slice(0, -1), ...simplified(path.slice(at), slack)];
}

/** Centre, half axes and direction from how the points are spread around their middle. */
function ellipseThrough(
  path: readonly Point[]
): { c: Point; rx: number; ry: number; turn: number } | null {
  // weighting by how much of the outline each point stands for: the pen slows down in places
  let sum = 0;
  let mx = 0;
  let my = 0;
  const weight = path.map((p, i) => {
    const w = dist(path[Math.max(i - 1, 0)], p) + dist(p, path[Math.min(i + 1, path.length - 1)]);
    sum += w;
    mx += p.x * w;
    my += p.y * w;
    return w;
  });
  if (sum === 0) return null;
  const c = { x: mx / sum, y: my / sum };
  let xx = 0;
  let xy = 0;
  let yy = 0;
  path.forEach((p, i) => {
    xx += ((p.x - c.x) ** 2 * weight[i]) / sum;
    xy += ((p.x - c.x) * (p.y - c.y) * weight[i]) / sum;
    yy += ((p.y - c.y) ** 2 * weight[i]) / sum;
  });
  const turn = 0.5 * Math.atan2(2 * xy, xx - yy);
  // the widest points along each axis say more about the size than the spread does
  const flat = path.map((p) => turned(p, c, -turn));
  const box = extent(flat);
  const rx = box.w / 2;
  const ry = box.h / 2;
  if (Math.min(rx, ry) < 3) return null;
  const middle = turned({ x: box.x + rx, y: box.y + ry }, c, turn);
  return { c: middle, rx, ry, turn };
}

/** How far around `c` a path goes, in radians. */
function sweepOf(path: readonly Point[], c: Point): number {
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    const a = Math.atan2(path[i - 1].y - c.y, path[i - 1].x - c.x);
    const b = Math.atan2(path[i].y - c.y, path[i].x - c.x);
    total += Math.atan2(Math.sin(b - a), Math.cos(b - a));
  }
  return Math.abs(total);
}

/** The same path with points at equal distances. */
function spread(path: readonly Point[], count: number): Point[] {
  const long = lengthOf(path);
  if (long === 0) return [...path];
  const step = long / (count - 1);
  const points = [path[0]];
  let left = step;
  for (let i = 1; i < path.length; i++) {
    let a = path[i - 1];
    const b = path[i];
    let d = dist(a, b);
    while (d >= left && d > 0) {
      const t = left / d;
      a = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      points.push(a);
      d = dist(a, b);
      left = step;
    }
    left -= d;
  }
  if (points.length < count) points.push(path[path.length - 1]);
  return points;
}

/** Points along straight sides, close together at the corners so that the pen keeps them sharp. */
function straightTo(corners: readonly Point[]): Point[] {
  const points: Point[] = [];
  for (let i = 0; i < corners.length - 1; i++) {
    const a = corners[i];
    const b = corners[i + 1];
    const long = dist(a, b);
    const stops = [0];
    for (const d of [0.4, 1.2, 3]) if (d < long / 2) stops.push(d);
    const inner = Math.floor(long / 14);
    for (let k = 1; k < inner; k++) stops.push((k * long) / inner);
    for (const d of [3, 1.2, 0.4]) if (d < long / 2) stops.push(long - d);
    stops.sort((x, y) => x - y);
    for (const d of stops) {
      const t = long === 0 ? 0 : d / long;
      points.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  points.push(corners[corners.length - 1]);
  return points;
}

const dist = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);
const lengthOf = (path: readonly Point[]): number =>
  path.reduce((sum, p, i) => (i ? sum + dist(path[i - 1], p) : 0), 0);
const middleOf = (path: readonly Point[]): Point => ({
  x: path.reduce((s, p) => s + p.x, 0) / path.length,
  y: path.reduce((s, p) => s + p.y, 0) / path.length
});
const nearestQuarter = (angle: number): number =>
  Math.round(angle / (Math.PI / 2)) * (Math.PI / 2);

function extent(path: readonly Point[]): { x: number; y: number; w: number; h: number } {
  const xs = path.map((p) => p.x);
  const ys = path.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

function turned(p: Point, c: Point, angle: number): Point {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const x = p.x - c.x;
  const y = p.y - c.y;
  return { x: c.x + x * cos - y * sin, y: c.y + x * sin + y * cos };
}

/** The angle at `q` between `p` and `r`: π when it goes straight on. */
function angleBetween(p: Point, q: Point, r: Point): number {
  const a = Math.atan2(p.y - q.y, p.x - q.x);
  const b = Math.atan2(r.y - q.y, r.x - q.x);
  return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
}

function distanceToLine(p: Point, a: Point, b: Point): number {
  const long = dist(a, b);
  if (long === 0) return dist(p, a);
  return Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / long;
}

function toSide(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const long = dx * dx + dy * dy;
  const t = long === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / long));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
