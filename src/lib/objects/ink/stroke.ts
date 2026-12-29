import { getStroke } from 'perfect-freehand';
import { distanceBetweenSegments, distanceToSegment } from '../../board/geometry';
import type { Box, InkObject, Point } from '../../board/types';

/**
 * The points of a stroke are final: whatever smoothing or made-up pressure it needed was worked
 * out while it was drawn (see `InkBuilder`), so it looks the same wherever it is painted.
 */
type Points = readonly number[];

/** How much of a pen's width depends on pressure. */
const THINNING = 0.55;

const penPaths = new WeakMap<Points, { size: number; path: Path2D }>();
const spines = new WeakMap<Points, Path2D>();
const roughSpines = new WeakMap<Points, Path2D>();
const overviewSpines = new WeakMap<Points, Path2D>();

/** The outline of a pen stroke, to be filled. */
export function penOutline(pts: Points, size: number, done = true): number[][] {
  const input: [number, number, number][] = [];
  for (let i = 0; i < pts.length; i += 3) input.push([pts[i], pts[i + 1], pts[i + 2]]);
  return getStroke(input, {
    size,
    // Keep thin strokes crisp and consistent rather than collapsing into beads on iPad.
    thinning: size <= 2.5 ? 0.35 : THINNING,
    smoothing: 0.6,
    streamline: 0.22,
    simulatePressure: false,
    last: done
  });
}

