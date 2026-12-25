import type { ViewOf } from '../math/world-types';
import { region } from './contour';
import type { Frame } from './frame';
import { spotsAt, spotsFor } from './labels';
import { once, type Brush, type Ctx, type Near, type Picture, type Setting } from './picture';
import { graph, path, type Path, type Traced } from './sample';
import { ticksFor } from './ticks';

export function curve({ f, along, name }: ViewOf<'curve'>, setting: Setting): Picture {
  const { frame, as } = setting;
  const traced = graph(f, frame, along, roundPlaces(frame, along));
  const line = once(() => toPath2D(traced.paths));
  const area = once(() => toPath2D(traced.paths.map((p) => toAxis(p, frame, along))));
  const other = setting.name ?? setting.names[along === 'x' ? 1 : 0];
  return {
    ...(as === 'fill' && {
      fill: (ctx, b) => fillSides(ctx, area(), frame, along, b),
      covers: under(f, frame, along)
    }),
    line(ctx, b) {
      stroke(ctx, line(), b);
      drawHoles(ctx, traced.holes, b);
    },
    near(x, y) {
      // a place that the line goes through, not one in between: what the function is there is known
      const spot = nearest(traced, x, y, true);
      if (!spot) return null;
      const { at, t } = spot;
      return { ...at, says: [[name, t], [other, along === 'x' ? frame.v(at.y) : frame.u(at.x)]] };
    },
    ...(along === 'x' && { over: f }),
    spots: spotsFor(traced.paths, frame),
    paths: traced.paths
  };
}

/** What an integral adds up. */
export function area({ f, along, from, to }: ViewOf<'area'>, { frame }: Setting): Picture {
  const { window: w } = frame;
  const [start, end] = along === 'x' ? [w.x0, w.x1] : [w.y0, w.y1];
  const [low, high] = [Math.max(Math.min(from, to), start), Math.min(Math.max(from, to), end)];
  if (!(high > low)) return {};
  const inside = (u: number) => (u >= low && u <= high ? f(u) : NaN);
  const { paths } = graph(inside, frame, along, [low, high]);
  const shape = once(() => toPath2D(paths.map((p) => toAxis(p, frame, along))));
  return {
    fill(ctx, b) {
      fillSides(ctx, shape(), frame, along, b);
    },
    covers: under(inside, frame, along)
  };
}

/** Whether a place is between the axis and the values of `f`. */
const under = (f: (u: number) => number, frame: Frame, along: 'x' | 'y') => (x: number, y: number) => {
  const [u, v] = [frame.u(x), frame.v(y)];
  const [input, height] = along === 'x' ? [u, v] : [v, u];
  const value = f(input);
  return height > 0 ? height < value : height > value;
};

export function trace({ f, domain, name }: ViewOf<'trace'>, { frame, names }: Setting): Picture {
  const traced = path(f, frame, domain);
  const line = once(() => toPath2D(traced.paths));
  return {
    line: (ctx, b) => stroke(ctx, line(), b),
    near(x, y) {
      const spot = nearest(traced, x, y);
      if (!spot) return null;
      const [u, v] = f(spot.t);
      return { ...spot.at, says: [[name, spot.t], [names[0], u], [names[1], v]] };
    },
    spots: spotsFor(traced.paths, frame),
    paths: traced.paths
  };
}

export function implicit({ f, op, size }: ViewOf<'implicit'>, { frame, names }: Setting): Picture {
  const { edge, points, inside } = region(f, op, frame, size);
  const line = once(() => toPath2D(edge));
  const shape = once(() => toPath2D(inside, true));
  const isStrict = op === '<' || op === '>';
  return {
    ...(inside.length && {
      fill(ctx: Ctx, b: Brush) {
        ctx.globalAlpha = 0.16 * b.opacity;
        ctx.fillStyle = b.color;
        ctx.fill(shape());
        ctx.globalAlpha = 1;
      }
    }),
    // the edge of a strict inequality does not belong to it, and neither does a single point
    line(ctx, b) {
      stroke(ctx, line(), b, isStrict ? [2.4 * b.width, 2.6 * b.width] : []);
      if (isStrict) drawHoles(ctx, points, b);
      else for (let k = 0; k < points.length; k += 2) dot(ctx, points[k], points[k + 1], 1.7 * b.width, b);
    },
    near(x, y) {
      const spot = nearest({ paths: [...edge, ...pairs(points)] }, x, y);
      if (!spot) return null;
      const { at } = spot;
      return { ...at, says: [[names[0], frame.u(at.x)], [names[1], frame.v(at.y)]] };
    },
    spots: edge.length || !points.length ? spotsFor(edge, frame) : spotsAt(points[0], points[1]),
    paths: edge.length ? edge : pairs(points)
  };
}

const pairs = (all: Path): Path[] => Array.from({ length: all.length / 2 }, (_, k) => all.slice(2 * k, 2 * k + 2));

