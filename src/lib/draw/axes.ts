import type { PlaneObject } from '../board/types';
import { nameOf } from '../math/format';
import type { Colors } from '../theme/theme.svelte';
import type { Frame } from './frame';
import type { Ctx } from './picture';
import { fontOf, paintText } from './shapes';
import { ticksFor, type Ticks } from './ticks';

export type AxesLook = Pick<PlaneObject, 'names' | 'grid' | 'axes' | 'ticks'>;

/** Room for one number, in board units: next to each other, and one above the other. */
const ACROSS = 56;
const UP = 38;
const NUMBER = 13;
const NAME = 17;
/** Length of an arrow tip. */
const TIP = 9;

const known = new WeakMap<Frame, Map<string, [Ticks, Ticks]>>();

/** The numbers of both axes. */
export function ticksOf(frame: Frame, look: AxesLook): [Ticks, Ticks] {
  const key = look.ticks.join();
  let all = known.get(frame);
  if (!all) known.set(frame, (all = new Map()));
  let pair = all.get(key);
  if (!pair) {
    const { window: w, kx, ky } = frame;
    const kind = (k: 0 | 1) => (look.ticks[k] === 'pi' ? 'pi' : 'plain');
    pair = [
      ticksFor(w.x0, w.x1, ACROSS / kx, kind(0)),
      ticksFor(w.y0, w.y1, UP / ky, kind(1))
    ];
    all.set(key, pair);
  }
  return pair;
}

export function paintGrid(ctx: Ctx, frame: Frame, look: AxesLook, colors: Colors): void {
  if (look.grid === 'none') return;
  const [across, up] = ticksOf(frame, look);
  const { w, h } = frame;
  if (look.grid === 'dots') {
    ctx.fillStyle = colors.gridStrong;
    for (const u of across.major) {
      for (const v of up.major) {
        ctx.beginPath();
        ctx.arc(frame.x(u), frame.y(v), 1.3, 0, 2 * Math.PI);
        ctx.fill();
      }
    }
    return;
  }
  const lines = (us: number[], vs: number[], alpha: number) => {
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    for (const u of us) {
      ctx.moveTo(frame.x(u), 0);
      ctx.lineTo(frame.x(u), h);
    }
    for (const v of vs) {
      ctx.moveTo(0, frame.y(v));
      ctx.lineTo(w, frame.y(v));
    }
    ctx.stroke();
  };
  ctx.strokeStyle = colors.grid;
  ctx.lineWidth = 1;
  lines(across.minor, up.minor, 0.42);
  lines(across.major, up.major, 1);
  ctx.globalAlpha = 1;
}

/** Where the axes run. At the edge when 0 is not on the picture. */
function crossing({ w, h, x, y }: Frame, frame: Frame) {
  const [ox, oy] = [x.call(frame, 0), y.call(frame, 0)];
  return { ox, oy, hasX: oy >= 0 && oy <= h, hasY: ox >= 0 && ox <= w };
}

export function paintAxes(ctx: Ctx, frame: Frame, look: AxesLook, colors: Colors): void {
  if (!look.axes) return;
  const { w, h } = frame;
  const { ox, oy, hasX, hasY } = crossing(frame, frame);
  const [across, up] = ticksOf(frame, look);
  ctx.strokeStyle = ctx.fillStyle = colors.ink;
  ctx.globalAlpha = 0.82;
  ctx.lineWidth = 1.5;
  ctx.lineCap = 'butt';
  ctx.beginPath();
  if (hasX) {
    ctx.moveTo(0, oy);
    ctx.lineTo(w - TIP * 0.7, oy);
  }
  if (hasY) {
    ctx.moveTo(ox, h);
    ctx.lineTo(ox, TIP * 0.7);
  }
  if (hasX) {
    for (const u of across.major) if (u && frame.x(u) < w - TIP) notch(ctx, frame.x(u), oy, 0, 3.5);
  }
  if (hasY) {
    for (const v of up.major) if (v && frame.y(v) > TIP) notch(ctx, ox, frame.y(v), 3.5, 0);
  }
  ctx.stroke();
  if (hasX) tip(ctx, w, oy, 1, 0);
  if (hasY) tip(ctx, ox, 0, 0, -1);
  ctx.globalAlpha = 1;
}

function notch(ctx: Ctx, x: number, y: number, dx: number, dy: number): void {
  ctx.moveTo(x - dx, y - dy);
  ctx.lineTo(x + dx, y + dy);
}

function tip(ctx: Ctx, x: number, y: number, dx: number, dy: number): void {
  const half = TIP * 0.4;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x - dx * TIP - dy * half, y - dy * TIP - dx * half);
  ctx.lineTo(x - dx * TIP + dy * half, y - dy * TIP + dx * half);
  ctx.closePath();
  ctx.fill();
}

/** Numbers and names. Under the lines: they may never hide a point. */
export function paintNumbers(ctx: Ctx, frame: Frame, look: AxesLook, colors: Colors): void {
  if (!look.axes) return;
  const { w, h } = frame;
  const { ox, oy, hasX, hasY } = crossing(frame, frame);
  const [across, up] = ticksOf(frame, look);
  const muted = { colors, color: colors.muted };
  // under the axis, unless there is no room; along the edge when the axis itself is not there
  const isLow = oy > h - 22;
  const y = hasX ? (isLow ? oy - 13 : oy + 14) : oy > h ? h - 10 : 11;
  if (look.ticks[0] !== 'none') {
    for (const u of across.major) {
      const x = frame.x(u);
      // the other axis runs right through its zero
      if ((u === 0 && hasY) || x < 12 || x > w - (hasX ? 24 : 12)) continue;
      paintText(ctx, across.write(u), x, y, muted, { size: NUMBER });
    }
  }
  if (look.ticks[1] !== 'none') {
    ctx.font = fontOf(NUMBER);
    const widest = Math.max(0, ...up.major.map((v) => ctx.measureText(up.write(v)).width));
    const isLeft = hasY ? ox < widest + 12 : ox < 0;
    const x = hasY ? (isLeft ? ox + 9 : ox - 9) : isLeft ? 6 : w - 6;
    const align = isLeft ? 'left' : 'right';
    for (const v of up.major) {
      const at = frame.y(v);
      if ((v === 0 && hasX) || at < (hasY ? 22 : 10) || at > h - 10) continue;
      paintText(ctx, up.write(v), x, at, muted, { size: NUMBER, align });
    }
  }
  const ink = { colors, color: colors.ink };
  axisNames(frame).forEach((at, k) => {
    if (!at) return;
    const { text } = nameOf(look.names[k]);
    paintText(ctx, text, at.x, at.y, ink, { size: NAME, italic: true, align: at.align });
  });
}

/** Where the axes have their names. Nothing for an axis that is not on the picture. */
export function axisNames(frame: Frame) {
  const { w, h } = frame;
  const { ox, oy, hasX, hasY } = crossing(frame, frame);
  const isRight = ox > w - 26;
  return [
    hasX ? ({ x: w - 8, y: oy + (oy > h - 22 ? -16 : 17), align: 'center' } as const) : null,
    hasY
      ? ({ x: ox + (isRight ? -13 : 13), y: 9, align: isRight ? 'right' : 'left' } as const)
      : null
  ];
}
