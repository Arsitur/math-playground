import { fade, on, speedRamp } from '../../draw/colors';
import type { Ctx } from '../../draw/picture';
import { paintText } from '../../draw/shapes';
import type { Ticks } from '../../draw/ticks';
import type { Colors } from '../../theme/theme.svelte';
import { AIR, type Axis, type Strip } from './layout';

/** Everything that is painted on number lines. Words over the lines are not: those are typeset. */

const NUMBER = 13;
export const DOT = 5.5;
const STEP = 5;
/** How far the end of a step reaches up and down. */
const END = 6.5;

type Spot = readonly [x: number, y: number];

/** A line without numbers. */
export function paintLine(ctx: Ctx, { left, right }: Strip, y: number, colors: Colors): void {
  ctx.strokeStyle = colors.ink;
  ctx.globalAlpha = 0.72;
  ctx.lineWidth = 1.5;
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.moveTo(left - AIR, y);
  ctx.lineTo(right + AIR, y);
  ctx.stroke();
  ctx.globalAlpha = 1;
}

/** Marks on a line, and round numbers under it. */
export function paintNumbers(ctx: Ctx, axis: Axis, ticks: Ticks, y: number, colors: Colors): void {
  const notch = (at: readonly number[], half: number, alpha: number) => {
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    for (const u of at) {
      const x = axis.x(u);
      if (!axis.has(x)) continue;
      ctx.moveTo(x, y - half);
      ctx.lineTo(x, y + half);
    }
    ctx.stroke();
  };
  ctx.strokeStyle = colors.ink;
  ctx.lineWidth = 1;
  notch(ticks.minor, 2, 0.4);
  ctx.lineWidth = 1.5;
  notch(ticks.major, 4, 0.72);
  ctx.globalAlpha = 1;
  const muted = { colors, color: colors.muted };
  for (const u of ticks.major) {
    if (axis.has(axis.x(u))) paintText(ctx, ticks.write(u), axis.x(u), y + 15, muted, { size: NUMBER });
  }
}

/** From a place on one line to a place on another: straight down from the one, straight into the other. */
export function curve(path: Path2D, [x0, y0]: Spot, [x1, y1]: Spot): void {
  const bend = (y1 - y0) * 0.48;
  path.bezierCurveTo(x0, y0 + bend, x1, y1 - bend, x1, y1);
}

/** Where such a curve is after a part of its way. */
export function along([x0, y0]: Spot, [x1, y1]: Spot, part: number): Spot {
  const bend = (y1 - y0) * 0.48;
  const q = 1 - part;
  const at = (a: number, b: number, c: number, d: number) =>
    q * q * q * a + 3 * q * q * part * b + 3 * q * part * part * c + part * part * part * d;
  return [at(x0, x0, x1, x1), at(y0, y0 + bend, y1 - bend, y1)];
}

/** What becomes of a step on its way from one line to the next. */
export function paintWay(
  ctx: Ctx,
  from: { a: number; b: number | null; y: number },
  to: { a: number; b: number | null; y: number },
  color: string
): void {
  const [start, end] = [
    [from.a, from.y],
    [to.a, to.y]
  ] as const;
  if (!Number.isFinite(from.a + to.a)) return;
  ctx.lineCap = 'butt';
  ctx.strokeStyle = color;
  if (from.b !== null && to.b !== null && Number.isFinite(from.b + to.b)) {
    const band = new Path2D();
    band.moveTo(...start);
    curve(band, start, end);
    band.lineTo(to.b, to.y);
    curve(band, [to.b, to.y], [from.b, from.y]);
    band.closePath();
    ctx.fillStyle = fade(color, 0.14);
    ctx.fill(band);
    const second = new Path2D();
    second.moveTo(from.b, from.y);
    curve(second, [from.b, from.y], [to.b, to.y]);
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 1.25;
    ctx.stroke(second);
  }
  const first = new Path2D();
  first.moveTo(...start);
  curve(first, start, end);
  ctx.globalAlpha = 0.9;
  ctx.lineWidth = 1.75;
  ctx.stroke(first);
  ctx.globalAlpha = 1;
}

