import type { ViewOf } from '../math/world-types';
import { heatBytes, heatOf, scaleFor } from './colors';
import { level, type Heights } from './contour';
import { once, type Picture, type Setting } from './picture';
import { paintImage } from './pieces';
import { ticksFor } from './ticks';

/** Pixels between two places where the height is worked out. */
const SPACING = 3;
const ROUGH = 7;

/** A number at every point, as a map: warm where it is high, with lines of equal height. */
export function height({ f }: ViewOf<'height'>, setting: Setting): Picture {
  const { frame, names, as, quick } = setting;
  const gap = (quick ? ROUGH : SPACING) * frame.grain;
  const cols = Math.max(2, Math.ceil(frame.w / gap)) + 1;
  const rows = Math.max(2, Math.ceil(frame.h / gap)) + 1;
  const [dx, dy] = [frame.w / (cols - 1), frame.h / (rows - 1)];
  const v = new Float64Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) v[r * cols + c] = f(frame.u(c * dx), frame.v(r * dy));
  }
  const heights: Heights = { cols, rows, dx, dy, v };
  const scale = scaleFor(v);
  const lines = once(() => {
    if (!scale || scale.high === scale.low) return [];
    const { major } = ticksFor(scale.low, scale.high, (scale.high - scale.low) / 14);
    return major.map((at) => ({ at, line: joined(level(heights, at)) }));
  });
  const hasHeat = as !== 'contours';
  const hasLines = as !== 'heat';
  return {
    ...(hasHeat && {
      ground(ctx, b) {
        if (!scale) return;
        const bytes = heatBytes(b.colors, scale);
        const image = new ImageData(cols, rows);
        for (let k = 0; k < v.length; k++) {
          if (Number.isNaN(v[k])) continue;
          const at = 3 * heatOf(v[k], scale);
          image.data[4 * k] = bytes[at];
          image.data[4 * k + 1] = bytes[at + 1];
          image.data[4 * k + 2] = bytes[at + 2];
          image.data[4 * k + 3] = 255;
        }
        // the first and the last value belong to the very edge, not to the middle of a pixel
        paintImage(ctx, image, -dx / 2, -dy / 2, cols * dx, rows * dy, {
          smooth: true,
          opacity: 0.8 * b.opacity
        });
      }
    }),
    ...(hasLines && {
      line(ctx, b) {
        ctx.strokeStyle = hasHeat ? b.colors.ink : b.color;
        for (const { at, line } of lines()) {
          ctx.globalAlpha = b.opacity * (hasHeat ? 0.22 : 0.75) * (at === 0 ? 1.7 : 1);
          ctx.lineWidth = hasHeat ? 1 : b.width * 0.6;
          ctx.stroke(line);
        }
        ctx.globalAlpha = 1;
      }
    }),
    near(x, y) {
      const [u, w] = [frame.u(x), frame.v(y)];
      const value = f(u, w);
      if (Number.isNaN(value)) return null;
      return {
        x,
        y,
        off: Infinity,
        says: [[names[0], u], [names[1], w], [setting.name ?? 'value', value]]
      };
    }
  };
}

function joined(pieces: readonly number[]): Path2D {
  const line = new Path2D();
  for (let k = 0; k < pieces.length; k += 4) {
    line.moveTo(pieces[k], pieces[k + 1]);
    line.lineTo(pieces[k + 2], pieces[k + 3]);
  }
  return line;
}
