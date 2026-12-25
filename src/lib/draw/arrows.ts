import { beat, ifQuick } from '../math/clock';
import type { ViewOf } from '../math/world-types';
import { on, speedRamp } from './colors';
import type { Frame } from './frame';
import { toPath2D } from './lines';
import { once, type Brush, type Ctx, type Picture, type Setting } from './picture';
import type { Path } from './sample';
import { ticksFor } from './ticks';

/** An arrow with a solid tip. A short one gets a smaller tip, so it never points the wrong way. */
export function drawArrow(
  ctx: Ctx,
  [x0, y0]: readonly [number, number],
  [x1, y1]: readonly [number, number],
  width: number
): void {
  const long = Math.hypot(x1 - x0, y1 - y0);
  if (!(long > 0)) return;
  const tip = Math.min(5.2 * width, long * 0.62);
  const half = tip * 0.38;
  const [ux, uy] = [(x1 - x0) / long, (y1 - y0) / long];
  const [bx, by] = [x1 - ux * tip, y1 - uy * tip];
  ctx.lineWidth = Math.min(width, half * 1.1);
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  // into the tip a little, or a hairline of paper shows between the two
  ctx.lineTo(bx + ux * tip * 0.2, by + uy * tip * 0.2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(bx - uy * half, by + ux * half);
  ctx.lineTo(bx + uy * half, by - ux * half);
  ctx.closePath();
  ctx.fill();
}

/** Places for arrows: round numbers, so that they stay where they are when the plane is moved. */
function lattice(frame: Frame, about: number): { us: number[]; vs: number[]; cell: number } {
  const { window: w, kx, ky, rough } = frame;
  const gap = about * rough;
  const stepped = (from: number, to: number, k: number) => {
    const { major, step } = ticksFor(from - gap / k, to + gap / k, gap / k);
    return { places: major, size: step * k };
  };
  const [u, v] = [stepped(w.x0, w.x1, kx), stepped(w.y0, w.y1, ky)];
  return { us: u.places, vs: v.places, cell: Math.min(u.size, v.size) };
}

/** An arrow at every point. How long one is on screen says little, its colour says how strong. */
export function field({ f }: ViewOf<'field'>, { frame, names, quick }: Setting): Picture {
  const { us, vs, cell } = lattice(frame, quick ? 44 : 32);
  const arrows: { x: number; y: number; dx: number; dy: number; size: number }[] = [];
  const sizes: number[] = [];
  for (const v of vs) {
    for (const u of us) {
      const [a, b] = f(u, v);
      const size = Math.hypot(a, b);
      if (!Number.isFinite(size)) continue;
      sizes.push(size);
      if (size > 0) arrows.push({ x: frame.x(u), y: frame.y(v), dx: a * frame.kx, dy: -b * frame.ky, size });
    }
  }
  sizes.sort((a, b) => a - b);
  // near a pole a few are endless: they must not make all the others vanish
  const strongest = sizes[Math.floor(0.95 * (sizes.length - 1))] || 1;
  return {
    line(ctx, brush) {
      const ramp = brush.isChosen ? null : speedRamp(brush.colors);
      for (const { x, y, dx, dy, size } of arrows) {
        const part = Math.min(1, size / strongest);
        const long = cell * 0.86 * Math.sqrt(part);
        const k = long / Math.hypot(dx, dy) / 2;
        const color = ramp ? on(ramp, part) : brush.color;
        ctx.globalAlpha = brush.opacity * (ramp ? 0.92 : 0.45 + 0.5 * part);
        ctx.strokeStyle = ctx.fillStyle = color;
        drawArrow(ctx, [x - dx * k, y - dy * k], [x + dx * k, y + dy * k], 1.5);
      }
      ctx.globalAlpha = 1;
    },
    near(x, y) {
      const [a, b] = f(frame.u(x), frame.v(y));
      const strength = Math.hypot(a, b);
      if (!Number.isFinite(strength)) return null;
      return { x, y, off: Infinity, says: [[names[0], a], [names[1], b], ['length', strength]] };
    },
    through: following((u, v) => f(u, v), frame)
  };
}

/** dy/dx = F(x, y): a short line at every point, in the direction in which a solution goes there. */
export function slopes({ f }: ViewOf<'slopes'>, { frame, names, quick }: Setting): Picture {
  const { us, vs, cell } = lattice(frame, quick ? 32 : 22);
  const half = cell * 0.3;
  const pieces: Path[] = [];
  for (const v of vs) {
    for (const u of us) {
      const slope = f(u, v);
      if (Number.isNaN(slope)) continue;
      const [x, y] = [frame.x(u), frame.y(v)];
      const [dx, dy] = Number.isFinite(slope) ? [frame.kx, -slope * frame.ky] : [0, 1];
      const k = half / Math.hypot(dx, dy);
      pieces.push([x - dx * k, y - dy * k, x + dx * k, y + dy * k]);
    }
  }
  const lines = once(() => toPath2D(pieces));
  return {
    line(ctx, b) {
      ctx.globalAlpha = 0.75 * b.opacity;
      ctx.strokeStyle = b.color;
      ctx.lineWidth = Math.min(b.width, 1.75);
      ctx.lineCap = 'round';
      ctx.stroke(lines());
      ctx.globalAlpha = 1;
    },
    near(x, y) {
      const slope = f(frame.u(x), frame.v(y));
      if (Number.isNaN(slope)) return null;
      const [u, v] = [frame.u(x), frame.v(y)];
      return { x, y, off: Infinity, says: [[names[0], u], [names[1], v], ['slope', slope]] };
    },
    through: following((u, v) => [1, f(u, v)], frame)
  };
}

/** Steps of this many pixels, and at most so many in each direction. */
const STRIDE = 3;
const STEPS = 1200;
/** A line that follows the pointer has to be there at once (ms). */
const AT_ONCE = 60;

type Field = (u: number, v: number) => readonly number[];

/** The line through a place, as long as that is quick enough to follow the pointer. */
function following(f: Field, frame: Frame): Picture['through'] {
  let isSlow = false;
  return (x, y) => {
    const line = isSlow ? undefined : ifQuick(AT_ONCE, () => flow(f, frame, x, y), () => undefined);
    isSlow = !line;
    return line;
  };
}

/** Follows a field from a point, forwards and backwards. */
export function flow(f: Field, frame: Frame, x: number, y: number): Path2D {
  const { w, h, kx, ky } = frame;
  /** Direction at a place, as a step of one pixel. */
  const towards = (px: number, py: number): [number, number] => {
    const [a, b] = f(frame.u(px), frame.v(py));
    const [dx, dy] = [a * kx, -b * ky];
    const size = Math.hypot(dx, dy);
    return size > 1e-9 && Number.isFinite(size) ? [dx / size, dy / size] : [NaN, NaN];
  };
  const line = new Path2D();
  for (const s of [STRIDE, -STRIDE]) {
    let [px, py] = [x, y];
    line.moveTo(px, py);
    for (let k = 0; k < STEPS; k++) {
      beat();
      const [a1, b1] = towards(px, py);
      const [a2, b2] = towards(px + (s / 2) * a1, py + (s / 2) * b1);
      const [a3, b3] = towards(px + (s / 2) * a2, py + (s / 2) * b2);
      const [a4, b4] = towards(px + s * a3, py + s * b3);
      const [dx, dy] = [(a1 + 2 * a2 + 2 * a3 + a4) / 6, (b1 + 2 * b2 + 2 * b3 + b4) / 6];
      // around a place where it stands still the four do not agree
      if (!(Math.hypot(dx, dy) > 0.5)) break;
      px += s * dx;
      py += s * dy;
      line.lineTo(px, py);
      if (px < -w || px > 2 * w || py < -h || py > 2 * h) break;
    }
  }
  return line;
}
