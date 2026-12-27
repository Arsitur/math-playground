import type { ViewOf } from '../math/world-types';
import { stage } from '../objects/space/stage.svelte';
import type { Ctx, Picture, Setting } from './picture';
import { paintImage } from './pieces';

/** Pixels between two sampled points on the domain grid, normally and while moving. */
const SPACING = 3;
const ROUGH = 6;
const TAU = 2 * Math.PI;
const INV_HALF_PI = 2 / Math.PI;

/**
 * Samples a complex function `f(u, v) -> [re, im]` into an RGBA32F-compatible flat buffer
 * `[re, im, valid, 0]` in row-major order (`vs` outer, `us` inner).
 * Non-finite outputs are zeroed and flagged with `valid = 0`.
 */
export function evalDomainGrid(
  f: (...at: number[]) => readonly number[],
  us: readonly number[],
  vs: readonly number[]
): Float32Array {
  const cols = us.length;
  const rows = vs.length;
  const data = new Float32Array(cols * rows * 4);
  for (let r = 0; r < rows; r++) {
    const v = vs[r];
    const rowOff = r * cols * 4;
    for (let c = 0; c < cols; c++) {
      const out = f(us[c], v);
      const re = out[0];
      const im = out[1];
      const idx = rowOff + c * 4;
      if (Number.isFinite(re) && Number.isFinite(im)) {
        data[idx] = re;
        data[idx + 1] = im;
        data[idx + 2] = 1;
      }
    }
  }
  return data;
}

function hslToRgb(h: number, s: number, l: number): readonly [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = (((h % 1) + 1) % 1) * 6;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r = 0;
  let g = 0;
  let b = 0;
  if (hp < 1) [r, g, b] = [c, x, 0];
  else if (hp < 2) [r, g, b] = [x, c, 0];
  else if (hp < 3) [r, g, b] = [0, c, x];
  else if (hp < 4) [r, g, b] = [0, x, c];
  else if (hp < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const m = l - 0.5 * c;
  return [
    Math.max(0, Math.min(255, Math.round((r + m) * 255))),
    Math.max(0, Math.min(255, Math.round((g + m) * 255))),
    Math.max(0, Math.min(255, Math.round((b + m) * 255)))
  ];
}

/**
 * Pure CPU color mapping matching the GLSL3 domain shader:
 * phase `arg(w)` drives hue, `2/π * atan(|w|^0.55)` drives lightness, with subtle `log2(|w|)`
 * modulus rings and 12-spoke phase lines.
 */
export function domainRgb(re: number, im: number): readonly [number, number, number] {
  if (!Number.isFinite(re) || !Number.isFinite(im)) return [0, 0, 0];
  const mag = Math.hypot(re, im);
  const arg = Math.atan2(im, re);
  const hue = ((arg / TAU) % 1 + 1) % 1;
  const lit = INV_HALF_PI * Math.atan(Math.pow(mag, 0.55));
  const [r, g, b] = hslToRgb(hue, 0.88, lit);

  const logMag = mag > 1e-12 ? Math.log2(mag) : -40;
  const fLog = logMag + 0.5 - Math.floor(logMag + 0.5);
  const rDist = Math.abs(fLog - 0.5);
  const rLine = rDist < 0.04 ? 1 - rDist / 0.04 : 0;

  const pDist = Math.abs(Math.sin(6 * arg));
  const pLine = pDist < 0.06 ? 1 - pDist / 0.06 : 0;

  const shade = 1 - 0.16 * Math.max(rLine, 0.7 * pLine);
  return [Math.round(r * shade), Math.round(g * shade), Math.round(b * shade)];
}

/** CPU 2D canvas fallback used before WebGL2 is loaded or if the WebGL context is unavailable. */
export function paintDomainFallback2D(
  ctx: Ctx,
  data: Float32Array,
  cols: number,
  rows: number,
  rect: { x: number; y: number; w: number; h: number },
  opacity = 1
): void {
  if (cols < 1 || rows < 1 || rect.w <= 0 || rect.h <= 0) return;
  const image = new ImageData(cols, rows);
  const pixels = image.data;
  const total = cols * rows;
  for (let k = 0; k < total; k++) {
    const i = k * 4;
    if (data[i + 2] < 0.5) continue;
    const [r, g, b] = domainRgb(data[i], data[i + 1]);
    pixels[i] = r;
    pixels[i + 1] = g;
    pixels[i + 2] = b;
    pixels[i + 3] = 255;
  }
  paintImage(ctx, image, rect.x, rect.y, rect.w, rect.h, { smooth: true, opacity });
}

/** Complex domain coloring picture over a `field` or `map` view. */
export function domainColoring({ f }: ViewOf<'field' | 'map'>, setting: Setting): Picture {
  const { frame, quick } = setting;
  const { us, vs } = frame.places((quick ? ROUGH : SPACING) * frame.grain);
  // first row is at the top of the plane
  vs.reverse();
  const cols = us.length;
  const rows = vs.length;
  const x = frame.x(us[0]);
  const y = frame.y(vs[0]);
  const dx = frame.x(us[1]) - x;
  const dy = frame.y(vs[1]) - y;
  const rect = { x: x - dx / 2, y: y - dy / 2, w: cols * dx, h: rows * dy };
  const data = evalDomainGrid(f, us, vs);

  return {
    ground(ctx, b) {
      const painted = stage.painter?.paintDomain(ctx, data, cols, rows, rect, b.opacity) ?? false;
      if (!painted) paintDomainFallback2D(ctx, data, cols, rows, rect, b.opacity);
    },
    near(px, py) {
      const u = frame.u(px);
      const v = frame.v(py);
      const [re, im] = f(u, v);
      if (!Number.isFinite(re) || !Number.isFinite(im)) return null;
      return {
        x: px,
        y: py,
        off: Infinity,
        says: [
          ['Re', re],
          ['Im', im],
          ['|w|', Math.hypot(re, im)],
          ['arg(w)', Math.atan2(im, re)]
        ]
      };
    }
  };
}
