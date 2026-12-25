import type { ViewOf } from '../math/world-types';
import { heatBytes, heatOf, on, scaleFor } from './colors';
import type { Frame } from './frame';
import { stroke, toPath2D } from './lines';
import { once, type Brush, type Ctx, type Near, type Picture, type Setting } from './picture';
import type { Path } from './sample';

/** Pieces narrower than this many pixels run together, with nothing between them. */
const APART = 3.5;
/** Pieces narrower than this are not drawn one by one. */
const SINGLE = 1.2;

/** `f(x) dx`: strips standing on the axis. */
export function strips(view: ViewOf<'strips'>, setting: Setting): Picture {
  const { along, x, h, axis } = view;
  const { frame, names } = setting;
  const isFlat = along === 'x';
  const k = isFlat ? frame.kx : frame.ky;
  const wide = axis.step * k;
  const n = x.length;
  // the visible ones, plus one on either side
  const [low, high] = isFlat
    ? [frame.window.x0, frame.window.x1]
    : [frame.window.y0, frame.window.y1];
  const isSeen = (i: number) => x[i] + axis.step >= low && x[i] <= high && Number.isFinite(h[i]);
  const box = (from: number, to: number, height: number): Box => {
    const [a, b] = isFlat ? [frame.x(from), frame.x(to)] : [frame.y(to), frame.y(from)];
    const [zero, end] = isFlat
      ? [frame.y(0), frame.y(height)]
      : [frame.x(0), frame.x(height)];
    const [near, far] = [Math.min(zero, end), Math.max(zero, end)];
    return isFlat ? [a, near, b - a, far - near] : [near, a, far - near, b - a];
  };

  return {
    fill(ctx, b) {
      const gap = wide >= APART ? Math.min(1.25, wide * 0.12) : 0;
      if (wide < SINGLE) {
        const thin = Array.from(columns(view, SINGLE / k, isSeen), ({ from, to, height }) => ({
          at: box(from, to, height),
          below: height < 0
        }));
        paintTogether(ctx, view, frame, b, thin);
        return;
      }
      for (let i = 0; i < n; i++) {
        if (!isSeen(i)) continue;
        const color = on(b.ramp, n > 1 ? i / (n - 1) : 0);
        paintStrip(ctx, box(x[i], x[i] + axis.step, h[i]), color, b, h[i] < 0, gap);
      }
    },
    near(px, py) {
      const u = isFlat ? frame.u(px) : frame.v(py);
      const i = Math.floor((u - Math.min(axis.from, axis.to)) / axis.step + 1e-9);
      if (!(i >= 0 && i < n) || !Number.isFinite(h[i])) return null;
      const [left, top, w, tall] = box(x[i], x[i] + axis.step, h[i]);
      const inside = px >= left && px <= left + w && py >= top - 6 && py <= top + tall + 6;
      if (!inside) return null;
      return {
        x: isFlat ? left + w / 2 : h[i] < 0 ? left : left + w,
        y: isFlat ? (h[i] < 0 ? top + tall : top) : top + tall / 2,
        off: 12,
        says: view.counts
          ? [
              ['from', x[i]],
              ['to', x[i] + axis.step],
              ['values', h[i]]
            ]
          : [
              [axis.name, x[i]],
              [setting.name ?? names[isFlat ? 1 : 0], h[i]],
              ['area', h[i] * axis.step]
            ]
      };
    },
    covers(px, py) {
      const [u, height] = isFlat ? [frame.u(px), frame.v(py)] : [frame.v(py), frame.u(px)];
      const i = Math.floor((u - Math.min(axis.from, axis.to)) / axis.step);
      return height > 0 ? height < h[i] : height > h[i];
    }
  };
}

type Box = [x: number, y: number, w: number, h: number];

function paintStrip(ctx: Ctx, [x, y, w, h]: Box, color: string, b: Brush, below: boolean, gap: number): void {
  ctx.globalAlpha = b.opacity * (below ? 0.4 : 0.82);
  ctx.fillStyle = color;
  // a little wider than it is, or the paper shows through between two of them
  const extra = gap ? -gap : 0.35;
  ctx.fillRect(x - extra / 2, y, w + extra, h);
  ctx.globalAlpha = 1;
}

