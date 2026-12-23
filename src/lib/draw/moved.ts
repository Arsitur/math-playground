import type { Matrix } from '../math/value';
import type { ViewOf } from '../math/world-types';
import { drawArrow } from './arrows';
import type { Frame } from './frame';
import { toPath2D } from './lines';
import { once, type Brush, type Ctx, type Picture, type Setting } from './picture';
import { path, type Path } from './sample';
import { ticksFor } from './ticks';

type M2 = readonly [a: number, b: number, c: number, d: number];
type Place = [x: number, y: number];
const SAME: M2 = [1, 0, 0, 1];

/** Pixels between two lines of the grid, before it is moved. */
const CELL = 26;
/** More lines than this in one direction are only a grey area. */
const MOST = 90;

/** A matrix, or any other map, as what it does to the grid of the plane. */
export function moved(view: ViewOf<'map'>, setting: Setting): Picture {
  const { frame, names, progress = 1 } = setting;
  return view.m
    ? linear(partOfTheWay(view.steps ?? [view.m], progress), frame, names)
    : bent(view.f, frame, names, progress);
}

/** The first steps are done, and the next is on its way. */
function partOfTheWay(steps: readonly Matrix[], progress: number): M2 {
  const at = Math.min(Math.max(progress, 0), 1) * steps.length;
  let all = SAME;
  steps.forEach(({ d }, k) => {
    const part = Math.min(1, Math.max(0, at - k));
    const step = SAME.map((x, i) => x + (d[i] - x) * part) as unknown as M2;
    all = times(step, all);
  });
  return all;
}

const times = ([a, b, c, d]: M2, [e, f, g, h]: M2): M2 => [
  a * e + b * g,
  a * f + b * h,
  c * e + d * g,
  c * f + d * h
];

function linear(m: M2, frame: Frame, names: Setting['names']): Picture {
  const [a, b, c, d] = m;
  const det = a * d - b * c;
  const at = (x: number, y: number): Place => [frame.x(a * x + b * y), frame.y(c * x + d * y)];
  const grid = once(() => linesOf(m, det, frame, at));
  const [o, i, j] = [at(0, 0), at(1, 0), at(0, 1)];
  return {
    fill(ctx, brush) {
      // the unit square: how much larger it has become is the determinant
      const corner = at(1, 1);
      ctx.globalAlpha = (det < 0 ? 0.16 : 0.24) * brush.opacity;
      ctx.fillStyle = det < 0 ? brush.colors.red : brush.colors.yellow;
      ctx.beginPath();
      ctx.moveTo(...o);
      ctx.lineTo(...i);
      ctx.lineTo(...corner);
      ctx.lineTo(...j);
      ctx.fill();
      ctx.globalAlpha = 1;
    },
    line(ctx, brush) {
      paintGrid(ctx, grid(), brush);
      ctx.globalAlpha = brush.opacity;
      const width = brush.width * 1.25;
      ctx.strokeStyle = ctx.fillStyle = brush.colors.green;
      drawArrow(ctx, o, i, width);
      ctx.strokeStyle = ctx.fillStyle = brush.colors.red;
      drawArrow(ctx, o, j, width);
      ctx.globalAlpha = 1;
    },
    near(x, y) {
      // which point has come here?
      if (Math.abs(det) < 1e-9) return null;
      const [u, v] = [frame.u(x), frame.v(y)];
      return {
        x,
        y,
        off: Infinity,
        says: [[`${names[0]} was`, (d * u - b * v) / det], [`${names[1]} was`, (a * v - c * u) / det]]
      };
    }
  };
}

interface Grid {
  lines: Path2D;
  axes: Path2D;
}

function linesOf([a, b, c, d]: M2, det: number, frame: Frame, at: (x: number, y: number) => Place): Grid {
  const { window: w, kx, ky } = frame;
  const corners: Place[] = [
    [w.x0, w.y0],
    [w.x1, w.y0],
    [w.x1, w.y1],
    [w.x0, w.y1]
  ];
  const size = Math.max(...corners.flat().map(Math.abs));
  // which part of the grid ends up on the picture? When everything is squashed, all of it might
  const before: Place[] =
    Math.abs(det) > 1e-9
      ? corners.map(([x, y]) => [(d * x - b * y) / det, (a * y - c * x) / det])
      : corners.map(([x, y]) => [Math.sign(x) * 4 * size, Math.sign(y) * 4 * size]);
  const [xs, ys] = [before.map((p) => p[0]), before.map((p) => p[1])];
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const step = ticksFor(0, 1, CELL / Math.max(kx, ky)).step || 1;
  const lines: Path[] = [];
  const axes: Path[] = [];
  const across = (from: number, to: number, line: (k: number) => Path) => {
    const wide = step * Math.max(1, Math.ceil((to - from) / step / MOST));
    for (let k = Math.ceil(from / wide); k * wide <= to; k++) (k ? lines : axes).push(line(k * wide));
  };
  across(x0, x1, (x) => [...at(x, y0), ...at(x, y1)]);
  across(y0, y1, (y) => [...at(x0, y), ...at(x1, y)]);
  return { lines: toPath2D(lines), axes: toPath2D(axes) };
}

/** What happens between two lines cannot be guessed here, so they are closer together. */
const BENT_CELL = 11;

/** A map that is not linear: every line of the grid becomes a curve. */
function bent(
  f: (...at: number[]) => readonly number[],
  frame: Frame,
  names: Setting['names'],
  progress: number
): Picture {
  const { window: w, kx, ky } = frame;
  const on = (x: number, y: number): Place => {
    const [u, v] = f(x, y);
    return [x + (u - x) * progress, y + (v - y) * progress];
  };
  const grid = once((): Grid => {
    const lines: Path[] = [];
    const axes: Path[] = [];
    const across = (from: number, to: number, k: number, line: (at: number) => Path[]) => {
      for (const x of ticksFor(from, to, BENT_CELL / k).major) (x ? lines : axes).push(...line(x));
    };
    across(w.x0, w.x1, kx, (x) => path((t) => on(x, t), frame, [w.y0, w.y1]).paths);
    across(w.y0, w.y1, ky, (y) => path((t) => on(t, y), frame, [w.x0, w.x1]).paths);
    return { lines: toPath2D(lines), axes: toPath2D(axes) };
  });
  return {
    line: (ctx, brush) => paintGrid(ctx, grid(), brush),
    near(x, y) {
      const [u, v] = f(frame.u(x), frame.v(y));
      if (!Number.isFinite(u + v)) return null;
      return { x, y, off: Infinity, says: [[`${names[0]} becomes`, u], [`${names[1]} becomes`, v]] };
    }
  };
}

function paintGrid(ctx: Ctx, { lines, axes }: Grid, b: Brush): void {
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'round';
  ctx.globalAlpha = 0.62 * b.opacity;
  ctx.strokeStyle = b.color;
  ctx.lineWidth = Math.max(1, b.width * 0.55);
  ctx.stroke(lines);
  ctx.globalAlpha = 0.9 * b.opacity;
  ctx.strokeStyle = b.colors.ink;
  ctx.lineWidth = Math.max(1.25, b.width * 0.7);
  ctx.stroke(axes);
  ctx.globalAlpha = 1;
}
