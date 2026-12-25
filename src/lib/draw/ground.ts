import type { ViewOf } from '../math/world-types';
import { heatBytes, heatOf, scaleFor } from './colors';
import { level, type Heights } from './contour';
import { once, type Picture, type Setting } from './picture';
import { paintImage } from './pieces';
import { ticksFor } from './ticks';

/** Pixels between two places where the height is worked out, more or less, and while it moves. */
const SPACING = 3;
const ROUGH = 6;

/** A number at every point, as a map: warm where it is high, with lines of equal height. */
export function height({ f }: ViewOf<'height'>, setting: Setting): Picture {
  const { frame, names, as, quick } = setting;
  const { us, vs } = frame.places((quick ? ROUGH : SPACING) * frame.grain);
  // the first row is at the top
  vs.reverse();
  const [cols, rows] = [us.length, vs.length];
  const [x, y] = [frame.x(us[0]), frame.y(vs[0])];
  const [dx, dy] = [frame.x(us[1]) - x, frame.y(vs[1]) - y];
  const v = Float64Array.from({ length: cols * rows }, (_, k) => f(us[k % cols], vs[Math.floor(k / cols)]));
  const heights: Heights = { cols, rows, dx, dy, x, y, v };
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
        // a value belongs to the middle of its pixel
        paintImage(ctx, image, x - dx / 2, y - dy / 2, cols * dx, rows * dy, {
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
    near(px, py) {
      const [u, w] = [frame.u(px), frame.v(py)];
      const value = f(u, w);
      if (Number.isNaN(value)) return null;
      return {
        x: px,
        y: py,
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