/** All of them as one area. Next to each other, thin strips would show a seam at every edge. */
function paintTogether(
  ctx: Ctx,
  { along, axis }: ViewOf<'strips'>,
  frame: Frame,
  b: Brush,
  strips: readonly { at: Box; below: boolean }[]
): void {
  const color =
    along === 'x'
      ? ctx.createLinearGradient(frame.x(axis.from), 0, frame.x(axis.to), 0)
      : ctx.createLinearGradient(0, frame.y(axis.from), 0, frame.y(axis.to));
  for (let k = 0; k <= 8; k++) color.addColorStop(k / 8, on(b.ramp, k / 8));
  ctx.fillStyle = color;
  for (const side of [false, true]) {
    ctx.beginPath();
    for (const { at, below } of strips) if (below === side) ctx.rect(...at);
    ctx.globalAlpha = b.opacity * (side ? 0.4 : 0.82);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** Too thin to be told apart: everything within one column of the screen, as one strip. */
function* columns(
  { x, h, axis }: ViewOf<'strips'>,
  width: number,
  isSeen: (i: number) => boolean
): Generator<{ from: number; to: number; height: number }> {
  let [from, sum, count] = [NaN, 0, 0];
  for (let i = 0; i <= x.length; i++) {
    const isIn = i < x.length && isSeen(i);
    if (count && (!isIn || x[i] - from >= width)) {
      yield { from, to: isIn ? x[i] : from + count * axis.step, height: sum / count };
      count = 0;
    }
    if (!isIn) continue;
    if (!count) [from, sum] = [x[i], 0];
    sum += h[i];
    count++;
  }
}

/** Not more terms of a sequence than anybody could tell apart. */
const MOST_TERMS = 2000;

/** All the terms of a sequence that can be seen, when nobody has said where it stops. */
function seen(view: ViewOf<'dots'>, { window: w }: Frame): Pick<ViewOf<'dots'>, 'x' | 'y'> {
  const { along, axis, more } = view;
  if (!more) return view;
  const [start, end] = along === 'x' ? [w.x0, w.x1] : [w.y0, w.y1];
  const from = Math.max(axis.from, Math.floor(start));
  const step = Math.max(1, Math.ceil((end - from) / MOST_TERMS));
  const x = Float64Array.from({ length: Math.max(0, Math.floor((end - from) / step) + 2) }, (_, k) => from + k * step);
  return { x, y: x.map(more) };
}

/** One number for each value of a running quantity. */
export function dots(view: ViewOf<'dots'>, setting: Setting): Picture {
  const { frame, as, names } = setting;
  const { along, axis } = view;
  const { x, y } = seen(view, frame);
  const isFlat = along === 'x';
  const at = (i: number): [number, number] =>
    isFlat ? [frame.x(x[i]), frame.y(y[i])] : [frame.x(y[i]), frame.y(x[i])];
  const n = x.length;
  const spacing = (n > 1 ? x[1] - x[0] : axis.step) * (isFlat ? frame.kx : frame.ky);
  const isLine = as === 'line' || (as !== 'dots' && as !== 'bars' && spacing < 5);
  const line = once(() => {
    const paths: Path[] = [];
    let path: Path | null = null;
    for (const i of thinned(n, spacing)) {
      const [px, py] = at(i);
      if (!Number.isFinite(px + py)) path = null;
      else if (path) path.push(px, py);
      else paths.push((path = [px, py]));
    }
    return toPath2D(paths);
  });
  return {
    line(ctx, b) {
      if (isLine) stroke(ctx, line(), b);
      if (isLine && as !== 'line') return;
      const size = Math.min(1.7 * b.width, Math.max(1.2, spacing * 0.36));
      const [zx, zy] = [frame.x(0), frame.y(0)];
      for (const i of thinned(n, spacing)) {
        const [px, py] = at(i);
        if (!isOn(frame, px, py, size)) continue;
        if (as === 'bars') bar(ctx, px, py, isFlat ? px : zx, isFlat ? zy : py, b);
        dot(ctx, px, py, size, b);
      }
    },
    near(px, py) {
      const u = isFlat ? frame.u(px) : frame.v(py);
      const i = Math.round((u - x[0]) / (x[1] - x[0] || 1));
      let best: Near | null = null;
      for (let k = Math.max(0, i - 2); k <= Math.min(n - 1, i + 2); k++) {
        const [qx, qy] = at(k);
        const off = Math.hypot(qx - px, qy - py);
        if (!(off < (best?.off ?? Infinity))) continue;
        const other = setting.name ?? names[isFlat ? 1 : 0];
        best = { x: qx, y: qy, off, says: [[axis.name, x[k]], [other, y[k]]] };
      }
      return best;
    }
  };
}

/** Not more of them than there are pixels. */
function* thinned(n: number, spacing: number): Generator<number> {
  const step = Math.max(1, Math.floor(0.5 / Math.max(spacing, 1e-9)));
  for (let i = 0; i < n; i += step) yield i;
  if (n && (n - 1) % step) yield n - 1;
}

export const isOn = ({ w, h }: Frame, x: number, y: number, room: number): boolean =>
  x > -room && y > -room && x < w + room && y < h + room;

export function dot(ctx: Ctx, x: number, y: number, size: number, b: Brush): void {
  ctx.globalAlpha = b.opacity;
  ctx.fillStyle = b.color;
  ctx.beginPath();
  ctx.arc(x, y, size, 0, 2 * Math.PI);
  ctx.fill();
  ctx.globalAlpha = 1;
}

function bar(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, b: Brush): void {
  ctx.globalAlpha = 0.55 * b.opacity;
  ctx.strokeStyle = b.color;
  ctx.lineWidth = Math.max(1, b.width * 0.6);
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
  ctx.globalAlpha = 1;
}

/** `x = 0 → 3`: its pieces, one after the other on the axis. Every second one is lighter. */
export function ticks({ axis }: ViewOf<'ticks'>, { frame, names }: Setting): Picture {
  const isFlat = axis.name !== names[1] || names[0] === names[1];
  const k = isFlat ? frame.kx : frame.ky;
  const wide = axis.step * k;
  const [low, high] = [Math.min(axis.from, axis.to), Math.max(axis.from, axis.to)];
  const base = isFlat ? frame.y(0) : frame.x(0);
  const at = (u: number) => (isFlat ? frame.x(u) : frame.y(u));
  const segment = (ctx: Ctx, from: number, to: number) => {
    ctx.beginPath();
    if (isFlat) {
      ctx.moveTo(at(from), base);
      ctx.lineTo(at(to), base);
    } else {
      ctx.moveTo(base, at(from));
      ctx.lineTo(base, at(to));
    }
    ctx.stroke();
  };
  const mark = (ctx: Ctx, u: number, size: number) => {
    const p = at(u);
    ctx.beginPath();
    if (isFlat) {
      ctx.moveTo(p, base - size);
      ctx.lineTo(p, base + size);
    } else {
      ctx.moveTo(base - size, p);
      ctx.lineTo(base + size, p);
    }
    ctx.stroke();
  };
  const [start, end] = isFlat
    ? [frame.window.x0, frame.window.x1]
    : [frame.window.y0, frame.window.y1];
  return {
    line(ctx, b) {
      ctx.strokeStyle = b.color;
      ctx.lineCap = 'butt';
      if (axis.counting) {
        for (const u of axis.values) {
          if (u >= start && u <= end) dot(ctx, isFlat ? at(u) : base, isFlat ? base : at(u), 1.6 * b.width, b);
        }
        return;
      }
      ctx.lineWidth = 1.8 * b.width;
      ctx.globalAlpha = b.opacity * (wide >= APART ? 0.5 : 0.9);
      segment(ctx, Math.max(low, start), Math.min(high, end));
      if (wide >= APART) {
        ctx.globalAlpha = b.opacity;
        axis.values.forEach((u, i) => {
          if (i % 2 === 0 && u + axis.step >= start && u <= end) segment(ctx, u, Math.min(high, u + axis.step));
        });
      }
      ctx.globalAlpha = b.opacity;
      ctx.lineWidth = Math.min(1.5, b.width);
      if (wide >= 7) for (const u of axis.values) if (u >= start && u <= end) mark(ctx, u, 3.5);
      ctx.lineWidth = Math.max(1.75, b.width * 0.8);
      mark(ctx, low, 7);
      mark(ctx, high, 7);
      ctx.globalAlpha = 1;
    },
    near(px, py) {
      const off = Math.abs((isFlat ? py : px) - base);
      const u = isFlat ? frame.u(px) : frame.v(py);
      if (u < low || u > high) return null;
      const i = Math.min(axis.values.length - 1, Math.floor((u - low) / axis.step + 1e-9));
      const from = axis.values[Math.max(0, i)];
      const p = at(from + (axis.counting ? 0 : axis.step / 2));
      return {
        x: isFlat ? p : base,
        y: isFlat ? base : p,
        off: off + 6,
        says: axis.counting ? [[axis.name, from]] : [[axis.name, from], [`d${axis.name}`, axis.step]]
      };
    }
  };
}

/** A number for every pair of values: a small coloured cell for each. */
export function cells({ x, y, h }: ViewOf<'cells'>, setting: Setting): Picture {
  const { frame, names } = setting;
  const [nx, ny] = [x.values.length, y.values.length];
  const scale = scaleFor(h);
  // the first quantity goes with the first axis, unless their names say otherwise
  const isTurned = x.name === names[1] || y.name === names[0];
  const [across, up] = isTurned ? [y, x] : [x, y];
  const [cols, rows] = isTurned ? [ny, nx] : [nx, ny];
  const valueAt = (c: number, r: number) => (isTurned ? h[r * ny + c] : h[c * ny + r]);
  const span = ({ values, step, counting }: typeof x): [number, number] => {
    const [a, b] = [values[0], values[values.length - 1]];
    const [low, high] = [Math.min(a, b), Math.max(a, b)];
    return counting ? [low - 0.5, high + 0.5] : [low, high + step];
  };
  const [u0, u1] = span(across);
  const [v0, v1] = span(up);
  return {
    ground(ctx, b) {
      if (!scale) return;
      const bytes = heatBytes(b.colors, scale, b.isChosen ? undefined : 'yellow');
      const image = new ImageData(cols, rows);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const v = valueAt(c, r);
          if (Number.isNaN(v)) continue;
          const k = 4 * ((rows - 1 - r) * cols + c);
          image.data.set(bytes.subarray(3 * heatOf(v, scale), 3 * heatOf(v, scale) + 3), k);
          image.data[k + 3] = 255;
        }
      }
      paintImage(ctx, image, frame.x(u0), frame.y(v1), (u1 - u0) * frame.kx, (v1 - v0) * frame.ky, {
        smooth: false,
        opacity: b.opacity
      });
      const [w, t] = [((u1 - u0) / cols) * frame.kx, ((v1 - v0) / rows) * frame.ky];
      if (w >= 7 && t >= 7) gridOver(ctx, frame.x(u0), frame.y(v1), w, t, cols, rows, b.colors.paper);
    },
    near(px, py) {
      const c = Math.floor(((frame.u(px) - u0) / (u1 - u0)) * cols);
      const r = Math.floor(((frame.v(py) - v0) / (v1 - v0)) * rows);
      if (c < 0 || r < 0 || c >= cols || r >= rows) return null;
      const at = (axis: typeof x, k: number) => axis.values[k];
      return {
        x: px,
        y: py,
        off: Infinity,
        says: [[across.name, at(across, c)], [up.name, at(up, r)], [setting.name ?? 'value', valueAt(c, r)]]
      };
    }
  };
}

function gridOver(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  cols: number,
  rows: number,
  color: string
): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let c = 0; c <= cols; c++) {
    ctx.moveTo(x + c * w, y);
    ctx.lineTo(x + c * w, y + rows * h);
  }
  for (let r = 0; r <= rows; r++) {
    ctx.moveTo(x, y + r * h);
    ctx.lineTo(x + cols * w, y + r * h);
  }
  ctx.stroke();
}

/** Pixels as something that can be drawn in any size. */
export function canvasOf(image: ImageData): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  canvas.getContext('2d')!.putImageData(image, 0, 0);
  return canvas;
}

/** Pixels, stretched over a box. */
export function paintImage(
  ctx: Ctx,
  image: ImageData,
  x: number,
  y: number,
  w: number,
  h: number,
  { smooth, opacity }: { smooth: boolean; opacity: number }
): void {
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.imageSmoothingEnabled = smooth;
  ctx.imageSmoothingQuality = 'medium';
  ctx.drawImage(canvasOf(image), x, y, w, h);
  ctx.restore();
}