/** The step itself: a short thick piece of the line, with an end that can be told from its start. */
export function paintStep(ctx: Ctx, a: number, b: number, y: number, color: string, colors: Colors): void {
  if (!Number.isFinite(a + b)) return;
  ctx.fillStyle = ctx.strokeStyle = color;
  ctx.fillRect(Math.min(a, b), y - STEP / 2, Math.abs(b - a), STEP);
  // so close to its start, the end would only be a spot on it
  if (Math.abs(b - a) < DOT) return;
  ctx.fillStyle = colors.paper;
  ctx.fillRect(b - 2.25, y - END - 1, 4.5, 2 * END + 2);
  ctx.fillStyle = color;
  ctx.fillRect(b - 1.25, y - END, 2.5, 2 * END);
}

export function paintDot(ctx: Ctx, x: number, y: number, color: string, colors: Colors, r = DOT): void {
  if (!Number.isFinite(x)) return;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 2 * Math.PI);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = r > 4 ? 2 : 1;
  ctx.strokeStyle = colors.paper;
  ctx.stroke();
}

/** The point is beyond the end of its line: which way it went. */
export function paintAway(ctx: Ctx, axis: Axis, x: number, y: number, color: string): void {
  const [end, way] = x < axis.left ? [axis.left - AIR, -1] : [axis.right + AIR, 1];
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(end, y);
  ctx.lineTo(end - way * 9, y - 5);
  ctx.lineTo(end - way * 9, y + 5);
  ctx.closePath();
  ctx.fill();
}

/** Many points on their way. */
export interface Crowd {
  /** Where each of them is on each line, in board units. */
  xs: readonly (readonly number[])[];
  /** Which line each line follows from. */
  from: readonly number[];
  ys: readonly number[];
  /** How far they have come: 1.5 is halfway from the second line to the third. */
  at: number;
  /** The one that is pointed at. */
  chosen: number | null;
}

export function paintCrowd(ctx: Ctx, { xs, from, ys, at, chosen }: Crowd, colors: Colors): void {
  const ramp = speedRamp(colors);
  const n = xs[0]?.length ?? 0;
  const color = (j: number) => on(ramp, n > 1 ? j / (n - 1) : 0);
  const dense = xs[0] && n > 1 ? Math.abs(xs[0][n - 1] - xs[0][0]) / (n - 1) : Infinity;
  const r = Math.min(3.6, Math.max(1.8, dense * 0.3));
  const width = Math.min(1.25, Math.max(0.6, dense * 0.12));
  const dim = chosen === null ? 1 : 0.3;
  for (let i = 1; i < ys.length; i++) {
    const part = Math.min(1, Math.max(0, at - (i - 1)));
    if (part === 0) break;
    const up = from[i];
    for (let j = 0; j < n; j++) {
      const [a, b] = [xs[up][j], xs[i][j]];
      if (!Number.isFinite(a + b)) continue;
      const way = new Path2D();
      const start = [a, ys[up]] as const;
      way.moveTo(...start);
      if (part === 1) curve(way, start, [b, ys[i]]);
      else {
        for (let k = 1; k <= 12; k++) way.lineTo(...along(start, [b, ys[i]], (part * k) / 12));
      }
      ctx.strokeStyle = color(j);
      ctx.globalAlpha = j === chosen ? 1 : 0.55 * dim;
      ctx.lineWidth = j === chosen ? 2 : width;
      ctx.stroke(way);
      if (part < 1) {
        ctx.globalAlpha = 1;
        const [x, y] = along(start, [b, ys[i]], part);
        paintDot(ctx, x, y, color(j), colors, r);
      }
    }
  }
  ctx.globalAlpha = 1;
  for (let i = 0; i < ys.length && i <= at; i++) {
    for (let j = 0; j < n; j++) {
      ctx.globalAlpha = j === chosen ? 1 : 0.35 + 0.65 * dim;
      paintDot(ctx, xs[i][j], ys[i], color(j), colors, j === chosen ? 5 : r);
    }
  }
  ctx.globalAlpha = 1;
}
