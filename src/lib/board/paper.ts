import { overlaps } from './geometry';
import type { BoardObject, Box, Camera } from './types';
import { prefs } from '../theme/prefs.svelte';
import type { Colors } from '../theme/theme.svelte';

/** Distance between dots at 100%, in board units. */
export const GRID = 26;
/** Dots never get closer than this on screen, in CSS pixels; twice that is where new ones begin. */
const CLOSEST = 14;
/** Dots this far apart are fully there. */
const CLEAR = 24;

/**
 * Which dots to draw at a zoom: `gap` is the distance on screen between the fine ones and
 * `fine` how visible they are. Every other row and column is always fully visible, so that
 * zooming out thins the paper step by step without ever changing all at once.
 */
export function dotsAt(z: number): { gap: number; fine: number } {
  let gap = GRID * z;
  while (gap < CLOSEST) gap *= 2;
  while (gap >= CLOSEST * 2) gap /= 2;
  return { gap, fine: Math.min(1, Math.max(0, (gap - CLOSEST) / (CLEAR - CLOSEST))) };
}

/** The dotted paper, and stand-ins for objects that are too far away to show anything. */
export class PaperLayer {
  readonly #ctx: CanvasRenderingContext2D;
  /** One row of dots, painted once per zoom and then stamped down the screen. */
  readonly #row = document.createElement('canvas');
  #rowFor = '';

  constructor(readonly canvas: HTMLCanvasElement) {
    this.#ctx = canvas.getContext('2d')!;
  }

  paint(camera: Camera, dpr: number, colors: Colors, far: readonly BoardObject[]): void {
    const ctx = this.#ctx;
    const { width: w, height: h } = this.canvas;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (prefs.canvasGrid === 'dots') this.#dots(camera, dpr, colors.dot);
    else if (prefs.canvasGrid === 'grid') this.#lines(camera, dpr, colors.dot);
    this.#far(camera, dpr, colors, far);
  }

  #lines(camera: Camera, dpr: number, color: string): void {
    const ctx = this.#ctx;
    const { width: w, height: h } = this.canvas;
    const { gap, fine } = dotsAt(camera.z);
    const step = gap * dpr;
    const scale = camera.z * dpr;
    const wrap = (v: number) => -(((v % (step * 2)) + step * 2) % (step * 2));
    const x0 = wrap(camera.x * scale);
    const y0 = wrap(camera.y * scale);
    const lw = Math.max(1, Math.round(dpr * 0.75));
    ctx.fillStyle = color;
    for (let x = x0, major = true; x < w; x += step, major = !major) {
      if (!major && fine === 0) continue;
      ctx.globalAlpha = major ? 0.55 : 0.35 * fine;
      ctx.fillRect(Math.round(x), 0, lw, h);
    }
    for (let y = y0, major = true; y < h; y += step, major = !major) {
      if (!major && fine === 0) continue;
      ctx.globalAlpha = major ? 0.55 : 0.35 * fine;
      ctx.fillRect(0, Math.round(y), w, lw);
    }
    ctx.globalAlpha = 1;
  }

  #dots(camera: Camera, dpr: number, color: string): void {
    const { width: w, height: h } = this.canvas;
    const { gap, fine } = dotsAt(camera.z);
    const step = gap * dpr;
    const size = Math.max(2, Math.round(1.7 * dpr));
    const pair = step * 2;
    const count = Math.ceil(w / pair) + 2;

    // two rows on top of each other: the one with only coarse and fine dots, and the fine one
    const key = [step, w, size, color, fine].join();
    if (key !== this.#rowFor) {
      this.#rowFor = key;
      this.#row.width = Math.ceil(count * pair);
      this.#row.height = size * 2;
      const row = this.#row.getContext('2d')!;
      row.fillStyle = color;
      const dot = (x: number, y: number, alpha: number) => {
        row.globalAlpha = alpha;
        row.beginPath();
        row.arc(Math.round(x) + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
        row.fill();
      };
      for (let i = 0; i < count; i++) {
        dot(i * pair, 0, 1);
        if (fine > 0) {
          dot(i * pair + step, 0, fine);
          dot(i * pair, size, fine);
          dot(i * pair + step, size, fine);
        }
      }
    }

    const scale = camera.z * dpr;
    const wrap = (v: number) => -(((v % pair) + pair) % pair);
    const x = Math.round(wrap(camera.x * scale) - size / 2);
    const y0 = wrap(camera.y * scale) - size / 2;
    for (let y = y0, coarse = true; y < h; y += step, coarse = !coarse) {
      if (!coarse && fine === 0) continue;
      const from = coarse ? 0 : size;
      this.#ctx.drawImage(
        this.#row,
        0,
        from,
        this.#row.width,
        size,
        x,
        Math.round(y),
        this.#row.width,
        size
      );
    }
  }

  #far(camera: Camera, dpr: number, colors: Colors, far: readonly BoardObject[]): void {
    const ctx = this.#ctx;
    const scale = camera.z * dpr;
    const view: Box = {
      x: camera.x,
      y: camera.y,
      w: this.canvas.width / scale,
      h: this.canvas.height / scale
    };
    for (const o of far) {
      if (!overlaps(o, view)) continue;
      const x = (o.x - camera.x) * scale;
      const y = (o.y - camera.y) * scale;
      const w = Math.max(o.w * scale, dpr);
      const h = Math.max(o.h * scale, dpr);
      const color = 'color' in o ? colors[o.color] : colors.muted;
      ctx.globalAlpha = 0.45;
      if (o.type === 'note') {
        ctx.fillStyle = color;
        // lines of writing, as far as they can be told apart
        const line = Math.max(o.size * 1.5 * scale, 3 * dpr);
        const lines = Math.max(1, Math.round(h / line));
        const thick = Math.max(1, Math.min(h / lines, line) * 0.4);
        for (let i = 0; i < lines; i++) {
          const last = i === lines - 1 && lines > 1;
          ctx.fillRect(x, y + ((i + 0.5) * h) / lines - thick / 2, last ? w * 0.6 : w, thick);
        }
      } else {
        ctx.strokeStyle = color;
        ctx.lineWidth = dpr;
        ctx.strokeRect(x, y, w, h);
      }
    }
    ctx.globalAlpha = 1;
  }
}
