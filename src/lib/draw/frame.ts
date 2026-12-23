/** The part of a plane that is visible. */
export interface Window {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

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
    readonly grain = 1
  ) {
    this.kx = w / (window.x1 - window.x0);
    this.ky = h / (window.y1 - window.y0);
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
