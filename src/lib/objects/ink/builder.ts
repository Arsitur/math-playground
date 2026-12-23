import type { Color, InkObject } from '../../board/types';

/** A stroke that is not on the board yet, with everything an `InkObject` needs but its id. */
export type FreshInk = Omit<InkObject, 'id' | 'idea' | 'born'>;

const round = (v: number, digits: number): number => {
  const k = 10 ** digits;
  return Math.round(v * k) / k;
};

/**
 * Turns the raw path of a mouse, pencil or finger into the points of a stroke while it is being
 * drawn. Works in board units; `unit` is the size of a screen pixel in them.
 */
export class InkBuilder {
  /** x, y, pressure … on the board. */
  readonly #pts: number[] = [];
  #lastRaw: [number, number, number] = [0, 0, 0.5];

  constructor(
    readonly pen: 'pen' | 'marker',
    readonly color: Color,
    readonly size: number,
    /** Real pressure from a pencil. Without it, pressure is made up from the speed. */
    readonly pressed: boolean,
    readonly unit: number
  ) {}

  get length(): number {
    return this.#pts.length / 3;
  }

  /** The pressure of the stroke as a whole. */
  get pressure(): number {
    const n = this.length;
    if (n === 0) return 0.5;
    let sum = 0;
    for (let i = 2; i < this.#pts.length; i += 3) sum += this.#pts[i];
    return sum / n;
  }

  add(x: number, y: number, pressure: number): void {
    const pts = this.#pts;
    this.#lastRaw = [x, y, pressure];
    const n = pts.length;
    if (n === 0) {
      pts.push(x, y, this.pressed ? soften(pressure) : START);
      return;
    }
    const [px, py, pp] = [pts[n - 3], pts[n - 2], pts[n - 1]];
    // a pencil is steady and precise, a mouse jumps from pixel to pixel, and on a line as wide as
    // that of the marker every jump shows twice
    const follow = this.pressed ? 0.8 : this.pen === 'pen' ? 0.55 : 0.4;
    const nx = px + (x - px) * follow;
    const ny = py + (y - py) * follow;
    const step = Math.hypot(nx - px, ny - py);
    if (step < 0.6 * this.unit) return;
    pts.push(nx, ny, this.pressed ? pp + (soften(pressure) - pp) * 0.6 : this.#guess(pp, step));
  }

  /** Fast strokes are thin, slow ones thick, and it never changes abruptly. */
  #guess(before: number, step: number): number {
    const speed = Math.min(1, step / Math.max(this.size * 1.6, 3 * this.unit));
    return Math.min(1, Math.max(0.12, before + (1 - speed - before) * speed * 0.3));
  }

  /**
   * The points so far, ending exactly at the pointer. `ahead` are points it is likely to go
   * through next, to make up for the time it takes to get on screen.
   */
  points(ahead: readonly { x: number; y: number }[] = []): number[] {
    const pts = [...this.#pts];
    const [x, y] = this.#lastRaw;
    const n = pts.length;
    if (n === 0) return pts;
    // a dot is made on purpose, however short the touch
    if (n === 3 && ahead.length === 0) pts[2] = Math.max(pts[2], 0.5);
    const p = pts[n - 1];
    if (Math.hypot(x - pts[n - 3], y - pts[n - 2]) > 0.2 * this.unit) pts.push(x, y, p);
    for (const next of ahead) pts.push(next.x, next.y, p);
    return this.pen === 'marker' ? squared(pts, this.size) : pts;
  }

  /** A stroke made of the given points, which may be cleaner than the ones that were drawn. */
  finish(points: readonly number[] = this.points()): FreshInk {
    return inkFrom(points, this);
  }
}

/**
 * The ends of a marker stroke are cut off square to its direction, so the first and the last bit
 * of the way decide what they look like. Leaves out the trembling of the first touch and of
 * letting go. A mere touch leaves a mark as wide as the tip is thick.
 */
function squared(pts: readonly number[], size: number): number[] {
  const n = pts.length;
  const near = size * 0.45;
  const apart = (i: number, j: number) => Math.hypot(pts[i] - pts[j], pts[i + 1] - pts[j + 1]);
  let from = 3;
  while (from < n - 3 && apart(0, from) < near) from += 3;
  let to = n - 6;
  while (to >= from && apart(n - 3, to) < near) to -= 3;
  const clean = [...pts.slice(0, 3), ...pts.slice(from, to + 3), ...pts.slice(n - 3)];
  const long = clean.length > 6 || apart(0, n - 3) > size * 0.2;
  if (long) return clean;
  const half = size * 0.15;
  return [pts[0] - half, pts[1], pts[2], pts[0] + half, pts[1], pts[2]];
}

/** Made-up pressure starts low, or every stroke would begin with a blob. */
const START = 0.32;

/** Light pressure should still leave a visible line, and full pressure is hard to keep up. */
const soften = (p: number): number => Math.min(1, 0.12 + Math.sqrt(Math.max(p, 0)) * 0.88);

/** Makes the box, moves the points into it, and drops digits nobody can see. */
export function inkFrom(
  points: readonly number[],
  how: { pen: 'pen' | 'marker'; color: Color; size: number; unit: number }
): FreshInk {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < points.length; i += 3) {
    x0 = Math.min(x0, points[i]);
    y0 = Math.min(y0, points[i + 1]);
    x1 = Math.max(x1, points[i]);
    y1 = Math.max(y1, points[i + 1]);
  }
  const digits = Math.min(4, Math.max(1, Math.ceil(1 - Math.log10(how.unit))));
  x0 = round(x0, digits);
  y0 = round(y0, digits);
  const pts: number[] = [];
  for (let i = 0; i < points.length; i += 3) {
    pts.push(
      Math.max(0, round(points[i] - x0, digits)),
      Math.max(0, round(points[i + 1] - y0, digits)),
      round(points[i + 2], 2)
    );
  }
  const w = Math.max(round(x1 - x0, digits), 0);
  const h = Math.max(round(y1 - y0, digits), 0);
  return {
    type: 'ink',
    pts,
    of: [w, h],
    color: how.color,
    size: how.size,
    pen: how.pen,
    x: x0,
    y: y0,
    w,
    h
  };
}