export function outlinePath(outline: readonly number[][]): Path2D {
  const path = new Path2D();
  const n = outline.length;
  if (n < 3) return path;
  const middle = (a: number[], b: number[]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as const;
  const start = middle(outline[n - 1], outline[0]);
  path.moveTo(start[0], start[1]);
  for (let i = 0; i < n; i++) {
    const to = middle(outline[i], outline[(i + 1) % n]);
    path.quadraticCurveTo(outline[i][0], outline[i][1], to[0], to[1]);
  }
  path.closePath();
  return path;
}

/** A smooth line through the middle of a stroke. `every` leaves points out, for small sizes. */
export function spinePath(pts: Points, every = 1): Path2D {
  const path = new Path2D();
  const n = pts.length / 3;
  if (n === 0) return path;
  path.moveTo(pts[0], pts[1]);
  if (n === 1) {
    path.lineTo(pts[0] + 0.01, pts[1]);
    return path;
  }
  let x = pts[0];
  let y = pts[1];
  for (let i = every; i < n - 1; i += every) {
    const nx = pts[i * 3];
    const ny = pts[i * 3 + 1];
    path.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
    x = nx;
    y = ny;
  }
  path.quadraticCurveTo(x, y, pts[n * 3 - 3], pts[n * 3 - 2]);
  return path;
}

function penPathOf(ink: InkObject): Path2D {
  const known = penPaths.get(ink.pts);
  if (known && known.size === ink.size) return known.path;
  const path = outlinePath(penOutline(ink.pts, ink.size));
  penPaths.set(ink.pts, { size: ink.size, path });
  return path;
}

function spineOf(ink: InkObject, rough: boolean): Path2D {
  const cache = rough ? roughSpines : spines;
  let path = cache.get(ink.pts);
  if (!path) {
    // Preserve full stroke fidelity when zoomed out so dense scribbles never morph shape.
    const count = ink.pts.length / 3;
    const every = rough && count > 1200 ? 2 : 1;
    path = spinePath(ink.pts, every);
    cache.set(ink.pts, path);
  }
  return path;
}

function overviewSpineOf(ink: InkObject): Path2D {
  let path = overviewSpines.get(ink.pts);
  if (!path) {
    const { pts } = ink;
    const count = pts.length / 3;
    if (count <= 12) {
      path = spineOf(ink, false);
    } else {
      path = new Path2D();
      let lx = pts[0];
      let ly = pts[1];
      path.moveTo(lx, ly);
      const minStepSq = 2.5 * 2.5;
      for (let i = 1; i < count - 1; i++) {
        const nx = pts[i * 3];
        const ny = pts[i * 3 + 1];
        const dx = nx - lx;
        const dy = ny - ly;
        if (dx * dx + dy * dy >= minStepSq) {
          path.lineTo(nx, ny);
          lx = nx;
          ly = ny;
        }
      }
      path.lineTo(pts[(count - 1) * 3], pts[(count - 1) * 3 + 1]);
    }
    overviewSpines.set(ink.pts, path);
  }
  return path;
}

/** How much larger than drawn the stroke is now, in each direction. */
function stretchOf(ink: InkObject): [x: number, y: number] {
  const x = ink.of[0] > 0 ? ink.w / ink.of[0] : null;
  const y = ink.of[1] > 0 ? ink.h / ink.of[1] : null;
  // a perfectly straight stroke has no height to compare
  return [x ?? y ?? 1, y ?? x ?? 1];
}

/** How strongly the marker covers what it goes over. */
const MARKER_ALPHA = 0.4;

/**
 * Paints a stroke on a canvas whose pixels are `scale` to a board unit and whose top-left corner
 * is at `origin` on the board.
 */
export function paintInk(
  ctx: CanvasRenderingContext2D,
  ink: InkObject,
  color: string,
  scale: number,
  origin: Point
): void {
  const stretch = stretchOf(ink);
  const sx = stretch[0] * scale;
  const sy = stretch[1] * scale;
  ctx.setTransform(sx, 0, 0, sy, (ink.x - origin.x) * scale, (ink.y - origin.y) * scale);
  if (ink.pen === 'marker') {
    ctx.globalAlpha = MARKER_ALPHA;
    ctx.strokeStyle = color;
    ctx.lineWidth = ink.size;
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'round';
    ctx.stroke(spineOf(ink, ink.size * sx < 6));
    ctx.globalAlpha = 1;
    return;
  }
  const width = ink.size * Math.min(sx, sy);
  if (width < 0.9) {
    // At extreme zoom-out where the whole stroke is sub-pixel, a single pixel rect beats Path2D.
    if (Math.max(ink.w * sx, ink.h * sy) < 1.25) {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, Math.max(1 / sx, ink.w), Math.max(1 / sy, ink.h));
      return;
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(ink.size * 0.85, 0.7 / Math.min(sx, sy));
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke(overviewSpineOf(ink));
    return;
  }
  ctx.fillStyle = color;
  ctx.fill(penPathOf(ink));
}

/** Room a stroke needs around its box: its points are inside it, its width is not. */
export const inkMargin = (ink: InkObject): number =>
  (ink.size * Math.max(...stretchOf(ink))) / 2 + 1;

export function inkBounds(ink: InkObject): Box {
  const m = inkMargin(ink);
  return { x: ink.x - m, y: ink.y - m, w: ink.w + 2 * m, h: ink.h + 2 * m };
}

/** Calls `visit` with the ends of every piece of a stroke, in board units, until it says true. */
function some(ink: InkObject, visit: (a: Point, b: Point) => boolean): boolean {
  const [sx, sy] = stretchOf(ink);
  const { pts } = ink;
  let a = { x: ink.x + pts[0] * sx, y: ink.y + pts[1] * sy };
  if (pts.length <= 3) return visit(a, a);
  for (let i = 3; i < pts.length; i += 3) {
    const b = { x: ink.x + pts[i] * sx, y: ink.y + pts[i + 1] * sy };
    if (visit(a, b)) return true;
    a = b;
  }
  return false;
}

/** Whether `p` is on the stroke, or closer to it than `slack`. */
export function inkNear(ink: InkObject, p: Point, slack: number): boolean {
  const reach = slack + inkMargin(ink) - 1;
  if (p.x < ink.x - reach || p.x > ink.x + ink.w + reach) return false;
  if (p.y < ink.y - reach || p.y > ink.y + ink.h + reach) return false;
  return some(ink, (a, b) => distanceToSegment(p, a, b) <= reach);
}

/** Whether something round of radius `reach` that moves from `p` to `q` touches the stroke. */
export function inkTouched(ink: InkObject, p: Point, q: Point, reach: number): boolean {
  const r = reach + inkMargin(ink) - 1;
  if (Math.max(p.x, q.x) < ink.x - r || Math.min(p.x, q.x) > ink.x + ink.w + r) return false;
  if (Math.max(p.y, q.y) < ink.y - r || Math.min(p.y, q.y) > ink.y + ink.h + r) return false;
  return some(ink, (a, b) => distanceBetweenSegments(p, q, a, b) <= r);
}

/** Whether any part of the stroke is within the box. */
export function inkWithin(ink: InkObject, box: Box): boolean {
  if (ink.x > box.x + box.w || ink.x + ink.w < box.x) return false;
  if (ink.y > box.y + box.h || ink.y + ink.h < box.y) return false;
  const corners: Point[] = [
    { x: box.x, y: box.y },
    { x: box.x + box.w, y: box.y },
    { x: box.x + box.w, y: box.y + box.h },
    { x: box.x, y: box.y + box.h }
  ];
  return some(
    ink,
    (a, b) =>
      (a.x >= box.x && a.x <= box.x + box.w && a.y >= box.y && a.y <= box.y + box.h) ||
      corners.some((c, i) => distanceBetweenSegments(a, b, c, corners[(i + 1) % 4]) === 0)
  );
}