/** Round numbers on the axis of the input. A gap in a function is nearly always at one of them. */
function roundPlaces(frame: Frame, along: 'x' | 'y'): number[] {
  const { window: w, kx, ky, rough } = frame;
  const [from, to, k] = along === 'x' ? [w.x0, w.x1, kx] : [w.y0, w.y1, ky];
  const { major, minor } = ticksFor(from, to, (40 * rough) / k);
  return [...major, ...minor];
}

// ---------------------------------------------------------------- painting

export function toPath2D(paths: readonly Path[], closed = false): Path2D {
  const all = new Path2D();
  for (const p of paths) {
    all.moveTo(p[0], p[1]);
    // nothing is drawn for a line without a length, not even its round ends
    if (p.length === 2) all.lineTo(p[0] + 0.01, p[1]);
    for (let k = 2; k < p.length; k += 2) all.lineTo(p[k], p[k + 1]);
    if (closed) all.closePath();
  }
  return all;
}

export function stroke(ctx: Ctx, line: Path2D, b: Brush, dash: number[] = []): void {
  ctx.globalAlpha = b.opacity;
  ctx.strokeStyle = b.color;
  ctx.lineWidth = b.width;
  ctx.lineCap = dash.length ? 'butt' : 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash(dash);
  ctx.stroke(line);
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
}

export function dot(ctx: Ctx, x: number, y: number, size: number, b: Brush): void {
  ctx.globalAlpha = b.opacity;
  ctx.fillStyle = b.color;
  ctx.beginPath();
  ctx.arc(x, y, size, 0, 2 * Math.PI);
  ctx.fill();
  ctx.globalAlpha = 1;
}

/** Closed along the axis of the input. */
function toAxis(line: Path, frame: Frame, along: 'x' | 'y'): Path {
  const [x, y] = [frame.x(0), frame.y(0)];
  const [first, last] = [line.slice(0, 2), line.slice(-2)];
  return along === 'x'
    ? [first[0], y, ...line, last[0], y]
    : [x, first[1], ...line, x, last[1]];
}

/** How strong an area is where it counts, and where it counts as negative. */
export const ABOVE = 0.34;
export const BELOW = 0.15;

/** What lies below the axis counts as negative, so it is drawn lighter. */
function fillSides(ctx: Ctx, shape: Path2D, frame: Frame, along: 'x' | 'y', b: Brush): void {
  const { w, h } = frame;
  const [x, y] = [frame.x(0), frame.y(0)];
  const side = (left: number, top: number, right: number, bottom: number, alpha: number) => {
    if (!(right > left && bottom > top)) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top, right - left, bottom - top);
    ctx.clip();
    ctx.globalAlpha = alpha * b.opacity;
    ctx.fillStyle = b.color;
    ctx.fill(shape);
    ctx.restore();
  };
  if (along === 'x') {
    side(0, 0, w, Math.min(y, h), ABOVE);
    side(0, Math.max(y, 0), w, h, BELOW);
  } else {
    side(Math.max(x, 0), 0, w, h, ABOVE);
    side(0, 0, Math.min(x, w), h, BELOW);
  }
}

/** Where a value is missing: a ring with the paper showing through. */
function drawHoles(ctx: Ctx, holes: readonly number[], b: Brush): void {
  ctx.globalAlpha = b.opacity;
  ctx.lineWidth = Math.max(1.25, b.width * 0.7);
  ctx.strokeStyle = b.color;
  ctx.fillStyle = b.colors.paper;
  for (let k = 0; k < holes.length; k += 2) {
    ctx.beginPath();
    ctx.arc(holes[k], holes[k + 1], b.width * 1.5, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

// ---------------------------------------------------------------- finding places

/**
 * The place on some lines that is closest to a point, and the input it belongs to. With `isKnown`
 * only the places count that the lines were made from.
 */
export function nearest(
  { paths, times }: Pick<Traced, 'paths'> & Partial<Traced>,
  x: number,
  y: number,
  isKnown = false
): { at: Omit<Near, 'says'>; t: number } | null {
  let best: { at: Omit<Near, 'says'>; t: number } | null = null;
  let closest = Infinity;
  paths.forEach((p, i) => {
    for (let k = 0; k + 1 < p.length; k += 2) {
      const [ax, ay] = [p[k], p[k + 1]];
      const isLast = k + 3 >= p.length;
      const [bx, by] = isLast ? [ax, ay] : [p[k + 2], p[k + 3]];
      const long = (bx - ax) ** 2 + (by - ay) ** 2;
      const along = long ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / long)) : 0;
      const part = isKnown ? Math.round(along) : along;
      const [px, py] = [ax + (bx - ax) * part, ay + (by - ay) * part];
      const off = Math.hypot(x - px, y - py);
      if (off >= closest) continue;
      closest = off;
      const from = times?.[i][k / 2] ?? NaN;
      const to = isLast ? from : (times?.[i][k / 2 + 1] ?? NaN);
      best = { at: { x: px, y: py, off }, t: from + (to - from) * part };
    }
  });
  return best;
}
