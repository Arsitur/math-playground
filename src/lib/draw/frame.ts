/** The part of a plane that is visible. */
export interface Window {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

/**
 * How far apart to look at a function: about this far, and always a power of two.
 *
 * Whoever looks at multiples of that sees the same places again after the plane was moved, and
 * every other one of them, or some in between, after it was zoomed. Nothing flickers then, and
 * what is known about a place does not have to be worked out twice.
 */
export const pace = (about: number): number => 2 ** Math.round(Math.log2(about));

/** A plane in its box: from the units of its axes to the units of the board, and back. */
export class Frame {
  /** Board units per unit of each axis. */
  readonly kx: number;
  readonly ky: number;

  constructor(
    readonly window: Window,
    readonly w: number,
    readonly h: number,
    /** How large one pixel of the screen is on the board. Nothing finer than this is worked out. */
    readonly grain = 1,
    /** How many times coarser than it should be a picture is for now, while a better one is on its way. */
    readonly rough = 1
  ) {
    this.kx = w / (window.x1 - window.x0);
    this.ky = h / (window.y1 - window.y0);
  }

  /** For a first idea of a picture that takes long. */
  coarser(times: number): Frame {
    const { window, w, h, grain, rough } = this;
    return new Frame(window, w, h, grain * times, rough * times);
  }

  /** Places on both axes about `apart` board units from each other, from the edges or a little outside. */
  places(apart: number): { us: number[]; vs: number[] } {
    const { x0, x1, y0, y1 } = this.window;
    const over = (from: number, to: number, step: number) => {
      const first = Math.floor(from / step);
      return Array.from({ length: Math.max(2, Math.ceil(to / step) - first + 1) }, (_, i) => (first + i) * step);
    };
    return { us: over(x0, x1, pace(apart / this.kx)), vs: over(y0, y1, pace(apart / this.ky)) };
  }

  x(u: number): number {
    return (u - this.window.x0) * this.kx;
  }

  y(v: number): number {
    return (this.window.y1 - v) * this.ky;
  }

  u(x: number): number {
    return this.window.x0 + x / this.kx;
  }

  v(y: number): number {
    return this.window.y1 - y / this.ky;
  }
}
